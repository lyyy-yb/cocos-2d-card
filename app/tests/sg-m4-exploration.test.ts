/**
 * M4 探索交互门禁（领域层）：格子状态机、路径预览一致性、扎营四动作、
 * 主目标/全探索进度，以及预览只读与连点去重。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { parseCellKey } from '../assets/scripts/standalone/domain/grid';
import type { BattleSummary } from '../assets/scripts/standalone/contract/battle';
import type { DomainConfig } from '../assets/scripts/standalone/domain/config';
import { bossBattleInit, config, newWorld } from './sg-testkit';
import type { World } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';

function makeWorld(activeConfig: DomainConfig = config) {
    let now = 1764547200000;
    const storage = createMemoryStorage({});
    const persistence = {
        load: () => {
            const raw = storage.get(MAIN_KEY);
            if (!raw) return { ok: false as const, reason: 'empty' as const };
            return { ok: true as const, state: JSON.parse(raw), source: 'main' as const };
        },
        save: (s: unknown) => { storage.set(MAIN_KEY, JSON.stringify(s)); return true; },
    };
    const open = () => createSession({ config: activeConfig, engine: battleEngine, persistence, now: () => now });
    let session = open();
    return {
        get session() { return session; },
        raw: () => JSON.parse(storage.get(MAIN_KEY)!) as Record<string, any>,
        setRaw(s: unknown) { storage.set(MAIN_KEY, JSON.stringify(s)); session = open(); return session; },
    };
}

function gridWorldForGate(): World {
    const world = newWorld();
    const key = 'sgcity.save.main';
    const envelope = JSON.parse(world.storage.get(key)!);
    envelope.state.resources.food = 500;
    const exp = {
        id: 'test-grid', mapId: 'map-01', seed: 777, mode: 'grid',
        entry: { x: 0, y: 11 }, pos: { x: 0, y: 11 },
        visible: ['0,11', '1,11', '1,10', '0,10', '0,9', '1,9', '2,11', '2,10', '2,9'],
        visited: ['0,11'], rations: 60, stepsAfterEmpty: 0,
        carried: {}, secured: {}, load: 0, camps: 0, objectiveDone: false,
        nextNodeIndex: 0, attempt: 0, pendingNodeId: null, pendingEventId: null,
        pendingSettlementKey: null, scoutedCells: [], restCount: 0,
    };
    // 把门槛放在入口旁，且把属性要求抬到队伍够不到的程度。
    const gateConfig: DomainConfig = {
        ...config,
        maps: config.maps.map((m, i) => i === 0 && m.grid ? {
            ...m,
            grid: {
                ...m.grid,
                cells: [
                    ...m.grid.cells.filter((c) => !(c.x === 1 && c.y === 11)),
                    { x: 1, y: 11, type: 'gate' as const, gate: { stat: 'str' as const, required: 99999 }, reward: {}, blueprintIds: [], exp: 0 },
                ],
            },
        } : m),
    };
    envelope.state.expedition = exp;
    world.storage.set(key, JSON.stringify(envelope));
    const persistence = {
        load: () => ({ ok: true as const, state: JSON.parse(world.storage.get(key)!).state as never, source: 'main' as const }),
        save: (s: unknown) => { world.storage.set(key, JSON.stringify(s)); return true; },
    };
    world.session = createSession({ config: gateConfig, engine: battleEngine, persistence, now: () => 0 });
    return world;
}

function p6Summary(win: boolean): BattleSummary {
    return {
        outcome: win ? 'win' : 'lose', ticks: 180, allyAlive: win ? 3 : 0,
        allyHpPermille: 700, rounds: 6, checksum: 12345,
    };
}

function startRun() {
    const w = makeWorld();
    const raw = w.raw();
    raw.resources.food = 500;
    const session = w.setRaw(raw);
    expect(session.startExpedition('map-01').ok).toBe(true);
    return { w, session };
}

describe('M4 · 探索交互契约', () => {
    it('出征后给出格子状态、可翻开格与双目标进度', () => {
        const { session } = startRun();
        const view = session.gridView()!;
        expect(view).toBeTruthy();
        expect(view.cellStates.length).toBeGreaterThan(0);
        expect(view.cellStates.some((c) => c.state === 'current')).toBe(true);
        expect(view.openable.length).toBeGreaterThan(0);
        expect(view.openable.every((key) => {
            const p = parseCellKey(key)!;
            return Math.abs(p.x - view.pos.x) + Math.abs(p.y - view.pos.y) === 1;
        })).toBe(true);
        expect(view.objective).toBeTruthy();
        expect(view.objective!.main.done).toBe(false);
        expect(view.objective!.full.percent).toBeGreaterThan(0);
        expect(view.objective!.full.percent).toBeLessThan(100);
    });

    it('预览只读且与实际移动同口径；确认后才提交', () => {
        const { session } = startRun();
        const view = session.gridView()!;
        const target = view.cellStates.find((c) => c.state === 'visible' && c.type === 'empty')
            ?? view.cellStates.find((c) => c.state === 'visible')!;
        const before = JSON.stringify(session.state.expedition);
        const preview = session.previewPath(target.x, target.y)!;
        expect(preview).toBeTruthy();
        expect(preview.steps).toBe(preview.path.length);
        expect(preview.rationCost).toBe(preview.path.length);
        expect(JSON.stringify(session.state.expedition)).toBe(before);
        const moved = session.moveTo(target.x, target.y);
        expect(moved.ok).toBe(true);
        expect(moved.ok && moved.value.path?.length).toBe(preview.path.length);
        expect(session.gridView()!.pos).toEqual({ x: target.x, y: target.y });
    });

    it('远格路径标出途中风险与停下原因', () => {
        const { session } = startRun();
        const view = session.gridView()!;
        const combat = view.cellStates.find((c) => c.type === 'battle' || c.type === 'elite' || c.type === 'boss');
        expect(combat).toBeTruthy();
        const preview = session.previewPath(combat!.x, combat!.y);
        if (preview) {
            expect(preview.risks.length).toBeGreaterThan(0);
            expect(preview.stopReason).toContain('停下');
        }
    });

    it('扎营四动作：烹饪、休整、侦察、整备各自语义清晰且次数受帐篷限制', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.resources.food = 500;
        let session = w.setRaw(raw);
        expect(session.startExpedition('map-01').ok).toBe(true);
        const prep = session.campAction('prepare');
        expect(prep.ok).toBe(true);
        expect(prep.ok && prep.value.message).toContain('装备');

        const supplied = w.raw();
        supplied.expedition.carried = { ingredient: 4 };
        supplied.expedition.load = 4;
        supplied.expedition.rations = 5;
        (Object.values(supplied.heroes)[0] as Record<string, any>).injured = 2;
        session = w.setRaw(supplied);

        const before = session.state.expedition!.rations!;
        const cook = session.campAction('cook');
        expect(cook.ok).toBe(true);
        expect(cook.ok && cook.value.rations).toBeGreaterThan(before);
        expect(session.state.expedition!.camps).toBe(1);

        const rest = session.campAction('rest');
        expect(rest.ok).toBe(true);
        expect(rest.ok && rest.value.recovered).toBe(1);
        expect((Object.values(session.state.heroes)[0] as any).injured).toBe(1);

        const scout = session.campAction('scout');
        expect(scout.ok).toBe(true);
        expect((session.state.expedition!.scoutedCells || []).length).toBeGreaterThan(0);
        expect(session.campAction('cook').ok).toBe(false);
    });

    it('无重伤时不浪费休整次数', () => {
        const { session } = startRun();
        const rest = session.campAction('rest');
        expect(rest.ok).toBe(true);
        expect(rest.ok && rest.value.recovered).toBe(0);
        expect(session.state.expedition!.camps || 0).toBe(0);
    });

    it('待处理事件/战斗时预览与移动都被拒绝，防止连点重复结算', () => {
        const { session } = startRun();
        const view = session.gridView()!;
        const target = view.cellStates.find((c) => c.type === 'event')
            ?? view.cellStates.find((c) => c.type === 'battle' || c.type === 'boss');
        if (!target) return;
        expect(session.moveTo(target.x, target.y).ok).toBe(true);
        expect(session.previewPath(view.pos.x, view.pos.y)).toBeNull();
        expect(session.moveTo(view.pos.x, view.pos.y).ok).toBe(false);
    });

    it('P6：远格预览给出预计负重；负重已满写明停止原因', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.resources.food = 500;
        let session = w.setRaw(raw);
        expect(session.startExpedition('map-01').ok).toBe(true);
        const view = session.gridView()!;
        const target = view.cellStates.find((c) => c.type === 'chest' || c.type === 'mine' || c.type === 'herb');
        expect(target).toBeTruthy();
        const preview = session.previewPath(target!.x, target!.y)!;
        expect(preview).toBeTruthy();
        expect(preview.projectedLoad).toBeGreaterThanOrEqual(session.state.expedition!.load!);

        const loaded = w.raw();
        loaded.expedition.load = config.balance.carryCapacity;
        loaded.expedition.rations = 60;
        session = w.setRaw(loaded);
        const blocked = session.previewPath(target!.x, target!.y)!;
        expect(blocked).toBeTruthy();
        expect(blocked.risks.some((r) => r.includes('负重'))).toBe(true);
        expect(blocked.stopReason).toContain('负重已满');
    });

    it('P6：属性关口不达标时预览直接标出无法继续前进', () => {
        const world = gridWorldForGate();
        const preview = world.session.previewPath(1, 11);
        expect(preview).toBeTruthy();
        expect(preview!.risks.some((r) => r.includes('属性关口未达标'))).toBe(true);
        expect(preview!.stopReason).toContain('属性关口未达标');
    });

    it('P6：网格 Boss 胜利只标记主目标完成，玩家选择回城才入仓', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.resources.food = 500;
        const boss = config.maps[0].grid!.cells.find((c) => c.type === 'boss')!;
        raw.expedition = {
            id: 'test-boss', mapId: 'map-01', seed: 777, mode: 'grid',
            entry: { x: 0, y: 11 }, pos: { x: boss.x, y: boss.y - 1 },
            visible: [`${boss.x},${boss.y - 1}`, `${boss.x},${boss.y}`],
            visited: [`${boss.x},${boss.y - 1}`], rations: 60, stepsAfterEmpty: 0,
            carried: { silver: 300 }, secured: {}, load: 0, camps: 0, objectiveDone: false,
            nextNodeIndex: 0, attempt: 0, pendingNodeId: null,
            pendingEventId: null, pendingSettlementKey: null, scoutedCells: [], restCount: 0,
        };
        const session = w.setRaw(raw);
        const moved = session.moveTo(boss.x, boss.y);
        expect(moved.ok, moved.ok ? '' : `${moved.code}: ${moved.message}`).toBe(true);
        const settlementKey = moved.ok ? moved.value.settlementKey : null;
        expect(settlementKey).toBeTruthy();
        const settled = session.settleBattle(settlementKey!, p6Summary(true), []);
        expect(settled.ok, settled.ok ? '' : `${settled.code}: ${settled.message}`).toBe(true);
        expect(settled.ok && settled.value.objectiveDone).toBe(true);
        expect(session.state.maps['map-01'].firstCleared).toBe(true);
        expect(session.state.expedition).toBeTruthy();
        expect(session.state.expedition!.objectiveDone).toBe(true);
        expect(session.state.expedition!.carried!.silver).toBe(600);
        expect(session.retreat().ok).toBe(true);
        expect(session.state.expedition).toBeNull();
        expect(session.serializeGridLog()).toContain('强制回城：未入仓奖励丢失');
    });

    it('虎牢样板：踩隐藏格取军令符后才能过正门，绕行不要求令牌', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.resources.food = 500;
        raw.maps['map-01'].firstCleared = true;
        const base = {
            id: 'test-tiger', mapId: 'map-02', seed: 777, mode: 'grid' as const,
            entry: { x: 0, y: 11 }, visited: ['7,4'], rations: 60, stepsAfterEmpty: 0,
            carried: {}, secured: {}, load: 0, camps: 0, objectiveDone: false,
            nextNodeIndex: 0, attempt: 0, pendingNodeId: null, pendingEventId: null,
            pendingSettlementKey: null, scoutedCells: [], restCount: 0,
        };
        // 先踩军令符格，令牌与远征状态同一次提交。
        raw.expedition = {
            ...base, pos: { x: 7, y: 4 },
            visible: ['7,4', '8,4'], flags: [],
        };
        let session = w.setRaw(raw);
        const taken = session.moveTo(8, 4);
        expect(taken.ok, taken.ok ? '' : `${taken.code}: ${taken.message}`).toBe(true);
        expect(session.state.expedition!.flags).toContain('tiger-token');

        // 缺令牌时正门拦下；同一存档只清令牌，不改队伍属性。
        const blockedRaw = w.raw();
        blockedRaw.expedition.pos = { x: 7, y: 2 };
        blockedRaw.expedition.visible = ['7,2', '7,1'];
        blockedRaw.expedition.flags = [];
        session = w.setRaw(blockedRaw);
        const blocked = session.moveTo(7, 1);
        expect(blocked.ok).toBe(false);

        // 有令牌时同一格可过；虎牢正门只看令牌，不再吃力量门槛。
        const openedRaw = w.raw();
        openedRaw.expedition.pos = { x: 7, y: 2 };
        openedRaw.expedition.visible = ['7,2', '7,1'];
        openedRaw.expedition.flags = ['tiger-token'];
        session = w.setRaw(openedRaw);
        const opened = session.moveTo(7, 1);
        expect(opened.ok, opened.ok ? '' : `${opened.code}: ${opened.message}`).toBe(true);

        // 不带令牌时仍能靠绕行抵达 Boss：正门不是唯一通路。
        const detourRaw = w.raw();
        detourRaw.expedition.pos = { x: 0, y: 11 };
        const detourGrid = config.maps.find((m) => m.id === 'map-02')!.grid!;
        detourRaw.expedition.visible = [];
        for (let gx = 0; gx < detourGrid.width; gx += 1) {
            for (let gy = 0; gy < detourGrid.height; gy += 1) detourRaw.expedition.visible.push(`${gx},${gy}`);
        }
        detourRaw.expedition.flags = [];
        session = w.setRaw(detourRaw);
        const preview = session.previewPath(8, 0);
        expect(preview).toBeTruthy();
        expect(preview!.path).not.toContain('7,1');
    });

    it('赤壁样板：风向台互斥切换，踩过的火船只清除一次', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.resources.food = 500;
        raw.expedition = {
            id: 'test-chibi', mapId: 'map-03', seed: 777, mode: 'grid' as const,
            entry: { x: 0, y: 11 }, pos: { x: 3, y: 4 }, visited: ['3,4'],
            visible: ['3,4', '3,3'], rations: 60, stepsAfterEmpty: 0,
            carried: {}, secured: {}, load: 0, camps: 0, objectiveDone: false,
            nextNodeIndex: 0, attempt: 0, pendingNodeId: null, pendingEventId: null,
            pendingSettlementKey: null, flags: ['wind-east', 'fire-ship-2'],
            scoutedCells: [], restCount: 0,
        };
        let session = w.setRaw(raw);
        const switched = session.moveTo(3, 3);
        expect(switched.ok, switched.ok ? '' : `${switched.code}: ${switched.message}`).toBe(true);
        const flags = session.state.expedition!.flags!;
        expect(flags).toContain('wind-west');
        expect(flags).not.toContain('wind-east');
        expect(flags).toContain('fire-ship-2');

        const shipRaw = w.raw();
        shipRaw.expedition.pos = { x: 5, y: 6 };
        shipRaw.expedition.visited = ['5,6'];
        shipRaw.expedition.visible = ['5,6', '5,5'];
        shipRaw.expedition.flags = ['fire-ship-1'];
        session = w.setRaw(shipRaw);
        const cleared = session.moveTo(5, 5);
        expect(cleared.ok, cleared.ok ? '' : `${cleared.code}: ${cleared.message}`).toBe(true);
        expect(session.state.expedition!.flags!.filter((f: string) => f === 'fire-ship-1')).toHaveLength(1);
    });

    it('赤壁样板：战前准备改变周瑜战的火船数量与技能', () => {
        const battleWith = (flags: string[]) => {
            const w = makeWorld();
            const raw = w.raw();
            raw.resources.food = 500;
            raw.expedition = {
                id: 'test-chibi-boss', mapId: 'map-03', seed: 777, mode: 'grid' as const,
                entry: { x: 0, y: 11 }, pos: { x: 8, y: 1 }, visited: ['8,1'],
                visible: ['8,1', '8,0'], rations: 60, stepsAfterEmpty: 0,
                carried: {}, secured: {}, load: 0, camps: 0, objectiveDone: false,
                nextNodeIndex: 0, attempt: 1, pendingNodeId: 'n07',
                pendingSettlementKey: 'battle:test-chibi:n07:1', pendingGridCell: '8,0',
                flags, scoutedCells: [], restCount: 0,
            };
            return w.setRaw(raw).nodeBattle()!;
        };
        const plain = battleWith([]);
        expect(plain.enemies[0].name).toBe('周瑜');
        expect(plain.enemies.filter((e) => e.name === '火油舟师')).toHaveLength(2);
        expect(plain.enemies[0].skills.some((s) => s.id === 'skill-e0390-fire')).toBe(true);

        const east = battleWith(['wind-east']);
        expect(east.enemies[0].skills.some((s) => s.id === 'skill-e0390-fire-east')).toBe(true);
        expect(east.enemies.filter((e) => e.name === '火油舟师')).toHaveLength(2);

        const half = battleWith(['fire-ship-1']);
        expect(half.enemies.filter((e) => e.name === '火油舟师')).toHaveLength(1);

        const cleared = battleWith(['fire-ship-1', 'fire-ship-2']);
        expect(cleared.enemies.filter((e) => e.name === '火油舟师')).toHaveLength(0);
        expect(cleared.enemies[0].skills.some((s) => s.id === 'skill-e0390-phase-cleared')).toBe(true);
        expect(cleared.enemies[0].skills.some((s) => s.id === 'skill-e0390-fire')).toBe(false);
    });

    it.each([
        ['map-04', 'atk', 12],
        ['map-05', 'def', 9],
        ['map-06', 'spd', 6],
        ['map-07', 'atk', 20],
    ] as const)('地图 %s 的第一个机关在存档后削弱首领的 %s', (mapId, stat, reduction) => {
        const map = config.maps.find((row) => row.id === mapId)!;
        const marker = map.grid!.cells.find((cell) => cell.type === 'quest' && cell.flagOnTake)!;
        const world = newWorld({ unlockAllMaps: true });
        const plain = bossBattleInit(mapId, world);
        const w = makeWorld();
        const raw = JSON.parse(world.storage.get(MAIN_KEY)!).state;
        const bossProgress = { ...raw.expedition };
        raw.expedition.pendingNodeId = null;
        raw.expedition.pendingSettlementKey = null;
        raw.expedition.pendingGridCell = null;
        raw.expedition.pos = { x: marker.x + 1, y: marker.y };
        raw.expedition.visible = [`${marker.x + 1},${marker.y}`, `${marker.x},${marker.y}`];
        raw.expedition.rations = 60;
        const session = w.setRaw(raw);
        expect(session.moveTo(marker.x, marker.y).ok).toBe(true);
        const moved = w.raw();
        expect(moved.expedition.flags).toEqual([marker.flagOnTake]);
        moved.expedition = { ...bossProgress, flags: moved.expedition.flags };
        const prepared = buildNodeBattle(w.setRaw(moved).state, config)!;
        expect(prepared.enemies[0].stats[stat]).toBe(plain.enemies[0].stats[stat] - reduction);
    });

    it('五丈原星台按点亮数量削弱司马懿蓄力', () => {
        const world = newWorld({ unlockAllMaps: true });
        const plain = bossBattleInit('map-08', world);
        const base = world.session.state;
        const prepared = buildNodeBattle({
            ...base,
            expedition: { ...base.expedition!, flags: ['wuzhang-star-1', 'wuzhang-star-2'] },
        }, config)!;
        const chargePower = (battle: typeof plain) =>
            battle.enemies[0].skills.find((spec) => spec.charge)?.effects.find((effect) => effect.type === 'aoeDamage')?.power;
        expect(chargePower(plain)).toBe(420);
        expect(chargePower(prepared)).toBe(336);
    });

    it('涿郡烽火拓宽视野，并保留在本次远征档中', () => {
        const world = newWorld();
        expect(world.session.startExpedition('map-01').ok).toBe(true);
        const w = makeWorld();
        const raw = JSON.parse(world.storage.get(MAIN_KEY)!).state;
        raw.expedition.pos = { x: 2, y: 9 };
        raw.expedition.visible = ['2,9', '2,8'];
        const session = w.setRaw(raw);
        expect(session.moveTo(2, 8).ok).toBe(true);
        const saved = w.raw();
        expect(saved.expedition.flags).toEqual(['zhuojun-beacon-west']);
        const after = w.setRaw(saved).gridView()!;
        expect(after.cellStates.find((cell) => cell.x === 2 && cell.y === 8)?.label).toContain('已处理');
        expect(after.visible).toContain('2,5');
    });

    it('关羽个人篇在关羽随队击败华雄后落档，重复结算不再写入', () => {
        const world = newWorld({ unlockAllMaps: true });
        const w = makeWorld();
        bossBattleInit('map-02', world, 'initial');
        const raw = JSON.parse(world.storage.get(MAIN_KEY)!).state;
        const key = raw.expedition.pendingSettlementKey;
        const story = 'story:千里走单骑';
        const session = w.setRaw(raw);
        expect(session.unlockSignature(story).ok).toBe(false);
        expect(session.settleBattle(key, p6Summary(true), []).ok).toBe(true);
        expect(session.settleBattle(key, p6Summary(true), [])).toMatchObject({ value: { duplicate: true } });
        expect(w.setRaw(w.raw()).state.signatureUnlocks.filter((id) => id === story)).toHaveLength(1);
    });
});

describe('赵云个人篇 · 长坂救主', () => {
    const story = 'story:长坂救主';
    for (const choice of ['aid', 'leave', 'absent', 'defeat', 'retreat']) {
        it('同一次远征救援和破阵才完成 · ' + choice, () => {
            const world = newWorld({ unlockAllMaps: true });
            const w = makeWorld();
            bossBattleInit('map-06', world, 'initial');
            const raw = JSON.parse(world.storage.get(MAIN_KEY)!).state;
            const pending = { ...raw.expedition };
            const key = pending.pendingSettlementKey;
            const uid = 'hero:h10003';
            raw.heroes[uid] = { uid, heroId: 'h10003', level: 20, exp: 0, promotion: 0, equipment: {}, injured: 0 };
            if (choice !== 'absent') raw.formation[0] = raw.squads[0].slots[0] = uid;
            Object.assign(raw.expedition, { pendingSettlementKey: null, pendingGridCell: null,
                pendingNodeId: null, pos: { x: 1, y: 5 }, visible: ['1,5', '1,4'] });
            raw.resources.food = 500;
            const session = w.setRaw(raw);
            expect(session.unlockSignature(story).ok).toBe(false);
            expect(session.moveTo(1, 4).ok).toBe(true);
            expect(session.state.expedition?.pendingEventId).toBe('event-06-refugees');
            expect(session.chooseEventOption(choice === 'leave' ? 'leave' : 'aid').ok).toBe(true);
            expect(session.state.signatureUnlocks).not.toContain(story);
            if (choice === 'retreat') {
                expect(session.retreat().ok).toBe(true);
                expect(session.startExpedition('map-06').ok).toBe(true);
                expect(session.state.expedition?.flags ?? []).not.toContain('changban-rescue');
                return;
            }
            const after = w.raw();
            // 只跳过到守将的路程。救援标记必须来自真实事件并经过存读档。
            after.expedition = { ...pending, flags: after.expedition.flags };
            const battle = w.setRaw(after);
            const result = p6Summary(choice !== 'defeat');
            expect(battle.settleBattle(key, result, []).ok).toBe(true);
            expect(battle.settleBattle(key, result, [])).toMatchObject({ value: { duplicate: true } });
            expect(w.setRaw(w.raw()).state.signatureUnlocks.filter(id => id === story))
                .toHaveLength(choice === 'aid' ? 1 : 0);
        });
    }
});
