import { validStyle } from './fieldTactics';
import { isTowerUnlocked } from './tower';
import { equipProblem, migrateJobGear } from './weaponRules';
import type { DomainConfig, ResourceId } from './config';
import type {
    AptitudeTier, GameState, HeroState, ItemState, MapState, SettingsState, SquadPreset,
    TavernState, TowerState, TrackedGoal,
} from './types';
import { RESOURCE_KEYS } from './utils';
import { professionStatBonus } from './professionStats';
import { createGuideState, isGuideState } from './guide';

export const SAVE_VERSION = 5;
export const SQUAD_IDS = ['squad-1', 'squad-2', 'squad-3'] as const;

/** P1 追踪目标形状校验；null/undefined 表示未追踪。 */
export function isTrackedGoal(value: unknown): value is TrackedGoal {
    return record(value)
        && typeof value.blueprintId === 'string' && value.blueprintId.length > 0
        && typeof value.name === 'string'
        && typeof value.sourceLabel === 'string';
}

export const DEFAULT_SETTINGS: SettingsState = {
    bgm: true,
    sfx: true,
    bgmVolume: 80,
    sfxVolume: 90,
    mapSpeed: 1,
    defaultBattleSpeed: 1,
    damageNumbers: true,
    shake: true,
    reduceMotion: false,
    largeFont: false,
    colorAssist: false,
    pauseOnTarget: true,
    confirmNormalEnhance: true,
    resettableGuide: true,
};

/** 人物固定资质：优先读武将表 v4 字段，缺省按旧档兜底为三流。 */
export function aptitudeOf(config: DomainConfig, heroId: string): AptitudeTier {
    const row = config.heroes.find((h) => h.id === heroId);
    const tier = (row as { aptitudeTier?: AptitudeTier } | undefined)?.aptitudeTier;
    return tier && tier >= 1 && tier <= 5 ? tier : 1;
}

/** 空酒馆：首次进入或迁移时由领域层生成第一组候选。 */
export function emptyTavern(now: number): TavernState {
    return {
        candidates: [],
        groupNo: 0,
        manualRefreshCount: 0,
        lastAutoRefreshDate: '',
        pityCount: 0,
        lowPity: 0, highPity: 0,
        rngState: 0,
        recruitedCandidateIds: [],
    };
}

export function emptyTower(): TowerState {
    return {
        maxUnlocked: 0,
        maxCleared: 0,
        floors: {},
        floorRun: null,
        layoutVersion: 1,
        lastFailedFloor: null,
        resumeFloor: 1,
        sweepCursor: null,
        pendingSettlementKey: null,
    };
}

function emptySquads(config: DomainConfig, initialUids: string[]): SquadPreset[] {
    const size = config.balance.maxFormation;
    const blank = (): Record<string, never> => ({});
    const first: SquadPreset = {
        id: SQUAD_IDS[0], name: '主队',
        slots: initialUids.slice(0, size).concat(new Array(Math.max(0, size - initialUids.length)).fill(null)),
        tactics: blank(), expectedEquipment: blank(), autoMode: {},
    };
    return [first, ...SQUAD_IDS.slice(1).map((id, i) => ({
        id, name: `编队 ${i + 2}`, slots: new Array(size).fill(null),
        tactics: blank(), expectedEquipment: blank(), autoMode: {},
    }))];
}

