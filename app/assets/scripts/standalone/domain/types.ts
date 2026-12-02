import type { BattleInit, BattleSummary, BattleEngine, TimedCommand } from '../contract/battle';
import type { StatePersistence } from '../contract/persistence';
import type { CarriedBag, DomainConfig, EquipmentSlot, ResourceBag, ResourceId } from './config';

export type Result<T> = { ok: true; value: T } | {
    ok: false;
    code: string;
    message: string;
    missing?: Record<string, number>;
};

/**
 * 战前战术规则（sg4c-3 落档）。最终类型由战斗轨 sg4a-0 在 contract/battle.ts 定稿；
 * 内容线只存玩家配置、原样透传给 BattleInit。这里先声明形状一致的本地类型，
 * 战斗轨合入后按契约对齐字段名即可，不改会话 API。
 */
export interface SkillTactic {
    /** always = 始终释放；off = 关闭。缺省按技能 auto。 */
    mode?: 'always' | 'off';
    /** 治疗技能：触发阈值（队友生命千分比）与「只治疗不攻击」。 */
    healThresholdPermille?: number;
    healOnly?: boolean;
    /** 攻击目标偏好。取值与战斗契约的 BattleAttackPreference 完全一致，透传不做映射。 */
    target?: 'lowestHp' | 'currentTarget' | 'backEnemy';
}

export type TacticsRules = Record<string, SkillTactic>;

export interface HeroState {
    uid: string;
    heroId: string;
    level: number;
    exp: number;
    promotion: number;
    equipment: Partial<Record<EquipmentSlot, string>>;
    /** 战后重伤层数：0 健康，1~3 层。sg4c-3 引入，旧档迁移补 0。 */
    injured?: number;
    /** 战术配置：技能 id → 规则；战斗轨契约合入后原样透传。 */
    tactics?: TacticsRules;
}

/** 战斗摘要的 sg4a-0 扩展字段（防御式读取，缺字段时不影响结算）。 */
export interface InjurySummaryFields {
    /** 结束时仍重伤的单位 uid → 被击倒次数。 */
    downedCounts?: Record<string, number>;
    /** 战斗结束时仍处于重伤态的单位 uid 列表。 */
    downedAtEnd?: string[];
}

export interface ItemState {
    uid: string;
    blueprintId: string;
    enhanceLevel: number;
}

export interface MapState {
    unlocked: boolean;
    firstCleared: boolean;
    bestScore: number;
    bestRounds: number;
}

export interface GridPos { x: number; y: number; }

/**
 * 网格远征状态（sg4c-1 契约 §4）。
 *
 * `mode` 区分新旧：旧存档的线性远征是 'linear'，保留 nextNodeIndex 等字段让旧 API 继续工作；
 * sg4c 的新远征是 'grid'，走 pos/visible/carried 等字段。两套字段共存于同一接口，
 * 是为了让不可改的集成测试（advanceNode/retreat）与新网格命令共用一份状态结构。
 */
export interface ExpeditionState {
    id: string;
    mapId: string;
    seed: number;
    attempt: number;
    pendingNodeId: string | null;
    pendingEventId: string | null;
    pendingSettlementKey: string | null;
    /** 旧线性节点索引；线性远征用，网格远征为 0。 */
    nextNodeIndex: number;
    /** 探索模式：缺省视为 'linear'，兼容 sg4c 之前的存档。 */
    mode?: 'linear' | 'grid';
    /** 入口坐标，回城无损判定用。 */
    entry?: GridPos;
    pos?: GridPos;
    visited?: string[];
    visible?: string[];
    /** 本次远征续航，归零后进入宽限。 */
    rations?: number;
    stepsAfterEmpty?: number;
    /** moveTo 进入战斗/事件时记录所在格键；advanceNode 线性推进时为 undefined。 */
    pendingGridCell?: string;
    /** 未入仓奖励（含食材 ingredient）。 */
    carried?: CarriedBag;
    /** 本次已入仓累计，仅统计不重复发奖。 */
    secured?: CarriedBag;
    /** 已结算过采集奖励的格键：同一格再踩一次不再发奖。 */
    takenCells?: string[];
    /** 已打赢的战斗格键：清掉的怪不再复活，同一格再踩一次不再开打。 */
    clearedCells?: string[];
    camps?: number;
    load?: number;
}

export interface SettlementState {
    outcome: 'win' | 'lose' | 'timeout';
    checksum: number;
}

export interface GameState {
    saveVersion: 3;
    saveId: string;
    createdAt: number;
    updatedAt: number;
    resources: Record<ResourceId, number>;
    /** 生产结算的零头，单位为百万分之一资源；避免频繁收菜把产量取整丢光。 */
    productionRemainder: Record<ResourceId, number>;
    lastProductionAt: number;
    buildings: Record<string, number>;
    heroes: Record<string, HeroState>;
    formation: Array<string | null>;
    items: Record<string, ItemState>;
    knownBlueprintIds: string[];
    maps: Record<string, MapState>;
    expedition: ExpeditionState | null;
    settlements: Record<string, SettlementState>;
    nextItemSeq: number;
    nextExpeditionSeq: number;
    /** 本地验收记录（sg4c-7），封顶 maxGridLog 条；只存本地，不接外部服务。 */
    gridLog?: GridLogEntry[];
    settings: { bgm: boolean; sfx: boolean };
}

