/**
 * 塔尾守关探针（竞品对照第 5 条后半）。
 *
 * 用注入的满配队直探守层决斗（guardRun 纯函数路径，不入塔、不落正式档），
 * 测「只按一键布阵（全自动、零指令、不带战术规则）」与各针对性调整的差异。
 * 默认跳过；SG_TAIL_PROBE=1 时运行并把结果写到 _tmp/tower-tail.json。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { config, expectOk, newWorld, playBattleTraced, reopen } from './sg-testkit';
import { bestDeployment } from '../assets/scripts/standalone/domain/lineupTrial';
import { guardRun } from '../assets/scripts/standalone/domain/tower';
import { buildTowerBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import type { BattleInit } from '../assets/scripts/standalone/contract/battle';

const ROOT = resolve(__dirname, '..', '..');
const probe = process.env.SG_TAIL_PROBE === '1';
const TAIL_FLOORS = [150, 650, 1150, 1500];

/** 满配队：首发五将 + 孙乾，60 级三阶分支；三套红甲分属周仓/关羽/王平，其余带武器（换装空间留给守关）。 */
const TEAM = ['H001', 'h10001', 'H008', 'H014', 'H035', 'H140'];
const SET_BY_HERO: Record<string, string[]> = {
    H001: ['set-zhenguo-armor', 'set-zhenguo-helm', 'set-zhenguo-legs', 'set-zhenguo-boots'],
    h10001: ['set-fentian-armor', 'set-fentian-helm', 'set-fentian-legs', 'set-fentian-boots'],
    H014: ['set-shenji-armor', 'set-shenji-helm', 'set-shenji-legs', 'set-shenji-boots'],
};
const SLOT_BY_PIECE: Record<string, string> = {
    armor: 'armor', helm: 'helmet', helmet: 'helmet', legs: 'leggings', leggings: 'leggings', boots: 'boots',
};

function buildTailWorld(bumieSwap = false) {
    const world = newWorld({ startNow: 1764547200000 + 901 * 86400000 });
    const KEY = 'sgcity.save.main';
    const raw = JSON.parse(world.storage.get(KEY)!);
    const st = raw.state;
    st.tower.maxUnlocked = 1500;
    // 每名武将：60 级、二阶进阶、分支三阶（沿首分支）。
    for (const id of TEAM) {
        const uid = `hero:${id}`;
        const row = config.heroes.find(h => h.id === id)!;
        st.heroes[uid] = {
            uid, heroId: id, level: 60, exp: 0, promotion: 2,
            equipment: {}, aptitudeTier: row.aptitudeTier ?? 3,
            professionId: row.classId, professionRank: 3,
        };
        st.formation[TEAM.indexOf(id)] = uid;
    }
    // 分支：preview 需要会话；直接取 profession.json 首分支 id。
    for (const uid of Object.keys(st.heroes)) {
        const hero = st.heroes[uid];
        const row = config.heroes.find(h => h.id === hero.heroId)!;
        const prof = config.professions.filter(p => p.classId === row.classId)[0];
        if (prof) { hero.branchId = prof.id; hero.professionRank = 3; }
    }
    // 红装护甲：直接造实例并穿上（H008 穿不灭；bumieSwap 时全员换不灭四件）。
    let seq = 1;
    for (const id of TEAM) {
        const uid = `hero:${id}`;
        const hero = st.heroes[uid];
        const pieces = bumieSwap && !(SET_BY_HERO[id] ?? []).length
            ? ['m8-bumie-armor', 'm8-bumie-helmet', 'm8-bumie-leggings', 'm8-bumie-boots']
            : SET_BY_HERO[id] ?? [];
        for (const pid of pieces) {
            const bp = config.equipment.find(e => e.id === pid);
            if (!bp) continue;
            const itemUid = `item:tail:${seq++}`;
            st.items[itemUid] = { uid: itemUid, blueprintId: pid, enhanceLevel: 8 };
            hero.equipment[SLOT_BY_PIECE[Object.entries(SLOT_BY_PIECE).find(([k]) => pid.includes(k))![0]]] = itemUid;
        }
        // 武器：给红装战士补当前最高品质武器（守关测量以护甲套装为主体）。
        const weapon = config.equipment
            .filter(e => e.slot === 'weapon' && !e.unique && e.quality >= 4)
            .sort((a, b) => b.quality - a.quality)[0];
        if (weapon) {
            const itemUid = `item:tail:w:${seq++}`;
            st.items[itemUid] = { uid: itemUid, blueprintId: weapon.id, enhanceLevel: 8 };
            hero.equipment.weapon = itemUid;
        }
    }
    // 编队方案槽位同步，供 bestDeployment 读取。
    st.squads[0].slots = st.formation.slice();
    st.formation = st.formation.slice();
    world.storage.set(KEY, JSON.stringify(raw));
    world.storage.set('sgcity.save.backup', JSON.stringify(raw));
    world.session = reopen(world);
    return world;
}

