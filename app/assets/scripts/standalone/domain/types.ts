import type { ArrayStyle, BattleInit, BattleSummary, BattleEngine, TimedCommand } from '../contract/battle';
import type { StatePersistence } from '../contract/persistence';
import type { CarriedBag, DomainConfig, EquipmentSlot, ResourceBag, ResourceId } from './config';
import type { GuideState } from './guide';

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

/** 五档固定资质：1 三流、2 二流、3 一流、4 绝世、5 封神。人物固有，招募不随机。 */
export type AptitudeTier = 1 | 2 | 3 | 4 | 5;

export const APTITUDE_NAMES: Record<AptitudeTier, string> = {
    1: '三流', 2: '二流', 3: '一流', 4: '绝世', 5: '封神',
};

export interface HeroState {
    /** 以来源地图为唯一标识，空手保留镶嵌但不加属性。 */
    weaponJadeMapId?: string;
    slotLevels?: Partial<Record<EquipmentSlot, number>>;
    uid: string;
    heroId: string;
    level: number;
    exp: number;
    promotion: number;
    equipment: Partial<Record<EquipmentSlot, string>>;
    /** 战后重伤层数：0 健康，1~3 层。sg4c-3 引入，旧档迁移补 0。 */
    injured?: number;
    recoverySince?: number;
    /** 战术配置：技能 id → 规则；战斗轨契约合入后原样透传。 */
    tactics?: TacticsRules;
    /** v4：人物固定资质，由武将表映射；读档时按配置补写。 */
    aptitudeTier?: AptitudeTier;
    /** v4：基础职业 id（与武将表 classId 一致）。 */
    professionId?: string;
    /** v4：30/60/90 级选择的分支 id；未转职时为 undefined。 */
    branchId?: string;
    /** v4：0 初始职业，1/2/3 分别对应 30/60/90 级转职阶段。 */
    professionRank?: 0 | 1 | 2 | 3;
}

/** 一套完整的编队方案。槽位数由 balance.maxFormation 决定，切换时原子保存。 */
export interface SquadPreset {
    arrayStyle?: ArrayStyle;
    id: string;
    name: string;
    /** 六（当前表为四）个站位；null 为空位。 */
    slots: Array<string | null>;
    /** 逐武将战术：heroUid → 技能规则。 */
    tactics: Record<string, TacticsRules>;
    /** 逐武将期望装备：heroUid → 槽位 → itemUid。 */
    expectedEquipment: Record<string, Partial<Record<EquipmentSlot, string>>>;
    /** 逐武将默认自动/手动：true 自动。 */
    autoMode: Record<string, boolean>;
}

/** 精髓余额流水；重复招募获得、转职与酒馆刷新消耗都记一条。 */
export interface EssenceEntry {
    seq: number;
    at: number;
    reason: 'duplicate' | 'profession' | 'tavernRefresh' | 'recruit' | 'migration' | 'search' | 'firstClear';
    sourceId?: string;
    delta: number;
    balance: number;
}

/** 酒馆候选：费用与重复转化所得在生成时固定并落档。 */
export interface TavernCandidate {
    candidateId: string;
    heroId: string;
    duplicate: boolean;
    silverCost: number;
    essenceCost: number;
    essenceGain: number;
}

/** 酒馆当日状态：三个候选、手动刷新次数、自动刷新日期与保底计数。 */
export interface TavernState {
    candidates: TavernCandidate[];
    groupNo: number;
    manualRefreshCount: number;
    lastAutoRefreshDate: string;
    pityCount: number;
    lowPity?: number;
    highPity?: number;
    rngState: number;
    /** 已招募候选在本批内保留状态，招募一人不清空其他候选。 */
    recruitedCandidateIds: string[];
}

export interface WorkshopState {
    forgeExp: number;
    proficiencyLevel: number;
    totalForged: number;
    rngState: number;
}

/** 庄园分配：工人按生产线完整分配；变更先结算旧分配再原子保存。 */
export interface ManorState {
    workers: Record<string, number>;
    changedAt: number;
}

/** 试炼塔单层记录；首通与宝箱分别幂等。 */
export interface TowerFloorRecord {
    firstCleared: boolean;
    chestTaken: boolean;
    bestRounds?: number;
    bestHpPermille?: number;
    lastSquadId?: string;
    /** 该 lastSquadId 是否按「入场方案」写入（P0-2 起）。旧档没有此标记的记录视为归属不可验证，展示层隐藏。 */
    lastSquadEntry?: boolean;
    lastAt?: number;
    mechanismTags?: string[];
    /** E3 自选目标：已选目标 id（配置于守层试炼 goals）；null 为未选。改选会重置达成标记。 */
    goalId?: string | null;
    /** 当前选中目标是否已在该层达成（胜利结算时判定，只记一次）。 */
    goalMet?: boolean;
}

/** 一层进行中的翻格小局（简化快照；具体布局由固定种子重建）。 */
export interface TowerFloorRun {
    arrayStyle?: ArrayStyle;
    /** 缺省为旧档正在探索的层，保持原始守军和数值。 */
    guardRevision?: 1 | 2;
    /** 直接守层战。缺省沿用旧档的翻格战。 */
    duel?: boolean;
    floor: number;
    seed: number;
    pos: GridPos;
    revealed: string[];
    clearedCells: string[];
    battlesWon: string[];
    hpPermilleByHero: Record<string, number>;
    energyByHero: Record<string, number>;
    cooldownsByHero: Record<string, Record<string, number>>;
    /** 本层出战快照：战斗开始后外部改编队不影响本层后续遭遇。 */
    formation: Array<string | null>;
    /** T2：入场时的方案 ID。胜局归属以入场为准；旧档在途局缺此字段时结算不写历史归属。 */
    entrySquadId?: string;
    /** P5：当前待结算的塔战格键（同时作为独立 settlementKey）。 */
    pendingCell?: string;
    startedAt: number;
    attempt: number;
}

