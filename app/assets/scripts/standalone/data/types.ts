import type { BattleEffectSpec } from '../contract/battle';

export type ResourceId = 'silver' | 'food' | 'wood' | 'iron' | 'blueprint';
export type ResourceCost = Partial<Record<ResourceId, number>>;
/** 七槽（历史 seal 已归入 trinket）。 */
export type EquipmentSlot = 'weapon' | 'helmet' | 'armor' | 'leggings' | 'boots' | 'mount' | 'trinket';

export interface Stats {
    hp: number;
    atk: number;
    def: number;
    spd: number;
}

export interface ClassRow {
    id: string;
    name: string;
    role: string;
    defaultSlot: 'front' | 'back';
    autoBehavior: 'front' | 'lowestHp' | 'current' | 'support';
    manualDirection: string;
}

export interface HeroRow {
    id: string;
    name: string;
    artId: string;
    camp: '蜀' | '魏' | '吴';
    classId: string;
    jobId: import('../contract/heroJobs').JobId;
    weaponForm: string;
    basicName?: string;
    weaponTitle?: string;
    acquire: 'initial' | 'tavern';
    requiredTavernLevel: number;
    recruitCost: ResourceCost;
    /** v4：固定资质 1 三流 / 2 二流 / 3 一流 / 4 绝世 / 5 封神。 */
    aptitudeTier?: 1 | 2 | 3 | 4 | 5;
    /** v4：绝世/封神招募的额外精髓费用。 */
    essenceCost?: number;
    base: Stats;
    growth: Stats;
    basicSkillId: string;
    manualSkillId: string;
    /** 开场能量，千分比。缺省 0；与战斗线 sg2a-3 的单位级参数同名同义。 */
    startEnergy?: number;
    /** 该单位获得能量的倍率，千分比；1000 表示不变。缺省 1000。 */
    energyGainPermille?: number;
}

export interface BuildingLevel {
    level: number;
    cost: ResourceCost;
    productionPerHour: ResourceCost;
    capacity: ResourceCost;
    recruitSlots: number;
    forgeQuality: number;
}

export interface BuildingRow {
    id: string;
    name: string;
    levels: BuildingLevel[];
}

export interface ResourceRow {
    id: ResourceId;
    name: string;
    baseCapacity: number;
    initial: number;
}

export interface MapUnlock {
    bossMapId?: string;
    buildingId?: string;
    buildingLevel?: number;
}

export interface MapNode {
    firstClearHpPermille?: number;
    id: string;
    kind: 'battle' | 'elite' | 'event' | 'chest' | 'boss';
    enemyIds: string[];
    reward: ResourceCost;
    blueprintIds: string[];
    exp: number;
}

/** 网格格子的类型。sg4c-1 契约 §2.2 定稿，取枚举外的值时校验器拒绝。 */
export type GridCellType =
    | 'empty' | 'battle' | 'elite' | 'event' | 'chest' | 'mine' | 'herb'
    | 'forage' | 'quest' | 'boss' | 'entry' | 'hidden' | 'gate' | 'wind' | 'fireShip';

export interface GridCell {
    x: number;
    y: number;
    type: GridCellType;
    /** 战斗/事件格引用的线性节点 id，让战斗与事件结算复用现有会话 API。 */
    nodeId?: string;
    /** gate 格的门槛，缺省表示无门槛。 */
    gate?: { stat: 'str' | 'int' | 'dex'; required: number; requiresFlag?: string };
    /** 踩上该格后写入远征 flags 的令牌键。 */
    flagOnTake?: string;
    /** 踩上该格时先移除的令牌键（赤壁风向台清掉对立风向）。 */
    flagClears?: string[];
    /** 已揭示格的显示名（风向台/火船用它标明内容）。 */
    name?: string;
    /** battle/elite/boss 格的敌人组；与 nodes 里的敌人组同结构。 */
    enemyIds?: string[];
    /** 格子奖励：允许 ingredient（食材只在探索里存在，不是城池资源）。 */
    reward?: ResourceCost & { ingredient?: number };
    blueprintIds?: string[];
    /** 固定事件 id；event 格按种子从 grid.eventPool 取，本字段缺省。 */
    eventId?: string;
    /** hidden 格揭示后的真实类型；缺省为 empty。 */
    revealsAs?: GridCellType;
    /** P5：被指定战斗格锁住，击败该格后本格才可翻开。 */
    lockedBy?: { x: number; y: number };
    /** M4：固定唯一奇物的来源格（quality=0 / unique=true 的装备 id）；回城与读档不重复获得。 */
    uniqueItemId?: string;
    exp?: number;
}

