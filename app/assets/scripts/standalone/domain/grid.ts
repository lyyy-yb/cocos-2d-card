/**
 * 网格探索的纯函数层（sg4c-2）。
 *
 * 为什么单独成文件：布局、视野、寻路、门槛、负重都是无状态、可复现的计算，
 * 会话层只负责「算完草稿再原子提交」。把纯函数拆出来，性质测试就能直接喂种子，
 * 不必每次都搭一个完整会话。
 *
 * 硬约束（sgcity-seams §1）：不 import cc、不读时间、不用 Math.random、不出现浮点。
 * 随机一律走 hash32 派生的整数；比率用千分比。
 */
import type {
    CarriedBag,
    DomainGrid,
    DomainGridCell,
    DomainHero,
    DomainMap,
} from './config';
import { GRID_DEFAULTS } from './config';
import { hash32 } from './utils';

export interface GridPos { x: number; y: number; }
export interface GateValues { str: number; int: number; dex: number; }

export function cellKey(x: number, y: number): string {
    return `${x},${y}`;
}

export function parseCellKey(key: string): GridPos | null {
    const parts = key.split(',');
    if (parts.length !== 2) return null;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
    return { x, y };
}

/** 手工格之外、种子决定内容的类型，按权重区间落点。权重和不足 1000 的余量算作 empty。 */
const SHUFFLE_TYPES = ['battle', 'event', 'chest', 'mine', 'herb', 'forage', 'empty'] as const;

/**
 * 单个扰动格的稳定随机值。用 mapId + 坐标 + 种子一起散列：
 * 同一个 seed 在不同图上不串味，坐标固定则重进游戏结果一致。
 */
function shuffleType(grid: DomainGrid, mapId: string, seed: number, x: number, y: number): DomainGridCell['type'] {
    const r = hash32(`${seed}:${mapId}:${x}:${y}`) % 1000;
    let cursor = 0;
    for (const type of SHUFFLE_TYPES) {
        cursor += grid.shufflePool[type] || 0;
        if (r < cursor) return type;
    }
    return 'empty';
}

/**
 * 由手工格 + 种子扰动生成运行时网格。返回 Map<"x,y", cell>，坐标越界的格子被丢弃。
 * 手工格永不被扰动覆盖（入口、Boss、任务点、门槛格 Positions 固定）。
 *
 * 扰动格也要有内容，否则 108 格里 90 格是空壳：战斗格不触发战斗、采集格给不出东西。
 * 战斗/精英格复用本图的战斗节点（结算与战斗装配都按节点 id 取敌人与奖励），
 * 采集格从 grid.loot 模板里按种子挑一份奖励，事件格从 eventPool 里挑一个事件。
 */
export function buildGrid(map: DomainMap, seed: number): Map<string, DomainGridCell> {
    const grid = map.grid;
    if (!grid) return new Map();
    const out = new Map<string, DomainGridCell>();
    // 墙不进运行时网格：缺席即不可通行（探索与可达性检查都按墙处理）。
    const wallKeys = new Set((grid.walls ?? []).map((w) => cellKey(w.x, w.y)));
    for (const cell of grid.cells) {
        if (cell.x < 0 || cell.y < 0 || cell.x >= grid.width || cell.y >= grid.height) continue;
        out.set(cellKey(cell.x, cell.y), cell);
    }
    // 战斗节点池：扰动出的战斗/精英格从这里挑一个节点 id，敌人配置随节点走。
    const battleNodes = map.nodes.filter((n) => n.kind === 'battle');
    const eliteNodes = map.nodes.filter((n) => n.kind === 'elite');
    const eventIds = grid.eventPool.length > 0
        ? grid.eventPool
        : map.nodes.filter((n) => n.kind === 'event').map((n) => n.id);
    for (let y = 0; y < grid.height; y += 1) {
        for (let x = 0; x < grid.width; x += 1) {
            const key = cellKey(x, y);
            if (out.has(key)) continue;
            if (wallKeys.has(key)) continue;
            const type = shuffleType(grid, map.id, seed, x, y);
            const cell: DomainGridCell = { x, y, type, reward: {}, blueprintIds: [], exp: 0 };
            const r = hash32(`${seed}:${map.id}:${x}:${y}:content`);
            // 扰动出的战斗格：敌人借本图的战斗节点（配置来源唯一），
            // 奖励与经验另给一份小的——一张图上有十几处遭遇，用节点全额会把产出翻好几倍。
            if (type === 'battle' && battleNodes.length > 0) {
                const node = battleNodes[r % battleNodes.length];
                cell.nodeId = node.id;
                cell.enemyIds = node.enemyIds.slice();
            } else if (type === 'elite' && eliteNodes.length > 0) {
                const node = eliteNodes[r % eliteNodes.length];
                cell.nodeId = node.id;
                cell.enemyIds = node.enemyIds.slice();
            } else if (type === 'event' && eventIds.length > 0) {
                cell.eventId = eventIds[r % eventIds.length];
            }
            if (type === 'battle' || type === 'elite' || type === 'chest' || type === 'mine'
                || type === 'herb' || type === 'forage') {
                const loot = grid.loot && grid.loot[type];
                if (loot && loot.length > 0) {
                    const pick = loot[r % loot.length];
                    cell.reward = { ...pick.reward };
                    cell.exp = pick.exp;
                }
            }
            out.set(key, cell);
        }
    }
    return out;
}