export interface TowerState {
    maxUnlocked: number;
    maxCleared: number;
    floors: Record<number, TowerFloorRecord>;
    floorRun: TowerFloorRun | null;
    layoutVersion: number;
    lastFailedFloor: number | null;
    resumeFloor: number;
    sweepCursor: number | null;
    /** P5：塔战独立结算键；不复用主线远征的 pendingSettlementKey。 */
    pendingSettlementKey: string | null;
}

export interface QuestState {
    completed: string[];
    claimed: string[];
}

export interface CollectionState {
    discovered: string[];
    claimed: string[];
}

/** v4 玩家设置：保留 bgm/sfx，其余带默认值，读档时补齐。 */
export interface SettingsState {
    bgm: boolean;
    sfx: boolean;
    bgmVolume: number;
    sfxVolume: number;
    mapSpeed: number;
    defaultBattleSpeed: 1 | 2 | 4;
    damageNumbers: boolean;
    shake: boolean;
    reduceMotion: boolean;
    largeFont: boolean;
    colorAssist: boolean;
    pauseOnTarget: boolean;
    confirmNormalEnhance: boolean;
    resettableGuide: boolean;
}

/** 战斗摘要的 sg4a-0 扩展字段（防御式读取，缺字段时不影响结算）。 */
export interface InjurySummaryFields {
    /** 结束时仍重伤的单位 uid → 被击倒次数。 */
    downedCounts?: Record<string, number>;
    /** 战斗结束时仍处于重伤态的单位 uid 列表。 */
    downedAtEnd?: string[];
}

/** 装备词条：重铸时锁定一条，只改另一条。 */
export interface ItemAffix {
    stat: 'hp' | 'atk' | 'def' | 'spd';
    value: number;
}

export interface ItemState {
    /** 旧防具免费裁制后改穿戴类别，保留原蓝图套装和强化。 */
    tailoredArmor?: 'iron' | 'cloth';
    /** 旧仓库未定型的扇，第一次实际穿上后定型。 */
    unboundFan?: boolean;
    uid: string;
    blueprintId: string;
    enhanceLevel: number;
    /** v4：两条已生成词条，旧档迁移按固定种子补齐。 */
    affixes?: ItemAffix[];
    /** v4：唯一装备（奇物/彩色）永久保护，普通装备玩家可锁。 */
    locked?: boolean;
    /** v4：生成序号，用于固定种子与来源追踪。 */
    createdSeq?: number;
    /** v4：彩色专属武器/战马与唯一奇物的固定装备 id。 */
    equipmentId?: string;
}

export type Decree = 'balanced' | 'civil' | 'military';
export type EstateDraft = Record<string, Decree>;
export type BuildingFocus = 'workshop' | 'manor' | 'warehouse' | 'tavern';
export type EstatePriority = BuildingFocus | 'tracked' | 'balanced' | 'silver' | 'wood' | 'iron' | 'food';
export interface EstatePlan {
    priority: EstatePriority;
    name: string;
    /** 非资源门槛、满仓等不宜生成调配的原因。手动草案仍可试算。 */
    blocked?: string;
    /** 预计已备齐但库存尚不足，须先领取。 */
    needsCollection: boolean;
    shortage: ResourceBag;
    draft: EstateDraft;
    preview: EstatePreview;
}
export type SupplyWait = number | 'capacity' | 'source' | 'limit';
export interface EstatePreview {
    supply?: { name: string; current: SupplyWait; proposed: SupplyWait };
    /** QX2-a：并列瓶颈资源（最早备齐时间/超限/无产线落到同一批资源时全列，独立于 supply 保持旧结构兼容）。 */
    supplyBottlenecks?: {
        current: Array<{ key: ResourceId; wait: SupplyWait }>;
        proposed: Array<{ key: ResourceId; wait: SupplyWait }>;
    };
    changes: number;
    pending: ResourceBag;
    seconds: number;
    cities: Array<{ id: string; name: string; mapName: string; cleared: boolean; decree: Decree;
        civil: ResourceId; military: ResourceId; amount: number }>;
    lines: Array<{ key: ResourceId; stock: number; capacity: number; before: number; after: number;
        currentGain: number; proposedGain: number; overflow: number;
        /** QX2-c：「不领直接离开」同跨度的一次性结算实收（受离线上限整段约束，会少于现在收后离开）。 */
        noCollectGain: number }>;
}

export interface MapState {
    decree?: Decree;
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
    /** 本次远征已取得的令牌键；旧档缺省为空，不影响无令牌地图。 */
    flags?: string[];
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
    /** M4：主目标是否完成（击败 Boss / 完成关键任务点）。 */
    objectiveDone?: boolean;
    /** M4：侦察额外揭示的格键（不计入正常视野，只读信息）。 */
    scoutedCells?: string[];
    /** M4：扎营休整已用次数（与 camps 共用帐篷次数额度）。 */
    restCount?: number;
}

