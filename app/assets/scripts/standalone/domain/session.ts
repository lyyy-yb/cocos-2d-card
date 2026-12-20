import { bestDeployment } from './lineupTrial';
import { validStyle, squadStyle } from './fieldTactics';
import { bindOldFan, equipProblem } from './weaponRules';
import { quickEquipPlan } from './quickEquip';
import { RESCUE_FLAG, canClaimTransition, getStory, isLiveStory, rescueEvent, storyChoiceFlag, storyVictories, transitionClaimOf } from './personalStories';
import type { BattleSummary } from '../contract/battle';
import type { CarriedBag, DomainConfig, ResourceBag, ResourceId } from './config';
import { GRID_DEFAULTS } from './config';
import { buildNodeBattle, canHealTeam } from './battle-adapter';
import { appendLog, serializeGridLog, serializeGridLogReport } from './gridlog';
import { campaignChronicleView } from './campaignChronicle';
import {
    buildGrid,
    cellKey,
    findPath,
    gridReachable,
    loadOf,
    parseCellKey,
    passable,
    visibleKeys,
} from './grid';
import {
    aptitudeOf,
    createInitialState,
    grantEarnedRecipes,
    heroPower,
    towerEssence,
    trainingLimit,
    reserveCap,
    armorCounts,
    heroStats,
    MAX_SETTLEMENTS,
    reconcileState,
    refreshMapUnlocks,
    resourceCapacities,
    validateGameState,
    validateStateReferences,
} from './state';
import { SaveUnrecoverableError, SaveWriteError } from './errors';
import { accrue, forecastEstates, offlineLimit, productionRates, PRODUCTION_SCALE, validateDecrees } from './production';
import { resourceSourceHints } from './resource-sources';
import {
    createGuideState,
    GUIDE_STEPS,
    guideStepForRoute,
    isGuideDone,
    markGuideDone,
    pendingGuideSteps,
} from './guide';
import type { GuideState, GuideStep, GuideStepId } from './guide';
import type { GuideContext } from './guide';
import {
    buildProfessionPreview,
    professionIdOf,
    professionSkillIds,
    resetBranchTactics,
    splitCost,
    stageOf,
} from './profession';
import type {
    CostView,
    EquipmentDetailView,
    EquipmentGapView,
    EquipmentGapEntry,
    GapSourceTarget,
    GameState,
    SavePreview,
    ExpeditionObjective,
    ExpeditionState,
    GameSession,
    GridCellView,
    GridView,
    HeroState,
    InjurySummaryFields,
    ManorView,
    ManorLineView,
    NodeAdvance,
    PathPreview,
    RewardReturn,
    Result,
    SessionDeps,
    SessionLoadInfo,
    SquadPreview,
    TacticsRules,
    TowerAdvance,
    TowerFloorView,
    TowerSweepResult,
    TowerView,
} from './types';
import {
    RESOURCE_KEYS,
    addUnique,
    byId,
    clone,
    freeze,
    grant,
    hash32,
    hasMissing,
    missingOf,
    multiplyBag,
    spend,
} from './utils';
import {
    createTowerRun,
    floorKind,
    isTowerUnlocked,
    towerCellAt,
    towerCells,
    validTowerFight,
    towerFloorView,
    towerGateOpen,
    guardRun,
    towerOpenable,
    towerView,
} from './tower';

function salvage(row: import('./config').DomainEquipment): ResourceBag {
    // 改价配方可明确保留旧物分解收益，其余装备沿用四分之一返银。
    return {silver: Math.floor((row.forgeCost.silver ?? 0) / 4), ...row.decomposeReward};
}
const SET_EFFECTS: Record<string, [string, string, string]> = {
    'SET-YIYONG': ['义勇', '生命、防御提高10%', '首次受到至少20%生命的重击前获得15%生命护盾'],
    'SET-YOULIE': ['游猎', '速度提高10%', '首次普攻后追加50%攻击伤害'],
    'SET-RENXIN': ['仁心', '治疗量提高20%', '首次有效治疗带减益的队友时净化一项'],
    'SET-POZHEN': ['破阵', '攻击提高12%', '普攻击伤已有集火目标，追加35%攻击伤害'],
    'SET-JIANSHOU': ['坚守', '防御提高20%', '开战获得20%生命的护盾，持续180刻'],
    'SET-JIFENG': ['疾风', '速度提高15%', '开场优先出手，同为疾风时按速度排序'],
    'SET-CHIBI': ['赤壁','速度+12%，灼烧抗性+25%','敌将变阵后攻+20%、防+100，持续180刻'],
    'SET-DUCHAO': ['毒巢','中毒伤害与减疗强度+30%','主动技令一名中毒目标多受一跳毒，冷却120刻'],
    'SET-TIANCE': ['天策','施加的友方增益延长25%','开战获得250能量'],
    'SET-WUSHUANG': ['无双','攻击+15%','首次主动技后追加一次普攻'],
    'SET-BUMIE': ['不灭','生命+18%，获得护盾量+15%','首次致命伤留1血，获得20%生命护盾180刻'],
    'SET-HUANYING': ['幻影','速度+12%，闪避+10%','闪避直接攻击后反击80%攻击，冷却90刻'],
    'SET-FENTIAN': ['焚天','灼烧每跳伤害+40%','主动技打伤灼烧目标时追加一跳火伤'],
    'SET-SHENJI': ['神机','攻防回能+20%，友方增益延长15%','每三次普攻或施法回复180能量'],
    'SET-ZHENGUO': ['镇国','攻击+10%，防御+12%','开战全队攻+12%、防+80，持续240刻'],
};
export function equipmentSet(id: string): [string,string,string] {
    return SET_EFFECTS[id] ?? ['未知套装', '未配置', '未配置'];
}
const RECOVERY_MS = 30 * 60 * 1000;

/** 仅统计当前编队。并行自然恢复取最慢一人，草药则逐人累计。 */
export function formationHealth(session: GameSession) {
    const { formation, heroes, resources } = session.state;
    let ready = 0, wounded = 0, need = 0, seconds = 0;
    for (const uid of formation) {
        if (!uid || !heroes[uid]) continue;
        const layers = heroes[uid].injured ?? 0;
        if (!layers) { ready++; continue; }
        wounded++;
        need += layers;
        seconds = Math.max(seconds, session.recoverySeconds(uid) + (layers - 1) * RECOVERY_MS / 1000);
    }
    return { ready, wounded, need, missing: Math.max(0, need - (resources.herb ?? 0)), seconds };
}

function settleInjuries(state: GameState, timestamp: number, settling = false): number {
    if (!settling && (state.expedition?.pendingSettlementKey || state.tower.pendingSettlementKey)) return 0;
    let healed = 0;
    for (const hero of Object.values(state.heroes)) {
        if (!hero.injured) continue;
        const since = hero.recoverySince ?? state.updatedAt;
        const layers = Math.min(hero.injured, Math.floor(Math.max(0, timestamp - since) / RECOVERY_MS));
        hero.injured -= layers;
        healed += layers;
        if (hero.injured) hero.recoverySince = since + layers * RECOVERY_MS;
        else delete hero.recoverySince;
    }
    return healed;
}

/** v4 酒馆：每日首次手动免费，之后每次刷新的精髓价与重复转化档位所得。 */
const MANUAL_REFRESH_BASE = 8;
const ESSENCE_TIER_GAIN: Record<number, number> = { 1: 2, 2: 3, 3: 6, 4: 12, 5: 24 };

function ok<T>(value: T): Result<T> {
    return { ok: true, value };
}

function fail<T>(code: string, message: string, missing?: Record<string, number>): Result<T> {
    return missing ? { ok: false, code, message, missing } : { ok: false, code, message };
}

/**
 * 引导触发上下文（基线 §6）。
 *
 * <p>有些引导只在特定局面下才该出现：试炼塔提示要等主线通关，
 * 超仓提示要等仓库真的满了，套装提示要等真的集到 3 件。
 */
function guideContextOf(state: GameState, config: DomainConfig): GuideContext {
    const firstMap = config.maps.slice().sort((a, b) => a.order - b.order)[0];
    const mainCleared = !!firstMap && !!state.maps[firstMap.id]?.firstCleared;
    const towerUnlocked = isTowerUnlocked(state, config);
    const capacities = resourceCapacities(state, config);
    const warehouseOverflow = (Object.keys(capacities) as ResourceId[]).some(
        (key) => (state.resources[key] ?? 0) > capacities[key]);
    const armorSlots: import('./config').EquipmentSlot[] = ['armor', 'helmet', 'leggings', 'boots'];
    let setPieces3 = false;
    for (const hero of Object.values(state.heroes)) {
        const counts: Record<string, number> = {};
        for (const slot of armorSlots) {
            const uid = hero.equipment[slot];
            if (!uid) continue;
            const item = state.items[uid];
            if (!item) continue;
            const row = config.equipment.find((e) => e.id === item.blueprintId);
            if (!row?.setId) continue;
            counts[row.setId] = (counts[row.setId] ?? 0) + 1;
            if (counts[row.setId] >= 3) setPieces3 = true;
        }
        if (setPieces3) break;
    }
    return { mainCleared, towerUnlocked, warehouseOverflow, setPieces3 };
}

/** 中文资源名（Q3）：追踪/缺口/打造文案统一用它，运行时不直出内部键。 */
const RESOURCE_NAMES: Record<string, string> = {
    silver: '银两', food: '食物', wood: '木材', iron: '精铁', herb: '草药',
    blueprint: '图纸残页', essence: '精髓',
};

/** P1 追踪目标的“去哪里找”短文案：地图名或试炼塔层，找不到来源不报错。 */
function goalSourceLabel(config: DomainConfig, row: import('./config').DomainEquipment): string {
    const id = row.sourceMapId;
    // 绑定专属装备的来源写成 'hero:<id>' 占位；真正要去的地图由剧情登记表决定。
    const story = getStory(row.unlockCondition?.signatureUnlockId);
    if (id && id.indexOf('hero:') === 0 && story?.mapId) {
        const storyMap = config.maps.find((m) => m.id === story.mapId);
        if (storyMap) return storyMap.name;
    }
    // Q3：过渡篇没有挂地图，来源不能再直出 'hero:H127' 这类内部键；
    // 对玩家的真实语义是「这件装备要拥有该武将才能（过渡）领取」。
    if (id && id.indexOf('hero:') === 0) {
        const hero = config.heroes.find((h) => h.id === id.slice(5));
        return hero ? `需拥有武将「${hero.name}」` : '来源未知';
    }
    if (!id) return '来源未知';
    if (id.indexOf('tower-') === 0) return `试炼塔第 ${id.slice(6)} 层`;
    const map = config.maps.find((m) => m.id === id);
    return map ? map.name : (id || '来源未知');
}

/** P1 追踪目标的可打造费用摘要，用中文资源名，避免空费用显示空白。 */
function resourceSummary(cost: ResourceBag): string {
    const parts: string[] = [];
    for (const [key, amount] of Object.entries(cost)) {
        if (!amount || amount <= 0) continue;
        parts.push(`${RESOURCE_NAMES[key] ?? key} ${amount}`);
    }
    return parts.join(' · ');
}