export interface GridMap {
    width: number;
    height: number;
    /** 手工固定的格子；未列出的坐标是扰动空地。 */
    cells: GridCell[];
    /** 扰动空地时允许出现的类型及相对权重，键为 GridCellType。 */
    shufflePool: Partial<Record<GridCellType, number>>;
    /** event 格按种子从本池取事件。 */
    eventPool: string[];
}

/** P5 试炼塔单层模板。1500 层结构由 15 重天规则生成；内容表只配已开放层。 */
export interface TowerFloorRow {
    floor: number;
    name: string;
    realm: number;
    kind: 'normal' | 'elite' | 'boss';
    seed: number;
    firstClearReward: ResourceCost;
    firstClearBlueprintIds: string[];
    firstClearExp: number;
    chestReward: ResourceCost;
    chestBlueprintIds: string[];
    chestExp: number;
    grid: GridMap;
}

export interface TowerConfigRow {
    guardTrials?: Array<{ floor: number; hpPercent: number; atkPercent: number; enemyIds: string[]; sentries?: string[]; hint: string; goals?: Array<{ id: string; name: string }> }>;
    eliteSteps?: Array<{ floor: number; hpPercent: number; atkPercent: number }>;
    id: string;
    maxFloor: number;
    realms: number;
    floorsPerRealm: number;
    eliteEvery: number;
    bossEvery: number;
    layoutRevision: number;
}

export interface MapRow {
    estate?: { name: string; civil: 'silver' | 'wood'; military: 'food' | 'iron'; amount: number };
    weaponJade?: { name: string; stat: 'hp' | 'atk' | 'def' | 'spd'; value: number };
    id: string;
    name: string;
    order: number;
    /** 推荐等级写在表里，测量脚本与界面都读它，不写死在测试代码里。 */
    recommendedLevel: number;
    recommendedPower: number;
    foodCost: number;
    unlock: MapUnlock;
    bossEnemyId: string;
    nodes: MapNode[];
    /** 网格布局。sg4c 之前的表没有此字段，领域层据此判断走线性还是网格。 */
    grid?: GridMap;
    /** M4：主目标/全探索文案与机制说明，缺省由 Boss 派生。 */
    objective?: {
        main: { text: string; hint: string; kind: 'boss' | 'quest' | 'reach'; target?: string };
        full: { text: string };
        mechanic?: { name: string; text: string };
    };
}

export interface EventOption {
    id: string;
    label: string;
    cost: ResourceCost;
    reward: ResourceCost;
    blueprintIds: string[];
    exp: number;
    /** M4：事件选项固定产出的唯一奇物 id。 */
    uniqueItemId?: string;
}

export interface EventRow {
    id: string;
    mapId: string;
    template: 'refugees' | 'caravan' | 'supplies' | 'ambush' | 'artisan' | 'intel';
    title: string;
    text: string;
    options: EventOption[];
}

export interface EquipmentRow {
    id: string;
    name: string;
    slot: EquipmentSlot;
    /** 0 表示无品质（唯一奇物）；普通装备 1 白 2 蓝 3 紫 4 橙 5 红 6 彩。 */
    quality: number;
    stats: Stats;
    sourceMapId: string;
    forgeCost: ResourceCost;
    enhanceBaseCost: ResourceCost;
    decomposeReward: ResourceCost;
    /** M4：唯一奇物，全档一件；不进随机池、不可分解、不可强化。 */
    unique?: boolean;
    /** M4：永久唯一索引 id；奇物与彩色专属共用。 */
    equipmentId?: string;
    /** v5：彩色专属装备绑定的武将 id（绝世/封神的绑定武器与战马）。 */
    ownerHeroId?: string;
    weaponKind?: import('../contract/heroJobs').JobId;
    armorKind?: 'iron' | 'cloth';
    /** v5：彩色专属的解锁条件：转职阶数与工坊等级（总表 §6.1）。 */
    unlockCondition?: { professionRank?: number; workshopLevel?: number; signatureUnlockId?: string };
    /** 固定特性/说明文案（彩色专属的绑定武将与特性类型写在这里）。 */
    description?: string;
}

export interface EnemyRow {
    id: string;
    name: string;
    mapId: string;
    artId: string;
    kind: 'normal' | 'elite' | 'boss';
    stats: Stats;
    basicSkillId: string;
    skillIds: string[];
    /** 开场能量，千分比。Boss 靠它把蓄力机制带进首战，缺省 0。 */
    startEnergy?: number;
    /** 获得能量的倍率，千分比；1000 表示不变。缺省 1000。 */
    energyGainPermille?: number;
    /** 同侧 Boss 被击倒时的怒吼联动（2026-12-10）。见 contract/battle.ts BattleUnitSpec。 */
    enrageOnBossDowned?: { atkPermille: number };
}

