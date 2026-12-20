/**
 * P5 试炼塔纯函数层：固定布局、迷雾邻居、解锁与记录语义。
 * 无 cc、无时间、无 Math.random；会话层负责原子落档。
 */
import type {
    DomainConfig,
    DomainGrid,
    DomainGridCell,
    DomainTowerConfig,
    DomainTowerFloor,
} from './config';
import type {
    GameState,
    GridCellView,
    TowerFloorRun,
    TowerFloorView,
    TowerView,
} from './types';
import { buildGrid, cellKey, parseCellKey } from './grid';
import { hash32 } from './utils';

const REALM_NAMES = [
    '黄巾幻境', '虎牢断魂', '洛阳火海', '江东水镜', '荆州迷阵',
    '西凉铁骑', '蜀道天险', '南中毒雾', '赤壁烈焰', '淮南兵燹',
    '祁山星象', '五丈原', '洛阳帝阙', '九州裂隙', '封神天台',
];

export function towerConfig(config: DomainConfig): DomainTowerConfig {
    return config.towerConfig;
}

export function towerFloorOf(config: DomainConfig, floor: number): DomainTowerFloor | null {
    return config.towerFloors.find((row) => row.floor === floor) ?? null;
}

export function floorKind(config: DomainConfig, floor: number): 'normal' | 'elite' | 'boss' {
    const row = towerFloorOf(config, floor);
    if (row) return row.kind;
    const cfg = towerConfig(config);
    if (floor % cfg.bossEvery === 0) return 'boss';
    if (floor % cfg.eliteEvery === 0) return 'elite';
    return 'normal';
}

function realmIndex(config: DomainConfig, floor: number): number {
    return Math.min(config.towerConfig.realms - 1, Math.floor((Math.max(1, floor) - 1) / config.towerConfig.floorsPerRealm));
}

export function realmName(config: DomainConfig, floor: number): string {
    return REALM_NAMES[realmIndex(config, floor)] ?? '试炼塔';
}

/** QX4-b：分段目标——按下一张待攻略的主线图与塔进度给指引（纯读，不写档）。 */
export function realmSegmentHint(config: DomainConfig, state: GameState): string {
    const cleared = state.tower.maxCleared;
    const maps = config.maps.slice().sort((a, b) => a.order - b.order);
    const nextMap = maps.find(m => !state.maps[m.id]?.firstCleared);
    if (cleared >= config.towerConfig.maxFloor) return '已登顶：可回看各层或出征回顾，不再指向下一层。';
    if (!nextMap) return '五丈原后：可选挑战或回顾——红装守关与自选目标，不再推进主线。';
    if (nextMap.order <= 3) return '前三图：优先看装备与补给——首通蓝入包、草药保障伤兵。';
    if (nextMap.order <= 6) return '中段：看分城调度与兵种搭配——政令按缺口调配，克制与阵法同看。';
    if (nextMap.id === 'map-07' || nextMap.order === 7) return '南中：看替补与恢复——重伤循环靠等待足员，健康替补提前养。';
    return '五丈原：备足药粮与克制布阵，收束主线后再战高塔守关。';
}

export function isTowerUnlocked(state: GameState, config: DomainConfig): boolean {
    const firstMap = config.maps.slice().sort((a, b) => a.order - b.order)[0];
    if (!firstMap) return false;
    return !!state.maps[firstMap.id]?.firstCleared || state.tower.maxUnlocked > 0;
}

/** 进入塔页时忽略失效的外部定位；战斗中只能查看实际待结算层。 */
export function towerPageFloor(tower: Readonly<GameState['tower']>, selected?: number): number {
    if (tower.pendingSettlementKey && tower.floorRun) return tower.floorRun.floor;
    return selected !== undefined && Number.isInteger(selected) && selected >= 1 && selected <= tower.maxUnlocked
        ? selected : tower.resumeFloor;
}