export interface SettlementState {
    outcome: 'win' | 'lose' | 'timeout';
    checksum: number;
}

/** 只存复原最近一次敌情所需的字段。没有结算键，不能据此领取任何奖励。 */
export interface LastEncounter {
    mapId: string;
    nodeId: string;
    seed: number;
    attempt: number;
    grid: boolean;
    cell?: string;
    flags: string[];
    cleared: boolean;
}

export interface GameState {
    weaponJobsMigrated?: boolean;
    lastEncounter?: LastEncounter;
    traineeUid?: string;
    enhancementRefund?: {silver: number; iron: number};
    /** 真实招募事件计数（P1-2 任务资格）：酒馆候选与寻访共用。旧档缺省视为 0，不凭武将数量补判。 */
    recruitedCount?: number;
    /** 当前契约版本；旧版本经逐版本迁移补齐全字段。 */
    saveVersion: 5;
    saveId: string;
    createdAt: number;
    updatedAt: number;
    resources: Record<ResourceId, number>;
    /** 生产结算的零头，单位为百万分之一资源；避免频繁收菜把产量取整丢光。 */
    productionRemainder: Record<ResourceId, number>;
    productionFraction?: Partial<Record<ResourceId, number>>;
    lastProductionAt: number;
    buildings: Record<string, number>;
    heroes: Record<string, HeroState>;
    /** 兼容字段：始终镜像 activeSquadId 对应方案的槽位，供旧命令与战斗装配读取。 */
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
    settings: SettingsState;
    /** 新手引导进度（基线 §6）。旧档缺失时由对账补齐，不影响已有进度。 */
    guide?: GuideState;

    // ---- v4 新增（迁移与初始状态都会补齐） ----
    /** 三套编队方案，id 固定为 squad-1 / squad-2 / squad-3。 */
    squads: SquadPreset[];
    activeSquadId: string;
    essence: number;
    essenceLedger: EssenceEntry[];
    tavern: TavernState;
    workshop: WorkshopState;
    manor: ManorState;
    tower: TowerState;
    quests: QuestState;
    collection: CollectionState;
    /** 彩色专属与唯一奇物按 equipmentId 建立的永久唯一索引。 */
    ownedUniqueEquipment: string[];
    /** 剧情/条件解锁的彩色蓝图 id；只解锁蓝图，不发成品。 */
    signatureUnlocks: string[];
    nextEssenceSeq: number;
    /** P1 城门目标追踪：旧档缺失视为 null，走对账补齐；只存一条，可替换/取消。 */
    trackedGoal?: TrackedGoal | null;
}

/** 城门追踪目标：存蓝图 id 与展示快照，不依赖实例（未获得时也可追踪）。 */
export interface TrackedGoal {
    /** config.equipment 的 id。 */
    blueprintId: string;
    /** 快照名，防止配置改名后城门空白。 */
    name: string;
    /** 快照来源短文案，“去哪里找”的兜底。 */
    sourceLabel: string;
}

/** P1 追踪目标读模型：全部由当前状态与配置派生，不写回存档。 */
export interface TrackedGoalView {
    blueprintId: string;
    name: string;
    /** 是否已完成（已拥有该装备/奇物）。 */
    done: boolean;
    /** 还差什么，例如「蓝图未解锁 · 去涿郡近郊探索」。 */
    missingText: string;
    /** 去哪里找，地图名或试炼塔层。 */
    whereText: string;
}

/**
 * P1-2 装备缺口直达读模型：从武将详情的空槽/缺件出发，把蓝图来源与缺料出处
 * 定位到具体页面。全部由状态与配置派生，不写存档；页面只管照它画按钮。
 */
export interface EquipmentGapView {
    heroUid: string;
    heroName: string;
    entries: EquipmentGapEntry[];
}

/** 一键直达的出处目标；前四个对应 PageNav 入口，story 由武将详情页自己开剧情弹层（Q3）。 */
export type GapSourceTarget =
    | { kind: 'workshop' }
    | { kind: 'manor' }
    | { kind: 'expedition' }
    | { kind: 'tower' }
    | { kind: 'profession'; heroUid: string }
    | { kind: 'story'; heroUid: string; storyId: string; storyName: string };

export interface EquipmentGapEntry {
    blueprintId: string;
    name: string;
    slot: EquipmentSlot;
    quality: number;
    /** 蓝图/装备出处：地图名 / 「试炼塔第 N 层」/ 专属剧情所在地图名。 */
    sourceText: string;
    /** 缺料资源 id → 来源短语（庄园·XX生产线（时速 N）或探索来源）。 */
    materialSources: Record<string, string>;
    /** 打造门槛与资源缺口（costOf('forge') 的 missing，含工坊/转职/剧情/唯一/首通等锁）。 */
    missing: Record<string, number>;
    /** 打造费用摘要（中文资源名）。 */
    costText: string;
    /** 一句话缺口提示，按最底层的锁优先。 */
    hintText: string;
    /** 直达蓝图：工坊按 blueprintId 定位该蓝图。 */
    workshopTarget: { blueprintId: string };
    /** 直达出处：庄园产线 / 来源地图 / 塔层 / 职业页。 */
    sourceTarget: GapSourceTarget;
    /** 出处按钮文案。 */
    sourceActionText: string;
}

