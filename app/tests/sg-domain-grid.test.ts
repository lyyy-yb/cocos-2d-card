/**
 * sg4c-2 网格领域层性质测试。
 *
 * 判据全部写性质，不写稳态：可达、单调、原子、确定性、边界。
 * 随机用例固定种子；网格地图在夹具里构造，共享表要到 sg4c-5 才正式填 grid。
 */
import { describe, expect, it } from 'vitest';
import type { BattleEngine } from '../assets/scripts/standalone/contract/battle';
import type { StatePersistence } from '../assets/scripts/standalone/contract/persistence';
import type { DomainConfig, DomainGrid, DomainGridCell } from '../assets/scripts/standalone/domain/config';
import {
    buildGrid,
    cellKey,
    findPath,
    gridReachable,
    loadOf,
    parseCellKey,
    visibleKeys,
} from '../assets/scripts/standalone/domain/grid';
import { createSession } from '../assets/scripts/standalone/domain/session';
import type { GameState, Result } from '../assets/scripts/standalone/domain';
import { config as realConfig } from './sg-testkit';

/** 构造一张 9×12 的最小可玩网格：入口在左下，Boss 在右上，中间放少量格子。 */
function testGrid(): DomainGrid {
    const fixed: DomainGridCell[] = [
        { x: 0, y: 11, type: 'entry', reward: {}, blueprintIds: [], exp: 0 },
        { x: 8, y: 0, type: 'boss', nodeId: 'n07', enemyIds: ['e0190'], reward: {}, blueprintIds: [], exp: 0 },
        { x: 4, y: 6, type: 'gate', gate: { stat: 'str', required: 1 }, reward: {}, blueprintIds: [], exp: 0 },
        { x: 2, y: 9, type: 'chest', reward: { food: 10 }, blueprintIds: [], exp: 0 },
        { x: 1, y: 10, type: 'mine', reward: { wood: 5 }, blueprintIds: [], exp: 0 },
        { x: 3, y: 8, type: 'herb', reward: { herb: 2 }, blueprintIds: [], exp: 0 },
    ];
    return {
        width: 9, height: 12,
        cells: fixed,
        shufflePool: { empty: 900, herb: 40, forage: 40, battle: 20 },
        eventPool: [],
    };
}

function gridConfig(): DomainConfig {
    return {
        ...realConfig,
        // 测试用的负重上限调小，使出征粮草初始值变小，强制回城路径可在少量步数内测到。
        balance: { ...realConfig.balance, carryCapacity: 6 },
        maps: realConfig.maps.map((m, i) => i === 0 ? { ...m, grid: testGrid() } : m),
    };
}

function memoryPersistence(stateRef: { value: GameState | null }): StatePersistence<GameState> {
    return {
        load: () => stateRef.value ? { ok: true, state: stateRef.value, source: 'main' } : { ok: false, reason: 'empty' },
        save: (state) => { stateRef.value = JSON.parse(JSON.stringify(state)); return true; },
    };
}

function gridSession() {
    const ref: { value: GameState | null } = { value: null };
    const fakeEngine: BattleEngine = {
        createSession: () => { throw new Error('网格性质测试不播放战斗'); },
        simulate: () => { throw new Error('网格性质测试不播放战斗'); },
    };
    const session = createSession({ config: gridConfig(), engine: fakeEngine, persistence: memoryPersistence(ref), now: () => 0 });
    return { session, ref };
}

function ok<T>(result: Result<T>): T {
    if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
    return result.value;
}

describe('sg4c-2 · 网格纯函数', () => {
    it('同种子生成同布局、不同种子布局会变', () => {
        const map = gridConfig().maps[0];
        const a = buildGrid(map, 12345);
        const b = buildGrid(map, 12345);
        const c = buildGrid(map, 54321);
        expect(Array.from(a.entries())).toEqual(Array.from(b.entries()));
        // 至少有一个扰动格不同（手工格固定不变）
        const manual = new Set(map.grid!.cells.map((cell) => cellKey(cell.x, cell.y)));
        const diff = Array.from(a.keys()).some((key) => !manual.has(key) && a.get(key)!.type !== c.get(key)!.type);
        expect(diff).toBe(true);
        for (const cell of map.grid!.cells) {
            expect(a.get(cellKey(cell.x, cell.y))!.type).toBe(cell.type);
        }
    });

    it('视野是切比雪夫距离内的 5×5 方框，随移动扩张', () => {
        const grid = testGrid();
        const keys = visibleKeys({ x: 4, y: 6 }, 2, grid);
        expect(keys).toContain('4,6');
        expect(keys).toContain('6,8');
        expect(keys).toContain('2,4');
        expect(keys).not.toContain('7,6');
        expect(keys.length).toBe(25);
    });

    it('寻路只走四邻、不穿越门槛外的格子，路径首尾正确', () => {
        const map = gridConfig().maps[0];
        const runtime = buildGrid(map, 777);
        const all = new Set(runtime.keys());
        // 从入口到视野内一格能找到路径
        const from = { x: 0, y: 11 };
        const path = findPath(runtime, all, from, { x: 4, y: 11 }, { str: 100, int: 100, dex: 100 },
            { str: 'atk', int: 'atk', dex: 'spd' });
        expect(path).not.toBeNull();
        expect(path![path!.length - 1]).toBe('4,11');
        // 每一步都是四邻
        let prev = from;
        for (const key of path!) {
            const pos = parseCellKey(key)!;
            expect(Math.abs(pos.x - prev.x) + Math.abs(pos.y - prev.y)).toBe(1);
            prev = pos;
        }
    });

    it('起点到 Boss 在每个种子下都可达', () => {
        const map = gridConfig().maps[0];
        for (let seed = 1; seed <= 100; seed += 1) {
            expect(gridReachable(map, seed, { str: 100, int: 100, dex: 100 })).toBe(true);
        }
    });

    it('负重按权重求和，食材入 carried 也计入', () => {
        const weights = { silver: 0, food: 1, wood: 2, iron: 3, ingredient: 1, herb: 1 };
        expect(loadOf({ wood: 3, food: 2, ingredient: 4 }, weights)).toBe(3 * 2 + 2 + 4);
        expect(loadOf({}, weights)).toBe(0);
    });
});

