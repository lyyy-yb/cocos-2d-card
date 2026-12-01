import type { BattleEffectSpec } from '../contract/battle';

export type ResourceId = 'silver' | 'food' | 'wood' | 'iron' | 'blueprint';
export type ResourceCost = Partial<Record<ResourceId, number>>;
export type EquipmentSlot = 'weapon' | 'armor' | 'seal';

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
    acquire: 'initial' | 'tavern';
    requiredTavernLevel: number;
    recruitCost: ResourceCost;
    base: Stats;
    growth: Stats;
    basicSkillId: string;
    manualSkillId: string;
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
    id: string;
    kind: 'battle' | 'elite' | 'event' | 'chest' | 'boss';
    enemyIds: string[];
    reward: ResourceCost;
    blueprintIds: string[];
    exp: number;
}

export interface MapRow {
    id: string;
    name: string;
    order: number;
    recommendedPower: number;
    foodCost: number;
    unlock: MapUnlock;
    bossEnemyId: string;
    nodes: MapNode[];
}

export interface EventOption {
    id: string;
    label: string;
    cost: ResourceCost;
    reward: ResourceCost;
    blueprintIds: string[];
    exp: number;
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
    quality: number;
    stats: Stats;
    sourceMapId: string;
    forgeCost: ResourceCost;
    enhanceBaseCost: ResourceCost;
    decomposeReward: ResourceCost;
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
    balance: BalanceRow;
}

export interface ValidationError {
    table: string;
    rowId: string;
    field: string;
    message: string;
}