/** 本地验收记录条目：每次移动、资源变化、回城原因、配置变更、战斗结果都记一条。 */
export interface GridLogEntry {
    seq: number;
    kind: 'move' | 'resource' | 'return' | 'config' | 'battle';
    text: string;
    detail?: { from?: string; to?: string; key?: string; delta?: number; reason?: string };
}

/** P3-2 装备详情读模型：页面只读，不自行重算词条范围与来源。 */
export interface EquipmentDetailView {
    itemUid: string;
    name: string;
    slot: string;
    quality: number;
    enhanceLevel: number;
    maxEnhanceLevel: number;
    baseStats: { hp: number; atk: number; def: number; spd: number };
    affixes: Array<{ stat: 'hp' | 'atk' | 'def' | 'spd'; value: number; range: string }>;
    affixRange: { min: number; max: number };
    affixRangeNote: string;
    setId?: string;
    setName: string;
    setPieces: number;
    setEffects: string[];
    enhanceBonusPercent: number;
    fixedEffect: string;
    wearer?: string;
    wearerUid?: string;
    squadUsage: string[];
    source: string;
    protection?: string;
    locked: boolean;
}

/** P3-3 仓库读模型：库存容量、实际获得与保护性超仓。 */
export interface WarehouseResourceView {
    id: string;
    name: string;
    amount: number;
    capacity: number;
    overflow: number;
    source: string;
    usage: string;
}

/** P3-4 庄园读模型：生产线、工人与容量时长都由领域层算好。 */
export interface ManorLineView {
    key: string;
    name: string;
    workers: number;
    perHour: number;
    perHourQuarters: number;
    stock: number;
    capacity: number;
    hoursToCap: number | null;
    guarantee: boolean;
}

export interface ManorView {
    level: number;
    warehouseLevel?: number;
    totalWorkers: number;
    maxWorkers: number;
    lines: ManorLineView[];
    offlineCapSeconds: number;
    lastProductionAt: number;
    upgradePreview: string;
}

/** P3-6 存档摘要：导入/备份确认前展示，不暴露设备隐私。 */
export interface SavePreview {
    saveVersion: number;
    saveId: string;
    createdAt: number;
    updatedAt: number;
    heroCount: number;
    itemCount: number;
    mapClearedCount: number;
    towerMaxCleared: number;
    migratedFrom?: number;
}

export interface CostView {
    cost: ResourceBag;
    missing: Record<string, number>;
}

export interface ProductionResult {
    elapsedSeconds: number;
    gained: ResourceBag;
}

export interface RewardReturn {
    expeditionId: string;
    gained: ResourceBag;
    overflow: ResourceBag;
}

export interface NodeAdvance {
    /** 首次采集时因负重未能带走的部分，重访不再发奖。 */
    uncollected?: CarriedBag;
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
    /** 主目标刚完成：战后给「继续探索 / 带奖励回城」选择，不自动结束远征。 */
    objectiveDone?: boolean;
    /** 路径没走完：中途遇到战斗格或事件格停下，剩下的路留给玩家再点。 */
    stopped?: boolean;
    /** 符文错序（契约 §17）：本次移动作废并传回入口，这里给出正确顺序提示。 */
    runeNotice?: string;
    /** 本次移动是否因错序被传送回入口。 */
    teleported?: boolean;
}

/** M4 格子状态：未知/可翻开/可见/记忆/当前位置/受阻。 */
export type GridCellState = 'unknown' | 'openable' | 'visible' | 'memory' | 'current' | 'blocked';

/** M4 单格渲染模型：状态与内容分离，UI 不再自己推断迷雾。 */
export interface GridCellView {
    x: number;
    y: number;
    type: string;
    state: GridCellState;
    nodeId?: string;
    /** 受阻格显示门槛属性、需求值与当前队伍值。 */
    gate?: { stat: 'str' | 'int' | 'dex'; required: number; current: number; requiresFlag?: string; hasFlag?: boolean };
    taken: boolean;
    cleared: boolean;
    /** 已揭示格的内容摘要（未揭示格不带此字段）。 */
    label?: string;
    /**
     * 伏兵预警（2026-12-10，契约 §19）：已揭示的事件格里按种子确定性分配到的
     * 是伏兵模板（ambush）时置真。视野/侦察到才可见，绕行是玩家自己的决定。
     */
    danger?: boolean;
}

/** M4 远格路径预览：只读，不提交；确认后由 moveTo 按同一算法执行。 */
export interface PathPreview {
    path: string[];
    steps: number;
    rationCost: number;
    /** 途中可能触发的内容；长按快捷与两段确认都要先显示这些风险。 */
    risks: string[];
    /** 没走完的原因：战斗/事件/门槛/断粮/负重。 */
    stopReason?: string;
    affordable: boolean;
    /** 按预览路径走完后的预计负重，便于出发前判断采集空间。 */
    projectedLoad: number;
}

/** M4 主目标与全探索进度。 */
export interface ExpeditionObjective {
    main: { text: string; hint: string; done: boolean };
    full: { text: string; revealed: number; total: number; percent: number; done: boolean };
    mechanic?: { name: string; text: string };
}

/** M4 扎营四动作结果。 */
export interface CampActionResult {
    kind: 'cook' | 'rest' | 'prepare' | 'scout';
    message: string;
    rations?: number;
    camps?: number;
    recovered?: number;
    revealed?: number;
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
    /** M4：每个已揭示格的状态，未揭示格由 UI 按 unknown 处理。 */
    cellStates: GridCellView[];
    /** M4：可翻开的相邻格；UI 只允许这些格直接单击。 */
    openable: string[];
    /** M4：主目标/全探索进度。 */
    objective: ExpeditionObjective | null;
}

