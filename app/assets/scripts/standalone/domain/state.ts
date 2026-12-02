import type { DomainConfig, ResourceId } from './config';
import type { GameState, HeroState, ItemState, MapState } from './types';
import { RESOURCE_KEYS } from './utils';

export const SAVE_VERSION = 3;

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function nonnegativeInt(value: unknown): boolean {
    return Number.isInteger(value) && (value as number) >= 0;
}

/** 通用存档结构校验；表间引用由 createSession 再用配置校验。 */
export function validateGameState(value: unknown): value is GameState {
    if (!record(value)) return false;
    if (value.saveVersion !== SAVE_VERSION || typeof value.saveId !== 'string' || value.saveId.length === 0) return false;
    if (!nonnegativeInt(value.createdAt) || !nonnegativeInt(value.updatedAt) || !nonnegativeInt(value.lastProductionAt)) return false;
    if (!record(value.resources) || !record(value.productionRemainder)) return false;
    for (const key of RESOURCE_KEYS) {
        if (!nonnegativeInt(value.resources[key])) return false;
        if (!nonnegativeInt(value.productionRemainder[key])) return false;
    }
    if (!record(value.buildings) || !record(value.heroes) || !record(value.items) || !record(value.maps) || !record(value.settlements)) return false;
    if (!Array.isArray(value.formation) || !Array.isArray(value.knownBlueprintIds)) return false;
    const used = new Set<string>();
    for (const uid of value.formation) {
        if (uid !== null && typeof uid !== 'string') return false;
        if (typeof uid === 'string') {
            if (used.has(uid)) return false;
            used.add(uid);
        }
    }
    for (const raw of Object.values(value.heroes)) {
        if (!record(raw) || typeof raw.uid !== 'string' || typeof raw.heroId !== 'string') return false;
        if (!nonnegativeInt(raw.level) || !nonnegativeInt(raw.exp) || !nonnegativeInt(raw.promotion) || !record(raw.equipment)) return false;
        // injured 是 sg4c-3 新增的可选字段；存在时必须是 0~3 的整数。
        if (raw.injured !== undefined && (!nonnegativeInt(raw.injured) || (raw.injured as number) > 3)) return false;
    }
    for (const raw of Object.values(value.items)) {
        if (!record(raw) || typeof raw.uid !== 'string' || typeof raw.blueprintId !== 'string' || !nonnegativeInt(raw.enhanceLevel)) return false;
    }
    for (const raw of Object.values(value.maps)) {
        if (!record(raw) || typeof raw.unlocked !== 'boolean' || typeof raw.firstCleared !== 'boolean') return false;
        if (!nonnegativeInt(raw.bestScore) || !nonnegativeInt(raw.bestRounds)) return false;
    }
    if (!nonnegativeInt(value.nextItemSeq) || !nonnegativeInt(value.nextExpeditionSeq)) return false;
    if (!record(value.settings) || typeof value.settings.bgm !== 'boolean' || typeof value.settings.sfx !== 'boolean') return false;
    if (value.gridLog !== undefined) {
        if (!Array.isArray(value.gridLog)) return false;
        for (const entry of value.gridLog) {
            if (!record(entry) || !nonnegativeInt(entry.seq) || typeof entry.text !== 'string') return false;
            if (['move', 'resource', 'return', 'config', 'battle'].indexOf(entry.kind as string) < 0) return false;
        }
    }
    if (value.expedition !== null) {
        if (!record(value.expedition)) return false;
        const e = value.expedition;
        if (typeof e.id !== 'string' || typeof e.mapId !== 'string' || !nonnegativeInt(e.seed)) return false;
        if (!nonnegativeInt(e.nextNodeIndex) || !nonnegativeInt(e.attempt)) return false;
        // 网格远征的字段可选；存在时逐个校验，避免坏档混进状态。
        if (e.mode !== undefined && e.mode !== 'linear' && e.mode !== 'grid') return false;
        if (e.rations !== undefined && !nonnegativeInt(e.rations)) return false;
        if (e.stepsAfterEmpty !== undefined && (!nonnegativeInt(e.stepsAfterEmpty) || (e.stepsAfterEmpty as number) > 6)) return false;
        if (e.camps !== undefined && (!nonnegativeInt(e.camps) || (e.camps as number) > 3)) return false;
        if (e.load !== undefined && !nonnegativeInt(e.load)) return false;
        for (const slot of ['entry', 'pos'] as const) {
            const p = e[slot];
            if (p !== undefined) {
                if (!record(p) || !nonnegativeInt(p.x) || !nonnegativeInt(p.y)) return false;
            }
        }
        for (const bag of ['carried', 'secured'] as const) {
            const b = e[bag];
            if (b !== undefined) {
                if (!record(b)) return false;
                for (const amount of Object.values(b)) if (!nonnegativeInt(amount)) return false;
            }
        }
        for (const list of ['visited', 'visible', 'takenCells', 'clearedCells'] as const) {
            const arr = e[list];
            if (arr !== undefined && (!Array.isArray(arr) || arr.some((k) => typeof k !== 'string'))) return false;
        }
    }
    return true;
}

