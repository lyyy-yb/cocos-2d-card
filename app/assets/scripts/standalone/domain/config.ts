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
/** v4 七槽：武器、头盔、防具、绑腿、战靴、战马、奇物。 */
export type EquipmentSlot = 'weapon' | 'helmet' | 'armor' | 'leggings' | 'boots' | 'mount' | 'trinket';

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
    jobId: import('../contract/heroJobs').JobId;
    weaponForm: string;
    basicName?: string;
    weaponTitle?: string;
    camp?: string;
    acquire: 'initial' | 'tavern';
    requiredTavernLevel: number;
    recruitCost: ResourceBag;
    /** v4：固定资质 1 三流 / 2 二流 / 3 一流 / 4 绝世 / 5 封神；缺省按三流兜底。 */
    aptitudeTier?: 1 | 2 | 3 | 4 | 5;
    /** v4：绝世/封神招募的额外精髓费用；缺省按资质档位派生。 */
    essenceCost?: number;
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
    /** 显示名：六条职业树的基础职业名。 */
    name: string;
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
    firstClearHpPermille?: number;
    id: string;
    kind: 'battle' | 'elite' | 'event' | 'chest' | 'boss';
    enemyIds: string[];
    reward: ResourceBag;
    blueprintIds: string[];
    exp: number;
}

export type GridCellType =
    | 'empty' | 'battle' | 'elite' | 'event' | 'chest' | 'mine' | 'herb'
    | 'forage' | 'quest' | 'boss' | 'entry' | 'hidden' | 'gate' | 'wind' | 'fireShip';

export interface DomainGridCell {
    x: number;
    y: number;
    type: GridCellType;
    /** 战斗/事件格引用的线性节点 id：让 nodeBattle/settleBattle/chooseEventOption 完全复用。 */
    nodeId?: string;
    gate?: { stat: 'str' | 'int' | 'dex'; required: number; requiresFlag?: string };
    /** 踩上该格后写入远征 flags 的令牌键。 */
    flagOnTake?: string;
    /** 踩上该格时先移除的令牌键（赤壁风向台清掉对立风向）。 */
    flagClears?: string[];
    /** 已揭示格的显示名（风向台/火船用它标明内容）。 */
    name?: string;
    enemyIds?: string[];
    reward: CarriedBag;
    blueprintIds: string[];
    eventId?: string;
    revealsAs?: GridCellType;
    /** P5：被指定战斗格锁住，击败该格后本格才可翻开。 */
    lockedBy?: { x: number; y: number };
    /** M4：固定唯一奇物来源格。 */
    uniqueItemId?: string;
    exp: number;
}

export interface DomainGrid {
    width: number;
    height: number;
    cells: DomainGridCell[];
    /**
     * 不可通行格（墙、水面）。
     *
     * <p>墙不进 cells：运行时网格里没有这一格，`passable` 判 false，
     * 探索与可达性检查都按「墙」处理。场景底图来自《探索与试炼塔玩法总表》的 ASCII 示意图。
     */
    walls?: Array<{ x: number; y: number }>;
    shufflePool: Partial<Record<GridCellType, number>>;
    eventPool: string[];
    /** 符文格按序激活的 flagOnTake 列表（荆州迷阵 §17）；长度 0 表示本图无顺序机关。 */
    runeOrder?: string[];
    /**
     * 采集类与遭遇类扰动格的内容模板：宝箱、矿点、草药、食材、战斗、精英各给若干份，
     * 扰动时按种子挑一份。缺省则该类型的扰动格没有奖励。
     */
    loot?: Partial<Record<GridCellType, GridLoot[]>>;
}

export interface DomainTowerFloor {
    floor: number;
    name: string;
    realm: number;
    kind: 'normal' | 'elite' | 'boss';
    seed: number;
    firstClearReward: ResourceBag;
    firstClearBlueprintIds: string[];
    firstClearExp: number;
    chestReward: ResourceBag;
    chestBlueprintIds: string[];
    chestExp: number;
    grid: DomainGrid;
}

export interface DomainTowerConfig {
    guardTrials?: Array<{ floor: number; hpPercent: number; atkPercent: number; enemyIds: string[]; sentries?: string[]; hint: string; goals?: Array<{ id: string; name: string }> }>;
    eliteSteps?: Array<{ floor: number; hpPercent: number; atkPercent: number }>;
    maxFloor: number;
    realms: number;
    floorsPerRealm: number;
    eliteEvery: number;
    bossEvery: number;
    layoutRevision: number;
}

/** 扰动格的一份内容：奖励与经验。 */
export interface GridLoot {
    reward: CarriedBag;
    exp: number;
}

/** M4 地图目标与机制说明；缺省时由 session 按 Boss/任务格派生。 */
export interface DomainMapObjective {
    main: { text: string; hint: string; kind: 'boss' | 'quest' | 'reach'; target?: string };
    full: { text: string };
    mechanic?: { name: string; text: string };
}