export function towerView(state: GameState, config: DomainConfig, focusFloor?: number): TowerView {
    const cfg = towerConfig(config);
    const unlocked = isTowerUnlocked(state, config);
    // T1：分组窗口跟随当前浏览层（缺省续战层）。650 胜后续战推进到 651 时，
    // 浏览 650 仍能读到本层的目标与历史；这里只影响展示窗口，续战进度本身不动。
    const focus = focusFloor === undefined ? state.tower.resumeFloor
        : Math.min(cfg.maxFloor, Math.max(1, focusFloor));
    const groupStart = Math.floor((focus - 1) / 10) * 10 + 1;
    const groupEnd = Math.min(cfg.maxFloor, groupStart + 9);
    // 重玩低层不重置目标。红装按实际首通奖励定位，每 50 层只有首领战是固定的。
    const cleared = state.tower.maxCleared;
    const nextBoss = Math.min(cfg.maxFloor, (Math.floor(cleared / cfg.bossEvery) + 1) * cfg.bossEvery);
    let nextMilestone = nextBoss;
    let nextMilestoneText = cleared >= cfg.maxFloor ? '已达最终层' : `下一守关战 · 第 ${nextBoss} 层`;
    let rewardFloor = Infinity;
    for (const row of config.towerFloors) {
        if (row.floor <= cleared || row.floor >= rewardFloor || !row.firstClearBlueprintIds?.length) continue;
        const red = config.equipment.find(e => e.quality === 5 && row.firstClearBlueprintIds.includes(e.id));
        if (!red) continue;
        rewardFloor = nextMilestone = row.floor;
        nextMilestoneText = `第 ${row.floor} 层红装 · ${red.name}`;
    }
    const floors = [];
    for (let floor = groupStart; floor <= groupEnd; floor += 1) {
        const record = state.tower.floors[floor];
        // E3：守关层（每 50 层）附上次挑战方案与自选目标状态，供塔页详情展示。
        const trial = floorKind(config, floor) === 'boss' ? trialFor(config, { floor, guardRevision: 2 }) : undefined;
        // T2：只展示按「入场方案」写入的历史（lastSquadEntry）。旧档没标记的记录归属不可验证，宁隐不猜。
        const lastSquad = record?.lastSquadEntry && record.lastSquadId
            ? state.squads.find(s => s.id === record.lastSquadId) : undefined;
        const squadHeroes = (lastSquad?.slots ?? [])
            .filter((uid): uid is string => !!uid)
            .map(uid => config.heroes.find(h => h.id === state.heroes[uid]?.heroId)?.name ?? '')
            .filter(Boolean);
        floors.push({
            floor,
            kind: floorKind(config, floor),
            available: unlocked && floor <= state.tower.maxUnlocked,
            configured: !!towerFloorOf(config, floor),
            cleared: !!record?.firstCleared,
            chestTaken: !!record?.chestTaken,
            sweepable: !!record?.firstCleared,
            ...(record?.bestRounds !== undefined ? { bestRounds: record.bestRounds } : {}),
            ...(trial && lastSquad ? { lastSquad: { name: lastSquad.name, heroes: squadHeroes } } : {}),
            ...(trial?.goals ? {
                goals: trial.goals.map(g => ({
                    id: g.id, name: g.name,
                    selected: record?.goalId === g.id,
                    met: record?.goalId === g.id && !!record?.goalMet,
                })),
            } : {}),
        });
    }
    return {
        unlocked,
        unlockText: unlocked ? '' : '击败涿郡近郊·张角后开放',
        maxFloor: cfg.maxFloor,
        realm: realmIndex(config, state.tower.resumeFloor) + 1,
        realmName: realmName(config, state.tower.resumeFloor),
        groupStart,
        groupEnd,
        maxUnlocked: state.tower.maxUnlocked,
        maxCleared: state.tower.maxCleared,
        resumeFloor: state.tower.resumeFloor,
        lastFailedFloor: state.tower.lastFailedFloor,
        nextMilestone,
        nextMilestoneText,
        playGuideText: '每层对战六人守军，胜利进入下一层。每十层遇精英，每五十层遇首领。首胜发放首通奖励和未领宝箱，重打不重复发放。红色套装按固定层首通掉落：焚天 150/200/250/300、神机 650/700/750/800、镇国 1150/1200/1250/1300。',
        segmentHint: realmSegmentHint(config, state),
        // QX4-a：里程碑层的首通蓝图名（650/1150/1500 的红装层），供塔页区分图纸状态。
        ...(nextMilestone <= cfg.maxFloor && nextMilestone % cfg.bossEvery === 0 ? (() => {
            const milestoneRow = config.towerFloors.find(r => r.floor === nextMilestone);
            return milestoneRow?.firstClearBlueprintIds?.length ? {
                milestoneBlueprints: milestoneRow.firstClearBlueprintIds
                    .map(id => config.equipment.find(e => e.id === id)?.name ?? id),
            } : {};
        })() : {}),
        // QX4-a：当前浏览层自身的首通蓝图（按当前层 ID 精确匹配，不与下一里程碑混用）。
        ...(() => {
            const focusRow = towerFloorOf(config, focus);
            return focusRow?.firstClearBlueprintIds?.length ? {
                currentFloorBlueprints: focusRow.firstClearBlueprintIds.map(id => ({
                    id,
                    name: config.equipment.find(e => e.id === id)?.name ?? id,
                })),
            } : {};
        })(),
        floors,
    };
}