describe('sg4c-2 · 网格会话命令', () => {
    it('startExpedition 创建网格远征，食物转粮草，视野与落脚点就位', () => {
        const { session } = gridSession();
        const exp = ok(session.startExpedition('map-01'));
        expect(exp.mode).toBe('grid');
        expect(exp.pos).toEqual({ x: 0, y: 11 });
        expect(exp.visited).toContain('0,11');
        expect((exp.rations || 0)).toBeGreaterThan(0);
        expect(session.state.resources.food).toBeLessThanOrEqual(realConfig.resources.find((r) => r.id === 'food')!.initial);
        const view = session.gridView()!;
        expect(view.cells.length).toBeGreaterThan(0);
        expect(view.capacity).toBeGreaterThan(0);
    });

    it('moveTo 逐格扣粮草，视野单调扩张', () => {
        const { session } = gridSession();
        ok(session.startExpedition('map-01'));
        const before = session.gridView()!;
        const adv = ok(session.moveTo(2, 11));
        expect(adv.path!.length).toBe(2);
        const after = session.gridView()!;
        expect(after.rations).toBe(before.rations - 2);
        expect(after.pos).toEqual({ x: 2, y: 11 });
        // 视野只增不减
        for (const key of before.visible) expect(after.visible).toContain(key);
    });

    it('负重超限不能拾取：采集后 load 不超过 capacity', () => {
        const { session } = gridSession();
        ok(session.startExpedition('map-01'));
        for (let i = 0; i < 5; i += 1) ok(session.moveTo(i, 11));
        const view = session.gridView()!;
        expect(view.load).toBeLessThanOrEqual(view.capacity);
    });

    it('矿点部分领取时标出未取得数量，同一格来回走不重复发奖', () => {
        const { session } = gridSession();
        ok(session.startExpedition('map-01'));
        const result = ok(session.moveTo(1, 10)); // 负重 6，每份木材占 2
        expect(result.uncollected).toEqual({ wood: 2 });
        const first = session.gridView()!.carried.wood || 0;
        ok(session.moveTo(1, 11));
        ok(session.moveTo(1, 10)); // 再回矿点格，重进不重复结算（落脚已是同一格）
        const second = session.gridView()!.carried.wood || 0;
        expect(first).toBe(3);
        expect(second).toBe(first);
    });

    it('粮草耗尽超过宽限强制回城，未入仓奖励丢失', () => {
        const fakeEngine: BattleEngine = {
            createSession: () => { throw new Error('粮草测试不播放战斗'); },
            simulate: () => { throw new Error('粮草测试不播放战斗'); },
        };
        let forced = false;
        // 清掉种子扰动格，只保留入口/Boss/门槛和一条完全空的底边：
        // 这样逐格走 8 步不会撞上战斗或事件，测的是纯粹的粮草宽限。
        const clean = gridConfig();
        const keep = new Set(['entry', 'boss', 'gate']);
        const cellMap = new Map(clean.maps[0].grid!.cells
            .filter((c) => keep.has(c.type) || c.y >= 9)
            .map((c) => [cellKey(c.x, c.y), c]));
        for (let y = 0; y <= 11; y += 1) {
            for (let x = 0; x <= 8; x += 1) {
                if (!cellMap.has(`${x},${y}`)) cellMap.set(`${x},${y}`, { x, y, type: 'empty', reward: {}, blueprintIds: [], exp: 0 });
            }
        }
        clean.maps[0].grid!.cells = Array.from(cellMap.values());
        const store = { value: null as GameState | null };
        const bootstrap = createSession({ config: clean, engine: fakeEngine, persistence: memoryPersistence(store), now: () => 0 });
        ok(bootstrap.startExpedition('map-01'));
        // session.current 是存档的冻结副本：改 store 不生效，必须带着改过的存档重开会话。
        const empty = JSON.parse(JSON.stringify(store.value)) as GameState;
        empty.expedition!.rations = 0;
        empty.expedition!.stepsAfterEmpty = 0;
        const store2 = { value: empty };
        const safeSession = createSession({ config: clean, engine: fakeEngine, persistence: memoryPersistence(store2), now: () => 0 });
        // 视野半径 2：每走一格只看得到后面两格，逐格往前推。
        for (let x = 1; x <= 8; x += 1) {
            const adv = ok(safeSession.moveTo(x, 11));
            if (adv.forcedReturn) { forced = true; break; }
        }
        expect(forced).toBe(true);
        expect(safeSession.gridView()).toBeNull();
    });

    it('同种子同操作序列得到相同状态快照', () => {
        const run = () => {
            const { session } = gridSession();
            ok(session.startExpedition('map-01'));
            for (const [x, y] of [[1, 11], [2, 11], [2, 10], [3, 10]] as Array<[number, number]>) {
                const r = session.moveTo(x, y);
                if (!r.ok) break;
            }
            return session.state;
        };
        expect(run()).toEqual(run());
    });
});