export interface DomainMap {
    estate?: { name: string; civil: 'silver' | 'wood'; military: 'food' | 'iron'; amount: number };
    weaponJade?: { name: string; stat: 'hp' | 'atk' | 'def' | 'spd'; value: number };
    id: string;
    /** 地图展示名与推荐战力，UI 直接读取。 */
    name: string;
    recommendedPower: number;
    order: number;
    /** 推荐等级由表给出，测量脚本与界面共用同一口径。 */
    recommendedLevel: number;
    foodCost: number;
    unlock: { bossMapId?: string; buildingId?: string; buildingLevel?: number };
    bossEnemyId: string;
    nodes: DomainMapNode[];
    /** 网格布局；缺省表示该图仍走线性节点，兼容 sg4c 之前的表。 */
    grid?: DomainGrid;
    /** M4：主目标/全探索/机制文案；缺省时按 Boss 与任务格派生。 */
    objective?: DomainMapObjective;
}

export interface DomainEventOption {
    id: string;
    /** 选项展示文案，UI 直接读取。 */
    label: string;
    cost: ResourceBag;
    reward: ResourceBag;
    blueprintIds: string[];
    exp: number;
    /** M4：事件选项固定产出的唯一奇物 id。 */
    uniqueItemId?: string;
}

export interface DomainEvent {
    id: string;
    mapId: string;
    /** 事件标题与正文，UI 直接读取。 */
    title: string;
    text: string;
    options: DomainEventOption[];
    /** 事件模板（伏兵预警用）：ambush 模板的已揭示格由 gridView 标 danger（契约 grid §19）。 */
    template: 'refugees' | 'caravan' | 'supplies' | 'ambush' | 'artisan' | 'intel';
}

export interface DomainEquipment {
    id: string;
    name: string;
    slot: EquipmentSlot;
    quality: number;
    stats: DomainStats;
    sourceMapId: string;
    forgeCost: ResourceBag;
    enhanceBaseCost: ResourceBag;
    decomposeReward: ResourceBag;
    /** v4：四件防具套装 id；同武将 2/4 件累计。 */
    setId?: string;
    /** v4：唯一装备的永久 id（奇物/彩色专属），不参与分解与套装。 */
    equipmentId?: string;
    /** v5：彩色专属装备绑定的武将 id（绝世/封神的绑定武器与战马）。 */
    ownerHeroId?: string;
    weaponKind?: import('../contract/heroJobs').JobId;
    armorKind?: 'iron' | 'cloth';
    /** v5：彩色专属的解锁条件：转职阶数与工坊等级（总表 §6.1）。 */
    unlockCondition?: { professionRank?: number; workshopLevel?: number; signatureUnlockId?: string };
    /** 固定特性/说明文案（彩色专属的绑定武将与特性类型写在这里）。 */
    description?: string;
    /**
     * v5：奇物的固定效果技能 id。奇物无品质、不可打造强化分解，但有一款专属的
     * 固定效果（产品基线 §4.7 E：兵书、医书、宝玉、印玺方向）。
     * 穿戴该奇物的武将把此技能挂进战斗技能表，团队类效果用 allAllies 目标。
     */
    fixedSkillId?: string;
    /** v5：奇物固定效果的一句话说明，装备详情页展示用；数值在 skill.json。 */
    fixedEffectDesc?: string;
    /** v4：固定解锁条件 id；留空表示普通打造即可。 */
    unlockId?: string;
    /** M4：奇物无品质（0）、不可打造/强化/分解，全档唯一。 */
    unique?: boolean;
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
    /** 同侧 Boss 被击倒时的怒吼联动（契约 battle §21）。 */
    enrageOnBossDowned?: { atkPermille: number };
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
    /** 被动技：装配时并入普攻效果，不占行动、不进技能列表。60 级分支被动用这个标记。 */
    passive?: boolean;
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

/** 职业分支的某一阶（30/60/90 级）。与 data.ProfessionStage 同形。 */
export interface DomainProfessionStage {
    rank: 1 | 2 | 3;
    level: number;
    skillId: string;
    name: string;
    desc: string;
    cost: { silver?: number; wood?: number; iron?: number; blueprint?: number; essence?: number };
    statBonus?: Partial<Record<'hp' | 'atk' | 'def' | 'spd', number>>;
}

/** 一条职业分支。30 级二选一，60/90 级沿分支进阶。 */
export interface DomainProfession {
    id: string;
    name: string;
    classId: string;
    slot: 'front' | 'back';
    stages: DomainProfessionStage[];
    respecCost: { silver?: number; wood?: number; iron?: number; blueprint?: number; essence?: number };
}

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
    professions: DomainProfession[];
    balance: DomainBalance;
    towerConfig: DomainTowerConfig;
    towerFloors: DomainTowerFloor[];
}
