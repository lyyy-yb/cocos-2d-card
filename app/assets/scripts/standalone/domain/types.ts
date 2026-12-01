import type { BattleInit, BattleSummary, BattleEngine, TimedCommand } from '../contract/battle';
import type { StatePersistence } from '../contract/persistence';
import type { DomainConfig, EquipmentSlot, ResourceBag, ResourceId } from './config';

export type Result<T> = { ok: true; value: T } | {
    ok: false;
    code: string;
    message: string;
    missing?: Record<string, number>;
};

export interface HeroState {
    uid: string;
    heroId: string;
    level: number;
    exp: number;
    promotion: number;
    equipment: Partial<Record<EquipmentSlot, string>>;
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

export interface ExpeditionState {
    id: string;
    mapId: string;
    seed: number;
    nextNodeIndex: number;
    attempt: number;
    pendingNodeId: string | null;
    pendingEventId: string | null;
    pendingSettlementKey: string | null;
}

export interface SettlementState {
    outcome: 'win' | 'lose' | 'timeout';
    checksum: number;
}

export interface GameState {
    saveVersion: 2;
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
    settings: { bgm: boolean; sfx: boolean };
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
    kind: 'battle' | 'elite' | 'event' | 'chest' | 'boss';
    settlementKey?: string;
    eventId?: string;
    completed: boolean;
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
