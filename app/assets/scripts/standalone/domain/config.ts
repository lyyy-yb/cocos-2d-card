import type {
    BattleAutoMode,
    BattleChargeSpec,
    BattleEffectSpec,
    BattlePhaseSpec,
    BattleTargetRule,
} from '../contract/battle';

export type ResourceId = 'silver' | 'food' | 'wood' | 'iron' | 'blueprint';
export type ResourceBag = Partial<Record<ResourceId, number>>;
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

export interface DomainMap {
    id: string;
    order: number;
    foodCost: number;
    unlock: { bossMapId?: string; buildingId?: string; buildingLevel?: number };
    bossEnemyId: string;
    nodes: DomainMapNode[];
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
    balance: DomainBalance;
}