export function createSession(deps: SessionDeps): GameSession {
    const { config, persistence, now } = deps;
    const loaded = persistence.load();
    let current: Readonly<GameState>;
    let loadInfo: SessionLoadInfo;
    if (loaded.ok) {
        // 结构校验已在存档引擎里做过。这里补内容引用校验：存档引用了当前表里不存在的英雄 / 装备。
        // 用 createSgcitySaveSchema(config) 接线时，这种主档在引擎里就已判为不可用并回退了备份；
        // 走到这里说明备份也对不上，只能明确失败，由页面引导玩家。
        const referenceError = validateStateReferences(loaded.state, config);
        if (referenceError) throw new SaveUnrecoverableError(`存档引用校验失败：${referenceError}`);
        // 内容更新后旧档可能缺地图条目、远征指向已删除的节点。能修的在这里修掉，
        // 修完先落盘；写不进去也保留内存里的修复状态，不能让玩家卡在启动页。
        const restored = clone(loaded.state);
        let changed = reconcileState(restored, config);
        if (settleInjuries(restored, Math.max(now(), restored.updatedAt))) changed = true;
        // 跨天自动刷新：只在日期变化时生成候选，读档当天不重 roll。
        const beforeGroup = restored.tavern.groupNo;
        ensureTavern(restored, now());
        if (syncOffers(restored)) changed = true;
        if (restored.tavern.groupNo !== beforeGroup) changed = true;
        if (changed) persistence.save(restored);
        current = freeze(restored);
        loadInfo = { source: loaded.source };
        if (loaded.migratedFrom !== undefined) loadInfo.migratedFrom = loaded.migratedFrom;
    } else if (loaded.reason === 'empty') {
        const initial = createInitialState(config, now());
        ensureTavern(initial, now());
        if (!persistence.save(initial)) throw new SaveWriteError();
        current = freeze(initial);
        loadInfo = { source: 'new' };
    } else {
        throw new SaveUnrecoverableError(loaded.detail || loaded.reason);
    }
    const listeners = new Set<(state: Readonly<GameState>) => void>();

    function commit(next: GameState): string | null {
        next.updatedAt = Math.max(current.updatedAt, now());
        if (!validateGameState(next)) return '状态结构校验失败';
        const referenceError = validateStateReferences(next, config);
        if (referenceError) return referenceError;
        if (!persistence.save(next)) return 'PERSISTENCE_FAILED';
        current = freeze(next);
        // 存档已经提交，单个页面监听器异常不能让后续页面永远收不到新状态。
        for (const listener of listeners) {
            try { listener(current); } catch { /* 页面异常由页面自己的错误边界处理 */ }
        }
        return null;
    }

    /** 调整产量时先在同一份待保存副本上结清旧账，存储失败时旧账与分工一起保留。 */
    function settleProduction(next: GameState, timestamp: number) {
        const receipt = accrue(next, timestamp, productionRates(current, config),
            resourceCapacities(current, config), offlineLimit(current, config));
        if (receipt.elapsedSeconds) settleInjuries(next, timestamp);
        return receipt;
    }

    function committed<T>(next: GameState, value: T): Result<T> {
        const error = commit(next);
        return error ? fail('PERSISTENCE_FAILED', `保存失败：${error}`) : ok(value);
    }

    function validateRules(heroUid: string, rules: TacticsRules): Result<true> {
        const hero = current.heroes[heroUid];
        if (!hero) return fail('UNKNOWN_ID', '英雄不存在');
        if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return fail('INVALID_ARGUMENT', '战术规则必须是对象');
        const heroRow = config.heroes.find((h) => h.id === hero.heroId);
        // 合法技能 = 普攻 + 个人专属技 + 已解锁的职业分支主动技。
        const validSkillIds = new Set<string>(heroRow ? [heroRow.basicSkillId] : []);
        // 低起点开局的四个人没有专属技（总表 §1.4），不能把 null 当成合法技能 id。
        if (heroRow && heroRow.manualSkillId) validSkillIds.add(heroRow.manualSkillId);
        for (const id of professionSkillIds(config, hero)) validSkillIds.add(id);
        for (const [skillId, tactic] of Object.entries(rules)) {
            if (!validSkillIds.has(skillId)) return fail('UNKNOWN_ID', `技能不属于该英雄：${skillId}`);
            if (!tactic || typeof tactic !== 'object') return fail('INVALID_ARGUMENT', `战术规则形状非法：${skillId}`);
            if (tactic.mode !== undefined && tactic.mode !== 'always' && tactic.mode !== 'off') {
                return fail('INVALID_ARGUMENT', `技能 ${skillId} 的 mode 非法`);
            }
            if (tactic.healThresholdPermille !== undefined
                && (!Number.isInteger(tactic.healThresholdPermille) || tactic.healThresholdPermille < 0 || tactic.healThresholdPermille > 1000)) {
                return fail('INVALID_ARGUMENT', `技能 ${skillId} 的治疗阈值必须是 0~1000 的整数`);
            }
            if (tactic.healOnly !== undefined && typeof tactic.healOnly !== 'boolean') {
                return fail('INVALID_ARGUMENT', `技能 ${skillId} 的 healOnly 必须是布尔值`);
            }
            if (tactic.target !== undefined && ['lowestHp', 'currentTarget', 'backEnemy'].indexOf(tactic.target) < 0) {
                return fail('INVALID_ARGUMENT', `技能 ${skillId} 的目标偏好非法`);
            }
        }
        return ok(true);
    }

    function insufficient(cost: ResourceBag): Result<never> | null {
        const missing = missingOf(current.resources, cost);
        return hasMissing(missing) ? fail('INSUFFICIENT_RESOURCES', '资源不足', missing) : null;
    }

    /** 把槽位写入活动方案并同步 formation 镜像；调用方负责落盘。 */
    function writeActiveSlots(state: GameState, slots: Array<string | null>): void {
        state.formation = slots.slice();
        const active = state.squads.find((s) => s.id === state.activeSquadId);
        if (active) active.slots = slots.slice();
    }

    /** v4：按装备 uid 的固定种子生成两条词条；品质越高数值越高，读档不重 roll。 */
    function rollAffixes(uid: string, slot: import('./config').EquipmentSlot): import('./types').ItemAffix[] {
        const seed = hash32(`${current.saveId}:${uid}`);
        const stats: Array<'hp' | 'atk' | 'def' | 'spd'> = ['hp', 'atk', 'def', 'spd'];
        const pick = (offset: number): 'hp' | 'atk' | 'def' | 'spd' => stats[(seed >>> offset) & 3];
        const first = pick(2);
        let second = pick(6);
        if (second === first) second = stats[(stats.indexOf(first) + 1 + ((seed >>> 10) & 3)) % stats.length];
        const base = slot === 'weapon' ? 12 : slot === 'armor' ? 24 : 8;
        return [
            { stat: first, value: base + ((seed >>> 14) % 9) },
            { stat: second, value: Math.max(2, Math.floor(base * 0.6) + ((seed >>> 20) % 6)) },
        ];
    }

    /** M4 奇物固定来源：全档唯一，重复来源只记录不生成第二件。 */
    function grantUnique(state: GameState, itemId: string | undefined): boolean {
        if (!itemId || state.ownedUniqueEquipment.indexOf(itemId) >= 0) return false;
        const row = config.equipment.find((e) => e.id === itemId && e.unique);
        if (!row) return false;
        state.ownedUniqueEquipment.push(itemId);
        const seq = state.nextItemSeq++;
        state.items[`item:${seq}`] = {
            uid: `item:${seq}`, blueprintId: itemId, enhanceLevel: 0,
            affixes: [], equipmentId: row.equipmentId ?? itemId, createdSeq: seq,
        };
        log(state, 'resource', `获得唯一奇物：${row.name}`, { key: itemId });
        return true;
    }

    /** P5 红色套装首通奖励：普通装备允许同名多件；只在此处由塔层固定发放。 */
    function grantFirstClearGear(state: GameState, itemIds: readonly string[]): string[] {
        const granted: string[] = [];
        for (const itemId of itemIds) {
            const row = config.equipment.find((e) => e.id === itemId);
            if (!row || row.unique) continue;
            const seq = state.nextItemSeq++;
            const uid = `item:${seq}`;
            state.items[uid] = {
                uid, blueprintId: itemId, enhanceLevel: 0,
                affixes: rollAffixes(uid, row.slot), createdSeq: seq,
            };
            granted.push(uid);
            log(state, 'resource', `获得试炼塔首通装备：${row.name}`, { key: itemId });
        }
        return granted;
    }

    /** v4 装备保护：穿戴中、锁定、编队期望引用、唯一物品都拒绝分解。 */
    function itemProtection(uid: string): string | null {
        const item = current.items[uid];
        if (!item) return '装备不存在';
        if (Object.values(current.heroes).some((h) => Object.values(h.equipment).indexOf(uid) >= 0)) return '装备穿戴中';
        if (item.locked) return '装备已锁定';
        if (item.equipmentId && current.ownedUniqueEquipment.indexOf(item.equipmentId) >= 0) return '唯一装备不可分解';
        // 彩色与奇物都不进分解（《装备与专武配置总表》§5/§6）：彩色不可分解、不可作为材料。
        const row = byId(config.equipment, item.blueprintId);
        if (row && row.quality >= 6) return '彩色装备不可分解';
        if (row?.unique || row?.quality === 0) return '唯一装备不可分解';
        for (const squad of current.squads) {
            for (const expected of Object.values(squad.expectedEquipment)) {
                if (Object.values(expected).indexOf(uid) >= 0) return '编队期望装备引用中';
            }
        }

        return null;
    }

    /**
     * 彩色专属装备（品质 6）：绝世/封神的绑定武器与战马。
     *
     * <p>与奇物（品质 0）分两类：奇物固定来源、不可打造；彩色只能按条件打造，
     * 但同款全局唯一，永久保护，不可分解、不可作为材料（《装备与专武配置总表》§6）。
     */
    function isColorGear(row: import('./config').DomainEquipment): boolean {
        return row.quality >= 6;
    }

    /**
     * 彩色专属打造（总表 §6.1）：条件满足即解锁该款打造蓝图并出成品；
     * 同款全局唯一，重复打造在扣费前失败并指出已有那件。
     */
    function forgeColorGear(row: import('./config').DomainEquipment): Result<import('./types').ItemState> {
        const equipId = row.equipmentId ?? row.id;
        if (current.ownedUniqueEquipment.indexOf(equipId) >= 0) {
            const existing = Object.values(current.items).find((i) => i.equipmentId === equipId);
            return fail('UNIQUE_ITEM', `已拥有「${row.name}」，不会重复生成${existing ? `（${existing.uid}）` : ''}`);
        }
        const cond = row.unlockCondition ?? {};
        const needWorkshop = cond.workshopLevel ?? 1;
        if (current.buildings.workshop < needWorkshop) {
            return fail('QUALITY_LOCKED', `需要工坊 ${needWorkshop} 级才能打造彩色专属装备`);
        }
        if (row.ownerHeroId) {
            const owner = Object.values(current.heroes).find((h) => h.heroId === row.ownerHeroId);
            const ownerName = config.heroes.find((h) => h.id === row.ownerHeroId)?.name ?? '该武将';
            if (!owner) return fail('SOURCE_MAP_LOCKED', `需要先拥有${ownerName}才能打造其专属装备`);
            const needRank = cond.professionRank ?? 1;
            if ((owner.professionRank ?? 0) < needRank) {
                return fail('QUALITY_LOCKED', `需要${ownerName}完成 ${needRank} 阶转职才能解锁`);
            }
            // 专属剧情条件：满足条件后由玩家显式记录解锁，永久写入 signatureUnlocks。
            // 总表 §6.1 的「触发后永久记录 signatureUnlockId」在这里兑现；不隐式替玩家完成。
            const storyId = cond.signatureUnlockId;
            if (storyId && current.signatureUnlocks.indexOf(storyId) < 0) {
                return fail('SOURCE_MAP_LOCKED', `需先完成专属剧情「${storyId.replace(/^story:/, '')}」以解锁蓝图`);
            }
        }
        const short = insufficient(row.forgeCost);
        if (short) return short;
        const next = clone<GameState>(current);
        spend(next.resources, row.forgeCost);
        const uid = `item:${next.nextItemSeq++}`;
        next.items[uid] = {
            uid,
            blueprintId: row.id,
            enhanceLevel: 0,
            affixes: rollAffixes(uid, row.slot),
            equipmentId: equipId,
            createdSeq: next.nextItemSeq - 1,
        };
        next.ownedUniqueEquipment.push(equipId);
            addUnique(next.signatureUnlocks, [equipId]);
            if (cond.signatureUnlockId) addUnique(next.signatureUnlocks, [cond.signatureUnlockId]);
        log(next, 'resource', `打造彩色专属装备：${row.name}`, { key: row.id });
        next.workshop.totalForged = (next.workshop.totalForged ?? 0) + 1;
        return committed(next, next.items[uid]);
    }

    function setChanges(before: HeroState, after: HeroState): string[] {
        const prev = armorCounts(current, config, before);
        const next = armorCounts(current, config, after);
        const changes: string[] = [];
        for (const id of new Set([...Object.keys(prev), ...Object.keys(next)])) {
            const from = prev[id] ?? 0, to = next[id] ?? 0;
            if (from === to) continue;
            const [name, two, four] = equipmentSet(id);
            const line = name + ' ' + from + '→' + to + ' 件';
            const tier = [2,4].find(n => (from >= n) !== (to >= n));
            changes.push(line + (tier ? (to > from ? ' · 激活' : ' · 失去') + (tier === 2 ? two : four) : ''));
        }
        return changes;
    }

    /** 编队槽位校验：拥有、不重复、健康、数量；允许空位（1～6 人出征）。 */
    function validateSlots(slots: Array<string | null>): Result<Array<string | null>> | null {
        if (!Array.isArray(slots) || slots.length !== config.balance.maxFormation) {
            return fail('INVALID_ARGUMENT', `编队必须有 ${config.balance.maxFormation} 个位置`);
        }
        const seen = new Set<string>();
        for (const uid of slots) {
            if (uid === null) continue;
            if (typeof uid !== 'string' || !current.heroes[uid]) return fail('NOT_OWNED', '编队包含未拥有英雄');
            if (seen.has(uid)) return fail('DUPLICATE_HERO', '同一英雄不能重复上阵');
            if ((current.heroes[uid].injured || 0) > 0) return fail('EXPEDITION_INJURED', '重伤英雄不能编入队伍');
            seen.add(uid);
        }
        return null;
    }

    function trainReserve(state: GameState, summary: BattleSummary, amount: number): void {
        const uid = state.traineeUid;
        if (!uid || amount <= 0 || state.formation.includes(uid)) return;
        const team = (summary.unitStats ?? []).filter(u => u.side === 'ally' && !!state.heroes[u.uid]);
        if (!team.length || team.some(u => u.uid === uid)) return;
        const cap = reserveCap(state, config, team.map(u => u.uid));
        const trainee = state.heroes[uid];
        if (!trainee || trainee.level >= cap) return;
        trainee.exp += Math.floor(amount / 2);
        while (trainee.level < cap) {
            const needed = config.balance.xpPerLevel[trainee.level - 1];
            if (!needed || trainee.exp < needed) break;
            trainee.exp -= needed;
            trainee.level++;
        }
        if (trainee.level === cap) trainee.exp = 0;
    }

    function grantExp(state: GameState, amount: number, participants = state.formation, limit = 0): void {
        if (amount <= 0) return;
        for (const uid of participants) {
            if (!uid) continue;
            const hero = state.heroes[uid];
            hero.exp += amount;
            if (hero.level < limit) {
                const needed = config.balance.xpPerLevel.slice(hero.level - 1, limit - 1).reduce((n, xp) => n + xp, 0);
                hero.exp += Math.min(amount * 3, Math.max(0, needed - hero.exp));
            }
            while (hero.level < config.balance.maxLevel) {
                const needed = config.balance.xpPerLevel[hero.level - 1];
                if (needed <= 0 || hero.exp < needed) break;
                hero.exp -= needed;
                hero.level += 1;
            }
        }
    }

    function completeNodeRewards(state: GameState, node: { reward: ResourceBag; blueprintIds: string[]; exp: number }): void {
        grant(state.resources, node.reward, resourceCapacities(state, config));
        addUnique(state.knownBlueprintIds, node.blueprintIds);
        grantExp(state, node.exp);
    }

    /** 普通蓝图一经取得即可使用。来源只用于指路，塔层编号也不参与地图判定。 */
    function ordinaryForgeCost(row: import('./config').DomainEquipment): CostView {
        const missing = missingOf(current.resources, row.forgeCost);
        if (!current.knownBlueprintIds.includes(row.id)) missing.blueprintLocked = 1;
        const workshop = config.buildings.find((b) => b.id === 'workshop');
        const level = workshop?.levels[current.buildings.workshop - 1];
        if (!level || level.forgeQuality < row.quality) missing.qualityLocked = 1;
        return { cost: row.forgeCost, missing };
    }

    // ---- v4 酒馆辅助 ----
    function localDate(ts: number): string {
        const d = new Date(ts);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    /** 精髓流水：一条原子记录，余额不得为负。 */
    function addEssence(state: GameState, delta: number, reason: import('./types').EssenceEntry['reason'], at: number, sourceId?: string): void {
        const balance = state.essence + delta;
        if (balance < 0) throw new Error('ESSENCE_NEGATIVE');
        state.essence = balance;
        state.essenceLedger.push({ seq: state.nextEssenceSeq++, at, reason, delta, balance, ...(sourceId ? {sourceId} : {}) });
    }

    function towerFirstReward(state: GameState, row: import('./config').DomainTowerFloor): void {
        const essence = towerEssence(row.kind);
        if (essence) addEssence(state, essence, 'firstClear', now(), 'tower-' + row.floor);
        grant(state.resources, row.firstClearReward, resourceCapacities(state, config));
        addUnique(state.knownBlueprintIds, row.firstClearBlueprintIds);
        grantFirstClearGear(state, row.firstClearBlueprintIds);
        grantExp(state, row.firstClearExp);
    }

    /** 候选池：当前酒馆等级已开放的全部武将；未拥有与已拥有都可出现。 */
    function candidatePool(state: GameState): import('./config').DomainHero[] {
        const level = state.buildings.tavern;
        return config.heroes.filter((h) => h.acquire === 'tavern' && level >= h.requiredTavernLevel);
    }

    /**
     * 固定种子生成三个独立候选：种子由 saveId + 组号 + 随机数状态构成，
     * 生成后立即落档，读档不重 roll。保底计数提高高资质的出现权重。
     */
    function rollCandidates(state: GameState, groupNo: number, rngState: number): import('./types').TavernCandidate[] {
        const pool = candidatePool(state);
        const tavern = state.tavern;
        const level = state.buildings.tavern;
        const low = level >= 2 ? tavern.lowPity ?? 0 : 0;
        const high = level >= 4 ? tavern.highPity ?? 0 : 0;
        const minimum = high >= 29 ? 4 : low >= 9 ? 3 : 0;
        const tier = (h: typeof pool[number]) => h.aptitudeTier ?? aptitudeOf(config, h.id);
        const picks: typeof pool = [];
        let rng = rngState >>> 0;
        for (let i = 0; i < 3; i++) {
            const remaining = pool.filter(h => !picks.includes(h));
            if (!remaining.length) break;
            let options = remaining;
            if (i === 0 && minimum) {
                const eligible = remaining.filter(h => tier(h) >= minimum);
                const unowned = eligible.filter(h => !state.heroes['hero:' + h.id]);
                if (eligible.length) options = unowned.length ? unowned : eligible;
            }
            const starter = groupNo === 1 ? options.find(h => h.id === ['H004', 'h10093', 'H035'][i])
                ?? options.find(h => h.classId === ['guard', 'archer', 'healer'][i]) : undefined;
            if (!starter) rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
            picks.push(starter ?? options[Math.floor(rng * options.length / 0x100000000)]);
        }
        tavern.rngState = rng;
        tavern.lowPity = level < 2 || picks.some(h => tier(h) >= 3) ? 0 : Math.min(9, low + 1);
        tavern.highPity = level < 4 || picks.some(h => tier(h) >= 4) ? 0 : Math.min(29, high + 1);
        return picks.map((hero, index) => makeCandidate(hero, index, groupNo, state));
    }

    function makeCandidate(row: import('./config').DomainHero, index: number, groupNo: number, state: GameState): import('./types').TavernCandidate {
        const tier = row.aptitudeTier ?? aptitudeOf(config, row.id);
        const price = priceOf(row, false);
        return {
            candidateId: `cand:${groupNo}:${index}:${row.id}`,
            heroId: row.id,
            duplicate: !!state.heroes[`hero:${row.id}`],
            silverCost: price.silver,
            essenceCost: state.heroes['hero:' + row.id] ? 0 : price.essence,
            essenceGain: ESSENCE_TIER_GAIN[tier] ?? 2,
        };
    }

    function priceOf(row: import('./config').DomainHero, search: boolean) {
        const tier = row.aptitudeTier ?? aptitudeOf(config, row.id);
        const silver = Math.floor((row.recruitCost.silver ?? 120) * (tier >= 4 ? 3 : 2) / 2);
        const essence = row.essenceCost ?? (tier === 5 ? 24 : tier === 4 ? 12 : 0);
        return search ? {silver: silver * 2, essence: [0,10,15,20,30,45][tier]} : {silver, essence};
    }

    function syncOffers(state: GameState): boolean {
        let changed = false;
        for (const card of state.tavern.candidates) {
            if (state.tavern.recruitedCandidateIds.includes(card.candidateId)) continue;
            const row = byId(config.heroes, card.heroId);
            if (!row) continue;
            const quote = makeCandidate(row, 0, 0, state);
            if (card.duplicate !== quote.duplicate || card.silverCost !== quote.silverCost
                || card.essenceCost !== quote.essenceCost || card.essenceGain !== quote.essenceGain) {
                Object.assign(card, quote, {candidateId: card.candidateId});
                changed = true;
            }
        }
        return changed;
    }

    function hire(heroId: string, search: boolean): Result<HeroState> {
        const row = byId(config.heroes, heroId);
        if (!row || row.acquire !== 'tavern') return fail('UNKNOWN_ID', '英雄不可通过酒馆招募');
        const uid = 'hero:' + heroId;
        if (current.heroes[uid]) return fail('ALREADY_OWNED', '英雄已招募');
        const needed = Math.max(search ? 2 : 1, row.requiredTavernLevel);
        if (current.buildings.tavern < needed) return fail('BUILDING_LOCKED', '酒馆等级不足', {tavernLevel: needed - current.buildings.tavern});
        const {silver, essence} = priceOf(row, search);
        const short = insufficient({silver});
        if (short) return short;
        if (current.essence < essence) return fail('INSUFFICIENT_ESSENCE', '精髓不足', {essence: essence - current.essence});
        const next = clone<GameState>(current);
        spend(next.resources,{silver});
        if (essence) addEssence(next,-essence,search ? 'search' : 'recruit',now(),heroId);
        next.heroes[uid] = {uid,heroId,level:1,exp:0,promotion:0,equipment:{},
            aptitudeTier: aptitudeOf(config, heroId), professionId: row.classId, professionRank: 0};
        // P1-2：招募的真实事件计数。新档五将是初始发放，不能拿来判「招募一名武将」。
        next.recruitedCount = (next.recruitedCount ?? 0) + 1;
        syncOffers(next);
        return committed(next,next.heroes[uid]);
    }

    /** 首次进入或跨天时生成一组候选，无需玩家操作。 */
    function ensureTavern(state: GameState, ts: number): void {
        const today = localDate(ts);
        if (state.tavern.candidates.length > 0 && state.tavern.lastAutoRefreshDate >= today) return;
        state.tavern.lastAutoRefreshDate = today;
        state.tavern.groupNo += 1;
        state.tavern.manualRefreshCount = 0;
        state.tavern.recruitedCandidateIds = [];
        state.tavern.candidates = rollCandidates(state, state.tavern.groupNo, state.tavern.rngState || hash32(state.saveId));
    }

    // ---- sg4c 网格探索辅助 ----

    /** 网格平衡常量：旧表缺字段时用契约缺省兜底。 */
    const gridCfg = {
        visionRadius: config.balance.visionRadius ?? GRID_DEFAULTS.visionRadius,
        torchVisionRadius: config.balance.torchVisionRadius ?? GRID_DEFAULTS.torchVisionRadius,
        rationGraceSteps: config.balance.rationGraceSteps ?? GRID_DEFAULTS.rationGraceSteps,
        maxCamps: config.balance.maxCamps ?? GRID_DEFAULTS.maxCamps,
        carryCapacity: config.balance.carryCapacity ?? GRID_DEFAULTS.carryCapacity,
        rationsPerFood: config.balance.rationsPerFood ?? GRID_DEFAULTS.rationsPerFood,
        foodPerRation: config.balance.foodPerRation ?? GRID_DEFAULTS.foodPerRation,
        rationsPerIngredient: config.balance.rationsPerIngredient ?? GRID_DEFAULTS.rationsPerIngredient,
        foodPerIngredient: config.balance.foodPerIngredient ?? GRID_DEFAULTS.foodPerIngredient,
        gridItemWeights: { ...GRID_DEFAULTS.gridItemWeights, ...(config.balance.gridItemWeights || {}) } as Record<string, number>,
        initialScrolls: config.balance.initialScrolls ?? GRID_DEFAULTS.initialScrolls,
        herbInitial: config.balance.herbInitial ?? GRID_DEFAULTS.herbInitial,
        gateStatMap: { ...GRID_DEFAULTS.gateStatMap, ...(config.balance.gateStatMap || {}) } as unknown as Record<string, string>,
        maxGridLog: config.balance.maxGridLog ?? GRID_DEFAULTS.maxGridLog,
        maxRations: config.balance.maxRations ?? GRID_DEFAULTS.maxRations,
    };

    /** 追加一条验收记录到草稿状态（sg4c-7）。 */
    function log(next: GameState, kind: 'move' | 'resource' | 'return' | 'config' | 'battle', text: string, detail?: { from?: string; to?: string; key?: string; delta?: number; reason?: string }): void {
        next.gridLog = appendLog(next.gridLog, kind, text, gridCfg.maxGridLog, detail);
    }

    /** 只核算本次增量。已经入仓的奖励不再参与，粮草和食材折算后共享食物容量。 */
    function returnAmounts(state: GameState, exp: ExpeditionState, keepCarried: boolean): RewardReturn {
        const carried = keepCarried ? exp.carried || {} : {};
        const capacities = resourceCapacities(state, config);
        const gained: ResourceBag = {};
        const overflow: ResourceBag = {};
        for (const key of RESOURCE_KEYS) {
            let amount = carried[key] || 0;
            if (key === 'food') {
                amount += (carried.ingredient || 0) * gridCfg.foodPerIngredient
                    + (exp.rations || 0) * gridCfg.foodPerRation;
            }
            const accepted = Math.min(amount, Math.max(0, capacities[key] - state.resources[key]));
            if (accepted > 0) gained[key] = accepted;
            if (amount > accepted) overflow[key] = amount - accepted;
        }
        return { expeditionId: exp.id, gained, overflow };
    }

    function previewRewardReturn(): Result<RewardReturn> {
        const exp = current.expedition;
        if (!exp || exp.mode !== 'grid') return fail('NO_EXPEDITION', '当前没有网格探索');
        if (exp.pendingSettlementKey || exp.pendingEventId) return fail('NODE_PENDING', '请先完成战斗或事件');
        const map = byId(config.maps, exp.mapId);
        if (!map?.grid || !mainObjectiveDone(map, exp)) return fail('INVALID_STATE', '请先完成本次远征的主目标');
        return ok(returnAmounts(current, exp, true));
    }
    /**
     * P6：把连走/撤退的停止原因写成可读日志，异常退出后也能从远征日志里追到原因。
     */
    function reasonOfReturn(state: GameState, keepCarried: boolean): string {
        const exp = state.expedition;
        if (!exp) return keepCarried ? '带奖励回城' : '撤离并放弃未入仓奖励';
        const atEntry = !!exp.pos && !!exp.entry && exp.pos.x === exp.entry.x && exp.pos.y === exp.entry.y;
        if (keepCarried) return atEntry ? '入口撤退：奖励全部保留' : '带奖励回城：携带已入仓';
        return '强制回城：未入仓奖励丢失';
    }

    /** 所有回城路径都只结算一次，强制回城仅退还剩余粮草。 */
    function endExpedition(state: GameState, keepCarried: boolean): void {
        const expedition = state.expedition;
        if (!expedition) return;
        log(state, 'return', reasonOfReturn(state, keepCarried), { reason: keepCarried ? 'keep' : 'lost' });
        if (expedition.mode === 'grid') {
            const { gained } = returnAmounts(state, expedition, keepCarried);
            for (const key of RESOURCE_KEYS) state.resources[key] += gained[key] || 0;
        }
        state.expedition = null;
    }

    /**
     * 队伍三属性合计，门槛判定用。
     *
     * 用 heroStats 而不是「基础值 + 成长」：门槛是给玩家一个「换人、升级、锻造」的理由，
     * 装备与进阶的加成必须算数，否则玩家换了装备也过不了门槛，那门槛就只是个摆设。
     */
    function partyStatsFrom(state: GameState): { str: number; int: number; dex: number } {
        let str = 0;
        let int = 0;
        let dex = 0;
        for (const uid of state.formation) {
            if (!uid) continue;
            const hero = state.heroes[uid];
            if (!hero) continue;
            const stats = heroStats(state, config, hero);
            str += stats.atk;
            int += stats.atk;
            dex += stats.spd;
        }
        return { str, int, dex };
    }

    // ---- M4 探索交互辅助（只读，不改状态） ----

    /** 相邻四方向、可通行、尚未走过的格：只有这些格允许单击直接翻开。 */
    function openableKeys(exp: ExpeditionState, runtime: Map<string, import('./config').DomainGridCell>, party: { str: number; int: number; dex: number }): string[] {
        if (!exp.pos) return [];
        const visited = new Set(exp.visited || []);
        const flags = new Set(exp.flags || []);
        const out: string[] = [];
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
            const x = exp.pos.x + dx;
            const y = exp.pos.y + dy;
            const key = cellKey(x, y);
            const cell = runtime.get(key);
            if (!cell || visited.has(key)) continue;
            if (!passable(cell, party, gridCfg.gateStatMap, flags)) continue;
            out.push(key);
        }
        return out;
    }

    /** 已揭示格的内容摘要：让视野内玩家能读出这是什么，而不是一个色块。 */
    function cellLabel(cell: import('./config').DomainGridCell, taken: boolean, cleared: boolean): string {
        const names: Record<string, string> = {
            empty: '空地', battle: '敌军', elite: '精英', boss: 'Boss', event: '事件',
            chest: '宝箱', mine: '矿点', herb: '草药', forage: '食材', quest: '任务',
            entry: '入口', hidden: '未知', gate: '关口', wind: '风向台', fireShip: '火船',
        };
        const base = cell.name || names[cell.type] || '空地';
        if (taken && cell.type === 'quest' && cell.flagOnTake) return `${base}·已处理`;
        if (taken && ['chest', 'mine', 'herb', 'forage', 'hidden', 'fireShip'].indexOf(cell.type) >= 0) return `${base}·已清`;
        if (cleared && ['battle', 'elite', 'boss'].indexOf(cell.type) >= 0) return `${base}·已清`;
        return base;
    }

    /**
     * 事件格的事件分配（种子确定性）。手摆事件格不带 eventId，与扰动格共用同一公式：
     * eventPool 优先、图内事件兜底、`hash32(seed:坐标)` 取模。
     * 移动落地与 gridView 的伏兵预警必须走同一个函数——两处一旦各写一份，
     * 预警就会说谎（警告有伏兵、踩下去却是商队）。
     */
    function resolveGridEventId(
        exp: import('./types').ExpeditionState,
        map: import('./config').DomainMap,
        key: string,
        cell: import('./config').DomainGridCell,
    ): string | undefined {
        if (cell.eventId) return cell.eventId;
        const grid = map.grid;
        if (!grid) return undefined;
        const pool = config.events.filter((e) => e.mapId === map.id && grid.eventPool.indexOf(e.id) >= 0);
        const candidates = pool.length > 0 ? pool : config.events.filter((e) => e.mapId === map.id);
        if (candidates.length === 0) return undefined;
        return candidates[hash32(`${exp.seed}:${key}`) % candidates.length].id;
    }

    function mainObjectiveDone(map: import('./config').DomainMap, exp: ExpeditionState): boolean {
        if (exp.objectiveDone !== undefined) return exp.objectiveDone === true;
        // 旧远征缺少标记时，只看本次清过的格子，不能用历史首通代替。
        const kind = map.objective?.main.kind === 'quest' ? 'quest' : 'boss';
        const targets = map.grid?.cells.filter((c) => c.type === kind) || [];
        const cleared = new Set(exp.clearedCells || []);
        return targets.length > 0 && targets.every((c) => cleared.has(cellKey(c.x, c.y)));
    }

    /** 主目标/全探索进度；配置可覆盖文案，缺省按 Boss 格与任务格派生。 */
    function objectiveOf(
        state: GameState,
        map: import('./config').DomainMap,
        runtime: Map<string, import('./config').DomainGridCell>,
        exp: ExpeditionState,
    ): ExpeditionObjective {
        const bossName = config.enemies.find((e) => e.id === map.bossEnemyId)?.name ?? '主将';
        const configured = map.objective;
        const mainDone = mainObjectiveDone(map, exp);
        const mainText = configured?.main.text ?? `击败 ${bossName}，完成主线`;
        const mainHint = configured?.main.hint ?? (mainDone ? '主目标已完成，可回城或继续探索' : `沿路径寻找 ${bossName}（Boss 格为红色标记）`);
        const visited = new Set(exp.visited || []);
        const total = Math.max(1, runtime.size);
        const revealed = Math.min(total, visited.size);
        const fullText = configured?.full.text ?? '走遍地图，取得隐藏奇物与蓝图';
        return {
            main: { text: mainText, hint: mainHint, done: mainDone },
            full: {
                text: fullText, revealed, total,
                percent: revealed > 0 ? Math.max(1, Math.floor(revealed * 100 / total)) : 0,
                done: revealed >= total,
            },
            ...(configured?.mechanic ? { mechanic: configured.mechanic } : {}),
        };
    }

    /** 路径预览：与 moveTo 共用 findPath 与逐格结算口径，只读不提交。 */
    function previewOf(
        state: GameState,
        runtime: Map<string, import('./config').DomainGridCell>,
        exp: ExpeditionState,
        to: { x: number; y: number },
    ): PathPreview | null {
        const visible = new Set(exp.visible || []);
        const party = partyStatsFrom(state);
        // 预览要能把「看得到但属性/令牌不够的关口」算进路径，才能在风险栏里说清为何过不去；
        // 找路时放开所有条件，下面再用真实属性和令牌逐格判定停下点。
        const unrestricted = { str: 999999, int: 999999, dex: 999999 };
        const previewFlags = new Set<string>();
        for (const cell of runtime.values()) if (cell.gate?.requiresFlag) previewFlags.add(cell.gate.requiresFlag);
        const path = findPath(runtime, visible, exp.pos!, to, unrestricted, gridCfg.gateStatMap, previewFlags);
        if (path === null) return null;
        let rations = exp.rations || 0;
        let stepsAfterEmpty = exp.stepsAfterEmpty || 0;
        let load = exp.load || 0;
        const risks: string[] = [];
        const taken = new Set(exp.takenCells || []);
        const cleared = new Set(exp.clearedCells || []);
        const flags = new Set(exp.flags || []);
        let stopReason: string | undefined;
        for (const key of path) {
            if (rations > 0) rations -= 1;
            else {
                stepsAfterEmpty += 1;
                if (stepsAfterEmpty > gridCfg.rationGraceSteps) {
                    stopReason = '粮草耗尽，将在该格强制回城';
                    break;
                }
            }
            const cell = runtime.get(key);
            if (!cell) continue;
            if (cell.type === 'battle') risks.push('普通战斗');
            else if (cell.type === 'elite') risks.push('精英战');
            else if (cell.type === 'boss') risks.push('Boss 战');
            else if (cell.type === 'event') {
                // 伏兵与普通事件在风险栏里分开说——「事件抉择」是中性词，
                // 玩家不该在预览里把伏兵当成捡快递。
                const map = byId(config.maps, exp.mapId)!;
                const eventId = resolveGridEventId(exp, map, key, cell);
                risks.push(eventId && byId(config.events, eventId)?.template === 'ambush'
                    ? '伏兵遭遇' : '事件抉择');
            }
            else if (cell.type === 'gate' && (cell.gate?.required ?? 0) > 0) risks.push('属性关口');
            else if (cell.type === 'wind') risks.push('切换风向');
            else if (cell.type === 'fireShip' && !taken.has(key)) risks.push('清除火船');
            else if (cell.type === 'quest' && cell.flagOnTake && !flags.has(cell.flagOnTake) && cell.name) risks.push(cell.name);
            if (['battle', 'elite', 'boss', 'event'].indexOf(cell.type) >= 0 && !cleared.has(key)) {
                stopReason = '遇战斗或事件将停下';
                break;
            }
            if (!taken.has(key) && ['chest', 'mine', 'herb', 'forage'].indexOf(cell.type) >= 0) {
                const weight = gridCfg.gridItemWeights.iron ?? 1;
                if (load >= gridCfg.carryCapacity - weight) {
                    risks.push('负重将满，采集受限');
                    if (!stopReason) stopReason = '负重已满，后续采集将被放弃';
                }
                load += weight;
            }
            if (cell.type === 'gate' && !passable(cell, party, gridCfg.gateStatMap, flags)) {
                const missingFlag = cell.gate?.requiresFlag && !flags.has(cell.gate.requiresFlag);
                risks.push(missingFlag ? '缺少军令符' : '属性关口未达标');
                if (!stopReason) stopReason = missingFlag ? '缺少军令符，无法过正门；可绕行或先取令' : '属性关口未达标，无法继续前进';
                break;
            }
        }
        const steps = path.length;
        const rationCost = path.length;
        const affordable = steps <= (exp.rations || 0) + Math.max(0, gridCfg.rationGraceSteps - (exp.stepsAfterEmpty || 0));
        return { path, steps, rationCost, risks: Array.from(new Set(risks)), ...(stopReason ? { stopReason } : {}), affordable, projectedLoad: load };
    }

    function promotionCost(heroUid: string): Result<{ cost: ResourceBag; missing: Record<string, number> }> {
        const hero = current.heroes[heroUid];
        if (!hero) return fail('UNKNOWN_ID', '英雄实例不存在');
        const row = config.progression.slice().sort((a, b) => a.level - b.level)[hero.promotion];
        if (!row) return fail('MAX_LEVEL', '已完成全部进阶');
        const missing = missingOf(current.resources, row.cost);
        if (hero.level < row.level) missing.level = row.level - hero.level;
        return ok({ cost: row.cost, missing });
    }

    return {
        get state() { return current; },
        config,
        loadInfo,
        subscribe(listener) {
            listeners.add(listener);
            return () => { listeners.delete(listener); };
        },
        flush() { return persistence.save(current); },
        upgradeBuilding(buildingId) {
            const row = byId(config.buildings, buildingId);
            if (!row) return fail('UNKNOWN_ID', '建筑不存在');
            const targetLevel = current.buildings[buildingId] + 1;
            const target = row.levels.find((l) => l.level === targetLevel);
            if (!target) return fail('MAX_LEVEL', '建筑已满级');
            if (buildingId === 'warehouse' || buildingId === 'manor') {
                const settled = this.collectProduction();
                if (!settled.ok) return fail(settled.code, settled.message);
            }
            const short = insufficient(target.cost);
            if (short) return short;
            const next = clone<GameState>(current);
            spend(next.resources, target.cost);
            next.buildings[buildingId] = targetLevel;
            refreshMapUnlocks(next, config);
            return committed(next, targetLevel);
        },
        collectProduction() {
            const timestamp = now();
            if (timestamp - current.lastProductionAt < 1000) return ok({ elapsedSeconds: 0, gained: {} });
            const next = clone<GameState>(current);
            const receipt = settleProduction(next, timestamp);
            return receipt.elapsedSeconds ? committed(next, receipt) : ok(receipt);
        },
        previewEstates(draft, hours, target) {
            // QX2-a：备料目标可由页面临时指定（工坊升级、当前配方），缺省仍按主动追踪装备计算；
            // 临时目标只影响本次预览，不写追踪、不落档（接缝契约 2026-12-19 节）。
            const tracked = target ? null : this.getTrackedGoalView();
            const trackedGoal = tracked && !tracked.done ? { name: tracked.name, blueprintId: tracked.blueprintId } : null;
            const goal = target ?? trackedGoal;
            if (!goal) return forecastEstates(current, config, draft, hours, now(), resourceCapacities(current, config));
            let cost: Partial<Record<ResourceId, number>> | null = null;
            if ('blueprintId' in goal) {
                const quote = this.costOf('forge', goal.blueprintId);
                // 只对「可备料」的配方显示时间：非资源门槛（品质/图纸/绑定）未过时不给备料预期。
                const onlyResources = quote.ok && Object.keys(quote.value.missing)
                    .every((key) => RESOURCE_KEYS.includes(key as ResourceId));
                if (quote.ok && onlyResources) cost = quote.value.cost;
            } else {
                cost = goal.cost;
            }
            const supply = cost && Object.keys(cost).length > 0 ? { name: goal.name, cost } : undefined;
            return forecastEstates(current, config, draft, hours, now(), resourceCapacities(current, config), supply);
        },
        issueDecrees(draft) {
            const valid = validateDecrees(current, config, draft);
            if (!valid.ok) return fail(valid.code, valid.message);
            if (!valid.value) return ok({ elapsedSeconds: 0, gained: {} });
            const next = clone<GameState>(current);
            const receipt = settleProduction(next, now());
            for (const [id, mode] of Object.entries(draft)) {
                if (mode === 'balanced') delete next.maps[id].decree;
                else next.maps[id].decree = mode;
            }
            return committed(next, receipt);
        },
        setTrainee(heroUid) {
            if (heroUid !== null && !current.heroes[heroUid]) return fail('NOT_OWNED', '尚未拥有该武将');
            if (heroUid !== null && current.formation.includes(heroUid)) return fail('INVALID_ARGUMENT', '请先换下出战武将');
            const next = clone<GameState>(current);
            if (heroUid) next.traineeUid = heroUid;
            else delete next.traineeUid;
            return committed(next,heroUid);
        },
        recruitHero(heroId) {
            return hire(heroId, false);
        },
        searchPrice(heroId) {
            const row = byId(config.heroes, heroId);
            if (!row || row.acquire !== 'tavern' || current.heroes['hero:' + heroId]
                || current.buildings.tavern < Math.max(2,row.requiredTavernLevel)) return null;
            return priceOf(row, true);
        },
        searchHero(heroId) {
            return hire(heroId, true);
        },

        refreshTavern(reason) {
            if (reason !== 'manual' && reason !== 'daily') return fail('INVALID_ARGUMENT', '刷新原因非法');
            const ts = now();
            const today = localDate(ts);
            const isNewDay = current.tavern.lastAutoRefreshDate < today;
            if (!isNewDay && reason === 'daily') return ok({candidates: current.tavern.candidates, cost: 0});
            let cost = 0;
            if (reason === 'manual' && !isNewDay) {
                // 每日首次手动免费；之后消耗精髓。
                cost = current.tavern.manualRefreshCount === 0 ? 0 : MANUAL_REFRESH_BASE;
                if (cost > current.essence) {
                    return fail('INSUFFICIENT_ESSENCE', `精髓不足，还缺 ${cost - current.essence}`, { essence: cost - current.essence });
                }
            }
            const next = clone<GameState>(current);
            if (cost > 0) {
                try { addEssence(next, -cost, 'tavernRefresh', ts); } catch { return fail('INSUFFICIENT_ESSENCE', '精髓不足'); }
            }
            if (isNewDay) next.tavern.lastAutoRefreshDate = today;
            if (reason === 'manual' && !isNewDay) next.tavern.manualRefreshCount += 1;
            else next.tavern.manualRefreshCount = 0;
            next.tavern.groupNo += 1;
            next.tavern.recruitedCandidateIds = [];
            next.tavern.candidates = rollCandidates(next, next.tavern.groupNo, next.tavern.rngState);
            const r = committed(next, { candidates: next.tavern.candidates, cost });
            return r;
        },

        getCandidatePreview(candidateId) {
            const cand = current.tavern.candidates.find((c) => c.candidateId === candidateId);
            if (!cand) return null;
            const row = byId(config.heroes, cand.heroId);
            if (!row) return null;
            const tier = row.aptitudeTier ?? aptitudeOf(config, row.id);
            const hasSignature = tier >= 3;
            const skillName = hasSignature
                ? (config.skills.find((s) => s.id === row.manualSkillId)?.name ?? row.manualSkillId)
                : '无个人专属技（30 级获得职业主动技）';
            const ownedUid = `hero:${row.id}`;
            const owned = !!current.heroes[ownedUid];
            let comparable: { name: string; power: number } | null = null;
            const sameClass = Object.values(current.heroes).find((h) =>
                config.heroes.find((r) => r.id === h.heroId)?.jobId === row.jobId);
            if (sameClass && !owned) {
                const stats = heroStats(current, config, sameClass);
                const cname = config.heroes.find((r) => r.id === sameClass.heroId)?.name ?? sameClass.heroId;
                comparable = { name: cname, power: stats.hp + stats.atk * 10 + stats.def * 8 + stats.spd * 4 };
            }
            return {
                candidateId: cand.candidateId, heroId: cand.heroId,
                name: row.name, classId: row.classId, jobId: row.jobId, camp: row.camp ?? '',
                aptitudeTier: tier, aptitudeName: ['三流', '二流', '一流', '绝世', '封神'][tier - 1] ?? '三流',
                base: row.base, growth: row.growth, skillName, hasSignature,
                owned, silverCost: cand.silverCost, essenceCost: cand.essenceCost, essenceGain: cand.essenceGain,
                comparable,
            };
        },

        recruitCandidate(candidateId) {
            const cand = current.tavern.candidates.find((c) => c.candidateId === candidateId);
            if (!cand) return fail('UNKNOWN_ID', '候选不存在或已刷新');
            if (current.tavern.recruitedCandidateIds.indexOf(candidateId) >= 0) {
                return fail('ALREADY_RECRUITED', '该候选已招募');
            }
            const row = byId(config.heroes, cand.heroId);
            if (!row) return fail('UNKNOWN_ID', '武将配置不存在');
            if (current.buildings.tavern < row.requiredTavernLevel) {
                return fail('BUILDING_LOCKED', '酒馆等级不足', { tavernLevel: row.requiredTavernLevel - current.buildings.tavern });
            }
            const costBag = { silver: cand.silverCost };
            const short = insufficient(costBag);
            if (short) return short;
            if (cand.essenceCost > current.essence) {
                return fail('INSUFFICIENT_ESSENCE', `精髓不足，还缺 ${cand.essenceCost - current.essence}`, { essence: cand.essenceCost - current.essence });
            }
            const uid = `hero:${row.id}`;
            const isDuplicate = !!current.heroes[uid];
            const next = clone<GameState>(current);
            spend(next.resources, costBag);
            if (cand.essenceCost > 0) {
                try { addEssence(next, -cand.essenceCost, 'recruit', now()); } catch { return fail('INSUFFICIENT_ESSENCE', '精髓不足'); }
            }
            next.tavern.recruitedCandidateIds.push(candidateId);
            // P1-2：招募的真实事件计数（候选路径与 hire() 同口径）。重复候选折精髓，不计招募。
            if (!isDuplicate) next.recruitedCount = (next.recruitedCount ?? 0) + 1;
            let result: import('./types').RecruitCandidateResult;
            if (isDuplicate) {
                addEssence(next, cand.essenceGain, 'duplicate', now());
                result = { kind: 'essenceConverted', heroId: row.id, gained: cand.essenceGain, balance: next.essence };
            } else {
                next.heroes[uid] = {
                    uid, heroId: row.id, level: 1, exp: 0, promotion: 0, equipment: {},
                    aptitudeTier: row.aptitudeTier ?? aptitudeOf(config, row.id),
                    professionId: row.classId, professionRank: 0,
                };
                result = { kind: 'newHero', hero: next.heroes[uid] };
            }
            const committedResult = committed(next, result);
            return committedResult;
        },

        setFormation(slots) {
            const invalid = validateSlots(slots);
            if (invalid) return invalid;
            const next = clone<GameState>(current);
            writeActiveSlots(next, slots);
            return committed(next, next.formation);
        },
        autoFormation(squadId, keepHealer = false) {
            const target = squadId ?? current.activeSquadId;
            if (!current.squads.some(s => s.id === target)) return fail('UNKNOWN_ID', '编队不存在');
            // 健康优先、战力其次。两条约束必须同时成立：
            // 1）重伤英雄不能出战，所以健康替补要顶上来——否则一场败仗之后编队里留着的全是伤兵；
            // 2）出征至少 1 人，所以不能因为「没有健康英雄」就把位置空着——
            //    那会让 startExpedition 先报 FORMATION_EMPTY，盖住真正的 EXPEDITION_INJURED 原因。
            // 因此重伤英雄仍可占位，但排序永远排在健康英雄之后。
            const candidates = Object.values(current.heroes)
                .filter(h => squadId === undefined || !h.injured)
                .map(hero => ({hero, power: heroPower(config, hero, current)}))
                .sort((a, b) => Number(!!a.hero.injured) - Number(!!b.hero.injured)
                    || b.power - a.power || a.hero.uid.localeCompare(b.hero.uid))
                .map(entry => entry.hero);
            const ranked = candidates.slice(0, config.balance.maxFormation);
            if (!ranked.length) return fail('EXPEDITION_INJURED', '暂无健康武将，请先疗伤');
            if (keepHealer) {
                const healer = candidates.find(h => !h.injured && canHealTeam(current, config, h));
                if (!healer) return fail('INVALID_ARGUMENT', '暂无能治疗队友的健康武将，已保留原编队');
                if (!ranked.includes(healer)) ranked[ranked.length - 1] = healer;
            }
            const slots: Array<string | null> = new Array(config.balance.maxFormation).fill(null);
            const place = (heroes: HeroState[], indexes: number[]): void => {
                for (const hero of heroes) {
                    let index = indexes.find((i) => slots[i] === null);
                    if (index === undefined) index = slots.findIndex((slot) => slot === null);
                    if (index >= 0) slots[index] = hero.uid;
                }
            };
            // 基线固定前排 3 + 后排 3；maxFormation 只影响可用位置数。
            const frontCount = Math.min(3, Math.ceil(config.balance.maxFormation / 2));
            const frontIndexes = Array.from({ length: frontCount }, (_, i) => i);
            const backIndexes = Array.from({ length: config.balance.maxFormation - frontCount }, (_, i) => frontCount + i);
            place(ranked.filter((h) => config.classes.find((c) => c.id === byId(config.heroes, h.heroId)?.classId)?.defaultSlot === 'front'), frontIndexes);
            place(ranked.filter((h) => slots.indexOf(h.uid) < 0), backIndexes);
            const next = clone<GameState>(current);
            if (target === next.activeSquadId) writeActiveSlots(next, slots);
            else next.squads.find(s => s.id === target)!.slots = slots.slice();
            return committed(next, slots);
        },

        // ---- v4 三套编队与详情 ----
        renameSquad(squadId, name) {
            const squad = current.squads.find((s) => s.id === squadId);
            if (!squad) return fail('UNKNOWN_ID', '编队不存在');
            const trimmed = typeof name === 'string' ? name.trim() : '';
            if (!trimmed || trimmed.length > 12) return fail('INVALID_ARGUMENT', '编队名需为 1～12 字');
            const next = clone<GameState>(current);
            next.squads.find((s) => s.id === squadId)!.name = trimmed;
            return committed(next, next.squads.find((s) => s.id === squadId)!);
        },

        replaceFormationSlot(squadId, slotIndex, heroUid) {
            const squad = current.squads.find((s) => s.id === squadId);
            if (!squad) return fail('UNKNOWN_ID', '编队不存在');
            if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= squad.slots.length) {
                return fail('INVALID_ARGUMENT', '位置越界');
            }
            if (heroUid !== null && (!current.heroes[heroUid])) return fail('NOT_OWNED', '武将不存在');
            if (heroUid !== null && (current.heroes[heroUid].injured || 0) > 0) {
                return fail('EXPEDITION_INJURED', '重伤武将不能上阵');
            }
            // 指定位置替换：若该武将在方案内其他位置，先清空旧位，避免重复。
            const slots = squad.slots.slice();
            const oldIndex = heroUid !== null ? slots.indexOf(heroUid) : -1;
            if (oldIndex >= 0 && oldIndex !== slotIndex) slots[oldIndex] = null;
            slots[slotIndex] = heroUid;
            const invalid = validateSlots(slots);
            if (invalid && !invalid.ok) return fail(invalid.code, invalid.message, invalid.missing);
            const next = clone<GameState>(current);
            const target = next.squads.find((s) => s.id === squadId)!;
            target.slots = slots;
            if (squadId === next.activeSquadId) next.formation = slots.slice();
            return committed(next, target);
        },

        autoDeploy(squadId, towerFloor) {
            if (current.expedition?.pendingSettlementKey || current.tower.pendingSettlementKey) {
                return fail('NODE_PENDING', '请先完成当前战斗');
            }
            const squad = current.squads.find(s => s.id === squadId);
            if (!squad) return fail('UNKNOWN_ID', '编队不存在');
            const invalid = validateSlots(squad.slots);
            if (invalid && !invalid.ok) return fail(invalid.code, invalid.message);
            if (towerFloor !== undefined && (!Number.isInteger(towerFloor) || !isTowerUnlocked(current, config)
                || towerFloor < 1 || towerFloor > current.tower.maxUnlocked)) return fail('TOWER_LOCKED', '该层尚未解锁');
            const plan = bestDeployment(current, config, squadId, towerFloor);
            if (!plan) return fail('INVALID_ARGUMENT', '请先选择上阵武将');
            const next = clone<GameState>(current);
            const target = next.squads.find(s => s.id === squadId)!;
            target.slots = plan.slots.slice();
            target.arrayStyle = plan.style;
            if (squadId === next.activeSquadId) next.formation = target.slots.slice();
            // QX3-a：一键布阵给理由——复用同一次评分，说明站位/阵法选择与相对原位的改善。
            return committed(next, { ...target, deployReason: plan.reason });
        },

        setSquadStyle(squadId, style) {
            if (current.expedition?.pendingSettlementKey || current.tower.pendingSettlementKey) {
                return fail('NODE_PENDING', '请先完成当前战斗');
            }
            if (!validStyle(style)) return fail('INVALID_ARGUMENT', '阵法不存在');
            const next = clone<GameState>(current);
            const target = next.squads.find(s => s.id === squadId);
            if (!target) return fail('UNKNOWN_ID', '编队不存在');
            target.arrayStyle = style;
            return committed(next, target);
        },

        swapFormationSlots(squadId, fromIndex, toIndex) {
            const squad = current.squads.find((s) => s.id === squadId);
            if (!squad) return fail('UNKNOWN_ID', '编队不存在');
            if (!Number.isInteger(fromIndex) || !Number.isInteger(toIndex)
                || fromIndex < 0 || toIndex < 0
                || fromIndex >= squad.slots.length || toIndex >= squad.slots.length) {
                return fail('INVALID_ARGUMENT', '位置越界');
            }
            const next = clone<GameState>(current);
            const target = next.squads.find((s) => s.id === squadId)!;
            const tmp = target.slots[fromIndex];
            target.slots[fromIndex] = target.slots[toIndex];
            target.slots[toIndex] = tmp;
            if (squadId === next.activeSquadId) next.formation = target.slots.slice();
            return committed(next, target);
        },

        applySquad(squadId) {
            const squad = current.squads.find((s) => s.id === squadId);
            if (!squad) return fail('UNKNOWN_ID', '编队不存在');
            const invalid = validateSlots(squad.slots);
            if (invalid && !invalid.ok) return fail(invalid.code, invalid.message, invalid.missing);
            const next = clone<GameState>(current);
            next.activeSquadId = squadId;
            next.formation = squad.slots.slice();
            return committed(next, next.squads.find((s) => s.id === squadId)!);
        },

        getSquadPreview(squadId: string): SquadPreview | null {
            const squad = current.squads.find((s) => s.id === squadId);
            if (!squad) return null;
            const active = current.squads.find((s) => s.id === current.activeSquadId);
            return {
                id: squad.id,
                name: squad.name,
                active: squad.id === current.activeSquadId,
                slots: squad.slots.slice(),
                heroNames: squad.slots.map((uid) => uid ? current.heroes[uid]
                    ? config.heroes.find((h) => h.id === current.heroes[uid].heroId)?.name ?? uid : uid : null),
                tacticsCount: Object.keys(squad.tactics).length,
                autoMode: { ...squad.autoMode },
                expectedEquipment: clone(squad.expectedEquipment),
                slotDifferences: squad.slots.map((uid, i) => uid !== (active?.slots[i] ?? null) ? i : -1).filter((i) => i >= 0),
                autoDifferences: Object.keys({ ...squad.autoMode, ...(active?.autoMode ?? {}) })
                    .filter((uid) => squad.autoMode[uid] !== active?.autoMode[uid]),
            };
        },

        setSquadTactics(squadId: string, heroUid: string, rules: TacticsRules, scope: 'preset' | 'battle-only') {
            const squad = current.squads.find((s) => s.id === squadId);
            if (!squad) return fail('UNKNOWN_ID', '编队不存在');
            if (!current.heroes[heroUid]) return fail('UNKNOWN_ID', '武将不存在');
            if (scope !== 'preset' && scope !== 'battle-only') return fail('INVALID_ARGUMENT', '保存范围非法');
            if (scope === 'battle-only') {
                return fail('BATTLE_STATE_INVALID', '本场战术请通过战斗页暂停面板保存，会话接口不持有战斗实例');
            }
            // 复用 setTactics 的同一套规则校验，但写入方案而非英雄本体。
            const probe = validateRules(heroUid, rules);
            if (!probe.ok) return probe;
            const next = clone<GameState>(current);
            next.squads.find((s) => s.id === squadId)!.tactics[heroUid] = clone<TacticsRules>(rules);
            return committed(next, rules);
        },

        getHeroDetail(heroUid) {
            const hero = current.heroes[heroUid];
            if (!hero) return null;
            const row = config.heroes.find((h) => h.id === hero.heroId);
            const tier = hero.aptitudeTier ?? 1;
            const squadUsage: Array<{ squadId: string; slotIndex: number }> = [];
            for (const squad of current.squads) {
                const slotIndex = squad.slots.indexOf(heroUid);
                if (slotIndex >= 0) squadUsage.push({ squadId: squad.id, slotIndex });
            }
            return {
                uid: hero.uid,
                heroId: hero.heroId,
                name: row?.name ?? hero.heroId,
                classId: row?.classId ?? '',
                level: hero.level,
                exp: hero.exp,
                aptitudeTier: tier,
                aptitudeName: ['三流', '二流', '一流', '绝世', '封神'][tier - 1] ?? '三流',
                professionId: hero.professionId ?? row?.classId ?? '',
                branchId: hero.branchId,
                professionRank: hero.professionRank ?? 0,
                stats: heroStats(current, config, hero),
                injured: hero.injured ?? 0,
                equipment: hero.equipment,
                tactics: hero.tactics ?? {},
                autoMode: current.squads.find((s) => s.id === current.activeSquadId)?.autoMode[heroUid] ?? true,
                squadUsage,
            };
        },

        setHeroAutoMode(heroUid, auto, squadId = current.activeSquadId) {
            if (!current.heroes[heroUid]) return fail('UNKNOWN_ID', '武将不存在');
            if (typeof auto !== 'boolean') return fail('INVALID_ARGUMENT', '自动标记非法');
            const next = clone<GameState>(current);
            const squad = next.squads.find((s) => s.id === squadId);
            if (!squad) return fail('UNKNOWN_ID', '编队不存在');
            squad.autoMode[heroUid] = auto;
            next.heroes[heroUid].tactics = next.heroes[heroUid].tactics ?? {};
            return committed(next, auto);
        },

        quickEquip(heroUid) {
            if (heroUid !== undefined && !current.heroes[heroUid]) return fail('UNKNOWN_ID', '武将不存在');
            if (current.expedition?.pendingSettlementKey || current.tower.pendingSettlementKey) {
                return fail('INVALID_ARGUMENT', '请先完成当前战斗');
            }
            const plan = quickEquipPlan(current, config, heroUid);
            if (!plan.length) return ok(0);
            const next = clone<GameState>(current);
            for (const change of plan) {
                bindOldFan(next, config, change.heroUid, change.itemUid);
                next.heroes[change.heroUid].equipment[change.slot] = change.itemUid;
            }
            return committed(next, plan.length);
        },

        equipItem(heroUid, itemUid) {
            const hero = current.heroes[heroUid];
            const item = current.items[itemUid];
            if (!hero || !item) return fail('UNKNOWN_ID', '英雄或装备不存在');
            const owner = Object.values(current.heroes).find((h) => Object.values(h.equipment).indexOf(itemUid) >= 0);
            if (owner && owner.uid !== heroUid) return fail('EQUIPPED_BY_OTHER', '装备已由其他英雄使用');
            const row = byId(config.equipment, item.blueprintId)!;
            const problem = equipProblem(config, hero.heroId, row, item);
            if (problem) return fail('INVALID_ARGUMENT', problem);
            if (hero.equipment[row.slot] === itemUid) return ok(hero);
            const next = clone<GameState>(current);
            bindOldFan(next, config, heroUid, itemUid);
            next.heroes[heroUid].equipment[row.slot] = itemUid;
            return committed(next, next.heroes[heroUid]);
        },
        /**
         * 换装差值读模型（契约 session §11）：试穿/换人双方的四维差值、被顶掉的
         * 装备、奇物技能变化。纯读不改状态。problem 存在时只有原因没有数值。
         */
        previewEquipDelta(itemUid, heroUid) {
            const item = current.items[itemUid];
            const hero = current.heroes[heroUid];
            if (!item || !hero) return null;
            const row = byId(config.equipment, item.blueprintId);
            if (!row) return null;
            const heroName = (h: { heroId: string }) =>
                config.heroes.find((entry) => entry.id === h.heroId)?.name ?? '武将';
            const skillName = (skillId: string) =>
                config.skills.find((entry) => entry.id === skillId)?.name ?? skillId;
            const squadUsageTexts = (uid: string): string[] => {
                const texts: string[] = [];
                for (const squad of current.squads) {
                    const slotIndex = squad.slots.indexOf(uid);
                    if (slotIndex >= 0) {
                        texts.push(`${squad.name ?? squad.id}·${slotIndex < 3 ? '前' : '后'}${slotIndex % 3 + 1}`);
                    }
                }
                return texts;
            };
            const problem = equipProblem(config, hero.heroId, row, item);
            if (problem) {
                return {
                    itemUid, heroUid, problem,
                    target: {
                        name: heroName(hero), squadUsage: squadUsageTexts(heroUid),
                        before: { hp: 0, atk: 0, def: 0, spd: 0 },
                        after: { hp: 0, atk: 0, def: 0, spd: 0 },
                        delta: { hp: 0, atk: 0, def: 0, spd: 0 },
                    },
                };
            }
            const slot = row.slot;
            const alreadyWearing = hero.equipment[slot] === itemUid;
            const replacedUid = alreadyWearing ? undefined : hero.equipment[slot];
            const replacedRow = replacedUid
                ? byId(config.equipment, current.items[replacedUid]?.blueprintId ?? '') : undefined;
            // 假想状态：原穿戴者卸下 + 目标穿上（同槽旧装备被顶掉）。
            const displacedEntry = alreadyWearing
                ? undefined
                : Object.values(current.heroes).find((h) => Object.values(h.equipment).indexOf(itemUid) >= 0);
            const targetBefore = heroStats(current, config, hero);
            const targetAfterHero = { ...hero, equipment: { ...hero.equipment, [slot]: itemUid } };
            const targetAfter = heroStats(current, config, targetAfterHero);
            const view: import('./types').EquipDeltaPreview = {
                itemUid,
                heroUid,
                target: {
                    name: heroName(hero),
                    squadUsage: squadUsageTexts(heroUid),
                    setChanges: setChanges(hero, targetAfterHero),
                    before: targetBefore,
                    after: targetAfter,
                    delta: {
                        hp: targetAfter.hp - targetBefore.hp,
                        atk: targetAfter.atk - targetBefore.atk,
                        def: targetAfter.def - targetBefore.def,
                        spd: targetAfter.spd - targetBefore.spd,
                    },
                },
            };
            if (displacedEntry) {
                const before = heroStats(current, config, displacedEntry);
                const stripped: Record<string, string | undefined> = { ...displacedEntry.equipment };
                for (const key of Object.keys(stripped)) {
                    if (stripped[key] === itemUid) stripped[key] = undefined;
                }
                const after = heroStats(current, config, { ...displacedEntry, equipment: stripped });
                view.displaced = {
                    name: heroName(displacedEntry),
                    setChanges: setChanges(displacedEntry, { ...displacedEntry, equipment: stripped }),
                    before,
                    after,
                    delta: {
                        hp: after.hp - before.hp,
                        atk: after.atk - before.atk,
                        def: after.def - before.def,
                        spd: after.spd - before.spd,
                    },
                    ...(row.fixedSkillId ? { lostSkillName: skillName(row.fixedSkillId) } : {}),
                };
            }
            if (replacedRow?.name) view.replacedItemName = replacedRow.name;
            if (row.fixedSkillId || replacedRow?.fixedSkillId) {
                view.skillChange = {
                    ...(replacedRow?.fixedSkillId ? { from: skillName(replacedRow.fixedSkillId) } : {}),
                    to: row.fixedSkillId ? skillName(row.fixedSkillId) : '无',
                };
            }
            return view;
        },
        /**
         * 原子换人（契约 session §11）：已穿戴装备换人是「卸下 + 穿上」两步，
         * UI 分开调会在两步之间留下卸下状态。校验与 equipItem 同口径。
         */
        reassignItem(itemUid, toHeroUid) {
            const item = current.items[itemUid];
            const target = current.heroes[toHeroUid];
            if (!item || !target) return fail('UNKNOWN_ID', '装备或英雄不存在');
            const row = byId(config.equipment, item.blueprintId)!;
            const problem = equipProblem(config, target.heroId, row, item);
            if (problem) return fail('INVALID_ARGUMENT', problem);
            const owner = Object.values(current.heroes).find((h) => Object.values(h.equipment).indexOf(itemUid) >= 0);
            if (owner && owner.uid === toHeroUid) return ok(target);
            const next = clone<GameState>(current);
            if (owner) {
                for (const key of ['weapon', 'helmet', 'armor', 'leggings', 'boots', 'mount', 'trinket'] as const) {
                    if (next.heroes[owner.uid].equipment[key] === itemUid) delete next.heroes[owner.uid].equipment[key];
                }
            }
            if (target.equipment[row.slot] && target.equipment[row.slot] !== itemUid) {
                delete next.heroes[toHeroUid].equipment[row.slot];
            }
            bindOldFan(next, config, toHeroUid, itemUid);
            next.heroes[toHeroUid].equipment[row.slot] = itemUid;
            return committed(next, next.heroes[toHeroUid]);
        },
        unequipItem(heroUid, slot) {
            if (!current.heroes[heroUid]) return fail('UNKNOWN_ID', '英雄不存在');
            if (['weapon', 'helmet', 'armor', 'leggings', 'boots', 'mount', 'trinket'].indexOf(slot) < 0) {
                return fail('INVALID_ARGUMENT', '装备部位非法');
            }
            if (!current.heroes[heroUid].equipment[slot]) return ok(current.heroes[heroUid]);
            const next = clone<GameState>(current);
            delete next.heroes[heroUid].equipment[slot];
            return committed(next, next.heroes[heroUid]);
        },
        startExpedition(mapId) {
            const healed = this.refreshInjuries();
            if (!healed.ok) return fail(healed.code, healed.message);
            const map = byId(config.maps, mapId);
            if (!map) return fail('UNKNOWN_ID', '地图不存在');
            if (!current.maps[mapId]?.unlocked) return fail('MAP_LOCKED', '地图尚未解锁');
            if (current.expedition) return fail('EXPEDITION_ACTIVE', '已有进行中的探索');
            const deployed = current.formation.filter((uid): uid is string => uid !== null);
            if (deployed.length === 0) return fail('FORMATION_EMPTY', '至少安排 1 名武将才能出征');
            // 基线允许 1～6 人出征：空位是风险提示，不是硬阻断。
            // 出征准备页负责把「当前 X/6 人、空位风险」明确写给玩家。
            // sg4c-3：重伤英雄不能出战；只有队伍里一个健康英雄都没有时才拒绝出征。
            // 部分重伤时允许带健康成员出征（玩家应用替补把重伤位换下，但这不阻塞核心循环）。
            const anyHealthy = current.formation.some((uid) => uid && (current.heroes[uid].injured || 0) === 0);
            if (!anyHealthy) return fail('EXPEDITION_INJURED', '队伍中没有可出战英雄，请先恢复重伤');
            const next = clone<GameState>(current);
            const sequence = next.nextExpeditionSeq++;
            const seed = hash32(`${next.saveId}:${mapId}:${sequence}:${config.balance.seedSalt}`);
            const expedition: ExpeditionState = {
                id: `expedition:${sequence}`,
                mapId,
                seed,
                nextNodeIndex: 0,
                attempt: 0,
                pendingNodeId: null,
                pendingEventId: null,
                pendingSettlementKey: null,
            };
            if (map.grid) {
                const runtime = buildGrid(map, seed);
                const entryCell = map.grid.cells.find((c) => c.type === 'entry');
                if (!entryCell) return fail('INVALID_STATE', '网格地图缺少入口');
                const entry = { x: entryCell.x, y: entryCell.y };
                const key = cellKey(entry.x, entry.y);
                // 出征粮草由食物转换，带上限：food → rations。
                // rationsPerFood 是整数倍（默认 1），粮草上限取 maxRations（负重上限是另一回事）。
                const converted = current.resources.food * gridCfg.rationsPerFood;
                const rations = Math.min(converted, gridCfg.maxRations);
                const foodCost = Math.ceil(rations / gridCfg.rationsPerFood);
                spend(next.resources, { food: foodCost });
                expedition.mode = 'grid';
                expedition.entry = entry;
                expedition.pos = entry;
                expedition.visited = [key];
                expedition.visible = visibleKeys(entry, gridCfg.visionRadius, map.grid);
                expedition.rations = rations;
                expedition.stepsAfterEmpty = 0;
                expedition.carried = {};
                expedition.secured = {};
                expedition.camps = 0;
                expedition.load = 0;
                expedition.flags = [];
                expedition.objectiveDone = false;
                expedition.scoutedCells = [];
                expedition.restCount = 0;
                // 种子可达性：先拿令牌再过门也算可达；否则有令的门会被误判死图。
                const reachableFlags = new Set((map.grid?.cells || [])
                    .map((cell) => cell.flagOnTake)
                    .filter((flag): flag is string => !!flag));
                if (runtime.size === 0 || !gridReachable(map, seed, partyStatsFrom(next), reachableFlags)) {
                    return fail('INVALID_STATE', '该种子的地图不可达，请重试');
                }
            }
            next.expedition = expedition;
            return committed(next, expedition);
        },
        advanceNode() {
            const expedition = current.expedition;
            if (!expedition) return fail('NO_EXPEDITION', '当前没有探索');
            // 网格远征只能走 moveTo：两套流程共用一份远征状态，混用会让位置与粮草对不上。
            if (expedition.mode === 'grid') return fail('INVALID_STATE', '网格探索请用 moveTo 移动');
            if (expedition.pendingNodeId || expedition.pendingEventId) return fail('NODE_PENDING', '请先完成当前节点');
            const map = byId(config.maps, expedition.mapId)!;
            const node = map.nodes[expedition.nextNodeIndex];
            if (!node) return fail('INVALID_STATE', '探索节点已结束');
            const short = insufficient({ food: map.foodCost });
            if (short) return short;
            const next = clone<GameState>(current);
            spend(next.resources, { food: map.foodCost });
            const target = next.expedition!;
            let eventId: string | undefined;
            let settlementKey: string | undefined;
            let completed = false;
            if (node.kind === 'chest') {
                completeNodeRewards(next, node);
                target.nextNodeIndex += 1;
                completed = true;
            } else if (node.kind === 'event') {
                const pool = config.events.filter((e) => e.mapId === map.id);
                eventId = pool[hash32(`${target.seed}:${node.id}`) % pool.length].id;
                target.pendingNodeId = node.id;
                target.pendingEventId = eventId;
            } else {
                target.attempt += 1;
                settlementKey = `battle:${target.id}:${node.id}:${target.attempt}`;
                target.pendingNodeId = node.id;
                target.pendingSettlementKey = settlementKey;
            }
            return committed(next, { nodeId: node.id, kind: node.kind, eventId, settlementKey, completed });
        },
        chooseEventOption(optionId) {
            const expedition = current.expedition;
            if (!expedition?.pendingEventId || !expedition.pendingNodeId) return fail('NO_PENDING_EVENT', '当前没有待处理事件');
            const event = byId(config.events, expedition.pendingEventId)!;
            const option = event.options.find((o) => o.id === optionId);
            if (!option) return fail('UNKNOWN_OPTION', '事件选项不存在');
            const short = insufficient(option.cost);
            if (short) return short;
            const map = byId(config.maps, expedition.mapId)!;
            const next = clone<GameState>(current);
            spend(next.resources, option.cost);
            if (expedition.mode === 'grid') {
                const target = next.expedition!;
                if (option.id === 'aid' && rescueEvent(current)) {
                    target.flags = target.flags || [];
                    addUnique(target.flags, [RESCUE_FLAG]);
                }
                // live 剧情：事件选项命中登记表触发选择时写进度 flag（现仅周瑜《火烧赤壁》）；赵云救援是地图既有内容，单独落 flag。
                const storyFlag = storyChoiceFlag(current, event.id, optionId);
                if (storyFlag) {
                    target.flags = target.flags || [];
                    addUnique(target.flags, [storyFlag]);
                }
                // 网格事件：食材进 carried（未入仓），其余资源按城池容量入仓。
                const carried = target.carried || {};
                let load = target.load || 0;
                for (const [key, amount] of Object.entries(option.reward)) {
                    if (key === 'ingredient') {
                        carried.ingredient = (carried.ingredient || 0) + amount;
                        load += amount * (gridCfg.gridItemWeights.ingredient ?? 1);
                        continue;
                    }
                    grant(next.resources, { [key]: amount } as ResourceBag, resourceCapacities(next, config));
                }
                target.carried = carried;
                target.load = load;
                addUnique(next.knownBlueprintIds, option.blueprintIds);
                grantUnique(next, option.uniqueItemId);
                grantExp(next, option.exp);
            } else {
                // 线性事件：奖励即时入仓。
                const node = map.nodes.find((n) => n.id === expedition.pendingNodeId);
                grant(next.resources, option.reward, resourceCapacities(next, config));
                addUnique(next.knownBlueprintIds, option.blueprintIds);
                grantExp(next, option.exp);
                next.expedition!.nextNodeIndex += 1;
                // 线性远征同样必须清空 pending：否则 nextNodeIndex 已经前进，
                // 下一次 advanceNode 却被残留的 pendingEventId 挡住，玩家卡死在事件格。
                next.expedition!.pendingNodeId = null;
                next.expedition!.pendingEventId = null;
                return committed(next, { nodeId: node ? node.id : expedition.pendingNodeId, kind: node ? node.kind : 'event', eventId: event.id, completed: true });
            }
            next.expedition!.pendingNodeId = null;
            next.expedition!.pendingEventId = null;
            return committed(next, { nodeId: expedition.pendingNodeId, kind: 'event', eventId: event.id, completed: true });
        },
        previewRewardReturn,
        returnWithRewards(preview) {
            const result = previewRewardReturn();
            if (!result.ok) return result;
            const actual = result.value;
            // 确认期间可能收菜或换了远征。只按当前状态结算，不信任页面传来的数额。
            if (preview?.expeditionId !== actual.expeditionId || RESOURCE_KEYS.some((key) =>
                preview.gained?.[key] !== actual.gained[key] || preview.overflow?.[key] !== actual.overflow[key])) {
                return fail('INVALID_STATE', '回城收益已变化，请重新确认');
            }
            const next = clone<GameState>(current);
            endExpedition(next, true);
            return committed(next, actual);
        },

        retreat() {
            if (!current.expedition) return fail('NO_EXPEDITION', '当前没有探索');
            if (current.expedition.mode === 'grid' && current.expedition.pendingSettlementKey) {
                return fail('NODE_PENDING', '请先完成当前战斗');
            }
            const next = clone<GameState>(current);
            const exp = next.expedition!;
            if (exp.mode === 'grid') {
                // 网格远征：在入口处撤退无损，否则丢未入仓奖励。
                const atEntry = !!exp.pos && !!exp.entry && exp.pos.x === exp.entry.x && exp.pos.y === exp.entry.y;
                endExpedition(next, atEntry);
            } else {
                // 线性远征沿用 v2 语义：奖励已即时入仓，直接结束。
                next.expedition = null;
            }
            return committed(next, true);
        },

        // ---- sg4c 网格命令 ----

        moveTo(x, y) {
            const exp = current.expedition;
            if (!exp) return fail('NO_EXPEDITION', '当前没有探索');
            if (exp.mode !== 'grid') return fail('INVALID_STATE', '当前远征不是网格模式');
            if (exp.pendingNodeId || exp.pendingEventId || exp.pendingSettlementKey) {
                return fail('NODE_PENDING', '请先完成当前格子');
            }
            const map = byId(config.maps, exp.mapId)!;
            const grid = map.grid!;
            const runtime = buildGrid(map, exp.seed);
            const from = exp.pos!;
            const targetKey = cellKey(x, y);
            if (x < 0 || y < 0 || x >= grid.width || y >= grid.height) {
                return fail('INVALID_ARGUMENT', `目标格越界：${targetKey}`);
            }
            const visible = new Set(exp.visible || []);
            const path = findPath(runtime, visible, from, { x, y }, partyStatsFrom(current), gridCfg.gateStatMap,
                new Set(exp.flags || []));
            if (path === null) return fail('NO_PATH', `没有通往 ${targetKey} 的已知路径`);
            if (path.length === 0) return ok({ nodeId: cellKey(from.x, from.y), kind: 'move', completed: true, pos: from, path: [] });

            const next = clone<GameState>(current);
            const target = next.expedition!;
            const visited = new Set(target.visited || []);
            /** 已结算过采集奖励的格：重复命令不重复发奖。 */
            const taken = new Set(target.takenCells || []);
            /** 已打赢的战斗格：清掉的怪不再复活。 */
            const cleared = new Set(target.clearedCells || []);
            let rations = target.rations || 0;
            let stepsAfterEmpty = target.stepsAfterEmpty || 0;
            let moved = 0;
            let lastPos = from;
            let forcedReturn: 'ration' | undefined;
            /** 符文错序提示（契约 §17）：非空表示本次移动作废并传回入口。 */
            let runeWrong: string | undefined;
            /** 移动前的续航，错序传送时回滚，不扣粮草。 */
            const rationsBefore = rations;
            const stepsAfterEmptyBefore = stepsAfterEmpty;
            const runeOrder = grid.runeOrder || [];
            /** 路径中途停下的格键（战斗格或事件格）；剩下的路径留给玩家再次点。 */
            let stoppedAt: string | undefined;
            /** 本次移动中首次写入的地标标记：带标记的任务格只发一次补给（契约 §16）。 */
            const newlyTakenFlags = new Set<string>();

            for (const stepKey of path) {
                const stepPos = parseCellKey(stepKey);
                if (!stepPos) continue;
                // 逐格消耗粮草：粮草归零后进入宽限，超过宽限强制回城。
                if (rations > 0) {
                    rations -= 1;
                } else {
                    stepsAfterEmpty += 1;
                    if (stepsAfterEmpty > gridCfg.rationGraceSteps) {
                        forcedReturn = 'ration';
                        break;
                    }
                }
                lastPos = stepPos;
                visited.add(stepKey);
                moved += 1;
                // 路径中途遇到战斗格或事件格就停在这一格（契约 §5）：
                // 不许一命令跨过多格待处理事件——踩上去就得打，打完才能继续走。
                const step = runtime.get(stepKey);
                // 荆州符文顺序（契约 §17）：错序不写标记、不扣粮草，直接传送回入口。
                // 已按序写过的符文重复踩是幂等的，不当作错序（隐藏奇物格可重访）。
                if (step && runeOrder.length > 0 && step.flagOnTake && runeOrder.indexOf(step.flagOnTake) >= 0
                    && (target.flags || []).indexOf(step.flagOnTake) < 0) {
                    const rank = runeOrder.indexOf(step.flagOnTake);
                    const written = runeOrder.filter((flag) => (target.flags || []).indexOf(flag) >= 0).length;
                    if (rank !== written) {
                        runeWrong = `符文顺序错误：应先激活${runeOrder[written]}，已传送回入口，未扣粮草`;
                        lastPos = exp.entry || from;
                        rations = rationsBefore;
                        stepsAfterEmpty = stepsAfterEmptyBefore;
                        break;
                    }
                }
                if (step && (step.flagOnTake || (step.flagClears && step.flagClears.length > 0))) {
                    target.flags = target.flags || [];
                    // 先清对立状态再写入：赤壁东风台会清掉 wind-west，反之亦然。
                    for (const clear of step.flagClears || []) {
                        const at = target.flags.indexOf(clear);
                        if (at >= 0) target.flags.splice(at, 1);
                    }
                    if (step.flagOnTake && target.flags.indexOf(step.flagOnTake) < 0) {
                        target.flags.push(step.flagOnTake);
                        newlyTakenFlags.add(step.flagOnTake);
                        // 地标补给随标记入账：路过也会拿到，不要求把它当落点。
                        if (step.type === 'quest') {
                            completeNodeRewards(next, {
                                reward: step.reward || {},
                                blueprintIds: step.blueprintIds || [],
                                exp: step.exp || 0,
                            });
                        }
                        // 三处按序写满 → 图鉴可回看（契约 §17）；重复移动不重复写。
                        if (runeOrder.length > 0
                            && runeOrder.every((flag) => (target.flags || []).indexOf(flag) >= 0)
                            && (next.collection.discovered || []).indexOf('map:jingzhou-rune-order') < 0) {
                            next.collection.discovered = next.collection.discovered || [];
                            next.collection.discovered.push('map:jingzhou-rune-order');
                        }
                    }
                }
                if (step && (step.type === 'event'
                    || (!cleared.has(stepKey) && (step.type === 'battle' || step.type === 'elite' || step.type === 'boss')))) {
                    stoppedAt = stepKey;
                    break;
                }
            }

            // 更新视野（含走过的格子永久可见）。
            const newVisible = new Set(visible);
            const beaconCount = (target.flags || []).filter((flag) => flag.startsWith('zhuojun-beacon-')).length;
            for (const key of visibleKeys(lastPos, gridCfg.visionRadius + beaconCount, grid)) newVisible.add(key);
            for (const key of visited) newVisible.add(key);

            target.pos = lastPos;
            target.visited = Array.from(visited);
            target.visible = Array.from(newVisible);
            target.rations = rations;
            target.stepsAfterEmpty = stepsAfterEmpty;
            target.clearedCells = Array.from(cleared);

            // 符文错序：本次移动作废，位置回到入口，续航已回滚，不走落点结算。
            if (runeWrong) {
                log(next, 'move', runeWrong, { reason: 'rune-order' });
                return committed(next, {
                    nodeId: cellKey(lastPos.x, lastPos.y), kind: 'move', completed: true,
                    pos: lastPos, path: path.slice(0, moved), runeNotice: runeWrong, teleported: true,
                });
            }

            // 强制回城：丢未入仓奖励，粮草剩余变回食物。
            if (forcedReturn) {
                log(next, 'return', '粮草耗尽，强制回城，未入仓奖励丢失', { reason: 'ration' });
                endExpedition(next, false);
                return committed(next, {
                    nodeId: cellKey(lastPos.x, lastPos.y), kind: 'move', completed: true,
                    path: path.slice(0, moved), forcedReturn,
                });
            }

            // 落脚格结算：战斗/事件设 pending；采集/宝箱/草药进 carried。
            // 路径中途停下时，落脚格就是停下的那一格，不是玩家点的远处那格。
            const landingKey = stoppedAt || cellKey(lastPos.x, lastPos.y);
            const landing = runtime.get(landingKey);
            const result: NodeAdvance = {
                nodeId: landing?.nodeId || landingKey,
                kind: (landing?.type || 'empty') as NodeAdvance['kind'],
                completed: false,
                pos: lastPos,
                path: path.slice(0, moved),
                // 路径没走完：剩下的留给玩家再次点。
                ...(stoppedAt ? { stopped: true } : {}),
            };
            if (!landing) {
                result.completed = true;
                return committed(next, result);
            }
            switch (landing.type) {
                case 'battle':
                case 'elite':
                case 'boss': {
                    const node = landing.nodeId ? map.nodes.find((n) => n.id === landing.nodeId) : undefined;
                    if (!node) {
                        result.completed = true;
                        return committed(next, result);
                    }
                    // 打过的怪不再复活：同一格再踩一次不重新开打（清场的怪留在场上没意义）。
                    const battleCellKey = cellKey(lastPos.x, lastPos.y);
                    if (cleared.has(battleCellKey)) {
                        result.completed = true;
                        break;
                    }
                    target.attempt += 1;
                    const key = `battle:${target.id}:${landing.nodeId || battleCellKey}:${target.attempt}`;
                    target.pendingNodeId = node.id;
                    target.pendingSettlementKey = key;
                    target.pendingGridCell = battleCellKey;
                    result.settlementKey = key;
                    result.kind = node.kind;
                    break;
                }
                case 'event': {
                    const eventId = resolveGridEventId(target, map, cellKey(lastPos.x, lastPos.y), landing);
                    if (eventId) {
                        target.pendingNodeId = landing.nodeId || cellKey(lastPos.x, lastPos.y);
                        target.pendingEventId = eventId;
                        result.eventId = eventId;
                    } else {
                        result.completed = true;
                    }
                    break;
                }
                case 'chest':
                case 'mine':
                case 'herb':
                case 'forage':
                case 'hidden': {
                    // 采集奖励进 carried（未入仓），受负重上限约束。
                    // 隐藏格踩上去才现形：按 revealsAs 当作它隐藏的东西结算。
                    const asType = landing.type === 'hidden' ? (landing.revealsAs || 'chest') : landing.type;
                    // 一次性：同一格再踩一次不再发奖（重复命令不重复发奖）。
                    const cellKeyNow = cellKey(lastPos.x, lastPos.y);
                    if (taken.has(cellKeyNow)) {
                        result.completed = true;
                        break;
                    }
                    const carried = target.carried || {};
                    let load = target.load || 0;
                    for (const [key, amount] of Object.entries(landing.reward)) {
                        const weight = gridCfg.gridItemWeights[key] ?? 1;
                        const room = Math.max(0, gridCfg.carryCapacity - load);
                        const take = weight > 0 ? Math.min(amount, Math.floor(room / weight)) : amount;
                        const item = key as keyof CarriedBag;
                        if (take < amount) {
                            result.uncollected = result.uncollected || {};
                            result.uncollected[item] = amount - take;
                        }
                        if (take <= 0) continue;
                        carried[item] = (carried[item] || 0) + take;
                        load += take * weight;
                    }
                    target.carried = carried;
                    target.load = load;
                    // 发奖后再写回坐标，含部分领取或满载的情况，重访不能重置奖励。
                    taken.add(cellKeyNow);
                    target.takenCells = Array.from(taken);
                    addUnique(next.knownBlueprintIds, landing.blueprintIds);
                    if (grantUnique(next, landing.uniqueItemId)) {
                        result.kind = 'hidden';
                    } else {
                        result.kind = asType as NodeAdvance['kind'];
                    }
                    result.completed = true;
                    break;
                }
                case 'quest': {
                    // 任务点：奖励直接入仓（关键进度不因随机布局丢失），并记进蓝图。
                    // 地标格（带 flagOnTake）的补给已在标记写入时发放，这里不重复发。
                    if (!landing.flagOnTake) {
                        completeNodeRewards(next, { reward: landing.reward, blueprintIds: landing.blueprintIds, exp: landing.exp });
                        grantUnique(next, landing.uniqueItemId);
                    }
                    result.completed = true;
                    break;
                }
                default:
                    result.completed = true;
                    break;
            }
            log(next, 'move', `走到 ${cellKey(lastPos.x, lastPos.y)}，粮草 ${rations}`, {
                from: cellKey(from.x, from.y), to: cellKey(lastPos.x, lastPos.y), delta: moved,
            });
            return committed(next, result);
        },

        camp() {
            const exp = current.expedition;
            if (!exp || exp.mode !== 'grid') return fail('NO_EXPEDITION', '当前没有网格探索');
            const camps = exp.camps || 0;
            if (camps >= gridCfg.maxCamps) return fail('CAMP_LIMIT', '本图扎营次数已用尽');
            const carried = exp.carried || {};
            const ingredient = carried.ingredient || 0;
            if (ingredient <= 0) return fail('INSUFFICIENT_RESOURCES', '没有食材可做成粮草');
            const consumed = ingredient;
            const gained = consumed * gridCfg.rationsPerIngredient;
            const next = clone<GameState>(current);
            const target = next.expedition!;
            target.carried = { ...carried, ingredient: 0 };
            target.rations = (target.rations || 0) + gained;
            target.camps = camps + 1;
            target.load = loadOf(target.carried, gridCfg.gridItemWeights);
            log(next, 'resource', `扎营用 ${consumed} 食材做成 ${gained} 粮草`, { key: 'ingredient', delta: -consumed });
            return committed(next, { rations: target.rations, camps: target.camps, consumed });
        },

        // ---- M4 探索交互命令 ----

        previewPath(x, y) {
            const exp = current.expedition;
            if (!exp || exp.mode !== 'grid') return null;
            const map = byId(config.maps, exp.mapId)!;
            if (!map.grid || !Number.isInteger(x) || !Number.isInteger(y)) return null;
            if (x < 0 || y < 0 || x >= map.grid.width || y >= map.grid.height) return null;
            if (exp.pendingNodeId || exp.pendingEventId || exp.pendingSettlementKey) return null;
            return previewOf(current, buildGrid(map, exp.seed), exp, { x, y });
        },

        openableCells() {
            const exp = current.expedition;
            if (!exp || exp.mode !== 'grid') return [];
            const map = byId(config.maps, exp.mapId)!;
            if (!map.grid) return [];
            if (exp.pendingNodeId || exp.pendingEventId || exp.pendingSettlementKey) return [];
            return openableKeys(exp, buildGrid(map, exp.seed), partyStatsFrom(current));
        },

        campAction(kind) {
            const exp = current.expedition;
            if (!exp || exp.mode !== 'grid') return fail('NO_EXPEDITION', '当前没有网格探索');
            if (exp.pendingNodeId || exp.pendingEventId || exp.pendingSettlementKey) {
                return fail('NODE_PENDING', '请先完成当前格子');
            }
            if (kind === 'prepare') {
                // 整备只打开队伍/装备面板，不改变战斗与远征状态；表述为只读确认。
                return ok({ kind, message: '可查看队伍、调整装备；已发生的战斗不受影响' });
            }
            const next = clone<GameState>(current);
            const target = next.expedition!;
            const camps = target.camps || 0;
            if (camps >= gridCfg.maxCamps) return fail('CAMP_LIMIT', '本次远征扎营次数已用尽');

            if (kind === 'cook') {
                const ingredient = (target.carried || {}).ingredient || 0;
                if (ingredient <= 0) return fail('INSUFFICIENT_RESOURCES', '没有食材可做成粮草');
                const gained = ingredient * gridCfg.rationsPerIngredient;
                target.carried = { ...target.carried, ingredient: 0 };
                target.rations = (target.rations || 0) + gained;
                target.load = loadOf(target.carried, gridCfg.gridItemWeights);
                target.camps = camps + 1;
                log(next, 'resource', `扎营用 ${ingredient} 食材做成 ${gained} 粮草`, { key: 'ingredient', delta: -ingredient });
                return committed(next, { kind, message: `用 ${ingredient} 食材做成 ${gained} 粮草`, rations: target.rations, camps: target.camps });
            }

            if (kind === 'rest') {
                let recovered = 0;
                for (const uid of next.formation) {
                    if (!uid) continue;
                    const hero = next.heroes[uid];
                    if (!hero || (hero.injured || 0) <= 0) continue;
                    hero.injured = (hero.injured || 0) - 1;
                    if (!hero.injured) delete hero.recoverySince;
                    recovered += 1;
                }
                if (recovered === 0) return ok({ kind, message: '全队无需休整，未消耗扎营次数', recovered: 0 });
                target.camps = camps + 1;
                target.restCount = (target.restCount || 0) + 1;
                log(next, 'resource', `扎营休整，${recovered} 人恢复 1 层重伤`, { reason: 'rest' });
                return committed(next, { kind, message: `${recovered} 人各恢复 1 层重伤`, camps: target.camps, recovered });
            }

            // scout：揭示当前视野外一圈格子，只给地形信息，不触发事件与战斗。
            const map = byId(config.maps, exp.mapId)!;
            const runtime = buildGrid(map, exp.seed);
            const visible = new Set(target.visible || []);
            const scouted = new Set(target.scoutedCells || []);
            const center = target.pos!;
            let revealed = 0;
            for (let dy = -gridCfg.visionRadius - 1; dy <= gridCfg.visionRadius + 1; dy += 1) {
                for (let dx = -gridCfg.visionRadius - 1; dx <= gridCfg.visionRadius + 1; dx += 1) {
                    const key = cellKey(center.x + dx, center.y + dy);
                    if (!runtime.has(key) || visible.has(key)) continue;
                    visible.add(key);
                    scouted.add(key);
                    revealed += 1;
                }
            }
            if (revealed === 0) return ok({ kind, message: '附近没有可侦察的新区域', revealed: 0 });
            target.visible = Array.from(visible);
            target.scoutedCells = Array.from(scouted);
            target.camps = camps + 1;
            log(next, 'resource', `扎营侦察，揭示 ${revealed} 格`, { reason: 'scout' });
            return committed(next, { kind, message: `揭示 ${revealed} 格地形`, camps: target.camps, revealed });
        },

        useScroll() {
            const exp = current.expedition;
            if (!exp || exp.mode !== 'grid') return fail('NO_EXPEDITION', '当前没有网格探索');
            if (exp.pendingSettlementKey) return fail('NODE_PENDING', '请先完成当前战斗');
            if (current.resources.food < 0) return fail('INVALID_STATE', '资源状态异常');
            // 回城卷轴是城池道具，切片里用 silver 表示一次性补给；持有 silver 才能用。
            if (current.resources.silver < 1) return fail('NO_SCROLL', '没有回城卷轴');
            const next = clone<GameState>(current);
            spend(next.resources, { silver: 1 });
            endExpedition(next, true);
            return committed(next, true);
        },

        dropItem(key, amount) {
            const exp = current.expedition;
            if (!exp || exp.mode !== 'grid') return fail('NO_EXPEDITION', '当前没有网格探索');
            if (!Number.isInteger(amount) || amount <= 0) return fail('INVALID_ARGUMENT', '丢弃数量必须是正整数');
            const carried = exp.carried || {};
            const held = carried[key as keyof CarriedBag] || 0;
            if (held < amount) return fail('INVALID_ARGUMENT', `丢弃数量超过持有量：${key}`);
            const next = clone<GameState>(current);
            const target = next.expedition!;
            const rest = held - amount;
            if (rest === 0) delete target.carried![key as keyof CarriedBag];
            else target.carried![key as keyof CarriedBag] = rest;
            target.load = loadOf(target.carried!, gridCfg.gridItemWeights);
            return committed(next, target.carried!);
        },

        gridView() {
            const exp = current.expedition;
            if (!exp || exp.mode !== 'grid') return null;
            const map = byId(config.maps, exp.mapId)!;
            const runtime = buildGrid(map, exp.seed);
            const visible = new Set(exp.visible || []);
            const visited = new Set(exp.visited || []);
            const taken = new Set(exp.takenCells || []);
            const cleared = new Set(exp.clearedCells || []);
            const party = partyStatsFrom(current);
            const openable = new Set(openableKeys(exp, runtime, party));
            const currentKey = exp.pos ? cellKey(exp.pos.x, exp.pos.y) : '';
            const cells: GridView['cells'] = [];
            const cellStates: GridCellView[] = [];
            // 注意：Cocos 转译器会把 [...Set] 变成 [].concat(Set)，得到 Set 对象而非键。
            // 这里显式循环添加，保证 web/微信包与 vitest 的领域行为一致。
            const known = new Set<string>();
            for (const key of visible) known.add(key);
            for (const key of visited) known.add(key);
            for (const key of exp.scoutedCells || []) known.add(key);
            for (const [key, cell] of runtime) {
                if (!known.has(key)) continue;
                const state: GridCellView['state'] = key === currentKey ? 'current'
                    : openable.has(key) ? 'openable'
                        : visible.has(key) ? 'visible'
                            : 'memory';
                const activated = (cell.type === 'quest' || cell.type === 'fireShip') && !!cell.flagOnTake && (exp.flags || []).includes(cell.flagOnTake);
                const collected = taken.has(key) || activated;
                const view: GridCellView = {
                    x: cell.x, y: cell.y, type: cell.type, state,
                    taken: collected,
                    cleared: cleared.has(key),
                    label: cellLabel(cell, collected, cleared.has(key)),
                };
                if (cell.nodeId) view.nodeId = cell.nodeId;
                if (cell.type === 'event') {
                    // 伏兵预警（契约 §19）：与移动落地走同一个分配函数（resolveGridEventId），
                    // 预警才不会说谎。只有已揭示格进这个循环，迷雾外的伏兵不剧透。
                    const eventId = resolveGridEventId(exp, map, key, cell);
                    if (eventId && byId(config.events, eventId)?.template === 'ambush') view.danger = true;
                }
                if (cell.type === 'gate' && cell.gate) {
                    const statKey = gridCfg.gateStatMap[cell.gate.stat];
                    view.gate = {
                        stat: cell.gate.stat,
                        required: cell.gate.required,
                        current: statKey === 'spd' ? party.dex : statKey === 'int' ? party.int : party.str,
                        ...(cell.gate.requiresFlag ? {
                            requiresFlag: cell.gate.requiresFlag,
                            hasFlag: (exp.flags || []).indexOf(cell.gate.requiresFlag) >= 0,
                        } : {}),
                    };
                }
                cellStates.push(view);
                if (visible.has(key)) {
                    cells.push({ x: cell.x, y: cell.y, type: cell.type, ...(cell.nodeId ? { nodeId: cell.nodeId } : {}) });
                }
            }
            return {
                pos: exp.pos!,
                rations: exp.rations || 0,
                stepsAfterEmpty: exp.stepsAfterEmpty || 0,
                carried: exp.carried || {},
                secured: exp.secured || {},
                load: exp.load || 0,
                capacity: gridCfg.carryCapacity,
                camps: exp.camps || 0,
                maxCamps: gridCfg.maxCamps,
                visited: exp.visited || [],
                visible: exp.visible || [],
                cells,
                cellStates,
                openable: Array.from(openable),
                objective: objectiveOf(current, map, runtime, exp),
            };
        },

        recoverySeconds(heroUid) {
            const hero = current.heroes[heroUid];
            if (!hero?.injured) return 0;
            const elapsed = Math.max(0, Math.max(now(), current.updatedAt) - (hero.recoverySince ?? current.updatedAt));
            return Math.max(0, Math.ceil((RECOVERY_MS - elapsed) / 1000));
        },
        refreshInjuries() {
            if (!Object.values(current.heroes).some(h => h.injured && !this.recoverySeconds(h.uid))) return ok(0);
            const next = clone<GameState>(current);
            const healed = settleInjuries(next, Math.max(current.updatedAt, now()));
            return healed ? committed(next, healed) : ok(0);
        },
        recoverHero(heroUid) {
            if (current.expedition?.pendingSettlementKey || current.tower.pendingSettlementKey) {
                return fail('INVALID_STATE', '请先结束战斗再治疗');
            }
            const healed = this.refreshInjuries();
            if (!healed.ok) return fail(healed.code, healed.message);
            const hero = current.heroes[heroUid];
            if (!hero) return fail('UNKNOWN_ID', '英雄不存在');
            const injured = hero.injured || 0;
            if (injured <= 0) return ok(hero);
            const have = current.resources.herb || 0;
            if (have < injured) return fail('INSUFFICIENT_RESOURCES', `草药不足，还缺 ${injured - have} 份`, { herb: injured - have });
            const next = clone<GameState>(current);
            spend(next.resources, { herb: injured });
            next.heroes[heroUid].injured = 0;
            delete next.heroes[heroUid].recoverySince;
            log(next, 'config', `用 ${injured} 份草药恢复 ${heroUid}`, { key: 'herb', delta: -injured });
            return committed(next, next.heroes[heroUid]);
        },

        emergencyRelief() {
            const healed = this.refreshInjuries();
            if (!healed.ok) return fail(healed.code, healed.message);
            // 触发条件：没有可出战英雄（全员重伤），且草药不足以恢复任何一人。
            const heroes = Object.values(current.heroes);
            const healthy = heroes.filter((h) => (h.injured || 0) === 0);
            if (healthy.length > 0) return fail('INVALID_STATE', '还有健康英雄，无需应急救助');
            const recoverable = heroes.slice().sort((a, b) => (a.injured || 0) - (b.injured || 0))[0];
            if (!recoverable) return fail('NO_HERO', '没有可救助的英雄');
            const need = recoverable.injured || 0;
            if (need <= 0) return fail('INVALID_STATE', '英雄未重伤');
            const have = current.resources.herb || 0;
            if (have >= need) return fail('INVALID_STATE', '草药足够，请使用 recoverHero');
            const grantAmount = need - have;
            const next = clone<GameState>(current);
            next.resources.herb = have + grantAmount;
            return committed(next, { heroUid: recoverable.uid, herbGranted: grantAmount });
        },

        setTactics(heroUid, rules) {
            const valid = validateRules(heroUid, rules);
            if (!valid.ok) return valid;
            const next = clone<GameState>(current);
            next.heroes[heroUid].tactics = clone<TacticsRules>(rules);
            log(next, 'config', `调整 ${heroUid} 的战术规则（${Object.keys(rules).length} 个技能）`, { key: heroUid });
            return committed(next, next.heroes[heroUid]);
        },

        serializeGridLog() { return serializeGridLog(current.gridLog); },
        serializeGridLogReport() { return serializeGridLogReport(current.gridLog); },

        nodeBattle() { return buildNodeBattle(current, config); },
        settleBattle(settlementKey, summary, timeline) {
            if (current.settlements[settlementKey]) return ok({ duplicate: true });
            const expedition = current.expedition;
            if (!expedition || expedition.pendingSettlementKey !== settlementKey || !expedition.pendingNodeId) {
                return fail('BATTLE_KEY_MISMATCH', '结算键与当前战斗不匹配');
            }
            const validSummary = ['win', 'lose', 'timeout'].indexOf(summary.outcome) >= 0
                && [summary.ticks, summary.allyAlive, summary.allyHpPermille, summary.rounds, summary.checksum].every((n) => Number.isInteger(n) && n >= 0)
                && summary.allyAlive <= config.balance.maxFormation && summary.allyHpPermille <= 1000;
            if (!validSummary || !timeline.every((cmd) => Number.isInteger(cmd.tick) && cmd.tick >= 0)) {
                return fail('INVALID_ARGUMENT', '战斗摘要或指令时间线非法');
            }
            // 摘要结构自洽校验：挡住「0 回合满分」这类伪造数据进入成绩记录。
            // 不做 simulate 复算比对：当前引擎把被拒指令计入校验和（评审 A14，归战斗线），
            // 手动策略每 tick 都会尝试不可用的技能，只用被接受指令的时间线无法复现同一校验和。
            const expectedRounds = Math.ceil(summary.ticks / config.balance.tickRate);
            if (summary.ticks > config.balance.battleMaxTicks || summary.rounds !== expectedRounds) {
                return fail('INVALID_ARGUMENT', '战斗摘要的 tick 与回合数不自洽');
            }
            const map = byId(config.maps, expedition.mapId)!;
            const node = map.nodes.find((n) => n.id === expedition.pendingNodeId)!;
            const next = clone<GameState>(current);
            next.settlements[settlementKey] = { outcome: summary.outcome, checksum: summary.checksum };
            next.lastEncounter = {
                mapId: map.id, nodeId: node.id, seed: expedition.seed, attempt: expedition.attempt,
                grid: expedition.mode === 'grid', cell: expedition.pendingGridCell,
                flags: [...(expedition.flags ?? [])], cleared: !!current.maps[map.id]?.firstCleared,
            };
            const battleEnd = Math.max(current.updatedAt, now());
            settleInjuries(next, battleEnd, true);
            // 网格战斗的奖励来自格子本身（每格各有各的内容），不来自它引用的节点。
            // 节点在这条链上只负责「这场仗打谁」。
            const gridCell = expedition.pendingGridCell
                ? buildGrid(map, expedition.seed).get(expedition.pendingGridCell)
                : undefined;

            // sg4c-3 战后重伤结算（防御式读取战斗轨 sg4a-0 的扩展字段）。
            // 战斗轨契约尚未合入时摘要没有这些字段：跳过结算，不伪造数据、不改引擎。
            const extra = summary as BattleSummary & InjurySummaryFields;
            const downedAtEnd = Array.isArray(extra.downedAtEnd) ? extra.downedAtEnd : null;
            const downedCounts = extra.downedCounts && typeof extra.downedCounts === 'object' ? extra.downedCounts : null;
            if (downedAtEnd) {
                for (const uid of downedAtEnd) {
                    const hero = next.heroes[uid];
                    if (!hero) continue;
                    const count = Math.floor(downedCounts?.[uid] || 1);
                    if (!hero.injured) hero.recoverySince = battleEnd;
                    hero.injured = Math.min(3, (hero.injured || 0) + Math.max(1, count));
                }
            }
            const settlementKeys = Object.keys(next.settlements);
            if (settlementKeys.length > MAX_SETTLEMENTS) {
                for (const key of settlementKeys.slice(0, settlementKeys.length - MAX_SETTLEMENTS)) {
                    delete next.settlements[key];
                }
            }
            let score: number | undefined;
            let objectiveDone = false;
            // 网格战斗的奖励来自格子本身；线性战斗沿用节点的即时入仓。
            const isGridBattle = !!expedition.pendingGridCell;
            if (summary.outcome === 'win') {
                trainReserve(next, summary, gridCell ? gridCell.exp : node.exp);
                if (isGridBattle) {
                    // 网格战斗：奖励进 carried（未入仓），经验与蓝图即时生效。
                    const target = next.expedition!;
                    const carried = target.carried || {};
                    const cleared = new Set(target.clearedCells || []);
                    cleared.add(expedition.pendingGridCell!);
                    target.clearedCells = Array.from(cleared);
                    const reward = gridCell ? gridCell.reward : node.reward;
                    let load = target.load || 0;
                    for (const [key, amount] of Object.entries(reward)) {
                        const weight = gridCfg.gridItemWeights[key] ?? 1;
                        const room = gridCfg.carryCapacity - load;
                        if (room <= 0) break;
                        const take = Math.min(amount, Math.floor(room / weight));
                        if (take <= 0) continue;
                        carried[key as keyof CarriedBag] = (carried[key as keyof CarriedBag] || 0) + take;
                        load += take * weight;
                    }
                    target.carried = carried;
                    target.load = load;
                    addUnique(next.knownBlueprintIds, gridCell ? gridCell.blueprintIds : node.blueprintIds);
                    grantUnique(next, gridCell ? gridCell.uniqueItemId : undefined);
                    const limit = !current.maps[map.id].firstCleared && (gridCell?.type === 'battle' || gridCell?.type === 'elite')
                        ? trainingLimit(map.id) : 0;
                    const fought = summary.unitStats?.filter(u => u.side === 'ally').map(u => u.uid);
                    const participants = current.formation.filter(uid => uid && !current.heroes[uid].injured
                        && (!fought || fought.includes(uid)));
                    grantExp(next, gridCell ? gridCell.exp : node.exp, participants, limit);
                } else {
                    completeNodeRewards(next, node);
                }
                // nextNodeIndex 无条件推进：线性远征靠它前进；网格远征也推进但不依赖它判定结束。
                next.expedition!.nextNodeIndex += 1;
                if (node.kind === 'boss') {
                    const mapState = next.maps[map.id];
                    if (!mapState.firstCleared) addEssence(next, 10, 'firstClear', battleEnd, map.id);
                    mapState.firstCleared = true;
                    if (next.tower.maxUnlocked === 0 && isTowerUnlocked(next, config)) next.tower.maxUnlocked = 1;
                    grantEarnedRecipes(next, config);
                    // 守关胜利：按登记表统一判定已实装剧情的胜利凭证，旧档已有凭证不会被回收。
                    addUnique(next.signatureUnlocks, storyVictories(current, map.id, gridCell?.type));
                    score = Math.max(0,
                        map.order * config.balance.bossScoreBasePerMap
                        + summary.allyHpPermille * config.balance.bossScoreHpWeight
                        + summary.allyAlive * config.balance.bossScoreAliveWeight
                        - summary.rounds * config.balance.bossScoreRoundPenalty);
                    if (score > mapState.bestScore) {
                        mapState.bestScore = score;
                        // 0 回合不是有效成绩；首通拿到 0 分时不要往排行榜写 0。
                        if (summary.rounds > 0) mapState.bestRounds = summary.rounds;
                    }
                    refreshMapUnlocks(next, config);
                }
            }
            next.expedition!.pendingNodeId = null;
            next.expedition!.pendingEventId = null;
            next.expedition!.pendingSettlementKey = null;
            next.expedition!.pendingGridCell = undefined;
            // 全队重伤立即强制回城（网格模式丢未入仓、保留已入仓）。
            const allInjured = next.formation.every((uid) => !uid || (next.heroes[uid]?.injured || 0) > 0)
                && next.formation.some((uid) => uid !== null);
            if (allInjured && next.expedition) {
                if (isGridBattle) endExpedition(next, false);
                else next.expedition = null;
            }
            if (isGridBattle && next.expedition) {
                // 网格 Boss 胜利：只标记主目标完成；继续探索或带奖励回城由玩家明确选择。
                if (summary.outcome === 'win' && node.kind === 'boss') {
                    next.expedition.objectiveDone = true;
                    objectiveDone = true;
                }
            } else if (next.expedition && summary.outcome === 'win' && next.expedition.nextNodeIndex >= map.nodes.length) {
                // 上面「全队重伤强制回城」可能已经把远征清空（sg4a 起「重伤」是真实状态，
                // 打赢一场但全员倒下是可能发生的），所以这里必须先确认远征还在再读 nextNodeIndex。
                next.expedition = null;
            }
            log(next, 'battle', `${node.id} ${summary.outcome}，${summary.rounds} 回合，伤害/治疗见摘要`, { key: node.id, reason: summary.outcome });
            return committed(next, { duplicate: false, score, ...(objectiveDone ? { objectiveDone: true } : {}) });
        },
        forge(blueprintId) {
            const row = byId(config.equipment, blueprintId);
            if (!row) return fail('UNKNOWN_ID', '蓝图不存在');
            // 奇物（品质 0）固定来源、不可打造；彩色专属（品质 6）按解锁条件打造。
            if (row.unique && !isColorGear(row)) return fail('UNIQUE_ITEM', '唯一奇物不可打造，只能按固定来源获得');
            if (isColorGear(row)) return forgeColorGear(row);
            const { missing } = ordinaryForgeCost(row);
            if (missing.blueprintLocked) return fail('BLUEPRINT_LOCKED', '蓝图尚未解锁');
            if (missing.qualityLocked) return fail('QUALITY_LOCKED', '工坊品质等级不足');
            if (hasMissing(missing)) return fail('INSUFFICIENT_RESOURCES', '资源不足', missing);
            const next = clone<GameState>(current);
            spend(next.resources, row.forgeCost);
            const uid = `item:${next.nextItemSeq++}`;
            // v4：新装备固定种子生成两条合法词条并落档，读档不重 roll。
            next.items[uid] = { uid, blueprintId, enhanceLevel: 0, affixes: rollAffixes(uid, row.slot), createdSeq: next.nextItemSeq - 1 };
            // P1-2：打造的真实事件计数（此前只初始化从不递增）。旧档为 0 时任务不凭数量补判。
            next.workshop.totalForged = (next.workshop.totalForged ?? 0) + 1;
            return committed(next, next.items[uid]);
        },
        claimEnhancementRefund() {
            const next = clone<GameState>(current);
            const credit = next.enhancementRefund;
            if (!credit) return fail('INVALID_STATE', '没有待领的强化补偿');
            const caps = resourceCapacities(next, config);
            const got = {
                silver: Math.max(0,Math.min(credit.silver,caps.silver-next.resources.silver)),
                iron: Math.max(0,Math.min(credit.iron,caps.iron-next.resources.iron)),
            };
            next.resources.silver += got.silver;
            next.resources.iron += got.iron;
            if (!got.silver && !got.iron) return fail('INVALID_STATE', '请先腾出仓库空间');
            credit.silver -= got.silver;
            credit.iron -= got.iron;
            if (!credit.silver && !credit.iron) delete next.enhancementRefund;
            return committed(next, got);
        },
        setWeaponJade(heroUid, mapId) {
            if (current.expedition?.pendingSettlementKey || current.tower.pendingSettlementKey) {
                return fail('INVALID_STATE', '战斗中无法调拨兵玉');
            }
            const hero = current.heroes[heroUid];
            if (!hero?.equipment) return fail('UNKNOWN_ID', '武将不存在');
            if (mapId !== null) {
                const map = byId(config.maps, mapId);
                if (!map?.weaponJade) return fail('UNKNOWN_ID', '兵玉不存在');
                if (!current.maps[map.id]?.firstCleared) return fail('INVALID_STATE', '请先通关' + map.name);
                if (!hero.equipment.weapon) return fail('INVALID_STATE', '请先穿戴武器');
                if (hero.weaponJadeMapId === mapId) return fail('INVALID_STATE', '已经镶嵌此玉');
            } else if (!hero.weaponJadeMapId) return fail('INVALID_STATE', '没有可取下的兵玉');
            const next = clone<GameState>(current);
            if (mapId === null) delete next.heroes[heroUid].weaponJadeMapId;
            else {
                for (const h of Object.values(next.heroes)) {
                    if (h.weaponJadeMapId === mapId) delete h.weaponJadeMapId;
                }
                next.heroes[heroUid].weaponJadeMapId = mapId;
            }
            return committed(next, undefined);
        },
        enhanceEquipment(itemUid) {
            const item = current.items[itemUid];
            if (!item) return fail('UNKNOWN_ID', '装备不存在');
            const row = byId(config.equipment, item.blueprintId)!;
            const quote = this.costOf('enhance', itemUid);
            if (!quote.ok) return fail(quote.code, quote.message);
            const cost = quote.value.cost;
            const short = insufficient(cost);
            if (short) return short;
            const next = clone<GameState>(current);
            spend(next.resources, cost);
            const owner = Object.values(next.heroes).find(h => h.equipment[row.slot] === itemUid)!;
            const levels = owner.slotLevels ??= {};
            levels[row.slot] = (levels[row.slot] ?? 0) + 1;
            return committed(next, next.items[itemUid]);
        },
        decomposeEquipment(itemUid) {
            const item = current.items[itemUid];
            if (!item) return fail('UNKNOWN_ID', '装备不存在');
            if (Object.values(current.heroes).some((h) => Object.values(h.equipment).indexOf(itemUid) >= 0)) {
                return fail('ITEM_EQUIPPED', '请先卸下装备');
            }
            const row = byId(config.equipment, item.blueprintId)!;
            if (row.unique) return fail('UNIQUE_ITEM', isColorGear(row) ? '彩色专属装备不可分解' : '唯一奇物不可分解');
            const protectedReason = itemProtection(itemUid);
            if (protectedReason) return fail('INVALID_STATE', protectedReason);
            const next = clone<GameState>(current);
            delete next.items[itemUid];
            const gained = grant(next.resources, salvage(row), resourceCapacities(next, config));
            return committed(next, gained);
        },

        // ---- v4 装备：重铸、锁定、批量分解、套装预览 ----
        setItemLocked(itemUid, locked) {
            if (!current.items[itemUid]) return fail('UNKNOWN_ID', '装备不存在');
            if (typeof locked !== 'boolean') return fail('INVALID_ARGUMENT', '锁定标记非法');
            const next = clone<GameState>(current);
            next.items[itemUid].locked = locked;
            return committed(next, next.items[itemUid]);
        },

        reforgeAffix(itemUid, lockedAffixIndex) {
            const item = current.items[itemUid];
            if (!item) return fail('UNKNOWN_ID', '装备不存在');
            const affixes = item.affixes ?? [];
            if (affixes.length === 0) return fail('INVALID_STATE', '旧装备无词条，不能重铸');
            if (!Number.isInteger(lockedAffixIndex) || lockedAffixIndex < 0 || lockedAffixIndex >= affixes.length) {
                return fail('INVALID_ARGUMENT', '锁定词条下标越界');
            }
            const row = byId(config.equipment, item.blueprintId)!;
            const cost: ResourceBag = { silver: 40 + row.quality * 20, iron: 3 + row.quality * 2 };
            const short = insufficient(cost);
            if (short) return short;
            const next = clone<GameState>(current);
            spend(next.resources, cost);
            const target = next.items[itemUid];
            const before = (target.affixes ?? []).slice();
            const after = before.slice();
            const seed = hash32(`${current.saveId}:reforge:${itemUid}:${current.nextItemSeq}:${now()}`);
            const changedIdx = lockedAffixIndex === 0 ? 1 : 0;
            const stats: Array<'hp' | 'atk' | 'def' | 'spd'> = ['hp', 'atk', 'def', 'spd'];
            const stat = stats[(seed >>> 4) % stats.length];
            const base = row.slot === 'weapon' ? 12 : row.slot === 'armor' ? 24 : 8;
            after[changedIdx] = { stat, value: base + (seed >>> 12) % 12 };
            target.affixes = after;
            const r = committed(next, { item: target, before, after, cost });
            return r;
        },

        decomposeItems(itemUids) {
            if (!Array.isArray(itemUids) || itemUids.length === 0) return fail('INVALID_ARGUMENT', '请选择要分解的装备');
            const skipped: Array<{ uid: string; reason: string }> = [];
            const decomposed: string[] = [];
            const total: ResourceBag = {};
            for (const uid of new Set(itemUids)) {
                const reason = itemProtection(uid);
                if (reason) { skipped.push({ uid, reason }); continue; }
                const row = byId(config.equipment, current.items[uid].blueprintId)!;
                for (const [key, value] of Object.entries(salvage(row))) {
                    total[key as keyof ResourceBag] = (total[key as keyof ResourceBag] ?? 0) + value;
                }
                decomposed.push(uid);
            }
            // 全部被保护时仍返回成功+skipped，让界面逐条说明原因，而不是一句“失败”。
            const next = clone<GameState>(current);
            for (const uid of decomposed) delete next.items[uid];
            const gained = grant(next.resources, total, resourceCapacities(next, config));
            const r = committed(next, { gained, decomposed, skipped });
            return r;
        },

        getSetBonus(heroUid) {
            const hero = current.heroes[heroUid];
            if (!hero) return [];
            const counts = armorCounts(current, config, hero);
            return Object.entries(counts).map(([setId, pieces]) => ({
                setId, name: equipmentSet(setId)[0], pieces,
                active: pieces >= 4 ? 4 : pieces >= 2 ? 2 : 0,
                bonus: pieces < 2 ? '未激活' : equipmentSet(setId)[pieces >= 4 ? 2 : 1],
            }));
        },

        previewProfession(heroUid) {
            const hero = current.heroes[heroUid];
            if (!hero) return null;
            return buildProfessionPreview(current, config, hero);
        },

        changeProfession(heroUid, branchId) {
            const hero = current.heroes[heroUid];
            if (!hero) return fail('UNKNOWN_ID', '英雄实例不存在');
            const classId = professionIdOf(config, hero);
            if (!classId) return fail('UNKNOWN_ID', '英雄没有职业');
            // 战斗中不可修改当前单位职业：装配快照已经在跑了
            if (current.expedition?.pendingSettlementKey || current.tower.pendingSettlementKey) {
                return fail('INVALID_STATE', '战斗进行中，不能转职');
            }
            if ((hero.professionRank ?? 0) !== 0) return fail('INVALID_STATE', '已经选定分支，换分支请用职业重修');
            const branch = config.professions.find((p) => p.id === branchId && p.classId === classId);
            if (!branch) return fail('UNKNOWN_ID', '分支不属于该英雄的职业');
            const stage = stageOf(branch, 1);
            if (!stage) return fail('INVALID_STATE', '分支缺少第一阶');
            if (hero.level < stage.level) {
                return fail('LEVEL_REQUIRED', `需要 ${stage.level} 级才能转职`, { level: stage.level - hero.level });
            }
            const cost = splitCost(stage.cost);
            const missing = missingOf(current.resources, cost.resources);
            if (cost.essence > current.essence) missing.essence = cost.essence - current.essence;
            if (hasMissing(missing)) return fail('INSUFFICIENT_RESOURCES', '转职条件不足', missing);
            const next = clone<GameState>(current);
            spend(next.resources, cost.resources);
            if (cost.essence > 0) addEssence(next, -cost.essence, 'profession', now());
            next.heroes[heroUid].professionId = classId;
            next.heroes[heroUid].branchId = branch.id;
            next.heroes[heroUid].professionRank = 1;
            log(next, 'config', `${heroUid} 选定分支 ${branch.name}`, { key: heroUid });
            return committed(next, next.heroes[heroUid]);
        },

        advanceProfession(heroUid) {
            const hero = current.heroes[heroUid];
            if (!hero) return fail('UNKNOWN_ID', '英雄实例不存在');
            const rank = hero.professionRank ?? 0;
            if (rank === 0) return fail('INVALID_STATE', '先在 30 级选择分支');
            // 战斗中不可修改当前单位职业：装配快照已经在跑了
            if (current.expedition?.pendingSettlementKey || current.tower.pendingSettlementKey) {
                return fail('INVALID_STATE', '战斗进行中，不能转职');
            }
            if (rank >= 3) return fail('MAX_LEVEL', '已达终阶');
            const branch = config.professions.find((p) => p.id === hero.branchId);
            if (!branch) return fail('INVALID_STATE', '分支数据缺失');
            const stage = stageOf(branch, (rank + 1) as 1 | 2 | 3);
            if (!stage) return fail('INVALID_STATE', '分支缺少该阶');
            if (hero.level < stage.level) {
                return fail('LEVEL_REQUIRED', `需要 ${stage.level} 级才能进阶`, { level: stage.level - hero.level });
            }
            const cost = splitCost(stage.cost);
            const missing = missingOf(current.resources, cost.resources);
            if (cost.essence > current.essence) missing.essence = cost.essence - current.essence;
            if (hasMissing(missing)) return fail('INSUFFICIENT_RESOURCES', '进阶条件不足', missing);
            const next = clone<GameState>(current);
            spend(next.resources, cost.resources);
            if (cost.essence > 0) addEssence(next, -cost.essence, 'profession', now());
            next.heroes[heroUid].professionRank = (rank + 1) as 1 | 2 | 3;
            log(next, 'config', `${heroUid} 进阶到第 ${rank + 1} 阶`, { key: heroUid });
            return committed(next, next.heroes[heroUid]);
        },

        respecProfession(heroUid, branchId) {
            const hero = current.heroes[heroUid];
            if (!hero) return fail('UNKNOWN_ID', '英雄实例不存在');
            if ((hero.professionRank ?? 0) < 1) return fail('INVALID_STATE', '达到 30 级并选定分支后才能重修');
            if (current.expedition || current.tower.floorRun || current.tower.pendingSettlementKey) {
                return fail('INVALID_STATE', '远征或战斗进行中，不能重修');
            }
            const classId = professionIdOf(config, hero);
            const branch = config.professions.find((p) => p.id === branchId && p.classId === classId);
            if (!branch) return fail('UNKNOWN_ID', '分支不属于该英雄的职业');
            if (branch.id === hero.branchId) return fail('INVALID_STATE', '已经是该分支');
            const cost = splitCost(branch.respecCost);
            const missing = missingOf(current.resources, cost.resources);
            if (cost.essence > current.essence) missing.essence = cost.essence - current.essence;
            if (hasMissing(missing)) return fail('INSUFFICIENT_RESOURCES', '重修条件不足', missing);
            const next = clone<GameState>(current);
            spend(next.resources, cost.resources);
            if (cost.essence > 0) addEssence(next, -cost.essence, 'profession', now());
            next.heroes[heroUid].branchId = branch.id;
            // 重修回到 30 级分支阶段：等级、经验、资质与装备都保留
            next.heroes[heroUid].professionRank = 1;
            // 旧分支的技能规则不再适用：换分支后按新分支重建这些规则
            resetBranchTactics(next, config, heroUid, branch.id);
            log(next, 'config', `${heroUid} 重修到分支 ${branch.name}`, { key: heroUid });
            return committed(next, next.heroes[heroUid]);
        },

        promoteHero(heroUid) {
            const view = promotionCost(heroUid);
            if (!view.ok) return view;
            if (hasMissing(view.value.missing)) {
                return fail(view.value.missing.level ? 'LEVEL_REQUIRED' : 'INSUFFICIENT_RESOURCES', '进阶条件不足', view.value.missing);
            }
            const next = clone<GameState>(current);
            spend(next.resources, view.value.cost);
            next.heroes[heroUid].promotion += 1;
            return committed(next, next.heroes[heroUid]);
        },
        setSetting(key, value) {
            const booleanKeys = ['bgm', 'sfx', 'damageNumbers', 'shake', 'reduceMotion', 'largeFont',
                'colorAssist', 'pauseOnTarget', 'confirmNormalEnhance', 'resettableGuide'];
            if (booleanKeys.indexOf(key) < 0 || typeof value !== 'boolean') return fail('INVALID_ARGUMENT', '设置项非法');
            if ((current.settings as unknown as Record<string, unknown>)[key] === value) return ok(value);
            const next = clone<GameState>(current);
            (next.settings as unknown as Record<string, unknown>)[key] = value;
            return committed(next, value);
        },

        setNumericSetting(key, value) {
            const limits: Record<string, [number, number]> = {
                bgmVolume: [0, 100], sfxVolume: [0, 100], mapSpeed: [1, 4], defaultBattleSpeed: [1, 4],
            };
            const range = limits[key];
            if (!range || !Number.isFinite(value) || value < range[0] || value > range[1]) {
                return fail('INVALID_ARGUMENT', '设置值超出范围');
            }
            if (key === 'defaultBattleSpeed' && value !== 1 && value !== 2 && value !== 4) {
                return fail('INVALID_ARGUMENT', '战斗倍速只能是 1 / 2 / 4');
            }
            const next = clone<GameState>(current);
            (next.settings as unknown as Record<string, unknown>)[key] = value;
            return committed(next, value);
        },

        /**
         * 标记一条新手引导已完成（基线 §6）。
         *
         * <p>引导状态落档：玩家做过的事不会因为换设备又教一遍。
         * 重复标记是幂等的，不重复落盘。
         */
        ackGuide(stepId: string) {
            if (typeof stepId !== 'string' || !(stepId in GUIDE_STEPS)) {
                return fail('INVALID_ARGUMENT', '引导步骤不存在');
            }
            const guide = current.guide ?? createGuideState();
            if (isGuideDone(guide, stepId as GuideStepId)) {
                return ok(guide);
            }
            const next = clone<GameState>(current);
            next.guide = clone(guide);
            markGuideDone(next.guide, stepId as GuideStepId);
            return committed(next, next.guide);
        },

        unlockSignature(storyId: string) {
            const story = getStory(storyId);
            if (!story) return fail('UNKNOWN_ID', '专属剧情不存在');
            // 手动确认入口已收回：实装篇走实战判定、过渡篇改走列传页过渡领取；旧档凭证只读不回收。
            if (story.status === 'live') return fail('INVALID_STATE', story.goalText);
            return fail('INVALID_STATE', '手动确认入口已收回 · 请在列传页过渡领取');
        },

        claimTransitionStory(storyId) {
            const claim = transitionClaimOf(storyId);
            if (!claim) return fail('UNKNOWN_ID', '过渡领取剧情不存在');
            if (!canClaimTransition(current, storyId)) {
                if (current.signatureUnlocks.indexOf(storyId) >= 0) return fail('ALREADY_CLAIMED', '该剧情凭证已领取');
                return fail('TAVERN_LEVEL_LOCKED', `需要酒馆 ${claim.tavernLevel} 级`);
            }
            const next = clone<GameState>(current);
            next.signatureUnlocks.push(storyId);
            return committed(next, next.signatureUnlocks);
        },

        /** 当前页要显示的引导步骤（没有则 null）。 */
        getGuideStep(route: string): GuideStep | null {
            // 选图时还没有可走的格子。重开待战或待选事件时，把唯一可用动作让给遭遇面板。
            if (route === 'expedition' && (current.expedition?.mode !== 'grid'
                || current.expedition.pendingSettlementKey || current.expedition.pendingEventId)) return null;
            return guideStepForRoute(current.guide, route, guideContextOf(current, config));
        },

        /**
         * 重新开始新手引导（基线 §6）。
         *
         * <p>只清引导进度，不动任何养成内容；玩家在设置页「引导」分区主动触发。
         */
        resetGuide(): Result<GuideState> {
            const next = clone<GameState>(current);
            next.guide = createGuideState();
            return committed(next, next.guide);
        },

        /** 引导进度：已完成步数、总数与还没做的步骤标题。 */
        getGuideProgress(): { done: number; total: number; pending: string[] } {
            const pending = pendingGuideSteps(current.guide);
            return {
                done: Object.keys(GUIDE_STEPS).length - pending.length,
                total: Object.keys(GUIDE_STEPS).length,
                pending: pending.map((id) => GUIDE_STEPS[id].title),
            };
        },

        assignManorWorkers(allocations) {
            if (!allocations || typeof allocations !== 'object' || Array.isArray(allocations)) {
                return fail('INVALID_ARGUMENT', '分配参数非法');
            }
            const level = current.buildings.manor || 1;
            const maxWorkers = Math.min(4, 2 + (level >= 3 ? 1 : 0) + (level >= 5 ? 1 : 0));
            let total = 0;
            for (const [line, count] of Object.entries(allocations)) {
                if (!['silver', 'food', 'wood', 'iron'].includes(line)) return fail('INVALID_ARGUMENT', '该产线不可派工');
                if (!Number.isInteger(count) || count < 0) return fail('INVALID_ARGUMENT', `${line} 工人数非法`);
                total += count;
            }
            if (total > maxWorkers) return fail('TOO_MANY_WORKERS', `工人不足：最多 ${maxWorkers} 名`, { workers: total - maxWorkers });
            const fresh = clone<GameState>(current);
            const timestamp = now();
            const receipt = settleProduction(fresh, timestamp);
            fresh.manor = { workers: { ...allocations }, changedAt: timestamp };
            return committed(fresh, { workers: fresh.manor.workers, gained: receipt.gained });
        },

        completeQuest(questId) {
            if (typeof questId !== 'string' || !questId) return fail('INVALID_ARGUMENT', '任务 ID 非法');
            // P1-2：未知任务不能凭空完成或领奖——ID 白名单与会话内任务定义一致。
            if (['quest-recruit', 'quest-forge', 'quest-boss', 'quest-tower'].indexOf(questId) < 0) {
                return fail('UNKNOWN_ID', '任务不存在');
            }
            // P1-2：按真实完成事件判定，不认现有数量。新档五将是初始发放、开局赠装不证明打造；
            // 旧档没有计数的不补判（已领不追回，已完成可补领只限凭据还在的两种）。
            const eventDone = questId === 'quest-recruit' ? (current.recruitedCount ?? 0) > 0
                : questId === 'quest-forge' ? (current.workshop.totalForged ?? 0) > 0
                : questId === 'quest-boss' ? !!current.maps['map-01']?.firstCleared
                : current.tower.maxCleared > 0;
            if (!eventDone) return fail('QUEST_INCOMPLETE', '任务尚未完成');
            if (current.quests.completed.indexOf(questId) >= 0) return ok(false);
            const next = clone<GameState>(current);
            next.quests.completed.push(questId);
            const r = committed(next, true);
            return r;
        },

        claimQuest(questId) {
            if (current.quests.completed.indexOf(questId) < 0) return fail('QUEST_INCOMPLETE', '任务尚未完成');
            if (current.quests.claimed.indexOf(questId) >= 0) return fail('ALREADY_CLAIMED', '奖励已领取');
            // 一次性任务固定奖励：银两 100 + 精铁 10，可补领但不重复。
            const reward: ResourceBag = { silver: 100, iron: 10 };
            const next = clone<GameState>(current);
            next.quests.claimed.push(questId);
            const gained = grant(next.resources, reward, resourceCapacities(next, config));
            return committed(next, { id: questId, reward: gained });
        },

        discoverCollection(kind, entryId) {
            if (['hero', 'skill', 'equipment', 'enemy', 'map'].indexOf(kind) < 0 || typeof entryId !== 'string') {
                return fail('INVALID_ARGUMENT', '图鉴条目非法');
            }
            const key = `${kind}:${entryId}`;
            if (current.collection.discovered.indexOf(key) >= 0) return ok(false);
            const next = clone<GameState>(current);
            next.collection.discovered.push(key);
            return committed(next, true);
        },
        getEquipmentDetail(itemUid) {
            const item = current.items[itemUid];
            if (!item) return null;
            const row = byId(config.equipment, item.blueprintId);
            if (!row) return null;
            const base = row.slot === 'weapon' ? 12 : row.slot === 'armor' ? 24 : 8;
            const affixRange = {
                min: Math.max(2, Math.floor(base * 0.6)),
                max: base + 8,
            };
            const affixes = (item.affixes ?? []).map((a) => ({
                ...a,
                range: `${a.stat} ${affixRange.min}～${affixRange.max}`,
            }));
            const wearer = Object.values(current.heroes).find((h) => Object.values(h.equipment).indexOf(itemUid) >= 0);
            const squadUsage: string[] = [];
            for (const squad of current.squads) {
                for (const expected of Object.values(squad.expectedEquipment)) {
                    if (Object.values(expected).indexOf(itemUid) >= 0) squadUsage.push(squad.name);
                }
            }
            const setPieces = wearer ? this.getSetBonus(wearer.uid).find((b) => b.setId === row.setId)?.pieces ?? 0 : 0;
            const slotLevel = row.quality === 0 ? 0 : wearer?.slotLevels?.[row.slot] ?? 0;
            const view: EquipmentDetailView = {
                itemUid,
                name: row.name,
                slot: row.slot,
                quality: row.quality,
                enhanceLevel: slotLevel,
                maxEnhanceLevel: Math.min(config.balance.maxEnhanceLevel, current.buildings.workshop * 4),
                baseStats: { ...row.stats },
                affixes,
                affixRange,
                affixRangeNote: '打造时固定，重铸只改变未锁定的一条。',
                setId: row.setId,
                setName: row.setId ? equipmentSet(row.setId)[0] : '',
                setPieces,
                setEffects: row.setId ? [
                    `2 件 · ${equipmentSet(row.setId)[1]}`,
                    `4 件 · ${equipmentSet(row.setId)[2]}`,
                ] : [],
                enhanceBonusPercent: slotLevel * 5,
                fixedEffect: row.quality === 0
                    ? (row.fixedEffectDesc ?? '唯一奇物：不可锻造、强化与分解，固定来源获得。')
                    : `部位强化 +${slotLevel}，换装后保留在武将身上。`,
                wearer: wearer ? config.heroes.find((h) => h.id === wearer.heroId)?.name ?? wearer.uid : undefined,
                wearerUid: wearer?.uid,
                squadUsage,
                source: isColorGear(row) ? (config.heroes.find(h => h.id === row.ownerHeroId)?.name ?? '武将') + '专属 · 工坊'
                    : goalSourceLabel(config, row),
                protection: itemProtection(itemUid) ?? undefined,
                locked: !!item.locked,
            };
            return view;
        },

        /**
         * P1-2 装备缺口直达：从武将详情的空槽/缺件出发，把「蓝图去哪找、材料去哪拿」
         * 定位到具体页面。纯读不写档；门槛复用 costOf('forge')，缺料出处复用
         * resource-sources 的产线短语，避免和工坊/转职页各写一份来源知识。
         */
        getEquipmentGapView(heroUid, slot): EquipmentGapView {
            const hero = current.heroes[heroUid];
            if (!hero) return { heroUid, heroName: heroUid, entries: [] };
            const heroName = config.heroes.find((h) => h.id === hero.heroId)?.name ?? hero.heroId;
            const RES_NAME: Record<string, string> = {
                silver: '银两', food: '食物', wood: '木材', iron: '精铁',
                blueprint: '图纸残页', herb: '草药', essence: '精髓',
            };
            const RES_KEYS = Object.keys(RES_NAME);
            const slots: import('./config').EquipmentSlot[] = slot
                ? [slot]
                : ['weapon', 'helmet', 'armor', 'leggings', 'boots', 'mount', 'trinket'];
            const entries: EquipmentGapEntry[] = [];
            for (const s of slots) {
                const wearing = hero.equipment[s];
                const candidates = config.equipment.filter((row) => {
                    if (row.slot !== s) return false;
                    if (equipProblem(config, hero.heroId, row)) return false;
                    // 已穿着同款蓝图的不算缺口。
                    if (wearing && current.items[wearing]?.blueprintId === row.id) return false;
                    // 唯一专属已拥有后不再是缺口（同款不可重复打造）。
                    const equipId = row.equipmentId ?? row.id;
                    if (row.unique && current.ownedUniqueEquipment.indexOf(equipId) >= 0) return false;
                    return true;
                }).sort((a, b) => {
                    // 绑定专属优先：武将详情页先看自己的招牌装备，再列通用件。
                    const ab = a.ownerHeroId === hero.heroId ? 0 : 1;
                    const bb = b.ownerHeroId === hero.heroId ? 0 : 1;
                    return ab - bb;
                });
                for (const row of candidates) {
                    const view = this.costOf('forge', row.id);
                    const missing = view.ok ? view.value.missing : {};
                    const resKeys = RES_KEYS.filter((k) => (missing[k] ?? 0) > 0);
                    // 材料出处给全部打造用料（不只当前缺的），玩家点开就能看清每样去哪拿。
                    const costKeys = RES_KEYS.filter((k) => (row.forgeCost[k as keyof typeof row.forgeCost] ?? 0) > 0);
                    const materialSources = resourceSourceHints(current, config, costKeys);
                    const sourceText = goalSourceLabel(config, row);
                    const costText = resourceSummary(row.forgeCost);
                    let sourceTarget: GapSourceTarget = { kind: 'workshop' };
                    let sourceActionText = '去工坊';
                    let hintText = costText ? `条件齐备 · 需 ${costText}` : '条件齐备 · 可打造';
                    // 按最深一层的锁给出路：剧情 > 绑定武将 > 转职 > 工坊 > 蓝图来源 > 图纸残页 > 材料。
                    if (missing.storyLocked) {
                        const story = getStory(row.unlockCondition?.signatureUnlockId);
                        const claim = story ? transitionClaimOf(story.id) : undefined;
                        if (story && !isLiveStory(story.id) && claim) {
                            // Q3：过渡篇未领取时引导到本页剧情弹层过渡领取，不再误跳出征；
                            // 实战篇（live）仍指出征——领取条件本来就是打完那场仗。
                            sourceTarget = { kind: 'story', heroUid, storyId: story.id, storyName: story.name };
                            sourceActionText = '过渡领取';
                            hintText = `酒馆 ${claim.tavernLevel} 级达标后过渡领取`;
                        } else {
                            sourceTarget = { kind: 'expedition' };
                            sourceActionText = '去专属剧情';
                            hintText = '完成专属剧情以解锁蓝图';
                        }
                    } else if (missing.ownerHeroLocked) {
                        sourceTarget = { kind: 'expedition' };
                        sourceActionText = '去招募武将';
                        hintText = '尚未拥有绑定武将';
                    } else if (missing.professionRankLocked) {
                        sourceTarget = { kind: 'profession', heroUid };
                        sourceActionText = '去转职';
                        hintText = `还需 ${missing.professionRankLocked} 阶转职`;
                    } else if (missing.workshopLevelLocked || missing.qualityLocked) {
                        sourceTarget = { kind: 'workshop' };
                        sourceActionText = '去升级工坊';
                        hintText = missing.workshopLevelLocked
                            ? `工坊还需 ${missing.workshopLevelLocked} 级`
                            : '工坊品质等级不足';
                    } else if (missing.blueprintLocked) {
                        const tower = (row.sourceMapId || '').indexOf('tower-') === 0;
                        sourceTarget = tower ? { kind: 'tower' } : { kind: 'expedition' };
                        sourceActionText = tower ? '去试炼塔' : '去探索出处';
                        hintText = '蓝图未解锁 · 去出处找';
                    } else if (resKeys.indexOf('blueprint') >= 0) {
                        sourceTarget = { kind: 'expedition' };
                        sourceActionText = '去探索图纸残页';
                        hintText = `还缺图纸残页 ${missing.blueprint}`;
                    } else if (resKeys.length > 0) {
                        sourceTarget = { kind: 'manor' };
                        sourceActionText = '去庄园产线';
                        hintText = `还缺 ${resKeys.map((k) => `${RES_NAME[k]} ${missing[k]}`).join('、')}`;
                    }
                    entries.push({
                        blueprintId: row.id,
                        name: row.name,
                        slot: s,
                        quality: row.quality,
                        sourceText,
                        materialSources,
                        missing,
                        costText,
                        hintText,
                        workshopTarget: { blueprintId: row.id },
                        sourceTarget,
                        sourceActionText,
                    });
                }
            }
            return { heroUid, heroName, entries };
        },

        trackGoal(blueprintId) {
            const row = byId(config.equipment, blueprintId);
            if (!row) return fail('UNKNOWN_ID', '装备蓝图不存在');
            const sourceLabel = goalSourceLabel(config, row);
            const next = clone<GameState>(current);
            next.trackedGoal = { blueprintId, name: row.name, sourceLabel };
            return committed(next, next.trackedGoal);
        },

        clearTrackedGoal() {
            if (!current.trackedGoal) return ok(true);
            const next = clone<GameState>(current);
            next.trackedGoal = null;
            return committed(next, true);
        },

        getTrackedGoalView() {
            const goal = current.trackedGoal;
            if (!goal) return null;
            const row = byId(config.equipment, goal.blueprintId);
            const whereText = row ? goalSourceLabel(config, row) : (goal.sourceLabel || '来源未知');
            const name = row?.name || goal.name;
            if (!row) {
                return {
                    blueprintId: goal.blueprintId, name, done: false,
                    missingText: '蓝图已不在配置中 · 追踪失效', whereText,
                };
            }
            const owned = row.unique
                ? current.ownedUniqueEquipment.indexOf(row.id) >= 0
                : Object.values(current.items).some((it) => it.blueprintId === row.id);
            if (owned) {
                return { blueprintId: row.id, name, done: true, missingText: '已拥有 · 目标完成', whereText };
            }
            // 绑定专属且剧情未完成：常驻提示把「下一步」写清楚，救援后重开也看得见。
            const storyId = row.unlockCondition?.signatureUnlockId;
            if (row.quality >= 6 && storyId && current.signatureUnlocks.indexOf(storyId) < 0) {
                return {
                    blueprintId: row.id, name, done: false,
                    missingText: getStory(storyId)?.progressHint ?? '完成专属剧情以解锁蓝图',
                    whereText,
                };
            }
            // 剧情已解锁的绑定专属：按真实打造条件分层提示（Q3）。
            // 领取后工坊等级/转职阶/材料不足时不得再报「可打造」，也不得直出内部键。
            if (row.unique && row.quality >= 6) {
                const forge = this.costOf('forge', row.id);
                const miss = (forge.ok ? forge.value.missing : {}) as Record<string, number | undefined>;
                const locks: string[] = [];
                if (miss.ownerHeroLocked) locks.push('需拥有绑定武将');
                if (miss.workshopLevelLocked) locks.push(`工坊 ${miss.workshopLevelLocked} 级`);
                if (miss.professionRankLocked) locks.push(`转职 ${miss.professionRankLocked} 阶`);
                const shortRes = Object.entries(row.forgeCost)
                    .filter(([key, amount]) => (amount ?? 0) > 0 && (miss[key] ?? 0) > 0)
                    .map(([key, amount]) => `${RESOURCE_NAMES[key] ?? key} ${miss[key]}/${amount}`);
                const parts = [...locks, ...shortRes];
                const cost = resourceSummary(row.forgeCost);
                return {
                    blueprintId: row.id, name, done: false,
                    missingText: parts.length > 0
                        ? `剧情已解锁 · 打造还差 ${parts.join('、')}`
                        : `剧情已解锁 · 可打造${cost ? ` · 需 ${cost}` : ''}`,
                    whereText,
                };
            }
            if (row.unique) {
                return {
                    blueprintId: row.id, name, done: false,
                    missingText: `固定来源 · 尚未获得`, whereText,
                };
            }
            const { missing } = ordinaryForgeCost(row);
            const cost = resourceSummary(row.forgeCost);
            const hint = missing.blueprintLocked ? '蓝图未解锁 · 去探索获取'
                : missing.qualityLocked ? '工坊品质等级不足 · 去升级工坊'
                : hasMissing(missing) ? '缺少 ' + resourceSummary(missing)
                : cost ? `可打造 · 需 ${cost}` : '可打造 · 去工坊';
            return {
                blueprintId: row.id, name, done: false,
                missingText: hint, whereText,
            };
        },

        getWarehouseView() {
            const capacities = resourceCapacities(current, config);
            const SOURCES: Record<string, string> = {
                silver: '城池生产 · 战斗与任务奖励', food: '城池生产 · 探索补给', wood: '城池生产 · 蓝图打造',
                iron: '城池生产 · 装备打造与强化', blueprint: '探索首通与蓝图掉落（图纸残页）', herb: '草药保障线 · 伤兵恢复',
            };
            const USAGES: Record<string, string> = {
                silver: '招募 · 打造 · 强化 · 转职', food: '出征粮草 · 扎营烹饪', wood: '建筑升级 · 打造',
                iron: '装备打造强化 · 转职', blueprint: '解锁装备蓝图', herb: '重伤恢复',
            };
            return config.resources.map((row) => ({
                id: row.id,
                name: row.id === 'blueprint' ? '图纸残页' : ({ silver: '银两', food: '食物', wood: '木材', iron: '精铁', herb: '草药' } as Record<string, string>)[row.id] ?? row.id,
                amount: current.resources[row.id],
                capacity: capacities[row.id],
                overflow: Math.max(0, current.resources[row.id] - capacities[row.id]),
                source: SOURCES[row.id] ?? '—',
                usage: USAGES[row.id] ?? '—',
            }));
        },

        getCampaignChronicleView() {
            return campaignChronicleView(current, config);
        },

        getManorView(): ManorView {
            // 容量清单用中文名：直接 JSON 甩给玩家看不懂（真机「显示资源 JSON」）。
            const level = current.buildings.manor || 1;
            const warehouseLevel = current.buildings.warehouse || 1;
            const rates = productionRates(current, config);
            const nextRow = config.buildings.find((b) => b.id === 'manor')?.levels[level];
            const maxWorkers = Math.min(4, 2 + (level >= 3 ? 1 : 0) + (level >= 5 ? 1 : 0));
            const capacities = resourceCapacities(current, config);
            const lines: ManorLineView[] = (['food', 'silver', 'wood', 'iron', 'herb'] as const).map((key) => {
                const rate = rates[key];
                const capacity = capacities[key];
                const stock = current.resources[key];
                return {
                    key,
                    name: key === 'herb' ? '草药（保障线）' : `${({ silver: '银两', food: '食物', wood: '木材', iron: '精铁' } as Record<string, string>)[key] ?? key}生产线`,
                    workers: key === 'herb' ? 0 : (current.manor.workers[key] ?? 0),
                    perHour: Math.floor(rate / 4),
                    perHourQuarters: rate,
                    stock,
                    capacity,
                    hoursToCap: rate > 0 && stock < capacity
                        ? Math.ceil(((capacity - stock) * PRODUCTION_SCALE - current.productionRemainder[key]) * 4 / (rate * PRODUCTION_SCALE)) : null,
                    guarantee: key === 'herb',
                };
            });
            const warehouse = config.buildings.find((b) => b.id === 'warehouse');
            const currentCap = warehouse?.levels[warehouseLevel - 1]?.capacity ?? {};
            const nextCap = warehouse?.levels[warehouseLevel]?.capacity ?? {};
            // 容量清单用中文名 + 数量：JSON 形式玩家看不懂。
            const capacityText = (cap: Record<string, number | undefined>): string => {
                const names: Record<string, string> = {
                    silver: '银两', food: '食物', wood: '木材', iron: '精铁',
                    blueprint: '图纸残页', herb: '草药',
                };
                const parts = Object.entries(cap)
                    .filter(([, v]) => (v ?? 0) > 0)
                    .map(([k, v]) => `${names[k] ?? k} ${v}`);
                return parts.length > 0 ? parts.join(' · ') : '无';
            };
            const upgradePreview = nextRow
                ? `下一级：工人 ${maxWorkers} → ${Math.min(4, 2 + (level + 1 >= 3 ? 1 : 0) + (level + 1 >= 5 ? 1 : 0))}，`
                    + `基础产量 ${nextRow.productionPerHour.silver ?? 0} 银两/${nextRow.productionPerHour.food ?? 0} 食物每小时，`
                    + `容量 ${capacityText(nextCap)}（当前 ${capacityText(currentCap)}）`
                : '庄园/仓库已达最高等级';
            return {
                level,
                totalWorkers: Object.values(current.manor.workers).reduce((sum, n) => sum + (n || 0), 0),
                maxWorkers,
                lines,
                offlineCapSeconds: offlineLimit(current, config),
                lastProductionAt: current.lastProductionAt,
                upgradePreview,
            };
        },

        exportSaveText() {
            const envelope = deps.persistence.exportEnvelope
                ? deps.persistence.exportEnvelope(current)
                : { saveVersion: current.saveVersion, state: current };
            return JSON.stringify(envelope);
        },
        previewImportSave(text: string) {
            if (!deps.persistence.previewImport) return fail('INVALID_STATE', '当前存档后端不支持导入');
            const preview = deps.persistence.previewImport(text);
            if (!preview.ok) return fail('INVALID_ARGUMENT', `存档不可导入：${preview.reason}`);
            const state = preview.state;
            const summary: SavePreview = {
                saveVersion: state.saveVersion,
                saveId: state.saveId,
                createdAt: state.createdAt,
                updatedAt: state.updatedAt,
                heroCount: Object.keys(state.heroes).length,
                itemCount: Object.keys(state.items).length,
                mapClearedCount: Object.values(state.maps).filter((m) => m.firstCleared).length,
                towerMaxCleared: state.tower.maxCleared,
            };
            if (preview.migratedFrom !== undefined) summary.migratedFrom = preview.migratedFrom;

            return ok(summary);
        },
        importSave(text: string) {
            const preview = this.previewImportSave(text);
            if (!preview.ok) return fail(preview.code, preview.message);
            if (!deps.persistence.backupCurrent?.()) return fail('PERSISTENCE_FAILED', '导入前备份失败，当前档保持不变');
            const importPreview = deps.persistence.previewImport!;
            const parsed = importPreview(text);
            if (!parsed.ok) return fail('INVALID_ARGUMENT', `存档不可导入：${parsed.reason}`);
            const state = clone(parsed.state);
            reconcileState(state, config);
            if (!deps.persistence.overwrite?.(state)) return fail('PERSISTENCE_FAILED', '写入失败，当前档未覆盖');
            current = freeze(state);
            loadInfo = { source: 'main' };
            return committed(clone(state), state);
        },
        getBackupPreview() {
            const backup = deps.persistence.inspectBackup?.();
            if (!backup || !backup.ok) return null;
            const state = backup.state;
            const summary: SavePreview = {
                saveVersion: state.saveVersion,
                saveId: state.saveId,
                createdAt: state.createdAt,
                updatedAt: state.updatedAt,
                heroCount: Object.keys(state.heroes).length,
                itemCount: Object.keys(state.items).length,
                mapClearedCount: Object.values(state.maps).filter((m) => m.firstCleared).length,
                towerMaxCleared: state.tower.maxCleared,
            };
            if (backup.migratedFrom !== undefined) summary.migratedFrom = backup.migratedFrom;
            return summary;
        },
        restoreBackup() {
            const backup = deps.persistence.inspectBackup?.();
            if (!backup || !backup.ok) return fail('INVALID_ARGUMENT', '没有可用的备份存档');
            if (!deps.persistence.backupCurrent?.()) return fail('PERSISTENCE_FAILED', '恢复前备份当前档失败');
            const state = clone(backup.state);
            reconcileState(state, config);
            settleInjuries(state, Math.max(state.updatedAt, now()));
            ensureTavern(state, now());
            syncOffers(state);
            if (!deps.persistence.overwrite?.(state)) return fail('PERSISTENCE_FAILED', '恢复备份失败，当前档保持不变');
            current = freeze(state);
            loadInfo = { source: 'backup' };
            return committed(clone(state), state);
        },
        restartGame() {
            const state = createInitialState(config, now());
            ensureTavern(state, now());
            if (!deps.persistence.backupCurrent?.()) return fail('PERSISTENCE_FAILED', '重开前备份失败，当前档保持不变');
            if (!deps.persistence.overwrite?.(state)) return fail('PERSISTENCE_FAILED', '写入新档失败，当前档保持不变');
            current = freeze(state);
            loadInfo = { source: 'new' };
            return committed(clone(state), state);
        },
        costOf(kind, id) {
            if (kind === 'building') {
                const building = byId(config.buildings, id);
                const level = building?.levels[current.buildings[id]];
                if (!building || !level) return fail('MAX_LEVEL', '建筑不存在或已满级');
                return ok({ cost: level.cost, missing: missingOf(current.resources, level.cost) });
            }
            if (kind === 'recruit') {
                const hero = byId(config.heroes, id);
                if (!hero) return fail('UNKNOWN_ID', '英雄不存在');
                const price = priceOf(hero, false);
                const missing = missingOf(current.resources, {silver: price.silver});
                if (price.essence > current.essence) missing.essence = price.essence - current.essence;
                if (current.buildings.tavern < hero.requiredTavernLevel) missing.tavernLevel = hero.requiredTavernLevel - current.buildings.tavern;
                return ok({ cost: price, missing });
            }
            if (kind === 'forge') {
                const equipment = byId(config.equipment, id);
                if (!equipment) return fail('UNKNOWN_ID', '蓝图不存在');
                if (!isColorGear(equipment)) return ok(ordinaryForgeCost(equipment));
                const missing = missingOf(current.resources, equipment.forgeCost);
                // 彩色专属走自己的锁：工坊等级、绑定武将转职阶数、剧情及同款唯一。
                const cond = equipment.unlockCondition ?? {};
                const needWorkshop = cond.workshopLevel ?? 1;
                if (current.buildings.workshop < needWorkshop) {
                    missing.workshopLevelLocked = needWorkshop - current.buildings.workshop;
                }
                if (equipment.ownerHeroId) {
                    const owner = Object.values(current.heroes).find((h) => h.heroId === equipment.ownerHeroId);
                    const needRank = cond.professionRank ?? 1;
                    if (!owner) missing.ownerHeroLocked = 1;
                    else if ((owner.professionRank ?? 0) < needRank) {
                        missing.professionRankLocked = needRank - (owner.professionRank ?? 0);
                    }
                }
                if (cond.signatureUnlockId && current.signatureUnlocks.indexOf(cond.signatureUnlockId) < 0) {
                    missing.storyLocked = 1;
                }
                if (equipment.equipmentId && current.ownedUniqueEquipment.indexOf(equipment.equipmentId) >= 0) {
                    missing.uniqueOwned = 1;
                }
                return ok({ cost: equipment.forgeCost, missing });
            }
            if (kind === 'enhance') {
                const item = current.items[id];
                if (!item) return fail('UNKNOWN_ID', '装备不存在');
                const row = byId(config.equipment, item.blueprintId)!;
                if (row.quality === 0) return fail('UNIQUE_ITEM', '奇物不可强化');
                const owner = Object.values(current.heroes).find(h => h.equipment[row.slot] === id);
                if (!owner) return fail('INVALID_STATE', '先穿戴，再强化该武将的部位');
                const level = owner.slotLevels?.[row.slot] ?? 0;
                if (level >= Math.min(config.balance.maxEnhanceLevel, current.buildings.workshop * 4)) {
                    return fail('MAX_LEVEL', '已达当前工坊强化上限');
                }
                const heavy = row.slot === 'weapon' || row.slot === 'mount';
                const cost = multiplyBag(heavy ? {silver: 40, iron: 6} : {silver: 35, iron: 5}, level + 1);
                return ok({ cost, missing: missingOf(current.resources, cost) });
            }
            return promotionCost(id) as Result<CostView>;
        },

        getTowerView(focusFloor?: number): TowerView {
            return towerView(current, config, focusFloor);
        },
        getTowerFloorView(): TowerFloorView | null {
            return towerFloorView(current, config);
        },
        setTowerGoal(floor, goalId) {
            // T4：写入条件按实际解锁进度卡，不只是配置上限。新档 650 层不得预写目标。
            if (!Number.isInteger(floor) || floor < 1 || floor > current.tower.maxUnlocked) {
                return fail('TOWER_LOCKED', '该层尚未解锁');
            }
            if (goalId !== null && !config.towerConfig.guardTrials?.find(t => t.floor === floor)?.goals?.some(g => g.id === goalId)) {
                return fail('UNKNOWN_ID', '该层没有这个自选目标');
            }
            // T3：战斗待结算期间目标已锁定，防止按结束态改判。
            if (current.tower.pendingSettlementKey || current.tower.floorRun?.pendingCell) {
                return fail('TOWER_BATTLE_PENDING', '战斗待结算，暂不能改选目标');
            }
            // T4：取消空目标（本来就没选）不创建楼层记录，旧档不被补造空记录。
            const existing = current.tower.floors[floor];
            if (goalId === null && (!existing || !existing.goalId)) return ok(null);
            const next = clone(current);
            const record = next.tower.floors[floor] ?? { firstCleared: false, chestTaken: false };
            if (record.goalId !== goalId) {
                record.goalId = goalId;
                record.goalMet = false;
            }
            next.tower.floors[floor] = record;
            return committed(next, record);
        },
        challengeTowerFloor(floor) {
            if (!isTowerUnlocked(current, config)) return fail('TOWER_LOCKED', '击败张角后开放');
            if (!Number.isInteger(floor) || floor < 1 || floor > current.tower.maxUnlocked) {
                return fail('TOWER_LOCKED', '该层尚未解锁');
            }
            if (current.tower.pendingSettlementKey || current.tower.floorRun?.pendingCell) {
                return fail('TOWER_BATTLE_PENDING', '请先继续守关战');
            }
            const invalidSlot = validateSlots(current.formation);
            if (invalidSlot && !invalidSlot.ok) return invalidSlot;
            if (!current.formation.some(Boolean)) return fail('INVALID_ARGUMENT', '先在编队中选择出战武将');
            if (current.expedition?.pendingSettlementKey) return fail('INVALID_STATE','请先完成探索战斗');
            const guard = guardRun(config, floor, now(), current.formation, squadStyle(current), current.settlements);
            if (!guard) return fail('TOWER_FLOOR_UNAVAILABLE', '本层守军尚未就绪');
            const {run,key} = guard;
            // T2：胜局归属以入场方案为准，结算时切队不改写历史。
            run.entrySquadId = current.activeSquadId;
            const next = clone<GameState>(current);
            next.tower.floorRun = run;
            next.tower.pendingSettlementKey = key;
            return committed(next, key);
        },
        startTowerFloor(floor?: number) {
            if (!isTowerUnlocked(current, config)) return fail('TOWER_LOCKED', '击败涿郡近郊·张角后开放');
            const invalidSlot = validateSlots(current.formation);
            if (invalidSlot && !invalidSlot.ok) return invalidSlot;
            const target = floor ?? current.tower.resumeFloor;
            if (!Number.isInteger(target) || target < 1 || target > config.towerConfig.maxFloor) {
                return fail('INVALID_ARGUMENT', '楼层不存在');
            }
            if (!config.towerFloors.some((row) => row.floor === target)) {
                return fail('TOWER_FLOOR_UNAVAILABLE', '该层尚未开放');
            }
            if (target > current.tower.maxUnlocked) return fail('TOWER_LOCKED', '该层尚未解锁');
            if (current.tower.pendingSettlementKey || current.tower.floorRun?.pendingCell) {
                return fail('TOWER_BATTLE_PENDING', '请先继续守关战');
            }
            if (current.tower.floorRun?.floor === target) {
                const view = towerFloorView(current, config);
                if (view) {
                    const next = clone<GameState>(current);
                    next.tower.pendingSettlementKey = null;
                    if (!Array.isArray(next.tower.floorRun?.formation)) {
                        next.tower.floorRun!.formation = current.formation.slice();
                    }
                    return committed(next, view);
                }
            }
            const run = createTowerRun(config, target, now(), current.formation, squadStyle(current));
            if (!run) return fail('TOWER_FLOOR_UNAVAILABLE', '该层布局不存在');
            // T2：翻格层的胜局归属同样以入场方案为准。
            run.entrySquadId = current.activeSquadId;
            const next = clone<GameState>(current);
            next.tower.floorRun = run;
            next.tower.pendingSettlementKey = null;
            const view = towerFloorView(next, config);
            if (!view) return fail('TOWER_FLOOR_UNAVAILABLE', '该层布局无法渲染');
            return committed(next, view);
        },
        advanceTowerCell(key: string): Result<TowerAdvance> {
            const run = current.tower.floorRun;
            if (!run) return fail('INVALID_ARGUMENT', '尚未进入试炼塔楼层');
            if (run.pendingCell) return fail('TOWER_BATTLE_PENDING', '先完成当前战斗');
            if (towerOpenable(config, run).indexOf(key) < 0) return fail('INVALID_ARGUMENT', '只能翻开相邻未覆盖砖');
            const cell = towerCellAt(config, run, key);
            if (!cell) return fail('INVALID_ARGUMENT', '格子不存在');
            const next = clone<GameState>(current);
            const target = next.tower.floorRun!;
            target.pos = { x: cell.x, y: cell.y };
            target.revealed = Array.from(new Set([...target.revealed, key]));
            const cleared = new Set(target.clearedCells);
            if (cell.type === 'gate' && !towerGateOpen(config, run)) {
                return fail('TOWER_GATE_LOCKED', '守门目标尚未击败');
            } else if (cell.type === 'chest' || cell.type === 'hidden') {
                const record = next.tower.floors[run.floor] ?? { firstCleared: false, chestTaken: false };
                if (!record.chestTaken) {
                    record.chestTaken = true;
                    next.tower.floors[run.floor] = record;
                    grant(next.resources, cell.reward, resourceCapacities(next, config));
                    addUnique(next.knownBlueprintIds, cell.blueprintIds);
                    grantExp(next, cell.exp || 0);
                }
                cleared.add(key);
            } else if (cell.type === 'empty' || cell.type === 'event') {
                cleared.add(key);
                grantExp(next, cell.exp || 0);
            }
            target.clearedCells = Array.from(cleared);
            const message = cell.type === 'gate' ? '登塔门已开启' : `翻开${cell.type}格`;
            if (['battle', 'elite', 'boss'].indexOf(cell.type) >= 0) {
                if (!validTowerFight(config,cell)) return fail('INVALID_STATE','本格敌军配置无效，无法开战');
                const settlementKey = `tower:${run.floor}:${key}:${run.startedAt}:${run.attempt}:${run.battlesWon.length + 1}`;
                target.pendingCell = settlementKey;
                next.tower.pendingSettlementKey = settlementKey;
                const result = committed(next, {
                    kind: 'battle' as const, settlementKey, enemyIds: (cell.enemyIds || []).slice(),
                    completed: false, message: '遭遇守关敌人',
                });
                return result;
            }
            if (cell.type === 'gate') {
                const record = next.tower.floors[run.floor] ?? { firstCleared: false, chestTaken: false };
                const first = !record.firstCleared;
                record.firstCleared = true;
                // T2：历史归属写入场方案并打验证标记；旧档在途局没有标记时不写，宁可空缺不写可疑 ID。
                if (run.entrySquadId) {
                    record.lastSquadId = run.entrySquadId;
                    record.lastSquadEntry = true;
                }
                record.lastAt = now();
                next.tower.floors[run.floor] = record;
                next.tower.maxCleared = Math.max(next.tower.maxCleared, run.floor);
                next.tower.maxUnlocked = Math.min(config.towerConfig.maxFloor, Math.max(next.tower.maxUnlocked, run.floor + 1));
                next.tower.lastFailedFloor = null;
                next.tower.resumeFloor = Math.min(config.towerConfig.maxFloor, run.floor + 1);
                next.tower.floorRun = null;
                next.tower.pendingSettlementKey = null;
                const row = config.towerFloors.find((item) => item.floor === run.floor)!;
                if (first) towerFirstReward(next, row);
                const result = committed(next, {
                    kind: 'gate' as const, completed: true, message: '本层通关，登塔门已抵达',
                });
                return result;
            }
            const kind: TowerAdvance['kind'] = cell.type === 'event' ? 'event' : 'move';
            const result = committed(next, { kind, completed: true, message });
            return result;
        },
        sweepTower(floor: number, continuous = false): Result<TowerSweepResult> {
            if (!isTowerUnlocked(current, config)) return fail('TOWER_LOCKED', '击败涿郡近郊·张角后开放');
            if (!Number.isInteger(floor) || floor < 1 || floor > config.towerConfig.maxFloor) {
                return fail('INVALID_ARGUMENT', '楼层不存在');
            }
            if (!current.tower.floors[floor]?.firstCleared) return fail('TOWER_NOT_CLEARED', '未通关层不能扫荡');
            if (current.tower.floorRun?.pendingCell) return fail('TOWER_BATTLE_PENDING', '先完成当前战斗');
            const next = clone<GameState>(current);
            const floors: number[] = [];
            const chestReplenished: number[] = [];
            let cursor = floor;
            let reason: TowerSweepResult['reason'] = 'complete';
            while (cursor <= config.towerConfig.maxFloor) {
                const record = next.tower.floors[cursor];
                if (!record?.firstCleared) {
                    reason = 'next-uncleared';
                    break;
                }
                floors.push(cursor);
                if (!record.chestTaken) {
                    record.chestTaken = true;
                    chestReplenished.push(cursor);
                    const row = config.towerFloors.find((item) => item.floor === cursor);
                    if (row) {
                        grant(next.resources, row.chestReward, resourceCapacities(next, config));
                        addUnique(next.knownBlueprintIds, row.chestBlueprintIds);
                        grantExp(next, row.chestExp || 0);
                    }
                }
                if (!continuous) break;
                cursor += 1;
            }
            next.tower.sweepCursor = continuous && reason === 'next-uncleared' ? cursor : null;
            if (reason === 'next-uncleared' && continuous) {
                const invalidSlot = validateSlots(current.formation);
                if (invalidSlot && !invalidSlot.ok) return invalidSlot;
                const run = createTowerRun(config, cursor, now(), current.formation, squadStyle(current));
                if (run) {
                    next.tower.floorRun = run;
                    next.tower.pendingSettlementKey = null;
                    next.tower.resumeFloor = cursor;
                }
            }
            const result = committed(next, {
                floors, stoppedAt: cursor, reason, chestReplenished,
            });
            return result;
        },
        settleTowerBattle(settlementKey, summary, timeline) {
            const run = current.tower.floorRun;
            if (!run || current.tower.pendingSettlementKey !== settlementKey || run.pendingCell !== settlementKey) {
                return fail('BATTLE_KEY_MISMATCH', '结算键与当前塔战不匹配');
            }
            if (current.settlements[settlementKey]) return ok({ duplicate: true, win: false, firstClear: false, unlockedNext: null, failedFloor: current.tower.lastFailedFloor });
            const cellKeyNow = settlementKey.split(':')[2];
            const cells = towerCells(config,run);
            const foughtCell = cells.get(cellKeyNow);
            if (!validTowerFight(config,foughtCell) || run.battlesWon.includes(cellKeyNow)) {
                return fail('INVALID_STATE','当前守关目标无效，不能结算');
            }
            const validSummary = ['win', 'lose', 'timeout'].indexOf(summary.outcome) >= 0
                && [summary.ticks, summary.allyAlive, summary.allyHpPermille, summary.rounds, summary.checksum].every((n) => Number.isInteger(n) && n >= 0)
                && summary.allyAlive <= config.balance.maxFormation && summary.allyHpPermille <= 1000;
            if (!validSummary || !timeline.every((cmd) => Number.isInteger(cmd.tick) && cmd.tick >= 0)) {
                return fail('INVALID_ARGUMENT', '战斗摘要或指令时间线非法');
            }
            const next = clone<GameState>(current);
            next.settlements[settlementKey] = { outcome: summary.outcome, checksum: summary.checksum };
            const target = next.tower.floorRun!;
            const hp = summary.allyHpPermilleByUid || {};
            const energy = summary.allyEnergyByUid || {};
            const cooldowns = summary.allyCooldownsByUid || {};
            target.hpPermilleByHero = { ...target.hpPermilleByHero, ...hp };
            target.energyByHero = { ...target.energyByHero, ...energy };
            target.cooldownsByHero = { ...target.cooldownsByHero, ...cooldowns };
            target.pendingCell = undefined;
            next.tower.pendingSettlementKey = null;
            const win = summary.outcome === 'win';
            const cleared = new Set(target.clearedCells);
            cleared.add(cellKeyNow);
            const mechanismTags = new Set(current.tower.floors[target.floor]?.mechanismTags ?? []);
            if (foughtCell) {
                mechanismTags.add(foughtCell.type);
                if (foughtCell.enemyIds && foughtCell.enemyIds.length > 1) mechanismTags.add('multi-wave');
            }
            for (const key of Array.from(cleared)) {
                if (key === cellKeyNow) continue;
                const clearedCell = cells.get(key);
                if (!clearedCell) continue;
                if (clearedCell.type === 'battle') mechanismTags.add('battle');
                if (clearedCell.type === 'elite' || clearedCell.type === 'boss') mechanismTags.add(clearedCell.type);
            }
            next.tower.floors[target.floor] = {
                ...(next.tower.floors[target.floor] ?? { firstCleared: false, chestTaken: false }),
                mechanismTags: Array.from(mechanismTags).sort(),
            };
            target.clearedCells = Array.from(cleared);
            let firstClear = false;
            let unlockedNext: number | null = null;
            let failedFloor: number | null = null;
            if (win) {
                target.battlesWon = Array.from(new Set([...target.battlesWon, cellKeyNow]));
                next.tower.lastFailedFloor = null;
                next.tower.resumeFloor = target.floor;
                const record = next.tower.floors[target.floor] ?? { firstCleared: false, chestTaken: false };
                record.bestRounds = record.bestRounds === undefined ? summary.rounds : Math.min(record.bestRounds, summary.rounds);
                record.bestHpPermille = record.bestHpPermille === undefined ? summary.allyHpPermille : Math.max(record.bestHpPermille, summary.allyHpPermille);
                // T2：胜局归属以入场方案为准；旧档在途局没有入场标记时不写，宁可空缺不写可疑 ID。
                if (target.entrySquadId) {
                    record.lastSquadId = target.entrySquadId;
                    record.lastSquadEntry = true;
                }
                record.lastAt = now();
                // E3 自选目标：胜利时判定当前选中目标（零倒地/满血），达成只记一次，不涉奖励。
                if (record.goalId && !record.goalMet) {
                    const allyStats = (summary.unitStats ?? []).filter(u => u.side === 'ally');
                    const met = record.goalId === 'no-downs' ? allyStats.length > 0 && allyStats.every(u => u.downedCount === 0)
                        : record.goalId === 'full-hp' ? summary.allyHpPermille >= 1000
                        : false;
                    if (met) record.goalMet = true;
                }
                next.tower.floors[target.floor] = record;
                if (target.duel || (floorKind(config,target.floor) !== 'normal' && towerGateOpen(config, target))) {
                    firstClear = !record.firstCleared;
                    record.firstCleared = true;
                    const row = config.towerFloors.find((item) => item.floor === target.floor);
                    if (firstClear && row) {
                        trainReserve(next, summary, row.firstClearExp);
                        towerFirstReward(next, row);
                    }
                    if (target.duel && row && !record.chestTaken) {
                        record.chestTaken = true;
                        grant(next.resources, row.chestReward, resourceCapacities(next, config));
                        addUnique(next.knownBlueprintIds, row.chestBlueprintIds);
                        grantExp(next, row.chestExp || 0);
                    }
                    next.tower.maxCleared = Math.max(next.tower.maxCleared, target.floor);
                    unlockedNext = Math.min(config.towerConfig.maxFloor, target.floor + 1);
                    next.tower.resumeFloor = unlockedNext;
                    next.tower.maxUnlocked = Math.max(next.tower.maxUnlocked, unlockedNext);
                    next.tower.floorRun = null;
                }
            } else {
                failedFloor = target.floor;
                next.tower.lastFailedFloor = target.floor;
                next.tower.resumeFloor = target.floor;
                next.tower.floorRun = null;
            }
            const result = committed(next, {
                duplicate: false, win, firstClear, unlockedNext,
                failedFloor: win ? null : failedFloor,
            });
            return result;
        },
    };
}
