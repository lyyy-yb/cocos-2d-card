import type {
    BattleAutoMode,
    BattleChargeSpec,
    BattleEffectSpec,
    BattlePhaseSpec,
    BattleTargetRule,
} from '../contract/battle';

export type ResourceId = 'silver' | 'food' | 'wood' | 'iron' | 'blueprint' | 'herb';
export type ResourceBag = Partial<Record<ResourceId, number>>;
/** 远征携带包：城池资源 + 食材（ingredient 只在探索内存在，跨不出 carried）。 */
export type CarriedBag = Partial<Record<ResourceId | 'ingredient', number>>;
export type EquipmentSlot = 'weapon' | 'armor' | 'seal';

export interface DomainStats {
    hp: number;
    atk: number;
    def: number;
    spd: number;
}

export interface DomainHero {
    id: string;
    name: string;
    artId: string;
    classId: string;
    acquire: 'initial' | 'tavern';
    requiredTavernLevel: number;
    recruitCost: ResourceBag;
    base: DomainStats;
    growth: DomainStats;
    basicSkillId: string;
    manualSkillId: string;
    /** 单位级能量参数，与战斗线 sg2a-3 同名同义；读取方必须容忍缺省。 */
    startEnergy?: number;
    energyGainPermille?: number;
}

export interface DomainClass {
    id: string;
    defaultSlot: 'front' | 'back';
}

export interface DomainBuildingLevel {
    level: number;
    cost: ResourceBag;
    productionPerHour: ResourceBag;
    capacity: ResourceBag;
    /** 酒馆该等级最多可拥有的招募英雄数；领域层按它拒绝超员招募。 */
    recruitSlots: number;
    forgeQuality: number;
}

export interface DomainBuilding {
    id: string;
    levels: DomainBuildingLevel[];
}

export interface DomainResource {
    id: ResourceId;
    baseCapacity: number;
    initial: number;
}

export interface DomainMapNode {
    id: string;
    kind: 'battle' | 'elite' | 'event' | 'chest' | 'boss';
    enemyIds: string[];
    reward: ResourceBag;
    blueprintIds: string[];
    exp: number;
}

export type GridCellType =
    | 'empty' | 'battle' | 'elite' | 'event' | 'chest' | 'mine' | 'herb'
    | 'forage' | 'quest' | 'boss' | 'entry' | 'hidden' | 'gate';

export interface DomainGridCell {
    x: number;
    y: number;
    type: GridCellType;
    /** 战斗/事件格引用的线性节点 id：让 nodeBattle/settleBattle/chooseEventOption 完全复用。 */
    nodeId?: string;
    gate?: { stat: 'str' | 'int' | 'dex'; required: number };
    enemyIds?: string[];
    reward: CarriedBag;
    blueprintIds: string[];
    eventId?: string;
    revealsAs?: GridCellType;
    exp: number;
}

export interface DomainGrid {
    width: number;
    height: number;
    cells: DomainGridCell[];
    shufflePool: Partial<Record<GridCellType, number>>;
    eventPool: string[];
    /**
     * 采集类与遭遇类扰动格的内容模板：宝箱、矿点、草药、食材、战斗、精英各给若干份，
     * 扰动时按种子挑一份。缺省则该类型的扰动格没有奖励。
     */
    loot?: Partial<Record<GridCellType, GridLoot[]>>;
}

/** 扰动格的一份内容：奖励与经验。 */
export interface GridLoot {
    reward: CarriedBag;
    exp: number;
}

export interface DomainMap {
    id: string;
    order: number;
    /** 推荐等级由表给出，测量脚本与界面共用同一口径。 */
    recommendedLevel: number;
    foodCost: number;
    unlock: { bossMapId?: string; buildingId?: string; buildingLevel?: number };
    bossEnemyId: string;
    nodes: DomainMapNode[];
    /** 网格布局；缺省表示该图仍走线性节点，兼容 sg4c 之前的表。 */
    grid?: DomainGrid;
}

export interface DomainEventOption {
    id: string;
    cost: ResourceBag;
    reward: ResourceBag;
    blueprintIds: string[];
    exp: number;
}