export interface SettlementResult {
    duplicate: boolean;
    score?: number;
    /** 网格 Boss 战后主目标完成：由玩家选择继续探索还是带奖励回城。 */
    objectiveDone?: boolean;
}

/** P5 试炼塔主页读模型：只显示当前小组与下一里程碑，不渲染 1500 个按钮。 */
export interface TowerView {
    unlocked: boolean;
    unlockText: string;
    maxFloor: number;
    realm: number;
    realmName: string;
    groupStart: number;
    groupEnd: number;
    maxUnlocked: number;
    maxCleared: number;
    resumeFloor: number;
    lastFailedFloor: number | null;
    nextMilestone: number;
    nextMilestoneText: string;
    playGuideText: string;
    /** QX4-b：分段目标指引（按八图进度与塔进度生成）。 */
    segmentHint: string;
    /** QX4-a：当前里程碑层的首通蓝图名（非里程碑层无此字段）。 */
    milestoneBlueprints?: string[];
    /** QX4-a：当前浏览层（focus）自身的首通蓝图（id + 中文名），与下一里程碑严格分离。 */
    currentFloorBlueprints?: Array<{ id: string; name: string }>;
    floors: Array<{
        floor: number;
        kind: 'normal' | 'elite' | 'boss';
        available: boolean;
        configured: boolean;
        cleared: boolean;
        chestTaken: boolean;
        sweepable: boolean;
        bestRounds?: number;
        /** E3：守关层上次挑战方案（方案名 + 出战武将名）。 */
        lastSquad?: { name: string; heroes: string[] };
        /** E3：自选目标及其选择/达成状态。 */
        goals?: Array<{ id: string; name: string; selected: boolean; met: boolean }>;
    }>;
}

/** P5 塔层读模型：7×9 迷雾格、出口与宝箱状态。 */
export interface TowerFloorView {
    floor: number;
    name: string;
    kind: 'normal' | 'elite' | 'boss';
    pos: GridPos;
    cells: GridCellView[];
    openable: string[];
    gateOpen: boolean;
    guardTargets?: Array<{ key: string; won: boolean }>;
    guardHint?: string;
    chestTaken: boolean;
    firstClear: boolean;
    hpPermilleByHero: Record<string, number>;
}

/** P5 翻格命令结果。 */
export interface TowerAdvance {
    kind: 'move' | 'battle' | 'event' | 'chest' | 'hidden' | 'gate' | 'empty';
    settlementKey?: string;
    enemyIds?: string[];
    completed: boolean;
    message: string;
}

/** P5 扫荡结果，不列虚假重复资源。 */
export interface TowerSweepResult {
    floors: number[];
    stoppedAt: number;
    reason: 'complete' | 'next-uncleared' | 'max-floor' | 'locked';
    chestReplenished: number[];
}

/** P5 塔战结算结果。 */
export interface TowerSettleResult {
    duplicate: boolean;
    win: boolean;
    firstClear: boolean;
    unlockedNext: number | null;
    failedFloor: number | null;
}

/** 这份会话的状态从哪来。页面据此提示玩家。 */
export interface SessionLoadInfo {
    /** new = 新开的档；main = 主档；backup = 主档不可用、已从备份恢复（必须提示玩家） */
    source: 'new' | 'main' | 'backup';
    /** 发生过迁移时的旧版本号（提示存档已升级） */
    migratedFrom?: number;
}

/** 酒馆候选摘要：点卡看属性/成长/技能/费用/转化，不与招募按钮同区。 */
export interface CandidatePreview {
    jobId: import('../contract/heroJobs').JobId;
    candidateId: string;
    heroId: string;
    name: string;
    classId: string;
    camp: string;
    aptitudeTier: AptitudeTier;
    aptitudeName: string;
    base: { hp: number; atk: number; def: number; spd: number };
    growth: { hp: number; atk: number; def: number; spd: number };
    skillName: string;
    hasSignature: boolean;
    owned: boolean;
    silverCost: number;
    essenceCost: number;
    essenceGain: number;
    /** 同职业当前主力对比（未拥有时给出其名与战力）。 */
    comparable: { name: string; power: number } | null;
}

/** CA-03：编队方案差异预览。只读，不触发任何命令。 */
export interface SquadPreview {
    id: string;
    name: string;
    active: boolean;
    slots: Array<string | null>;
    heroNames: Array<string | null>;
    tacticsCount: number;
    autoMode: Record<string, boolean>;
    expectedEquipment: Record<string, Record<string, string>>;
    /** 与当前方案相比的站位差异（槽位下标）。 */
    slotDifferences: number[];
    /** 与当前方案相比的自动模式差异（武将 uid）。 */
    autoDifferences: string[];
}

/** 招募结果：新武将或重复转化，二选一。 */
export type RecruitCandidateResult =
    | { kind: 'newHero'; hero: HeroState }
    | { kind: 'essenceConverted'; heroId: string; gained: number; balance: number };

