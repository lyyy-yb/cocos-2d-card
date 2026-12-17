/**
 * 第二批内容线修复的回归测试（评审 B1~B12）。
 * 判据写性质：产量守恒、旧档可进游戏、打造条件可见。
 */
import { describe, expect, it } from 'vitest';
import { validateSgcityConfig } from '../assets/scripts/standalone/data';
import type { SgcityTables } from '../assets/scripts/standalone/data';
import { asLinearExpedition, config, newWorld, reopen } from './sg-testkit';
import classRows from '../../shared-config/sgcity/class.json';
import heroRows from '../../shared-config/sgcity/hero.json';
import buildingRows from '../../shared-config/sgcity/building.json';
import resourceRows from '../../shared-config/sgcity/resource.json';
import mapRows from '../../shared-config/sgcity/map.json';
import eventRows from '../../shared-config/sgcity/event.json';
import equipmentRows from '../../shared-config/sgcity/equipment.json';
import enemyRows from '../../shared-config/sgcity/enemy.json';
import progressionRows from '../../shared-config/sgcity/progression.json';
import balanceRows from '../../shared-config/sgcity/balance.json';
import skillRows from '../../shared-config/sgcity/skill.json';

const rawTables = {
    class: classRows, hero: heroRows, building: buildingRows, resource: resourceRows,
    map: mapRows, event: eventRows, equipment: equipmentRows, enemy: enemyRows,
    progression: progressionRows, balance: balanceRows, skill: skillRows,
} as unknown as SgcityTables;

const MAIN = 'sgcity.save.main';

function saved(world: ReturnType<typeof newWorld>): { state: Record<string, any> } {
    return JSON.parse(world.storage.get(MAIN)!);
}