export function createTowerRun(
    config: DomainConfig,
    floor: number,
    now: number,
    configFormation: ReadonlyArray<string | null>,
    arrayStyle: import('../contract/battle').ArrayStyle = 'plain',
): TowerFloorRun | null {
    const row = towerFloorOf(config, floor);
    if (!row) return null;
    const entry = row.grid.cells.find((cell) => cell.type === 'entry');
    if (!entry) return null;
    const start = cellKey(entry.x, entry.y);
    return {
        floor,
        seed: row.seed,
        guardRevision: 2,
        pos: { x: entry.x, y: entry.y },
        revealed: [start],
        clearedCells: [],
        battlesWon: [],
        hpPermilleByHero: {},
        energyByHero: {},
        cooldownsByHero: {},
        formation: configFormation.slice(), arrayStyle,
        startedAt: now,
        attempt: 1,
    };
}

/** 预演与正式入塔共用同一套守军和战斗位置，预演只持有本地副本。 */
export function guardRun(config: DomainConfig, floor: number, now: number, slots: Array<string | null>,
    style: import('../contract/battle').ArrayStyle, settlements: GameState['settlements']) {
    const cell = towerGuard(config, floor);
    const run = createTowerRun(config, floor, now, slots, style);
    if (!run || !cell || !validTowerFight(config, cell) || cell.enemyIds?.length !== 6) return null;
    run.duel = true;
    const prefix = 'tower:' + floor + ':' + cell.x + ',' + cell.y + ':' + run.startedAt + ':';
    while (settlements[prefix + run.attempt + ':1']) run.attempt++;
    const key = prefix + run.attempt + ':1';
    run.pendingCell = key;
    return {run, key};
}

export function towerGrid(config: DomainConfig, run: TowerFloorRun): DomainGrid | null {
    const row = towerFloorOf(config, run.floor);
    if (!row) return null;
    return row.grid;
}

type TowerEncounter = Pick<TowerFloorRun, 'floor' | 'seed' | 'guardRevision' | 'duel'>;

export function trialFor(config: DomainConfig, run: Pick<TowerEncounter, 'floor' | 'guardRevision'>) {
    if (!run.guardRevision || (run.guardRevision === 1 && run.floor < 150)) return undefined;
    return config.towerConfig.guardTrials?.find(t => t.floor === run.floor);
}

export function guardScale(config: DomainConfig, run: TowerEncounter, kind: DomainGridCell['type']) {
    if (kind === 'boss') return trialFor(config, run);
    if (kind !== 'elite' || !run.guardRevision || (run.guardRevision === 1 && run.floor < 210)) return undefined;
    const steps = config.towerConfig.eliteSteps ?? [];
    for (let i = steps.length - 1; i >= 0; i--) {
        if (steps[i].floor <= run.floor) return steps[i];
    }
    return undefined;
}