export interface GameSession {
    readonly state: Readonly<GameState>;
    /** 当前配置表（只读）：页面只用它查名字/布局，不改规则。 */
    readonly config: DomainConfig;
    /** 创建会话时的存档来源，创建后不变。 */
    readonly loadInfo: Readonly<SessionLoadInfo>;
    subscribe(listener: (state: Readonly<GameState>) => void): () => void;
    flush(): boolean;
    upgradeBuilding(buildingId: string): Result<number>;
    collectProduction(): Result<ProductionResult>;
    previewEstates(draft: EstateDraft, hours: 1 | 8,
        /** QX2-a：临时备料目标（如「升级工坊」）。缺省按主动追踪装备计算；只影响本次预览，不落档。 */
        target?: { name: string; cost: import('./config').ResourceBag }): Result<EstatePreview>;
    issueDecrees(draft: EstateDraft): Result<ProductionResult>;
    /** 只有省略 draft 时才搜索推荐方案，页面重绘和手调传入当前草案。 */
    planEstates(priority: EstatePriority, hours: 1 | 8, draft?: EstateDraft): Result<EstatePlan>;
    getQuestBoard(heroUid?: string, building?: BuildingFocus): import('./questBoard').QuestBoard;
    recruitHero(heroId: string): Result<HeroState>;
    setTrainee(heroUid: string | null): Result<string | null>;
    searchHero(heroId: string): Result<HeroState>;
    searchPrice(heroId: string): {silver: number; essence: number} | null;
    /** v4 酒馆：三候选、手动/每日刷新、重复转化精髓。 */
    refreshTavern(reason: 'manual' | 'daily'): Result<{ candidates: import('./types').TavernCandidate[]; cost: number }>;
    recruitCandidate(candidateId: string): Result<import('./types').RecruitCandidateResult>;
    getCandidatePreview(candidateId: string): CandidatePreview | null;
    setFormation(slots: Array<string | null>): Result<Array<string | null>>;
    autoFormation(squadId?: string, keepHealer?: boolean): Result<Array<string | null>>;
    /** v4 编队：三套方案管理，指定位置替换/交换/下阵，切换时原子保存冲突清单。 */
    renameSquad(squadId: string, name: string): Result<SquadPreset>;
    replaceFormationSlot(squadId: string, slotIndex: number, heroUid: string | null): Result<SquadPreset>;
    autoDeploy(squadId: string, towerFloor?: number): Result<SquadPreset & { deployReason?: string }>;
    setSquadStyle(squadId: string, style: ArrayStyle): Result<SquadPreset>;
    swapFormationSlots(squadId: string, fromIndex: number, toIndex: number): Result<SquadPreset>;
    applySquad(squadId: string): Result<SquadPreset>;
    /** CA-03：只读方案预览；切换前显示站位、自动模式与期望装备差异。 */
    getSquadPreview(squadId: string): SquadPreview | null;
    /** CA-03：战术保存范围。preset = 写当前编队方案；battle-only = 只影响本场，需有进行中的战斗。 */
    setSquadTactics(squadId: string, heroUid: string, rules: TacticsRules, scope: 'preset' | 'battle-only'): Result<TacticsRules>;
    getHeroDetail(heroUid: string): HeroDetailView | null;
    setHeroAutoMode(heroUid: string, auto: boolean, squadId?: string): Result<boolean>;
    quickEquip(heroUid?: string): Result<number>;
    equipItem(heroUid: string, itemUid: string): Result<HeroState>;
    /** 换装差值读模型（契约 session §11）：双方四维差值、被顶装备、奇物技能变化。 */
    previewEquipDelta(itemUid: string, heroUid: string): EquipDeltaPreview | null;
    /** 原子换人（契约 session §11）：卸下+穿上一步完成，校验与 equipItem 同口径。 */
    reassignItem(itemUid: string, toHeroUid: string): Result<HeroState>;
    unequipItem(heroUid: string, slot: EquipmentSlot): Result<HeroState>;
    startExpedition(mapId: string): Result<ExpeditionState>;
    advanceNode(): Result<NodeAdvance>;
    chooseEventOption(optionId: string): Result<NodeAdvance>;
    retreat(): Result<boolean>;
    previewRewardReturn(): Result<RewardReturn>;
    returnWithRewards(preview: RewardReturn): Result<RewardReturn>;
    /** sg4c 网格命令，仅对 mode='grid' 的远征有效。 */
    moveTo(x: number, y: number): Result<NodeAdvance>;
    /** M4：远格路径预览（只读）；确认后仍走 moveTo，两者共用同一路径算法。 */
    previewPath(x: number, y: number): PathPreview | null;
    /** M4：相邻可翻开格（上下左右，已揭示但未走过）。 */
    openableCells(): string[];
    /** M4：扎营四动作：烹饪/休整/整备/侦察。 */
    campAction(kind: 'cook' | 'rest' | 'prepare' | 'scout'): Result<CampActionResult>;
    camp(): Result<{ rations: number; camps: number; consumed: number }>;
    useScroll(): Result<boolean>;
    dropItem(key: string, amount: number): Result<CarriedBag>;
    gridView(): GridView | null;
    /** 重伤恢复：消耗 injured 份草药；原子失败时不扣药。 */
    recoverHero(heroUid: string): Result<HeroState>;
    refreshInjuries(): Result<number>;
    recoverySeconds(heroUid: string): number;
    /** 战前战术配置落档；校验形状，失败不改状态。 */
    setTactics(heroUid: string, rules: TacticsRules): Result<HeroState>;
    /** 应急救助：无可出战英雄且草药不足时，只补足 1 名英雄本次恢复所需。 */
    emergencyRelief(): Result<{ heroUid: string; herbGranted: number }>;
    /** 导出本地验收记录（只读，不接外部服务）。 */
    serializeGridLog(): string;
    /** 导出带抉择计数的验收报告文本（只读，不接外部服务）。 */
    serializeGridLogReport(): string;
    nodeBattle(): BattleInit | null;
    settleBattle(settlementKey: string, summary: BattleSummary, timeline: readonly TimedCommand[]): Result<SettlementResult>;
    forge(blueprintId: string): Result<ItemState>;
    setWeaponJade(heroUid: string, mapId: string | null): Result<void>;
    enhanceEquipment(itemUid: string): Result<ItemState>;
    claimEnhancementRefund(): Result<ResourceBag>;
    decomposeEquipment(itemUid: string): Result<ResourceBag>;
    /** v4 装备：锁一条重铸另一条、锁定、批量分解保护与套装预览。 */
    reforgeAffix(itemUid: string, lockedAffixIndex: number): Result<{ item: ItemState; before: ItemAffix[]; after: ItemAffix[]; cost: ResourceBag }>;
    setItemLocked(itemUid: string, locked: boolean): Result<ItemState>;
    /** P3-2 装备详情：词条取值范围、套装、来源与占用一次读全。 */
    getEquipmentDetail(itemUid: string): EquipmentDetailView | null;
    /** P1 城门目标追踪：设置/替换（按蓝图 id）、取消、只读派生读模型。 */
    trackGoal(blueprintId: string): Result<TrackedGoal>;
    clearTrackedGoal(): Result<boolean>;
    getTrackedGoalView(): TrackedGoalView | null;
    /** P1-2 装备缺口直达：蓝图来源、缺料出处与一键定位；返回同一武详情由页栈负责。 */
    getEquipmentGapView(heroUid: string, slot?: EquipmentSlot): EquipmentGapView;
    /** P3-3 仓库读模型：资源数量、容量与来源。 */
    getWarehouseView(): WarehouseResourceView[];
    /** P3-4 庄园读模型：生产线、工人与离线约束。 */
    getManorView(): ManorView;
    /** E4 出征记：只读派生，不新增存档字段、不发奖。 */
    getCampaignChronicleView(): import('./campaignChronicle').CampaignChronicleView;
    /** P3-6 导出信封：版本、校验和、元数据；导出只读。 */
    exportSaveText(): string;
    /** P3-6 导入预览：解析、校验、迁移后只返回摘要，不改当前档。 */
    previewImportSave(text: string): Result<SavePreview>;
    /** P3-6 确认导入：先备份当前档，成功才覆盖会话状态。 */
    importSave(text: string): Result<GameState>;
    /** P3-6 备份预览与恢复：显示时间/版本/进度差异，确认后才覆盖。 */
    getBackupPreview(): SavePreview | null;
    restoreBackup(): Result<GameState>;
    /** P3-6 安全重开：保留一份可恢复备份后重建新档。 */
    restartGame(): Result<GameState>;
    decomposeItems(itemUids: string[]): Result<{ gained: ResourceBag; decomposed: string[]; skipped: Array<{ uid: string; reason: string }> }>;
    /** 套装：四件防具槽组成，按实际穿戴累计 2/4 件；彩色与奇物不参与。 */
    getSetBonus(heroUid: string): Array<{ setId: string; name: string; pieces: number; active: number; bonus: string }>;
    promoteHero(heroUid: string): Result<HeroState>;
    setSetting(key: 'bgm' | 'sfx' | 'damageNumbers' | 'shake' | 'reduceMotion' | 'largeFont' | 'colorAssist' | 'pauseOnTarget' | 'confirmNormalEnhance' | 'resettableGuide', value: boolean): Result<boolean>;
    setNumericSetting(key: 'bgmVolume' | 'sfxVolume' | 'mapSpeed' | 'defaultBattleSpeed', value: number): Result<number>;
    /** 新手引导：标记一步已完成（落档，幂等）。 */
    ackGuide(stepId: string): Result<import('./guide').GuideState>;
    /** 手动确认剧情完成入口已收回：所有剧情一律拒绝，仅保留旧档凭证不回收。 */
    unlockSignature(storyId: string): Result<string[]>;
    /** 过渡领取：酒馆等级达标即可在列传页领过渡篇两件专属，写同一剧情凭证，一次性。 */
    claimTransitionStory(storyId: string): Result<string[]>;
    /** 当前页要显示的引导步骤；没有则 null。 */
    getGuideStep(route: string): import('./guide').GuideStep | null;
    /** 重新开始新手引导：只清引导进度，不动养成内容。 */
    resetGuide(): Result<import('./guide').GuideState>;
    /** 引导进度读模型。 */
    getGuideProgress(): { done: number; total: number; pending: string[] };
    /** 庄园工人分配：四条普通线 + 草药保障线，变更先结算旧分配。 */
    assignManorWorkers(allocations: Record<string, number>): Result<{ workers: Record<string, number>; gained: import('./config').ResourceBag }>;
    /** 任务与图鉴：一次性完成/领取，稳定 ID 索引，可补领。 */
    completeQuest(questId: string): Result<boolean>;
    claimQuest(questId: string): Result<{ id: string; reward: import('./config').ResourceBag }>;
    discoverCollection(kind: 'hero' | 'skill' | 'equipment' | 'enemy' | 'map', entryId: string): Result<boolean>;
    /** v4 profession tree: preview both branches, every stage, cost and gap. */
    previewProfession(heroUid: string): ProfessionPreview | null;
    /** Level 30 branch choice: atomic cost and save. */
    changeProfession(heroUid: string, branchId: string): Result<HeroState>;
    /** Level 60/90 advance along the current branch. */
    advanceProfession(heroUid: string): Result<HeroState>;
    /** Respec: keep level, exp, aptitude and equipment, switch branch. */
    respecProfession(heroUid: string, branchId: string): Result<HeroState>;
    costOf(kind: 'building' | 'recruit' | 'forge' | 'enhance' | 'promote', id: string): Result<CostView>;
    /** P5 试炼塔：主页读模型、开始/翻格、塔战结算与扫荡。 */
    /** 塔页视图。focusFloor 为页面当前浏览层（缺省续战层）：分组窗口跟随它，续战进度不受影响，纯查询不落档。 */
    getTowerView(focusFloor?: number): TowerView;
    getTowerFloorView(): TowerFloorView | null;
    /** E3 自选目标：守关层胜利时判定并只记一次达成；改选重置。null 为取消选择（无可取消时不创建记录）。 */
    setTowerGoal(floor: number, goalId: string | null): Result<import('./types').TowerFloorRecord | null>;
    challengeTowerFloor(floor: number): Result<string>;
    startTowerFloor(floor?: number): Result<TowerFloorView>;
    advanceTowerCell(key: string): Result<TowerAdvance>;
    sweepTower(floor: number, continuous?: boolean): Result<TowerSweepResult>;
    settleTowerBattle(settlementKey: string, summary: BattleSummary, timeline: readonly TimedCommand[]): Result<TowerSettleResult>;
}