/** 切比雪夫距离内的格子键：半径 2 是 5×5 方框，与视野规则一致。 */
export function visibleKeys(pos: GridPos, radius: number, grid: DomainGrid): string[] {
    const keys: string[] = [];
    for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
            const x = pos.x + dx;
            const y = pos.y + dy;
            if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) continue;
            keys.push(cellKey(x, y));
        }
    }
    return keys;
}

/**
 * 格子是否可进入：门槛格按队伍属性判定。
 *
 * 隐藏格（hidden）是可以走进去的——只是走之前看不见、也不显示图标，
 * 踩上去才现形（revealsAs）。所以它不拦路，但会挡住「这格有什么」的预期。
 */
export function passable(
    cell: DomainGridCell | undefined,
    party: GateValues,
    gateStatMap: Record<string, string>,
    flags: ReadonlySet<string> = new Set(),
): boolean {
    if (!cell) return false;
    if (cell.type === 'gate' && cell.gate) {
        if (cell.gate.requiresFlag && !flags.has(cell.gate.requiresFlag)) return false;
        const statKey = gateStatMap[cell.gate.stat];
        const value = statKey === 'atk' ? party.str : statKey === 'spd' ? party.dex : party.int;
        if (value < cell.gate.required) return false;
    }
    return true;
}

/**
 * 在已可见的格子里找从 from 到 to 的最短四邻路径（BFS）。
 * 返回不含起点、含终点的键序列；无路径返回 null。
 * 不允许穿越不可见格或未满足门槛的格——这正是 §6.2 的逐格结算前提。
 */
export function findPath(
    grid: Map<string, DomainGridCell>,
    visible: ReadonlySet<string>,
    from: GridPos,
    to: GridPos,
    party: GateValues,
    gateStatMap: Record<string, string>,
    flags: ReadonlySet<string> = new Set(),
): string[] | null {
    const start = cellKey(from.x, from.y);
    const goal = cellKey(to.x, to.y);
    if (start === goal) return [];
    if (!visible.has(goal)) return null;
    const queue: string[] = [start];
    const prev = new Map<string, string | null>([[start, null]]);
    const dirs: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    while (queue.length > 0) {
        const current = queue.shift()!;
        const pos = parseCellKey(current);
        if (!pos) continue;
        for (const [dx, dy] of dirs) {
            const nx = pos.x + dx;
            const ny = pos.y + dy;
            const key = cellKey(nx, ny);
            if (prev.has(key) || !visible.has(key)) continue;
            // 终点也要能进：Boss / 战斗格虽会触发结算，但格子本身可通行。
            if (!passable(grid.get(key), party, gateStatMap, flags)) continue;
            prev.set(key, current);
            if (key === goal) {
                const path: string[] = [];
                let cursor: string | null = key;
                while (cursor && cursor !== start) {
                    path.unshift(cursor);
                    cursor = prev.get(cursor) ?? null;
                }
                return path;
            }
            queue.push(key);
        }
    }
    return null;
}