/** 保留塔种子和地形。扰动格只借本层守军所属地图的普通敌组。 */
export function towerCells(config: DomainConfig, run: TowerEncounter) {
    const grid = towerFloorOf(config, run.floor)?.grid;
    if (!grid) return new Map<string, DomainGridCell>();
    const guard = grid.cells.find(c=>c.type==='battle')?.enemyIds?.[0];
    const source = guard && config.maps.find(m=>m.bossEnemyId===guard || m.nodes.some(n=>n.enemyIds?.includes(guard)));
    const nodes = source ? source.nodes.filter(n=>n.kind==='battle' && n.enemyIds.length) : [];
    const cells = buildGrid({
        id: `tower-${run.floor}`, name: '', recommendedPower: 0, order: 0, recommendedLevel: 0,
        foodCost: 0, unlock: {}, bossEnemyId: '', nodes, grid,
    },run.seed);
    const trial = trialFor(config, run);
    if (trial) {
        const boss = grid.cells.find(c => c.type === 'boss');
        if (boss) cells.set(cellKey(boss.x, boss.y), { ...boss, enemyIds: trial.enemyIds.slice() });
        if (run.guardRevision === 2 && trial.sentries) {
            for (const key of ['1,6', '5,6']) {
                const post = cells.get(key);
                if (post?.type === 'battle') cells.set(key, { ...post,
                    enemyIds: key === '1,6' ? trial.sentries.slice(0, 1) : trial.sentries.slice(1) });
            }
        }
    }
    if (run.duel) {
        const guard = towerGuard(config, run.floor);
        if (!guard) return new Map<string, DomainGridCell>();
        return new Map([[cellKey(guard.x, guard.y), guard]]);
    }
    return cells;
}

/** 守关主将沿用本层配置。其余位置从同战区步卒、远程兵中轮换，避免重复召唤首领。 */
export function towerGuard(config: DomainConfig, floor: number): DomainGridCell | undefined {
    const row = towerFloorOf(config, floor);
    if (!row) return undefined;
    const kind = row.kind === 'normal' ? 'battle' : row.kind;
    const posts = row.grid.cells.filter(c => c.type === kind && c.enemyIds?.length);
    const post = posts[(floor - 1) % posts.length];
    if (!post) return undefined;
    const trial = trialFor(config, {floor, guardRevision:2});
    const leaders = Array.from(new Set(trial?.enemyIds ?? post.enemyIds)).slice(0, 6);
    if (!leaders.length) return undefined;
    const prefix = leaders[0].slice(0, 3);
    const ranks = config.enemies.filter(e => e.id.startsWith(prefix) && /0[123]$/.test(e.id));
    if (!ranks.length) return undefined;
    const enemyIds = leaders.slice();
    while (enemyIds.length < 6) {
        const i = enemyIds.length;
        const role = i < 3 ? ((floor + i) % 4 === 0 ? 2 : 0) : ((floor + i) % 3 ? 1 : 0);
        enemyIds.push(ranks[role % ranks.length].id);
    }
    return { ...post, enemyIds };
}

export function towerCellAt(config: DomainConfig, run: TowerFloorRun, key: string): DomainGridCell | undefined {
    return towerCells(config,run).get(key);
}

export function validTowerFight(config: DomainConfig, cell?: DomainGridCell): boolean {
    return !!cell && ['battle','elite','boss'].includes(cell.type) && !!cell.enemyIds?.length
        && cell.enemyIds.every(id=>config.enemies.some(enemy=>enemy.id===id));
}

function neighbors(pos: { x: number; y: number }): string[] {
    return [
        cellKey(pos.x, pos.y - 1),
        cellKey(pos.x + 1, pos.y),
        cellKey(pos.x, pos.y + 1),
        cellKey(pos.x - 1, pos.y),
    ];
}