/** 实际结算传入参战成员，详情页用当前健康首发作估计。 */
export function reserveCap(state: Readonly<GameState>, config: DomainConfig, participants?: readonly string[]): number {
    const levels: number[] = [];
    for (const uid of participants ?? state.formation) {
        const hero = uid && state.heroes[uid];
        if (hero && (participants || !hero.injured)) levels.push(hero.level);
    }
    if (!levels.length) return 1;
    levels.sort((a, b) => a - b);
    const median = Math.floor((levels[Math.floor((levels.length - 1) / 2)] + levels[Math.floor(levels.length / 2)]) / 2);
    return Math.max(1, Math.min(config.balance.maxLevel, median - 1));
}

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
    if (value.productionFraction !== undefined && (!record(value.productionFraction)
        || Object.values(value.productionFraction).some(v => !nonnegativeInt(v) || (v as number) >= 14400))) return false;
    for (const key of RESOURCE_KEYS) {
        if (!nonnegativeInt(value.resources[key])) return false;
        if (!nonnegativeInt(value.productionRemainder[key])) return false;
    }
    if (!record(value.buildings) || !record(value.heroes) || !record(value.items) || !record(value.maps) || !record(value.settlements)) return false;
    const battle = value.lastEncounter;
    if (battle !== undefined && (!record(battle) || typeof battle.mapId !== 'string' || typeof battle.nodeId !== 'string'
        || !nonnegativeInt(battle.seed) || !nonnegativeInt(battle.attempt) || typeof battle.grid !== 'boolean'
        || typeof battle.cleared !== 'boolean' || (battle.cell !== undefined && typeof battle.cell !== 'string')
        || !Array.isArray(battle.flags) || !battle.flags.every(flag => typeof flag === 'string'))) return false;
    if (value.traineeUid !== undefined && (typeof value.traineeUid !== 'string' || !value.heroes[value.traineeUid])) return false;
    if (value.enhancementRefund !== undefined && (!record(value.enhancementRefund)
        || !nonnegativeInt(value.enhancementRefund.silver) || !nonnegativeInt(value.enhancementRefund.iron))) return false;
    if (value.recruitedCount !== undefined && !nonnegativeInt(value.recruitedCount)) return false;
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
        if (raw.recoverySince !== undefined && !nonnegativeInt(raw.recoverySince)) return false;
        if (raw.weaponJadeMapId !== undefined && typeof raw.weaponJadeMapId !== 'string') return false;
        if (raw.slotLevels !== undefined && (!record(raw.slotLevels) || Object.entries(raw.slotLevels)
            .some(([slot, n]) => !['weapon','armor','helmet','boots','leggings','mount','trinket'].includes(slot)
                || !nonnegativeInt(n) || (n as number) > 20))) return false;
        // v4 资质存在时必须是 1~5 的整数。
        if (raw.aptitudeTier !== undefined && (!nonnegativeInt(raw.aptitudeTier) || (raw.aptitudeTier as number) < 1 || (raw.aptitudeTier as number) > 5)) return false;
    }
    for (const raw of Object.values(value.items)) {
        if (!record(raw) || typeof raw.uid !== 'string' || typeof raw.blueprintId !== 'string' || !nonnegativeInt(raw.enhanceLevel)) return false;
        if ((raw.enhanceLevel as number) > 20) return false;
        if (raw.affixes !== undefined) {
            if (!Array.isArray(raw.affixes) || raw.affixes.length > 2) return false;
            for (const affix of raw.affixes) {
                if (!record(affix) || ['hp', 'atk', 'def', 'spd'].indexOf(affix.stat as string) < 0 || !nonnegativeInt(affix.value)) return false;
            }
        }
    }
    for (const raw of Object.values(value.maps)) {
        if (!record(raw) || typeof raw.unlocked !== 'boolean' || typeof raw.firstCleared !== 'boolean') return false;
        if (!nonnegativeInt(raw.bestScore) || !nonnegativeInt(raw.bestRounds)) return false;
    }
    if (!nonnegativeInt(value.nextItemSeq) || !nonnegativeInt(value.nextExpeditionSeq)) return false;
    if (!record(value.settings) || typeof value.settings.bgm !== 'boolean' || typeof value.settings.sfx !== 'boolean') return false;
    // v4 结构：缺失时由迁移/对账补齐，这里只校验已存在的形状。
    if (value.squads !== undefined) {
        if (!Array.isArray(value.squads)) return false;
        for (const squad of value.squads) {
            if (!record(squad) || typeof squad.id !== 'string' || typeof squad.name !== 'string') return false;
            if (!Array.isArray(squad.slots)) return false;
            if (!record(squad.tactics) || !record(squad.expectedEquipment) || !record(squad.autoMode)) return false;
            // 每套方案内部同一武将不能重复；不同方案可共用同一武将（预设互不干扰）。
            const usedInSquad = new Set<string>();
            for (const uid of squad.slots) {
                if (uid !== null && typeof uid !== 'string') return false;
                if (typeof uid === 'string') {
                    if (usedInSquad.has(uid)) return false;
                    usedInSquad.add(uid);
                }
            }
        }
    }
    if (value.activeSquadId !== undefined && typeof value.activeSquadId !== 'string') return false;
    if (value.essence !== undefined && !nonnegativeInt(value.essence)) return false;
    if (value.essenceLedger !== undefined && !Array.isArray(value.essenceLedger)) return false;
    if (value.tavern !== undefined) {
        if (!record(value.tavern) || !Array.isArray(value.tavern.candidates)) return false;
    }
    if (value.tower !== undefined) {
        if (!record(value.tower) || !record(value.tower.floors)) return false;
    }
    if (value.ownedUniqueEquipment !== undefined && !Array.isArray(value.ownedUniqueEquipment)) return false;
    if (value.signatureUnlocks !== undefined && !Array.isArray(value.signatureUnlocks)) return false;
    if (value.gridLog !== undefined) {
        if (!Array.isArray(value.gridLog)) return false;
        for (const entry of value.gridLog) {
            if (!record(entry) || !nonnegativeInt(entry.seq) || typeof entry.text !== 'string') return false;
            if (['move', 'resource', 'return', 'config', 'battle'].indexOf(entry.kind as string) < 0) return false;
        }
    }
    // 引导进度（可选字段）：存在时形状要对，未知步骤 id 视为坏档。
    if (value.guide !== undefined && !isGuideState(value.guide)) return false;
    // 追踪目标（可选字段）：null/未定义为未追踪；存在时形状要对，避免坏档混进城门展示。
    if (value.trackedGoal !== undefined && value.trackedGoal !== null && !isTrackedGoal(value.trackedGoal)) return false;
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
        for (const list of ['visited', 'visible', 'takenCells', 'clearedCells', 'flags'] as const) {
            const arr = e[list];
            if (arr !== undefined && (!Array.isArray(arr) || arr.some((k) => typeof k !== 'string'))) return false;
        }
    }
    return true;
}