export function validateStateReferences(state: GameState, config: DomainConfig): string | null {
    const heroIds = new Set(config.heroes.map((h) => h.id));
    const itemIds = new Set(config.equipment.map((e) => e.id));
    if (state.formation.length !== config.balance.maxFormation) return 'formation.length';
    for (const building of config.buildings) {
        const level = state.buildings[building.id];
        if (!Number.isInteger(level) || level < 1 || level > building.levels.length) return `buildings.${building.id}`;
    }
    for (const resource of config.resources) {
        if (!nonnegativeInt(state.resources[resource.id])) return `resources.${resource.id}`;
    }
    const equipped = new Set<string>();
    for (const hero of Object.values(state.heroes)) {
        if (!heroIds.has(hero.heroId)) return `heroes.${hero.uid}.heroId`;
        if (hero.level < 1 || hero.level > config.balance.maxLevel) return `heroes.${hero.uid}.level`;
        for (const itemUid of Object.values(hero.equipment)) {
            if (!itemUid) continue;
            if (!state.items[itemUid]) return `heroes.${hero.uid}.equipment`;
            if (equipped.has(itemUid)) return `items.${itemUid}.duplicate`;
            equipped.add(itemUid);
        }
    }
    for (const uid of state.formation) if (uid !== null && !state.heroes[uid]) return 'formation.reference';
    for (const item of Object.values(state.items)) if (!itemIds.has(item.blueprintId)) return `items.${item.uid}.blueprintId`;
    return null;
}

export function createInitialState(config: DomainConfig, now: number): GameState {
    const resources = {} as Record<ResourceId, number>;
    for (const row of config.resources) resources[row.id] = row.initial;
    const buildings: Record<string, number> = {};
    for (const row of config.buildings) buildings[row.id] = 1;
    const heroes: Record<string, HeroState> = {};
    const formation: Array<string | null> = [];
    for (const heroId of config.balance.initialHeroIds) {
        const uid = `hero:${heroId}`;
        heroes[uid] = { uid, heroId, level: 1, exp: 0, promotion: 0, equipment: {} };
        formation.push(uid);
    }
    while (formation.length < config.balance.maxFormation) formation.push(null);
    const productionRemainder = {} as Record<ResourceId, number>;
    for (const key of RESOURCE_KEYS) productionRemainder[key] = 0;
    const maps: Record<string, MapState> = {};
    for (const map of config.maps) maps[map.id] = { unlocked: !map.unlock.bossMapId, firstCleared: false, bestScore: 0, bestRounds: 0 };
    const state: GameState = {
        saveVersion: SAVE_VERSION,
        saveId: `save-${now}`,
        createdAt: now,
        updatedAt: now,
        resources,
        productionRemainder,
        lastProductionAt: now,
        buildings,
        heroes,
        formation,
        items: {},
        knownBlueprintIds: [],
        maps,
        expedition: null,
        settlements: {},
        nextItemSeq: 1,
        nextExpeditionSeq: 1,
        settings: { bgm: true, sfx: true },
    };
    refreshMapUnlocks(state, config);
    return state;
}

export function refreshMapUnlocks(state: GameState, config: DomainConfig): void {
    for (const map of config.maps) {
        const unlock = map.unlock;
        const bossReady = !unlock.bossMapId || !!state.maps[unlock.bossMapId]?.firstCleared;
        const buildingReady = !unlock.buildingId || state.buildings[unlock.buildingId] >= (unlock.buildingLevel || 1);
        state.maps[map.id].unlocked = bossReady && buildingReady;
    }
}

export function resourceCapacities(state: GameState, config: DomainConfig): Record<ResourceId, number> {
    const warehouse = config.buildings.find((b) => b.id === 'warehouse');
    const level = warehouse ? warehouse.levels[state.buildings.warehouse - 1] : undefined;
    const capacities = {} as Record<ResourceId, number>;
    for (const row of config.resources) {
        capacities[row.id] = row.baseCapacity + (level?.capacity[row.id] || 0);
    }
    return capacities;
}