export interface ProgressionRow {
    id: string;
    level: number;
    cost: ResourceCost;
    statBonusPermille: number;
    skillBonusPermille: number;
}

export interface BalanceRow {
    id: string;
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
    /** 以下为 sg4c 网格探索常量，全部可选：旧表缺字段时领域层用 GRID_DEFAULTS 兜底。 */
    visionRadius?: number;
    torchVisionRadius?: number;
    rationGraceSteps?: number;
    maxCamps?: number;
    carryCapacity?: number;
    rationsPerFood?: number;
    foodPerRation?: number;
    rationsPerIngredient?: number;
    foodPerIngredient?: number;
    gridItemWeights?: Partial<Record<string, number>>;
    initialScrolls?: number;
    herbInitial?: number;
    gateStatMap?: { str: string; int: string; dex: string };
    maxGridLog?: number;
    /** 行动间隔基准 tick，由内容线填进 BattleInit（sg4c-3）。 */
    baseActionIntervalTicks?: number;
}

/** 效果联合由战斗线的 sgcity-battle.md 定稿，数据层只保留接缝形状。 */
export type SkillTargetRule =
    | 'currentTarget'
    | 'frontEnemy'
    | 'lowestHpEnemy'
    | 'backEnemy'
    | 'randomEnemy'
    | 'lowestHpAlly'
    | 'allAllies'
    | 'allEnemies'
    | 'self';

export type SkillAutoMode = 'basicAttack' | 'autoCast';

export interface SkillPhaseRow {
    index: number;
    hpPermille: number;
    label?: string;
}

export interface SkillChargeRow {
    ticks: number;
    releaseEffects?: BattleEffectSpec[];
}

export interface SkillRow {
    id: string;
    name: string;
    manual: boolean;
    energyCost: number;
    cooldownTicks: number;
    effects: BattleEffectSpec[];
    auto?: SkillAutoMode;
    target?: SkillTargetRule;
    intervalTicks?: number;
    autoEnergyThreshold?: number;
    priority?: number;
    phase?: number;
    phaseTable?: SkillPhaseRow[];
    charge?: SkillChargeRow;
    /**
     * 被动技：装配时并入普攻的效果，不占行动、不进技能列表。
     * 60 级分支被动用这个标记。
     */
    passive?: boolean;
}

/** 转职费用。银两与材料走资源池，精髓走钱包（WalletState.essence）。 */
export interface ProfessionCost {
    silver?: number;
    wood?: number;
    iron?: number;
    blueprint?: number;
    essence?: number;
}

/** 职业分支的某一阶（30/60/90 级）。 */
export interface ProfessionStage {
    /** 1 = 30 级分支主动技，2 = 60 级分支被动，3 = 90 级终阶主动技。 */
    rank: 1 | 2 | 3;
    /** 该阶要求的等级。 */
    level: number;
    /** 技能 id。rank 2 的技能是被动，rank 1/3 是手动技。 */
    skillId: string;
    name: string;
    desc: string;
    cost: ProfessionCost;
    /** rank 2 被动给的属性加成（千分比）。 */
    statBonus?: Partial<Record<'hp' | 'atk' | 'def' | 'spd', number>>;
}

/** 一条职业分支。同一基础职业下有两条分支，30 级二选一。 */
export interface ProfessionRow {
    id: string;
    name: string;
    /** 基础职业 id，与 class.json 的 id 一致。 */
    classId: string;
    /** 推荐站位。 */
    slot: 'front' | 'back';
    stages: ProfessionStage[];
    /** 职业重修费用：保留等级、经验、资质与装备，只换分支。 */
    respecCost: ProfessionCost;
}

export interface SgcityTables {
    class: ClassRow[];
    hero: HeroRow[];
    building: BuildingRow[];
    resource: ResourceRow[];
    map: MapRow[];
    event: EventRow[];
    equipment: EquipmentRow[];
    enemy: EnemyRow[];
    progression: ProgressionRow[];
    balance: BalanceRow[];
    skill?: SkillRow[];
    profession?: ProfessionRow[];
    towerConfig?: TowerConfigRow[];
    towerFloor?: TowerFloorRow[];
}

export interface LoadedSgcityConfig {
    classes: ClassRow[];
    heroes: HeroRow[];
    buildings: BuildingRow[];
    resources: ResourceRow[];
    maps: MapRow[];
    events: EventRow[];
    equipment: EquipmentRow[];
    enemies: EnemyRow[];
    progression: ProgressionRow[];
    skills: SkillRow[];
    professions: ProfessionRow[];
    balance: BalanceRow;
    towerConfig: TowerConfigRow;
    towerFloors: TowerFloorRow[];
}

export interface ValidationError {
    table: string;
    rowId: string;
    field: string;
    message: string;
}