export function validateStateReferences(state: GameState, config: DomainConfig): string | null {
    const heroIds = new Set(config.heroes.map((h) => h.id));
    const itemIds = new Set(config.equipment.map((e) => e.id));
    // 六位置是 P2 新口径；旧四位置档由存档引擎补齐后再交给领域层校验。
    if (state.formation.length < 4 || state.formation.length > config.balance.maxFormation) return 'formation.length';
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
    // v4：三套方案的英雄/装备/战术引用全部要能解析。
    for (const squad of state.squads) {
        for (const uid of squad.slots) if (uid !== null && !state.heroes[uid]) return `squads.${squad.id}.hero`;
        for (const expected of Object.values(squad.expectedEquipment)) {
            for (const itemUid of Object.values(expected)) {
                if (itemUid && !state.items[itemUid]) return `squads.${squad.id}.equipment`;
            }
        }
    }
    if (state.squads.length > 0 && !state.squads.some((s) => s.id === state.activeSquadId)) return 'squads.active';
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
        const row = config.heroes.find((h) => h.id === heroId);
        heroes[uid] = {
            uid, heroId, level: 1, exp: 0, promotion: 0, equipment: {},
            aptitudeTier: aptitudeOf(config, heroId),
            professionId: row?.classId,
            professionRank: 0,
        };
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
        weaponJobsMigrated: true,
        knownBlueprintIds: config.equipment.filter(row => row.quality === 1).map(row => row.id),
        maps,
        expedition: null,
        settlements: {},
        nextItemSeq: 1,
        nextExpeditionSeq: 1,
        settings: { ...DEFAULT_SETTINGS },
        guide: createGuideState(),

        squads: emptySquads(config, formation.filter((u): u is string => u !== null)),
        activeSquadId: SQUAD_IDS[0],
        essence: 0,
        essenceLedger: [],
        tavern: emptyTavern(now),
        workshop: { forgeExp: 0, proficiencyLevel: 1, totalForged: 0, rngState: 0 },
        manor: { workers: {}, changedAt: now },
        tower: emptyTower(),
        quests: { completed: [], claimed: [] },
        collection: { discovered: [], claimed: [] },
        ownedUniqueEquipment: [],
        signatureUnlocks: [],
        nextEssenceSeq: 1,
        trackedGoal: null,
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

/** 首通前普通与精英网格战的练兵上限。 */
export function trainingLimit(mapId: string): number {
    return ({'map-05':18, 'map-06':26, 'map-07':34, 'map-08':40} as Record<string, number>)[mapId] ?? 0;
}

export function towerEssence(kind: string): number {
    return kind === 'boss' ? 10 : kind === 'elite' ? 3 : 0;
}

export function heroPower(config: DomainConfig, hero: HeroState, state: Readonly<GameState>): number {
    const stats = heroStats(state, config, hero);
    return stats.hp + stats.atk * 10 + stats.def * 8 + stats.spd * 4;
}

export function armorCounts(state: GameState, config: DomainConfig, hero: HeroState): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const slot of ['helmet', 'armor', 'leggings', 'boots'] as const) {
        const uid = hero.equipment[slot];
        if (!uid) continue;
        const id = config.equipment.find(row => row.id === state.items[uid]?.blueprintId && row.slot === slot)?.setId;
        if (id) counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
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
    // 60 级分支被动给的属性加成（千分比）。未到 60 级时全为 0。
    const profBonus = professionStatBonus(config, hero);
    const progression = config.progression.slice().sort((a, b) => a.level - b.level);
    const bonus = progression.slice(0, hero.promotion).reduce((sum, p) => sum + p.statBonusPermille, 0);
    for (const key of ['hp', 'atk', 'def', 'spd'] as const) result[key] = Math.floor(result[key] * (1000 + bonus) / 1000);
    // 分支被动加成：与进阶加成叠加，不覆盖。
    for (const key of ['hp', 'atk', 'def', 'spd'] as const) {
        if (profBonus[key] === 0) continue;
        result[key] = Math.floor(result[key] * (1000 + profBonus[key]) / 1000);
    }
    for (const itemUid of Object.values(hero.equipment)) {
        if (!itemUid) continue;
        const item: ItemState = state.items[itemUid];
        if (!item) continue;
        const equipment = config.equipment.find((e) => e.id === item.blueprintId);
        if (!equipment) continue;
        const factor = 1000 + (equipment.quality === 0 ? 0 : hero.slotLevels?.[equipment.slot] ?? 0) * 50;
        result.hp += Math.floor(equipment.stats.hp * factor / 1000);
        result.atk += Math.floor(equipment.stats.atk * factor / 1000);
        result.def += Math.floor(equipment.stats.def * factor / 1000);
        result.spd += Math.floor(equipment.stats.spd * factor / 1000);
        // v4：两条词条直接加到最终属性。
        for (const affix of item.affixes ?? []) result[affix.stat] += affix.value;
    }
    for (const [id, count] of Object.entries(armorCounts(state, config, hero))) {
        if (count < 2) continue;
        if (id === 'SET-POZHEN') {
            result.atk = Math.floor(result.atk * 112 / 100);
            continue;
        }
        if (id === 'SET-JIANSHOU') {
            result.def = Math.floor(result.def * 120 / 100);
            continue;
        }
        if (id === 'SET-JIFENG') {
            result.spd = Math.floor(result.spd * 115 / 100);
            continue;
        }
        if (id === 'SET-YIYONG') {
            result.hp = Math.floor(result.hp * 1100 / 1000);
            result.def = Math.floor(result.def * 1100 / 1000);
            continue;
        }
        if (id === 'SET-YOULIE') {
            result.spd = Math.floor(result.spd * 1100 / 1000);
            continue;
        }
        if (id === 'SET-RENXIN') continue;
        if (id === 'SET-CHIBI' || id === 'SET-HUANYING') result.spd = Math.floor(result.spd * 112 / 100);
        if (id === 'SET-WUSHUANG') result.atk = Math.floor(result.atk * 115 / 100);
        if (id === 'SET-BUMIE') result.hp = Math.floor(result.hp * 118 / 100);
        if (id === 'SET-ZHENGUO') {
            result.atk = Math.floor(result.atk * 110 / 100);
            result.def = Math.floor(result.def * 112 / 100);
        }
    }
    // 只在武器在手时生效，固定加成不被强化、进阶或套装乘算。
    if (hero.weaponJadeMapId && hero.equipment.weapon && state.items[hero.equipment.weapon]) {
        const jade = config.maps.find(m => m.id === hero.weaponJadeMapId)?.weaponJade;
        if (jade) result[jade.stat] += jade.value;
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
        if (!mapIds.has(id)) { delete state.maps[id]; changed = true; continue; }
        const town = state.maps[id];
        if (town.decree !== undefined && (!town.firstCleared || !config.maps.find(m => m.id === id)?.estate
            || (town.decree !== 'civil' && town.decree !== 'military'))) {
            delete town.decree;
            changed = true;
        }
    }
    // 旧档未镶嵌。地图被撤回、未首通或重复占用时，只修正无效分配。
    const assignedJades = new Set<string>();
    for (const hero of Object.values(state.heroes)) {
        const id = hero.weaponJadeMapId;
        if (id === undefined) continue;
        if (!assignedJades.has(id) && config.maps.some(m => m.id === id && m.weaponJade) && state.maps[id]?.firstCleared) {
            assignedJades.add(id);
        } else {
            delete hero.weaponJadeMapId;
            changed = true;
        }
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

    // ---- v4 结构补齐（幂等）：迁移后或对账时缺字段就补默认，不吞已有进度 ----
    if (!Array.isArray(state.squads) || state.squads.length === 0) {
        state.squads = emptySquads(config, state.formation.filter((u): u is string => u !== null));
        changed = true;
    } else {
        const size = config.balance.maxFormation;
        for (const squad of state.squads) {
            if (!Array.isArray(squad.slots)) { squad.slots = new Array(size).fill(null); changed = true; }
            if (squad.slots.length !== size) {
                squad.slots = squad.slots.slice(0, size);
                while (squad.slots.length < size) squad.slots.push(null);
                changed = true;
            }
            if (!record(squad.tactics)) { squad.tactics = {}; changed = true; }
            if (!record(squad.expectedEquipment)) { squad.expectedEquipment = {}; changed = true; }
            if (squad.arrayStyle !== undefined && !validStyle(squad.arrayStyle)) {
                delete squad.arrayStyle;
                changed = true;
            }
            if (!record(squad.autoMode)) { squad.autoMode = {}; changed = true; }
            squad.slots = squad.slots.map((uid) => {
                if (uid === null || heroUids.has(uid)) return uid;
                changed = true;
                return null;
            });
        }
        while (state.squads.length < SQUAD_IDS.length) {
            const i = state.squads.length;
            state.squads.push({
                id: SQUAD_IDS[i], name: `编队 ${i + 1}`,
                slots: new Array(size).fill(null), tactics: {}, expectedEquipment: {}, autoMode: {},
            });
            changed = true;
        }
    }
    if (SQUAD_IDS.indexOf(state.activeSquadId as typeof SQUAD_IDS[number]) < 0) {
        state.activeSquadId = SQUAD_IDS[0];
        changed = true;
    }
    const active = state.squads.find((s) => s.id === state.activeSquadId);
    if (active && JSON.stringify(active.slots) !== JSON.stringify(state.formation)) {
        // 以编队方案为准，formation 始终是活动方案的镜像。
        state.formation = active.slots.slice();
        changed = true;
    }
    for (const hero of Object.values(state.heroes)) {
        // 资质是人物的固定属性（总表 §1.2），不是玩家能改的养成值：
        if (hero.injured && hero.recoverySince === undefined) {
            hero.recoverySince = state.updatedAt;
            changed = true;
        }
        // 配置改了（比如总表把某个武将的档位定死），旧档要跟着对齐，
        // 否则同一张档里会出现「关平是一流」和「关平是三流」两种口径。
        const fixedTier = aptitudeOf(config, hero.heroId);
        if (hero.aptitudeTier !== fixedTier) { hero.aptitudeTier = fixedTier; changed = true; }
        if (hero.professionRank === undefined) { hero.professionRank = 0; changed = true; }
        if (hero.professionId === undefined) {
            hero.professionId = config.heroes.find((h) => h.id === hero.heroId)?.classId;
            changed = true;
        }
    }
    if (typeof state.essence !== 'number') { state.essence = 0; changed = true; }
    if (!Array.isArray(state.essenceLedger)) { state.essenceLedger = []; changed = true; }
    if (!Number.isInteger(state.nextEssenceSeq)) { state.nextEssenceSeq = 1; changed = true; }
    if (!record(state.tavern)) { state.tavern = emptyTavern(nowSafe(state)); changed = true; }
    if (state.tavern.highPity === undefined || state.tavern.lowPity === undefined) {
        state.tavern.highPity = state.buildings.tavern >= 4 ? Math.min(29, Math.floor((state.tavern.pityCount || 0) / 3)) : 0;
        state.tavern.lowPity = 0;
        state.tavern.pityCount = 0;
        changed = true;
    }
    if (!record(state.workshop)) {
        state.workshop = { forgeExp: 0, proficiencyLevel: 1, totalForged: 0, rngState: 0 };
        changed = true;
    }
    if (!record(state.manor)) { state.manor = { workers: {}, changedAt: nowSafe(state) }; changed = true; }
    if (!record(state.tower)) { state.tower = emptyTower(); changed = true; }
    if (grantEarnedRecipes(state, config)) changed = true;
    const paid = new Set(state.essenceLedger.filter(e => e.reason === 'firstClear').map(e => e.sourceId));
    function compensate(sourceId: string, delta: number): void {
        if (!delta || paid.has(sourceId)) return;
        paid.add(sourceId);
        state.essence += delta;
        state.essenceLedger.push({seq: state.nextEssenceSeq++, at: state.updatedAt,
            reason: 'firstClear', sourceId, delta, balance: state.essence});
        changed = true;
    }
    for (const map of config.maps) if (state.maps[map.id]?.firstCleared) compensate(map.id, 10);
    for (const row of config.towerFloors) {
        if (state.tower.floors?.[row.floor]?.firstCleared) compensate('tower-' + row.floor, towerEssence(row.kind));
    }
    if (state.tower.maxUnlocked === 0 && isTowerUnlocked(state, config)) {
        state.tower.maxUnlocked = 1;
        changed = true;
    }
    if (state.tower.pendingSettlementKey === undefined) {
        state.tower.pendingSettlementKey = null;
        changed = true;
    }
    if (state.tower.floorRun?.arrayStyle !== undefined && !validStyle(state.tower.floorRun.arrayStyle)) {
        delete state.tower.floorRun.arrayStyle;
        changed = true;
    }
    if (state.tower.floorRun && !Array.isArray(state.tower.floorRun.formation)) {
        state.tower.floorRun.formation = state.formation.slice();
        changed = true;
    }
    if (!record(state.quests)) { state.quests = { completed: [], claimed: [] }; changed = true; }
    if (!record(state.collection)) { state.collection = { discovered: [], claimed: [] }; changed = true; }
    if (!Array.isArray(state.ownedUniqueEquipment)) { state.ownedUniqueEquipment = []; changed = true; }
    if (!Array.isArray(state.signatureUnlocks)) { state.signatureUnlocks = []; changed = true; }
    // 引导状态：旧档缺失时补一个空进度，不影响已有内容（§6）。
    if (!isGuideState(state.guide)) { state.guide = createGuideState(); changed = true; }
    // 追踪目标：旧档缺失或坏形状时补 null 并落盘；有效目标原样保留（切后台/杀进程不丢）。
    if (!isTrackedGoal(state.trackedGoal) && state.trackedGoal !== null) {
        state.trackedGoal = null;
        changed = true;
    }
    // 设置补齐 v4 默认值，旧音频开关原样保留。
    const settingsBag = state.settings as unknown as Record<string, unknown>;
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
        if (settingsBag[key] === undefined) {
            settingsBag[key] = value;
            changed = true;
        }
    }
    for (const item of Object.values(state.items)) {
        if (!Array.isArray(item.affixes)) { item.affixes = []; changed = true; }
    }

    const settlementKeys = Object.keys(state.settlements);
    if (settlementKeys.length > MAX_SETTLEMENTS) {
        for (const key of settlementKeys.slice(0, settlementKeys.length - MAX_SETTLEMENTS)) {
            delete state.settlements[key];
            changed = true;
        }
    }
    // 按物品而非编队迁移，多个方案引用同一物品也只结算一次。
    for (const item of Object.values(state.items)) {
        if (!item.enhanceLevel) continue;
        const row = config.equipment.find(e => e.id === item.blueprintId);
        if (!row) continue;
        const owner = Object.values(state.heroes).find(h => h.equipment[row.slot] === item.uid);
        if (owner && row.quality !== 0) {
            const levels = owner.slotLevels ??= {};
            levels[row.slot] = Math.max(levels[row.slot] ?? 0, item.enhanceLevel);
        } else {
            const n = item.enhanceLevel * (item.enhanceLevel + 1) / 2;
            const credit = state.enhancementRefund ??= {silver: 0, iron: 0};
            credit.silver += (row.enhanceBaseCost.silver ?? 0) * n;
            credit.iron += (row.enhanceBaseCost.iron ?? 0) * n;
        }
        item.enhanceLevel = 0;
        changed = true;
    }
    // 先保留强化，再适配新版兵器，最后才处理原本就不合法的装备。
    if (!state.weaponJobsMigrated) {
        migrateJobGear(state, config);
        changed = true;
    }
    for (const hero of Object.values(state.heroes)) {
        for (const slot of Object.keys(hero.equipment) as Array<keyof typeof hero.equipment>) {
            const item = state.items[hero.equipment[slot] ?? ''];
            const row = item && config.equipment.find(e => e.id === item.blueprintId);
            if (row && (row.slot !== slot || equipProblem(config, hero.heroId, row, item))) {
                delete hero.equipment[slot];
                changed = true;
            }
        }
    }
    return changed;
}

/** 仅补学配方。老档可能已经消耗或分解首通成品。 */
export function grantEarnedRecipes(state: GameState, config: DomainConfig): boolean {
    const known = new Set(state.knownBlueprintIds);
    for (const row of config.equipment) {
        if (row.quality === 1 || (row.quality >= 2 && row.quality <= 4 && state.maps[row.sourceMapId]?.firstCleared)) {
            known.add(row.id);
        }
    }
    for (const floor of config.towerFloors) {
        if (!state.tower.floors?.[floor.floor]?.firstCleared) continue;
        for (const id of floor.firstClearBlueprintIds) known.add(id);
    }
    if (known.size === state.knownBlueprintIds.length && known.size === new Set(state.knownBlueprintIds).size) return false;
    state.knownBlueprintIds = Array.from(known);
    return true;
}

/** 对账时的稳定时间源：不引入真实时钟，保证同一存档的迁移结果可复现。 */
function nowSafe(state: GameState): number {
    return Number.isInteger(state.updatedAt) ? state.updatedAt : 0;
}

/** 结算历史只用于幂等与审计摘要；超过这个数量旧记录会被裁掉，防止存档无限膨胀。 */
export const MAX_SETTLEMENTS = 300;