/** 供战斗装配与自动编队共用的纯整数属性公式。 */
export function heroStats(state: GameState, config: DomainConfig, hero: HeroState): { hp: number; atk: number; def: number; spd: number } {
    const row = config.heroes.find((h) => h.id === hero.heroId)!;
    const result = {
        hp: row.base.hp + row.growth.hp * (hero.level - 1),
        atk: row.base.atk + row.growth.atk * (hero.level - 1),
        def: row.base.def + row.growth.def * (hero.level - 1),
        spd: row.base.spd + row.growth.spd * (hero.level - 1),
    };
    const progression = config.progression.slice().sort((a, b) => a.level - b.level);
    const bonus = progression.slice(0, hero.promotion).reduce((sum, p) => sum + p.statBonusPermille, 0);
    for (const key of ['hp', 'atk', 'def', 'spd'] as const) result[key] = Math.floor(result[key] * (1000 + bonus) / 1000);
    for (const itemUid of Object.values(hero.equipment)) {
        if (!itemUid) continue;
        const item: ItemState = state.items[itemUid];
        const equipment = config.equipment.find((e) => e.id === item.blueprintId)!;
        const factor = 1000 + item.enhanceLevel * 100;
        result.hp += Math.floor(equipment.stats.hp * factor / 1000);
        result.atk += Math.floor(equipment.stats.atk * factor / 1000);
        result.def += Math.floor(equipment.stats.def * factor / 1000);
        result.spd += Math.floor(equipment.stats.spd * factor / 1000);
    }
    return result;
}

/**
 * 读档后的内容对账。配置表会随版本更新，旧档不能因为多了 / 少了一条内容就进不了游戏。
 * 这里只处理「能安全修复」的悬空引用；英雄与装备实例的悬空引用属于不可修复，
 * 由 validateStateReferences 交给存档引擎回退备份。
 * 返回是否发生过修改，调用方负责落盘。
 */
export function reconcileState(state: GameState, config: DomainConfig): boolean {
    let changed = false;
    const mapIds = new Set(config.maps.map((m) => m.id));

    for (const map of config.maps) {
        if (!state.maps[map.id]) {
            state.maps[map.id] = { unlocked: false, firstCleared: false, bestScore: 0, bestRounds: 0 };
            changed = true;
        }
    }
    for (const id of Object.keys(state.maps)) {
        if (!mapIds.has(id)) { delete state.maps[id]; changed = true; }
    }
    // 解锁只会从锁到开，不会反向：内容更新不该把玩家已经打过的图重新锁上。
    // 先记下旧档的解锁状态，重算补齐新图后再把原已解锁的恢复。
    const wasUnlocked = new Map(Object.keys(state.maps).map((id) => [id, state.maps[id].unlocked]));
    refreshMapUnlocks(state, config);
    for (const [id, unlocked] of wasUnlocked) {
        if (unlocked && !state.maps[id].unlocked) { state.maps[id].unlocked = true; changed = true; }
    }

    const eventIds = new Set(config.events.map((e) => e.id));
    const expedition = state.expedition;
    if (expedition) {
        const map = config.maps.find((m) => m.id === expedition.mapId);
        // 网格远征的进度由坐标决定，nextNodeIndex 不参与判定；线性远征才看节点索引。
        const dangling = expedition.mode === 'grid'
            ? !map
            || !!expedition.pendingEventId && !eventIds.has(expedition.pendingEventId)
            || !!expedition.pendingSettlementKey && !expedition.pendingNodeId
            : !map || !map.nodes[expedition.nextNodeIndex]
            || !!expedition.pendingNodeId && !(map?.nodes || []).some((n) => n.id === expedition.pendingNodeId)
            || !!expedition.pendingEventId && !eventIds.has(expedition.pendingEventId)
            || !!expedition.pendingSettlementKey && !expedition.pendingNodeId;
        if (dangling) { state.expedition = null; changed = true; }
    }

    const blueprintIds = new Set(config.equipment.map((e) => e.id));
    state.knownBlueprintIds = state.knownBlueprintIds.filter((id) => {
        if (blueprintIds.has(id)) return true;
        changed = true;
        return false;
    });
    const itemIds = new Set(Object.keys(state.items));
    for (const hero of Object.values(state.heroes)) {
        for (const slot of Object.keys(hero.equipment) as Array<keyof typeof hero.equipment>) {
            const uid = hero.equipment[slot];
            if (uid && !itemIds.has(uid)) { delete hero.equipment[slot]; changed = true; }
        }
    }
    for (const uid of Object.keys(state.items)) {
        if (blueprintIds.has(state.items[uid].blueprintId)) continue;
        for (const hero of Object.values(state.heroes)) {
            for (const slot of Object.keys(hero.equipment) as Array<keyof typeof hero.equipment>) {
                if (hero.equipment[slot] === uid) { delete hero.equipment[slot]; changed = true; }
            }
        }
        delete state.items[uid];
        changed = true;
    }
    const heroUids = new Set(Object.keys(state.heroes));
    state.formation = state.formation.map((uid) => {
        if (uid === null || heroUids.has(uid)) return uid;
        changed = true;
        return null;
    });

    const settlementKeys = Object.keys(state.settlements);
    if (settlementKeys.length > MAX_SETTLEMENTS) {
        for (const key of settlementKeys.slice(0, settlementKeys.length - MAX_SETTLEMENTS)) {
            delete state.settlements[key];
            changed = true;
        }
    }
    return changed;
}

/** 结算历史只用于幂等与审计摘要；超过这个数量旧记录会被裁掉，防止存档无限膨胀。 */
export const MAX_SETTLEMENTS = 300;