/** 本地验收记录条目：每次移动、资源变化、回城原因、配置变更、战斗结果都记一条。 */
export interface GridLogEntry {
    seq: number;
    kind: 'move' | 'resource' | 'return' | 'config' | 'battle';
    text: string;
    detail?: { from?: string; to?: string; key?: string; delta?: number; reason?: string };
}

export interface CostView {
    cost: ResourceBag;
    missing: Record<string, number>;
}

export interface ProductionResult {
    elapsedSeconds: number;
    gained: ResourceBag;
}

export interface NodeAdvance {
    nodeId: string;
    kind: 'battle' | 'elite' | 'event' | 'chest' | 'boss' | 'move' | 'herb' | 'forage' | 'mine' | 'quest' | 'empty' | 'gate' | 'hidden';
    settlementKey?: string;
    eventId?: string;
    completed: boolean;
    /** 网格移动后的落脚点；线性推进时为 undefined。 */
    pos?: GridPos;
    /** 本次移动途经的格子键（逐格结算）；线性推进时为 undefined。 */
    path?: string[];
    /** 强制回城原因；无回城时为 undefined。 */
    forcedReturn?: 'ration' | 'injured';
    /** 路径没走完：中途遇到战斗格或事件格停下，剩下的路留给玩家再点。 */
    stopped?: boolean;
}

/** 网格远征状态快照，供客户端渲染探索页。 */
export interface GridView {
    pos: GridPos;
    rations: number;
    stepsAfterEmpty: number;
    carried: CarriedBag;
    secured: CarriedBag;
    load: number;
    capacity: number;
    camps: number;
    maxCamps: number;
    visited: string[];
    visible: string[];
    /** 当前可见格的内容（按种子展开），客户端据此渲染图标。 */
    cells: Array<{ x: number; y: number; type: string; nodeId?: string }>;
}

export interface SettlementResult {
    duplicate: boolean;
    score?: number;
}

/** 这份会话的状态从哪来。页面据此提示玩家。 */
export interface SessionLoadInfo {
    /** new = 新开的档；main = 主档；backup = 主档不可用、已从备份恢复（必须提示玩家） */
    source: 'new' | 'main' | 'backup';
    /** 发生过迁移时的旧版本号（提示存档已升级） */
    migratedFrom?: number;
}

export interface GameSession {
    readonly state: Readonly<GameState>;
    /** 创建会话时的存档来源，创建后不变。 */
    readonly loadInfo: Readonly<SessionLoadInfo>;
    subscribe(listener: (state: Readonly<GameState>) => void): () => void;
    flush(): boolean;
    upgradeBuilding(buildingId: string): Result<number>;
    collectProduction(): Result<ProductionResult>;
    recruitHero(heroId: string): Result<HeroState>;
    setFormation(slots: Array<string | null>): Result<Array<string | null>>;
    autoFormation(): Result<Array<string | null>>;
    equipItem(heroUid: string, itemUid: string): Result<HeroState>;
    unequipItem(heroUid: string, slot: EquipmentSlot): Result<HeroState>;
    startExpedition(mapId: string): Result<ExpeditionState>;
    advanceNode(): Result<NodeAdvance>;
    chooseEventOption(optionId: string): Result<NodeAdvance>;
    retreat(): Result<boolean>;
    /** sg4c 网格命令，仅对 mode='grid' 的远征有效。 */
    moveTo(x: number, y: number): Result<NodeAdvance>;
    camp(): Result<{ rations: number; camps: number; consumed: number }>;
    useScroll(): Result<boolean>;
    dropItem(key: string, amount: number): Result<CarriedBag>;
    gridView(): GridView | null;
    /** 重伤恢复：消耗 injured 份草药；原子失败时不扣药。 */
    recoverHero(heroUid: string): Result<HeroState>;
    /** 战前战术配置落档；校验形状，失败不改状态。 */
    setTactics(heroUid: string, rules: TacticsRules): Result<HeroState>;
    /** 应急救助：无可出战英雄且草药不足时，只补足 1 名英雄本次恢复所需。 */
    emergencyRelief(): Result<{ heroUid: string; herbGranted: number }>;
    /** 导出本地验收记录（只读，不接外部服务）。 */
    serializeGridLog(): string;
    nodeBattle(): BattleInit | null;
    settleBattle(settlementKey: string, summary: BattleSummary, timeline: readonly TimedCommand[]): Result<SettlementResult>;
    forge(blueprintId: string): Result<ItemState>;
    enhanceEquipment(itemUid: string): Result<ItemState>;
    decomposeEquipment(itemUid: string): Result<ResourceBag>;
    promoteHero(heroUid: string): Result<HeroState>;
    setSetting(key: 'bgm' | 'sfx', value: boolean): Result<boolean>;
    costOf(kind: 'building' | 'recruit' | 'forge' | 'enhance' | 'promote', id: string): Result<CostView>;
}

export interface SessionDeps {
    config: DomainConfig;
    engine: BattleEngine;
    persistence: StatePersistence<GameState>;
    now(): number;
}