describe('sg2c-1 · 领域与数据修复', () => {
    it('【B1】经验表末级之前不允许 0，否则等级会被永久封死', () => {
        expect(config.balance.xpPerLevel[config.balance.maxLevel - 2]).toBeGreaterThan(0);
        const broken = JSON.parse(JSON.stringify(rawTables)) as SgcityTables;
        broken.balance[0].xpPerLevel[broken.balance[0].maxLevel - 2] = 0;
        const errors = validateSgcityConfig(broken);
        expect(errors.some((e) => e.table === 'balance' && e.field.includes('xpPerLevel'))).toBe(true);
    });

    it('【B2】任意收菜节奏的总产量与一次性结算相差不超过 1 个单位', () => {
        const perSecond = newWorld();
        for (let i = 0; i < 3600; i += 1) {
            perSecond.advanceClock(1000);
            perSecond.session.collectProduction();
        }
        const once = newWorld();
        once.advanceClock(3600 * 1000);
        once.session.collectProduction();
        for (const key of ['silver', 'food', 'wood'] as const) {
            const diff = Math.abs(perSecond.session.state.resources[key] - once.session.state.resources[key]);
            expect(diff, `${key} 产量在不同调用节奏下相差 ${diff}`).toBeLessThanOrEqual(1);
        }
    });

    it('【B2】时间没有推进时不写存档', () => {
        const world = newWorld();
        world.session.collectProduction();
        const before = world.storage.get(MAIN);
        const result = world.session.collectProduction();
        expect(result.ok && result.value.gained).toEqual({});
        expect(world.storage.get(MAIN)).toBe(before);
    });

    it('【B2】v1 旧档升级后不丢资源，零头从 0 开始', () => {
        const world = newWorld();
        const envelope = saved(world);
        const silver = envelope.state.resources.silver;
        delete envelope.state.productionRemainder;
        world.storage.set(MAIN, JSON.stringify({ saveVersion: 1, state: envelope.state }));
        const session = reopen(world);
        expect(session.state.resources.silver).toBe(silver);
        expect(session.state.productionRemainder.silver).toBe(0);
        expect(session.loadInfo.migratedFrom).toBe(1);
    });

    it('【B3】新增地图后的旧档能进游戏：缺的地图补为未解锁', () => {
        const world = newWorld();
        const envelope = saved(world);
        delete envelope.state.maps['map-03'];
        world.storage.set(MAIN, JSON.stringify(envelope));
        const session = reopen(world);
        expect(session.state.maps['map-03']).toEqual({
            unlocked: false, firstCleared: false, bestScore: 0, bestRounds: 0,
        });
    });

    it('【B3】远征指向不存在的节点时结束这次远征，不把坏引用带进命令', () => {
        const world = newWorld();
        world.session.startExpedition('map-01');
        asLinearExpedition(world);
        const envelope = saved(world);
        envelope.state.expedition.pendingNodeId = 'node-removed-in-update';
        envelope.state.expedition.pendingSettlementKey = 'battle:stale';
        world.storage.set(MAIN, JSON.stringify(envelope));
        expect(reopen(world).state.expedition).toBeNull();
    });

    it('【B4/B5】配置校验拒绝缺 blueprintIds 与没有事件池的事件节点', () => {
        const noBlueprints = JSON.parse(JSON.stringify(rawTables)) as SgcityTables;
        delete (noBlueprints.map[0].nodes[0] as Record<string, unknown>).blueprintIds;
        expect(validateSgcityConfig(noBlueprints).some((e) => e.field.includes('blueprintIds'))).toBe(true);

        const noEvents = JSON.parse(JSON.stringify(rawTables)) as SgcityTables;
        noEvents.event = noEvents.event!.filter((e) => e.mapId !== 'map-01');
        expect(validateSgcityConfig(noEvents).some((e) => e.table === 'map' && e.field === 'nodes')).toBe(true);
    });

    it('【B6】伪造的回合数与 tick 不自洽的摘要被拒绝', () => {
        const world = newWorld();
        world.session.startExpedition('map-01');
        asLinearExpedition(world);
        expect(world.session.advanceNode().ok).toBe(true);
        const key = world.session.state.expedition!.pendingSettlementKey!;
        const result = world.session.settleBattle(key, {
            outcome: 'win', ticks: 30, allyAlive: 4, allyHpPermille: 1000, rounds: 0, checksum: 123,
        }, []);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.code).toBe('INVALID_ARGUMENT');
    });

    it('【B8】伏兵事件的迎战选项不收粮草，粮草不足也有免费出路', () => {
        for (const event of config.events.filter((e) => e.template === 'ambush')) {
            const fight = event.options.find((o) => o.id === 'fight');
            expect(fight, `${event.id} 应有 fight 选项`).toBeDefined();
            expect(Object.keys(fight!.cost)).toHaveLength(0);
        }
    });

    it('【B9】锻造费用区分蓝图、工坊品质和材料，不再重复锁来源图', () => {
        const world = newWorld();
        const locked = world.session.costOf('forge', 'eq-03-wp');
        expect(locked.ok).toBe(true);
        if (locked.ok) {
            expect(locked.value.missing.blueprintLocked).toBe(1);
            expect(locked.value.missing).not.toHaveProperty('sourceMapLocked');
            expect(locked.value.missing.qualityLocked).toBe(1);
        }
    });

    it('【B10】结算历史超过上限时裁掉旧记录', () => {
        const world = newWorld();
        const envelope = saved(world);
        for (let i = 0; i < 320; i += 1) envelope.state.settlements[`old:${i}`] = { outcome: 'win', checksum: 0 };
        world.storage.set(MAIN, JSON.stringify(envelope));
        expect(Object.keys(reopen(world).state.settlements)).toHaveLength(300);
    });

    it('【B11】初始阵容前后排与职业建议一致', () => {
        const front = config.balance.initialHeroIds.slice(0, 2).map((id) =>
            config.classes.find((c) => c.id === config.heroes.find((h) => h.id === id)!.classId)!.defaultSlot);
        expect(front).toEqual(['front', 'front']);
    });

    it.each([1, 5])('【B12】酒馆 %i 级两条路径均可越过旧上限，等级与同名限制保留', (level) => {
        const world = newWorld();
        const envelope = saved(world);
        envelope.state.buildings.tavern = level;
        envelope.state.resources.silver = 4000;
        world.storage.set(MAIN, JSON.stringify(envelope));
        const s = reopen(world);
        const oldCap = level === 1 ? 2 : 8;
        const initial = Object.keys(s.state.heroes).length;
        const candidate = s.state.tavern.candidates[0];
        const pool = config.heroes.filter((h) => h.acquire === 'tavern' && h.requiredTavernLevel === 1
            && h.id !== candidate.heroId);
        for (const hero of pool.slice(0, oldCap)) expect(s.recruitHero(hero.id).ok).toBe(true);
        const direct = pool[oldCap].id;
        expect(s.costOf('recruit', direct)).toMatchObject({ ok: true, value: { missing: {} } });
        const money = s.state.resources.silver;
        expect(s.recruitCandidate(candidate.candidateId)).toMatchObject({ ok: true, value: { kind: 'newHero' } });
        expect(s.state.resources.silver).toBe(money - candidate.silverCost);
        expect(s.recruitHero(direct).ok).toBe(true);
        expect(s.recruitHero(direct)).toMatchObject({ ok: false, code: 'ALREADY_OWNED' });
        expect(Object.keys(reopen(world).state.heroes)).toHaveLength(initial + oldCap + 2);
        if (level === 1) {
            const high = config.heroes.find((h) => h.acquire === 'tavern' && h.requiredTavernLevel === 4)!;
            expect(s.recruitHero(high.id)).toMatchObject({ ok: false, code: 'BUILDING_LOCKED' });
        }
    });

    it('普通配方已知即可按品质打造，逐件校验全部橙装与塔装', () => {
        const rows = config.equipment.filter((e) => e.quality === 4 || e.quality === 5);
        expect(rows.filter((e) => e.quality === 4)).toHaveLength(12);
        expect(rows.filter((e) => e.quality === 5)).toHaveLength(12);
        for (const row of rows) {
            const world = newWorld();
            const envelope = saved(world);
            envelope.state.knownBlueprintIds = [row.id];
            envelope.state.buildings.workshop = row.quality - 1;
            world.storage.set(MAIN, JSON.stringify(envelope));
            const low = reopen(world);
            const before = low.state.resources;
            expect(low.costOf('forge', row.id)).toEqual({
                ok: true, value: { cost: row.forgeCost, missing: { qualityLocked: 1 } },
            });
            expect(low.forge(row.id)).toMatchObject({ ok: false, code: 'QUALITY_LOCKED' });
            expect(low.state.resources).toEqual(before);
            expect(low.trackGoal(row.id).ok).toBe(true);
            expect(low.getTrackedGoalView()?.missingText).toContain('工坊');
            envelope.state.buildings.workshop = row.quality;
            world.storage.set(MAIN, JSON.stringify(envelope));
            const ready = reopen(world);
            expect(ready.costOf('forge', row.id)).toEqual({ ok: true, value: { cost: row.forgeCost, missing: {} } });
            expect(ready.forge(row.id)).toMatchObject({ ok: true, value: { blueprintId: row.id } });
            for (const key of ['silver', 'iron', 'blueprint'] as const) {
                expect(before[key] - ready.state.resources[key]).toBe(row.forgeCost[key]);
            }
        }
    });

    it('提前获得的普通蓝图不要求先打首领，缺图或缺材料仍拒绝', () => {
        const world = newWorld();
        const id = 'eq-02-ar';
        const envelope = saved(world);
        envelope.state.buildings.workshop = 2;
        world.storage.set(MAIN, JSON.stringify(envelope));
        expect(reopen(world).forge(id)).toMatchObject({ ok: false, code: 'BLUEPRINT_LOCKED' });
        envelope.state.knownBlueprintIds = [id];
        envelope.state.resources.iron = 0;
        world.storage.set(MAIN, JSON.stringify(envelope));
        const poor = reopen(world);
        expect(poor.forge(id)).toMatchObject({ ok: false, code: 'INSUFFICIENT_RESOURCES' });
        expect(poor.state.resources.silver).toBe(envelope.state.resources.silver);
        envelope.state.resources.iron = 100;
        world.storage.set(MAIN, JSON.stringify(envelope));
        const s = reopen(world);
        expect(s.state.maps['map-02'].firstCleared).toBe(false);
        expect(s.forge(id).ok).toBe(true);
    });
});