/** 构造指定守层的决斗 BattleInit（沿用一键布阵给出的站位与阵法，可叠加战术变体）。 */
function guardInit(world: ReturnType<typeof buildTailWorld>, floor: number,
    mutate?: (init: BattleInit) => BattleInit): BattleInit {
    const s = world.session;
    const dep = bestDeployment(s.state, config, 'squad-1', floor);
    expect(dep, `floor ${floor} 一键布阵应有结果`).toBeTruthy();
    const guard = guardRun(config, floor, world.now(), dep!.slots, dep!.style, s.state.settlements);
    expect(guard, `floor ${floor} 应有守层决斗`).toBeTruthy();
    const init = buildTowerBattle({ ...s.state, tower: { ...s.state.tower, floorRun: guard!.run, pendingSettlementKey: guard!.key } }, config);
    expect(init, `floor ${floor} 守层战斗应可装配`).toBeTruthy();
    return mutate ? mutate(init!) : init!;
}

function summarize(init: BattleInit) {
    const run = playBattleTraced(init, 'auto');
    const downs = (run.summary.unitStats ?? []).filter(u => u.side === 'ally').reduce((n, u) => n + u.downedCount, 0);
    const casts: Record<string, number> = {};
    for (const e of run.events) {
        if (e.type === 'chargeRelease') {
            const key = (e as unknown as { skillId?: string }).skillId ?? e.type;
            casts[key] = (casts[key] ?? 0) + 1;
        }
    }
    return { enemies: init.enemies.map(e => e.name), casts,
        outcome: run.summary.outcome, hp: run.summary.allyHpPermille, ticks: run.summary.ticks, downs };
}

describe('塔尾守关', () => {
    it('一键布阵在守关层不能稳定通过，有针对调整可胜；150 不受波及', () => {
        mkdirSync(join(ROOT, '_tmp'), { recursive: true });
        const results: Record<string, unknown> = {};
        const matrix: Record<number, Record<string, ReturnType<typeof summarize>>> = {};
        for (const floor of TAIL_FLOORS) {
            const world = buildTailWorld();
            const bothInterrupts = (init: BattleInit) => ({
                ...init, allies: init.allies.map(u => ({
                    ...u, tactics: { ...u.tactics, skills: {
                        ...u.tactics?.skills,
                        'skill-h10001-manual': { mode: 'always' as const },
                        'skill-prof-hunter-1': { mode: 'always' as const },
                    } },
                })),
            });
            const manualPlay = (floor: number) => {
                const run = playBattleTraced(guardInit(world, floor), 'manual');
                const downs = (run.summary.unitStats ?? []).filter(u => u.side === 'ally').reduce((n, u) => n + u.downedCount, 0);
                return { outcome: run.summary.outcome, hp: run.summary.allyHpPermille, ticks: run.summary.ticks, downs };
            };
            matrix[floor] = {
                一键布阵: summarize(guardInit(world, floor)),
                手动指挥: manualPlay(floor),
                双打断始终: summarize(guardInit(world, floor, bothInterrupts)),
                全队最低血集火: summarize(guardInit(world, floor, init => ({
                    ...init, allies: init.allies.map(u => ({
                        ...u, tactics: { ...u.tactics, attackPreference: 'lowestHp' as const },
                    })),
                }))),
                后排换不灭: (() => {
                    const w = buildTailWorld(true);
                    return summarize(guardInit(w, floor));
                })(),
            };
            results[`floor-${floor}`] = matrix[floor];
        }
        if (probe) writeFileSync(join(ROOT, '_tmp', 'tower-tail.json'), JSON.stringify(results, null, 2) + '\n');
        // 150：守关未波及的前段样板，一键仍应轻松通过。
        expect(matrix[150]['一键布阵'].outcome).toBe('win');
        // 650 目标/续航守关：一键磨主坦被祝祷盾拖入超时；手动掐时、换不灭、双打断任一可解。
        expect(matrix[650]['一键布阵'].outcome).not.toBe('win');
        expect(matrix[650]['手动指挥'].outcome).toBe('win');
        expect(matrix[650]['后排换不灭'].outcome).toBe('win');
        expect(matrix[650]['双打断始终'].outcome).toBe('win');
        // 1150 压力层：南中联动与兽潮提供战损压力，自动打断可覆盖蓄力，一键与手动都应可过。
        expect(matrix[1150]['一键布阵'].outcome).toBe('win');
        expect(matrix[1150]['手动指挥'].outcome).toBe('win');
        // 1500 续航守关：一键磨主坦必败（守关·司马懿+祝祷护体）；手动掐时可全血通关。
        expect(matrix[1500]['一键布阵'].outcome).not.toBe('win');
        expect(matrix[1500]['手动指挥'].outcome).toBe('win');
    });
});
