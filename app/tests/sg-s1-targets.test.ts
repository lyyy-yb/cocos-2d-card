import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BattleInit } from '../assets/scripts/standalone/contract/battle';
import { createInitialState } from '../assets/scripts/standalone/domain/state';
import { buildNodeBattle, buildTowerBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { config, playBattleTraced } from './sg-testkit';

function encounter(mapId: string, level: number, nodeId: string, cleared = false) {
    const state = createInitialState(config, 1764547200000);
    state.maps[mapId].firstCleared = cleared;
    for (const hero of Object.values(state.heroes)) hero.level = level;
    const cell = config.maps.find(m => m.id === mapId)!.grid!.cells.find(c => c.nodeId === nodeId)!;
    state.expedition = {
        id: 'probe', mapId, mode: 'grid', seed: 1, attempt: 1, nextNodeIndex: 0,
        pendingNodeId: nodeId, pendingEventId: null, pendingSettlementKey: 'probe',
        pendingGridCell: `${cell.x},${cell.y}`,
    };
    return { ...buildNodeBattle(state, config)!, seed: 1 };
}

describe('S1 敌方伤害实际落点', () => {
    it.each(['e0102', 'e0202', 'e0302', 'e0290'])('塔层复用 %s 的攻击命中玩家', id => {
        const state = createInitialState(config, 1764547200000);
        const floor = config.towerFloors.find(f => f.grid?.cells.some(c => c.enemyIds?.includes(id)))!;
        const cell = floor.grid!.cells.find(c => c.enemyIds?.includes(id))!;
        const key = `tower:${floor.floor}:${cell.x},${cell.y}`;
        state.tower.pendingSettlementKey = key;
        state.tower.floorRun = {
            floor: floor.floor, seed: floor.seed, pos: {x: cell.x, y: cell.y}, revealed: [],
            clearedCells: [], battlesWon: [], hpPermilleByHero: {}, energyByHero: {}, cooldownsByHero: {},
            formation: state.formation, pendingCell: key, startedAt: 1764547200000, attempt: 1,
        };
        const init = buildTowerBattle(state, config)!;
        const skillId = `skill-${id}-${id === 'e0290' ? 'mark' : 'basic'}`;
        const hits = playBattleTraced(init, 'manual').events.filter(e => e.type === 'damage'
            && (e.data as {skillId?: string}).skillId === skillId);
        expect(hits.length).toBeGreaterThan(0);
        for (const hit of hits) expect(hit.data).toMatchObject({target: expect.stringMatching(/^hero:/)});
    });

    it('同种子比较涿郡默认和优先后排，分开测量每个遭遇', () => {
        function measure(init: BattleInit, back: boolean) {
            let wins = 0, damage = 0, down = 0;
            const allies = init.allies.map(u => back
                ? {...u, tactics: {skills: {}, attackPreference: 'backEnemy' as const}} : u);
            for (let seed = 1; seed <= 20; seed++) {
                const {summary} = playBattleTraced({...init, allies, seed}, 'manual');
                if (summary.outcome === 'win') wins++;
                for (const u of summary.unitStats.filter(u => u.side === 'ally')) {
                    damage += u.damageTaken;
                    down += u.downedCount;
                }
            }
            return {wins, meanDamageTaken: damage / 20, meanDown: down / 20};
        }
        const compare = (init: BattleInit) => ({normal: measure(init, false), back: measure(init, true)});
        const opening = compare(encounter('map-01', 1, 'n01'));
        expect(opening.back.wins).toBe(20);
        expect(opening.back.meanDamageTaken).toBeLessThan(opening.normal.meanDamageTaken);
        if (process.env.SG_S1_MATRIX !== '1') return;
        const full = encounter('map-01', 1, 'n01', true);
        const scales = [350, 500, 650, 1000].map(permille => ({
            permille, ...compare({...full, enemies: full.enemies.map(u => ({
                ...u, stats: {...u.stats, hp: Math.floor(u.stats.hp * permille / 1000)},
            }))}),
        }));
        const nodes = [1, 8, 13].flatMap((level, i) => ['n01','n03','n05','n07'].map(node => {
            const map = 'map-0' + (i + 1);
            return {map, level, node, ...compare(encounter(map, level, node))};
        }));
        writeFileSync(resolve(__dirname, '../../docs/evidence/2026-12-17-S1-战斗与经济/encounters.json'),
            JSON.stringify({scales, nodes}, null, 2) + '\n');
    }, 30000);

    it('追魂斩在预告后 60 刻命中被点名者', () => {
        const { events } = playBattleTraced(encounter('map-02', 8, 'n07'), 'manual');
        const marks = events.filter(e => (e.data as {skillId?: string}).skillId === 'skill-e0290-mark');
        const cast = marks.find(e => e.type === 'skill')!;
        const hit = marks.find(e => e.type === 'damage')!;
        expect(cast.data).toMatchObject({target: expect.stringMatching(/^hero:/)});
        expect(hit.tick).toBe(cast.tick + 60);
        expect(hit.data).toMatchObject({target: (cast.data as {target: string}).target});
    });

    it('涿郡开局 20 个种子可过，首通后恢复原生命，首领不缩放', () => {
        const first = encounter('map-01', 1, 'n01');
        for (let seed = 1; seed <= 20; seed++) {
            expect(playBattleTraced({...first, seed}, 'manual').summary.outcome).toBe('win');
        }
        const replay = encounter('map-01', 1, 'n01', true);
        replay.enemies.forEach((u, i) => {
            expect(u.stats.hp).toBe(config.enemies.find(e => e.id === u.uid.split(':')[0])!.stats.hp);
            expect(first.enemies[i].stats.hp).toBe(Math.floor(u.stats.hp * 0.35));
        });
        expect(encounter('map-02', 8, 'n07').enemies).toEqual(encounter('map-02', 8, 'n07', true).enemies);
    });

    it.each([
        ['map-01', 1, 'n01', 'skill-e0102-basic'],
        ['map-02', 8, 'n01', 'skill-e0202-basic'],
        ['map-03', 13, 'n01', 'skill-e0302-basic'],
        ['map-02', 8, 'n07', 'skill-e0290-mark'],
        ['map-02', 16, 'n07', 'skill-e0290-execute'],
    ] as const)('%s Lv%i %s %s 命中玩家', (map, level, node, skill) => {
        const init = encounter(map, level, node);
        const { events } = playBattleTraced(init, 'manual');
        const hits = events.filter(e => e.type === 'damage' && (e.data as {skillId?: string}).skillId === skill);
        expect(hits.length).toBeGreaterThan(0);
        for (const hit of hits) {
            const {source, target} = hit.data as {source: string; target: string};
            expect(init.enemies.map(u => u.uid)).toContain(source);
            expect(init.allies.map(u => u.uid)).toContain(target);
        }
    });

    it.each([399, 400, 401])('处刑阈值 %i‰', hp => {
        const init = encounter('map-02', 8, 'n07');
        const boss = init.enemies[0];
        const execute = boss.skills.find(s => s.id === 'skill-e0290-execute')!;
        // 隔离第一刻，排除上一次普攻和阶段切换对临界血量的影响。
        init.enemies = [{ ...boss, startEnergy: 1000, skills: [boss.skills[0], {...execute, phase: 1}] }];
        init.allies = init.allies.map((u, i) => ({ ...u, stats: {...u.stats, hp: 1000}, startHpPermille: i ? 1000 : hp }));
        const { events } = playBattleTraced({...init, maxTicks: 1}, 'auto');
        const actions = events.filter(e => (e.data as {skillId?: string})?.skillId === execute.id);
        expect(actions.some(e => e.type === 'skill')).toBe(true);
        expect(actions.some(e => e.type === 'damage')).toBe(hp < 400);
    });
});