/** 武将详情完整视图模型：详情独立成页，不叠在列表上。 */
export interface ProfessionStagePreview {
    rank: 1 | 2 | 3;
    level: number;
    skillId: string;
    skillName: string;
    desc: string;
    cost: { silver?: number; wood?: number; iron?: number; blueprint?: number; essence?: number };
    statBonus?: Partial<Record<'hp' | 'atk' | 'def' | 'spd', number>>;
    /** 等级与前置是否满足。 */
    reachable: boolean;
    /** 费用缺口：资源 id → 还差多少；essence 单独列。 */
    missing: Record<string, number>;
    /** 缺料来源定位（契约 §11）：资源 id → 来源短语（庄园产线时速/探索来源）。 */
    missingSources: Record<string, string>;
    /**
     * 进阶到该阶的四维绝对差值（契约 §11）。口径 = 假想英雄（该分支该阶）过
     * heroStats 纯函数与当前实际相减；全零时省略字段。非当前分支同样计算，
     * 供「换一条职业分支？」的并排比较。
     */
    statDelta?: { hp: number; atk: number; def: number; spd: number };
}

export interface ProfessionBranchPreview {
    id: string;
    name: string;
    guide: string;
    slot: 'front' | 'back';
    stages: ProfessionStagePreview[];
}