export function towerOpenable(config: DomainConfig, run: TowerFloorRun): string[] {
    const grid = towerGrid(config, run);
    if (!grid) return [];
    const revealed = new Set(run.revealed);
    const openable = new Set<string>();
    for (const key of run.revealed) {
        const pos = parseCellKey(key);
        if (!pos) continue;
        for (const next of neighbors(pos)) {
            if (revealed.has(next)) continue;
            const nextPos = parseCellKey(next);
            if (!nextPos) continue;
            const cell = grid.cells.find((item) => item.x === nextPos.x && item.y === nextPos.y);
            if (cell?.lockedBy && run.battlesWon.indexOf(cellKey(cell.lockedBy.x, cell.lockedBy.y)) < 0) continue;
            const x = Number(next.split(',')[0]);
            const y = Number(next.split(',')[1]);
            if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) continue;
            openable.add(next);
        }
    }
    return Array.from(openable).sort();
}

function guardTargets(config: DomainConfig, run: TowerFloorRun) {
    const kind = floorKind(config,run.floor);
    if (kind==='normal') return undefined;
    const cells = towerGrid(config,run)?.cells ?? [];
    // 部分首领层还在中线安排了巡逻兵。只有离入口最近的一排是哨兵。
    const entry = cells.find(c=>c.type==='entry');
    return cells.filter(c=>c.type===kind || (kind==='boss' && c.type==='battle' && entry && c.y===entry.y-2)).map(c=>{
        const key = cellKey(c.x,c.y);
        return {key, won: run.battlesWon.includes(key)};
    });
}

export function towerGateOpen(config: DomainConfig, run: TowerFloorRun): boolean {
    const kind = floorKind(config, run.floor);
    const guards = guardTargets(config,run);
    if (!guards) return kind==='normal';
    return guards.length === (kind==='boss'?3:1) && guards.every(g=>g.won);
}

export function towerFloorView(state: GameState, config: DomainConfig): TowerFloorView | null {
    const run = state.tower.floorRun;
    if (!run) return null;
    const row = towerFloorOf(config, run.floor);
    if (!row) return null;
    const cells: GridCellView[] = [];
    const revealed = new Set(run.revealed);
    const openable = new Set(towerOpenable(config, run));
    const gateOpen = towerGateOpen(config,run);
    if (!gateOpen) {
        for (const cell of row.grid.cells) if (cell.type==='gate') openable.delete(cellKey(cell.x,cell.y));
    }
    const blocked = new Set<string>();
    for (const cell of row.grid.cells) {
        if (!cell.lockedBy) continue;
        const sourceKey = cellKey(cell.lockedBy.x, cell.lockedBy.y);
        if (run.battlesWon.indexOf(sourceKey) < 0) blocked.add(cellKey(cell.x, cell.y));
    }
    const cleared = new Set(run.clearedCells);
    const runtime = towerCells(config,run);
    for (let y = 0; y < row.grid.height; y += 1) {
        for (let x = 0; x < row.grid.width; x += 1) {
            const key = cellKey(x, y);
            const cell = runtime.get(key);
            const isCurrent = run.pos.x === x && run.pos.y === y;
            const stateName: GridCellView['state'] = isCurrent ? 'current'
                : revealed.has(key) ? 'visible'
                    : blocked.has(key) ? 'blocked'
                        : openable.has(key) ? 'openable' : 'unknown';
            cells.push({
                x, y,
                type: revealed.has(key) ? cell?.type ?? 'empty' : 'unknown',
                state: stateName,
                ...(cell?.nodeId && revealed.has(key) ? { nodeId: cell.nodeId } : {}),
                taken: cleared.has(key),
                cleared: cleared.has(key),
            });
        }
    }
    return {
        floor: run.floor,
        name: row.name,
        kind: row.kind,
        pos: { ...run.pos },
        cells,
        openable: Array.from(openable),
        gateOpen, guardTargets: guardTargets(config,run),
        guardHint: trialFor(config, run)?.hint,
        chestTaken: !!state.tower.floors[run.floor]?.chestTaken,
        firstClear: !!state.tower.floors[run.floor]?.firstCleared,
        hpPermilleByHero: { ...run.hpPermilleByHero },
    };
}

export function towerSeed(config: DomainConfig, floor: number, attempt: number): number {
    const cfg = towerConfig(config);
    return hash32(`tower:${cfg.layoutRevision}:${floor}:${attempt}`);
}