/** carried 的负重：按 balance.gridItemWeights 求和，缺省类型权重取 1。 */
export function loadOf(carried: CarriedBag, weights: Record<string, number>): number {
    let total = 0;
    for (const key of Object.keys(carried) as Array<keyof CarriedBag>) {
        const amount = carried[key] || 0;
        const weight = weights[key] ?? 1;
        total += amount * weight;
    }
    return total;
}

/**
 * 队伍三属性合计（纯表口径，给不需要完整状态的场景用）：
 * 力量取 atk，技巧取 spd；int 在现有表无独立属性，暂以 atk 计入（见 gateStatMap 缺省）。
 * 会话层的门槛判定用 heroStats（含装备与进阶加成），两边口径不同，测试里不要混用。
 */
export function partyGateValues(heroes: DomainHero[]): GateValues {
    let str = 0;
    let int = 0;
    let dex = 0;
    for (const hero of heroes) {
        // 力量取 atk，技巧取 spd；int 在现有表无独立属性，暂以 atk 计入（见 gateStatMap 缺省）。
        str += hero.base.atk + hero.growth.atk;
        int += hero.base.atk + hero.growth.atk;
        dex += hero.base.spd + hero.growth.spd;
    }
    return { str, int, dex };
}

/** 正向断言用：格子布局是否满足入口、Boss、任务点齐全且坐标合法。 */
export function gridShapeErrors(grid: DomainGrid): string[] {
    const errors: string[] = [];
    if (grid.width !== 9 || grid.height !== 12) errors.push('网格必须是 9×12');
    const typed = grid.cells.reduce((acc, cell) => {
        acc[cell.type] = (acc[cell.type] || 0) + 1;
        return acc;
    }, {} as Record<string, number>);
    if (typed.entry !== 1) errors.push('入口必须且只能有一个');
    if (typed.boss !== 1) errors.push('Boss 必须且只能有一个');
    if ((typed.gate || 0) < 1) errors.push('至少一个属性门槛格');
    if (grid.runeOrder) {
        const flagged = new Set(grid.cells.filter((c) => c.flagOnTake).map((c) => c.flagOnTake!));
        for (const flag of grid.runeOrder) {
            if (!flagged.has(flag)) errors.push(`符文顺序引用不存在的标记：${flag}`);
        }
        if (new Set(grid.runeOrder).size !== grid.runeOrder.length) errors.push('符文顺序存在重复标记');
    }
    const seen = new Set<string>();
    for (const cell of grid.cells) {
        const key = cellKey(cell.x, cell.y);
        if (seen.has(key)) errors.push(`格子坐标重复：${key}`);
        seen.add(key);
        if (cell.x < 0 || cell.y < 0 || cell.x >= grid.width || cell.y >= grid.height) {
            errors.push(`格子越界：${key}`);
        }
    }
    return errors;
}

/**
 * 种子可达性：从入口 BFS 到 Boss，门槛按传入队伍属性判定。
 * 扰动格因为可通行（空地/战斗/事件），不会阻断路径；隐藏格不在手工 cells 里参与寻路。
 */
export function gridReachable(
    map: DomainMap,
    seed: number,
    party: GateValues,
    flags: ReadonlySet<string> = new Set(),
): boolean {
    const runtime = buildGrid(map, seed);
    const entry = map.grid!.cells.find((c) => c.type === 'entry');
    if (!entry) return false;
    const from = { x: entry.x, y: entry.y };
    const all = new Set<string>(runtime.keys());
    const gateStatMap = GRID_DEFAULTS.gateStatMap as unknown as Record<string, string>;
    const start = cellKey(from.x, from.y);
    const queue: string[] = [start];
    const visited = new Set<string>([start]);
    while (queue.length > 0) {
        const current = queue.shift()!;
        const pos = parseCellKey(current)!;
        const cell = runtime.get(current);
        if (cell?.type === 'boss') return true;
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
            const key = cellKey(pos.x + dx, pos.y + dy);
            if (visited.has(key) || !all.has(key)) continue;
            if (!passable(runtime.get(key), party, gateStatMap, flags)) continue;
            visited.add(key);
            queue.push(key);
        }
    }
    return false;
}