export interface ProfessionPreview {
    heroUid: string;
    professionId: string;
    professionName: string;
    currentRank: 0 | 1 | 2 | 3;
    currentBranchId?: string;
    level: number;
    branches: ProfessionBranchPreview[];
    respec: {
        cost: { silver?: number; essence?: number };
        available: boolean;
        reason?: string;
        /** 重修差值（契约 §11）：按「假设已重修到目标分支一阶」算，常为负，如实显示。 */
        delta?: { hp: number; atk: number; def: number; spd: number };
        /** 比较对象分支名。 */
        targetBranchName?: string;
    };
}

export interface HeroDetailView {
    uid: string;
    heroId: string;
    name: string;
    classId: string;
    level: number;
    exp: number;
    aptitudeTier: AptitudeTier;
    aptitudeName: string;
    professionId: string;
    branchId?: string;
    professionRank: 0 | 1 | 2 | 3;
    stats: { hp: number; atk: number; def: number; spd: number };
    injured: number;
    equipment: Partial<Record<EquipmentSlot, string>>;
    tactics: TacticsRules;
    autoMode: boolean;
    /** 所属编队与站位（若有）。 */
    squadUsage: Array<{ squadId: string; slotIndex: number }>;
}

/**
 * 换装差值读模型（契约 §11）。problem 存在时无数值，UI 只显示原因。
 */
export interface EquipDeltaPreview {
    itemUid: string;
    heroUid: string;
    /** 不可试穿的原因（绑定不匹配等）。存在时无数值。 */
    problem?: string;
    target: {
        name: string;
        squadUsage: string[];
        setChanges?: string[];
        before: { hp: number; atk: number; def: number; spd: number };
        after: { hp: number; atk: number; def: number; spd: number };
        delta: { hp: number; atk: number; def: number; spd: number };
    };
    /** 装备当前在别人身上时：那人会被卸下，差值如实列出。 */
    displaced?: {
        name: string;
        setChanges?: string[];
        before: { hp: number; atk: number; def: number; spd: number };
        after: { hp: number; atk: number; def: number; spd: number };
        delta: { hp: number; atk: number; def: number; spd: number };
        lostSkillName?: string;
    };
    /** 目标同槽位被顶掉的装备名。 */
    replacedItemName?: string;
    /** 奇物固定效果技能名变化（trinket 槽）。 */
    skillChange?: { from?: string; to: string };
}

export interface SessionDeps {
    config: DomainConfig;
    engine: BattleEngine;
    persistence: StatePersistence<GameState>;
    now(): number;
}