export interface DomainEvent {
    id: string;
    mapId: string;
    options: DomainEventOption[];
}

export interface DomainEquipment {
    id: string;
    slot: EquipmentSlot;
    quality: number;
    stats: DomainStats;
    sourceMapId: string;
    forgeCost: ResourceBag;
    enhanceBaseCost: ResourceBag;
    decomposeReward: ResourceBag;
}

export interface DomainEnemy {
    id: string;
    name: string;
    artId: string;
    stats: DomainStats;
    basicSkillId: string;
    skillIds: string[];
    startEnergy?: number;
    energyGainPermille?: number;
}

export interface DomainProgression {
    id: string;
    level: number;
    cost: ResourceBag;
    statBonusPermille: number;
}

export interface DomainSkill {
    id: string;
    name: string;
    manual: boolean;
    energyCost: number;
    cooldownTicks: number;
    effects: BattleEffectSpec[];
    /**
     * 以下八项与 contract/battle.ts 的 BattleSkillSpec 同名同义，领域层原样转交给战斗引擎：
     * 职业线的自动行为、Boss 的阶段表与蓄力都靠它们表达。少了任何一项，Boss 机制和职业差异都会在开战时丢失
     * （两条线并行开发时出过这个问题：技能表填了、装配时被丢掉）。
     */
    auto?: BattleAutoMode;
    target?: BattleTargetRule;
    intervalTicks?: number;
    autoEnergyThreshold?: number;
    priority?: number;
    phase?: number;
    phaseTable?: BattlePhaseSpec[];
    charge?: BattleChargeSpec;
}

export interface DomainBalance {
    maxFormation: number;
    maxLevel: number;
    maxEnhanceLevel: number;
    tickRate: number;
    battleMaxTicks: number;
    seedSalt: number;
    offlineBaseSeconds: number;
    offlineSecondsPerWarehouseLevel: number;
    initialHeroIds: string[];
    xpPerLevel: number[];
    bossScoreBasePerMap: number;
    bossScoreRoundPenalty: number;
    bossScoreHpWeight: number;
    bossScoreAliveWeight: number;
    visionRadius: number;
    torchVisionRadius: number;
    rationGraceSteps: number;
    maxCamps: number;
    carryCapacity: number;
    rationsPerFood: number;
    foodPerRation: number;
    rationsPerIngredient: number;
    foodPerIngredient: number;
    gridItemWeights: Record<string, number>;
    initialScrolls: number;
    herbInitial: number;
    gateStatMap: { str: string; int: string; dex: string };
    maxGridLog: number;
    /** 一次远征能带的粮草上限；与负重上限是两回事。 */
    maxRations: number;
    baseActionIntervalTicks: number;
}

/** 旧表缺 sg4c 常量时的兜底值；契约 §4、§7 的切片口径。 */
export const GRID_DEFAULTS = {
    visionRadius: 2,
    torchVisionRadius: 4,
    rationGraceSteps: 6,
    maxCamps: 3,
    carryCapacity: 60,
    rationsPerFood: 1,
    foodPerRation: 1,
    rationsPerIngredient: 2,
    foodPerIngredient: 1,
    gridItemWeights: { silver: 0, food: 1, wood: 2, iron: 3, blueprint: 1, herb: 1, ingredient: 1 },
    initialScrolls: 1,
    herbInitial: 3,
    gateStatMap: { str: 'atk', int: 'atk', dex: 'spd' },
    maxGridLog: 200,
    /** 一次远征能带的粮草上限（食物转换的封顶，与负重上限是两回事）。 */
    maxRations: 60,
    baseActionIntervalTicks: 30,
} as const;

/** 与 data.LoadedSgcityConfig 结构兼容，但反向依赖被门禁禁止，所以这里只声明所需形状。 */
export interface DomainConfig {
    classes: DomainClass[];
    heroes: DomainHero[];
    buildings: DomainBuilding[];
    resources: DomainResource[];
    maps: DomainMap[];
    events: DomainEvent[];
    equipment: DomainEquipment[];
    enemies: DomainEnemy[];
    progression: DomainProgression[];
    skills: DomainSkill[];
    balance: DomainBalance;
}
