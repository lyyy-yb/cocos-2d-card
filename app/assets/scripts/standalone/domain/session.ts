import type { ResourceBag } from './config';
import { buildNodeBattle } from './battle-adapter';
import {
    createInitialState,
    heroStats,
    MAX_SETTLEMENTS,
    reconcileState,
    refreshMapUnlocks,
    resourceCapacities,
    validateGameState,
    validateStateReferences,
} from './state';
import { SaveUnrecoverableError, SaveWriteError } from './errors';
import type {
    CostView,
    ExpeditionState,
    GameSession,
    GameState,
    HeroState,
    Result,
    SessionDeps,
    SessionLoadInfo,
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

/**
 * 生产零头的刻度：百万分之一资源。
 * 用千分之一时「每秒收一次」每小时会累出约 3~4 单位的取整误差；百万分之一把误差压到 0.01 以下。
 */
const PRODUCTION_SCALE = 1000000;

function ok<T>(value: T): Result<T> {
    return { ok: true, value };
}

function fail<T>(code: string, message: string, missing?: Record<string, number>): Result<T> {
    return missing ? { ok: false, code, message, missing } : { ok: false, code, message };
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
        if (reconcileState(restored, config)) persistence.save(restored);
        current = freeze(restored);
        loadInfo = { source: loaded.source };
        if (loaded.migratedFrom !== undefined) loadInfo.migratedFrom = loaded.migratedFrom;
    } else if (loaded.reason === 'empty') {
        const initial = createInitialState(config, now());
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

    function committed<T>(next: GameState, value: T): Result<T> {
        const error = commit(next);
        return error ? fail('PERSISTENCE_FAILED', `保存失败：${error}`) : ok(value);
    }

    function insufficient(cost: ResourceBag): Result<never> | null {
        const missing = missingOf(current.resources, cost);
        return hasMissing(missing) ? fail('INSUFFICIENT_RESOURCES', '资源不足', missing) : null;
    }

    function grantExp(state: GameState, amount: number): void {
        if (amount <= 0) return;
        for (const uid of state.formation) {
            if (!uid) continue;
            const hero = state.heroes[uid];
            hero.exp += amount;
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

    /** 酒馆等级决定可同时拥有的招募英雄数；初始英雄不占名额。 */
    function tavernSlots(): number {
        const tavern = config.buildings.find((b) => b.id === 'tavern');
        const level = tavern?.levels[current.buildings.tavern - 1];
        const total = level?.recruitSlots ?? 0;
        const owned = Object.values(current.heroes).filter((hero) =>
            config.heroes.find((row) => row.id === hero.heroId)?.acquire === 'tavern').length;
        return total - owned;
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
            if (timestamp <= current.lastProductionAt) return ok({ elapsedSeconds: 0, gained: {} });
            const warehouseLevel = current.buildings.warehouse || 1;
            const capSeconds = config.balance.offlineBaseSeconds + warehouseLevel * config.balance.offlineSecondsPerWarehouseLevel;
            const actualSeconds = Math.floor((timestamp - current.lastProductionAt) / 1000);
            const elapsedSeconds = Math.min(actualSeconds, capSeconds);
            if (elapsedSeconds <= 0) return ok({ elapsedSeconds: 0, gained: {} });
            const manor = config.buildings.find((b) => b.id === 'manor');
            const level = manor?.levels[current.buildings.manor - 1];
            const next = clone<GameState>(current);
            // 零头按千分之一资源存进存档：界面定时器每秒收一次也不会把产量取整丢光。
            // 时间戳只推进整秒，余下的毫秒留给下一次调用，不重复计也不漏计。
            const gained: ResourceBag = {};
            let changed = false;
            for (const key of RESOURCE_KEYS) {
                const rate = level?.productionPerHour[key] || 0;
                if (rate <= 0) continue;
                const scaled = Math.floor(rate * elapsedSeconds * PRODUCTION_SCALE / 3600);
                const total = scaled + (current.productionRemainder[key] || 0);
                const whole = Math.floor(total / PRODUCTION_SCALE);
                const remainder = total % PRODUCTION_SCALE;
                if (remainder !== current.productionRemainder[key]) {
                    next.productionRemainder[key] = remainder;
                    changed = true;
                }
                if (whole > 0) {
                    const got = grant(next.resources, { [key]: whole }, resourceCapacities(next, config));
                    if (got[key]) {
                        gained[key] = got[key];
                        changed = true;
                    }
                }
            }
            const nextAt = actualSeconds > capSeconds ? timestamp : current.lastProductionAt + elapsedSeconds * 1000;
            if (nextAt !== current.lastProductionAt) {
                next.lastProductionAt = nextAt;
                changed = true;
            }
            // 收益为零且零头没变（例如所有资源已满仓且时间不足一秒）时不碰存档。
            if (!changed) return ok({ elapsedSeconds, gained: {} });
            return committed(next, { elapsedSeconds, gained });
        },
        recruitHero(heroId) {
            const row = byId(config.heroes, heroId);
            if (!row || row.acquire !== 'tavern') return fail('UNKNOWN_ID', '英雄不可通过酒馆招募');
            const uid = `hero:${heroId}`;
            if (current.heroes[uid]) return fail('ALREADY_OWNED', '英雄已招募');
            if (current.buildings.tavern < row.requiredTavernLevel) {
                return fail('BUILDING_LOCKED', '酒馆等级不足', { tavernLevel: row.requiredTavernLevel - current.buildings.tavern });
            }
            const freeSlots = tavernSlots();
            if (freeSlots <= 0) return fail('BUILDING_LOCKED', '酒馆招募位已满', { tavernSlots: 1 });
            const short = insufficient(row.recruitCost);
            if (short) return short;
            const next = clone<GameState>(current);
            spend(next.resources, row.recruitCost);
            next.heroes[uid] = { uid, heroId, level: 1, exp: 0, promotion: 0, equipment: {} };
            return committed(next, next.heroes[uid]);
        },
        setFormation(slots) {
            if (!Array.isArray(slots) || slots.length !== config.balance.maxFormation) return fail('INVALID_ARGUMENT', '编队必须有 4 个位置');
            const seen = new Set<string>();
            for (const uid of slots) {
                if (uid === null) continue;
                if (typeof uid !== 'string' || !current.heroes[uid]) return fail('NOT_OWNED', '编队包含未拥有英雄');
                if (seen.has(uid)) return fail('DUPLICATE_HERO', '同一英雄不能重复上阵');
                seen.add(uid);
            }
            const next = clone<GameState>(current);
            next.formation = slots.slice();
            return committed(next, next.formation);
        },
        autoFormation() {
            const ranked = Object.values(current.heroes).slice().sort((a, b) => {
                const statsA = heroStats(current, config, a);
                const statsB = heroStats(current, config, b);
                const powerA = statsA.hp + statsA.atk * 10 + statsA.def * 8 + statsA.spd * 4;
                const powerB = statsB.hp + statsB.atk * 10 + statsB.def * 8 + statsB.spd * 4;
                return powerB - powerA || a.uid.localeCompare(b.uid);
            }).slice(0, config.balance.maxFormation);
            const slots: Array<string | null> = new Array(config.balance.maxFormation).fill(null);
            const place = (heroes: HeroState[], indexes: number[]): void => {
                for (const hero of heroes) {
                    let index = indexes.find((i) => slots[i] === null);
                    if (index === undefined) index = slots.findIndex((slot) => slot === null);
                    if (index >= 0) slots[index] = hero.uid;
                }
            };
            place(ranked.filter((h) => config.classes.find((c) => c.id === byId(config.heroes, h.heroId)?.classId)?.defaultSlot === 'front'), [0, 1]);
            place(ranked.filter((h) => slots.indexOf(h.uid) < 0), [2, 3]);
            const next = clone<GameState>(current);
            next.formation = slots;
            return committed(next, next.formation);
        },
        equipItem(heroUid, itemUid) {
            const hero = current.heroes[heroUid];
            const item = current.items[itemUid];
            if (!hero || !item) return fail('UNKNOWN_ID', '英雄或装备不存在');
            const owner = Object.values(current.heroes).find((h) => Object.values(h.equipment).indexOf(itemUid) >= 0);
            if (owner && owner.uid !== heroUid) return fail('EQUIPPED_BY_OTHER', '装备已由其他英雄使用');
            const row = byId(config.equipment, item.blueprintId)!;
            if (hero.equipment[row.slot] === itemUid) return ok(hero);
            const next = clone<GameState>(current);
            next.heroes[heroUid].equipment[row.slot] = itemUid;
            return committed(next, next.heroes[heroUid]);
        },
        unequipItem(heroUid, slot) {
            if (!current.heroes[heroUid]) return fail('UNKNOWN_ID', '英雄不存在');
            if (['weapon', 'armor', 'seal'].indexOf(slot) < 0) return fail('INVALID_ARGUMENT', '装备部位非法');
            if (!current.heroes[heroUid].equipment[slot]) return ok(current.heroes[heroUid]);
            const next = clone<GameState>(current);
            delete next.heroes[heroUid].equipment[slot];
            return committed(next, next.heroes[heroUid]);
        },
        startExpedition(mapId) {
            const map = byId(config.maps, mapId);
            if (!map) return fail('UNKNOWN_ID', '地图不存在');
            if (!current.maps[mapId]?.unlocked) return fail('MAP_LOCKED', '地图尚未解锁');
            if (current.expedition) return fail('EXPEDITION_ACTIVE', '已有进行中的探索');
            if (current.formation.some((uid) => uid === null)) return fail('FORMATION_INCOMPLETE', '探索要求 4 人满编');
            const next = clone<GameState>(current);
            const sequence = next.nextExpeditionSeq++;
            const expedition: ExpeditionState = {
                id: `expedition:${sequence}`,
                mapId,
                seed: hash32(`${next.saveId}:${mapId}:${sequence}:${config.balance.seedSalt}`),
                nextNodeIndex: 0,
                attempt: 0,
                pendingNodeId: null,
                pendingEventId: null,
                pendingSettlementKey: null,
            };
            next.expedition = expedition;
            return committed(next, expedition);
        },
        advanceNode() {
            const expedition = current.expedition;
            if (!expedition) return fail('NO_EXPEDITION', '当前没有探索');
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
            const node = map.nodes.find((n) => n.id === expedition.pendingNodeId)!;
            const next = clone<GameState>(current);
            spend(next.resources, option.cost);
            grant(next.resources, option.reward, resourceCapacities(next, config));
            addUnique(next.knownBlueprintIds, option.blueprintIds);
            grantExp(next, option.exp);
            next.expedition!.pendingNodeId = null;
            next.expedition!.pendingEventId = null;
            next.expedition!.nextNodeIndex += 1;
            return committed(next, { nodeId: node.id, kind: node.kind, eventId: event.id, completed: true });
        },
        retreat() {
            if (!current.expedition) return fail('NO_EXPEDITION', '当前没有探索');
            const next = clone<GameState>(current);
            next.expedition = null;
            return committed(next, true);
        },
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
            const settlementKeys = Object.keys(next.settlements);
            if (settlementKeys.length > MAX_SETTLEMENTS) {
                for (const key of settlementKeys.slice(0, settlementKeys.length - MAX_SETTLEMENTS)) {
                    delete next.settlements[key];
                }
            }
            let score: number | undefined;
            if (summary.outcome === 'win') {
                completeNodeRewards(next, node);
                next.expedition!.nextNodeIndex += 1;
                if (node.kind === 'boss') {
                    const mapState = next.maps[map.id];
                    mapState.firstCleared = true;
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
            if (summary.outcome === 'win' && next.expedition!.nextNodeIndex >= map.nodes.length) next.expedition = null;
            return committed(next, { duplicate: false, score });
        },
        forge(blueprintId) {
            const row = byId(config.equipment, blueprintId);
            if (!row) return fail('UNKNOWN_ID', '蓝图不存在');
            if (current.knownBlueprintIds.indexOf(blueprintId) < 0) return fail('BLUEPRINT_LOCKED', '蓝图尚未解锁');
            if (!current.maps[row.sourceMapId]?.firstCleared) return fail('SOURCE_MAP_LOCKED', '来源地图尚未首通');
            const workshop = config.buildings.find((b) => b.id === 'workshop')!;
            const level = workshop.levels[current.buildings.workshop - 1];
            if (level.forgeQuality < row.quality) return fail('QUALITY_LOCKED', '工坊品质等级不足');
            const short = insufficient(row.forgeCost);
            if (short) return short;
            const next = clone<GameState>(current);
            spend(next.resources, row.forgeCost);
            const uid = `item:${next.nextItemSeq++}`;
            next.items[uid] = { uid, blueprintId, enhanceLevel: 0 };
            return committed(next, next.items[uid]);
        },
        enhanceEquipment(itemUid) {
            const item = current.items[itemUid];
            if (!item) return fail('UNKNOWN_ID', '装备不存在');
            if (item.enhanceLevel >= config.balance.maxEnhanceLevel) return fail('MAX_LEVEL', '装备已满强化');
            const row = byId(config.equipment, item.blueprintId)!;
            const cost = multiplyBag(row.enhanceBaseCost, item.enhanceLevel + 1);
            const short = insufficient(cost);
            if (short) return short;
            const next = clone<GameState>(current);
            spend(next.resources, cost);
            next.items[itemUid].enhanceLevel += 1;
            return committed(next, next.items[itemUid]);
        },
        decomposeEquipment(itemUid) {
            const item = current.items[itemUid];
            if (!item) return fail('UNKNOWN_ID', '装备不存在');
            if (Object.values(current.heroes).some((h) => Object.values(h.equipment).indexOf(itemUid) >= 0)) {
                return fail('ITEM_EQUIPPED', '请先卸下装备');
            }
            const row = byId(config.equipment, item.blueprintId)!;
            const next = clone<GameState>(current);
            delete next.items[itemUid];
            const gained = grant(next.resources, row.decomposeReward, resourceCapacities(next, config));
            return committed(next, gained);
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
            if (['bgm', 'sfx'].indexOf(key) < 0 || typeof value !== 'boolean') return fail('INVALID_ARGUMENT', '设置项非法');
            if (current.settings[key] === value) return ok(value);
            const next = clone<GameState>(current);
            next.settings[key] = value;
            return committed(next, value);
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
                const missing = missingOf(current.resources, hero.recruitCost);
                if (current.buildings.tavern < hero.requiredTavernLevel) missing.tavernLevel = hero.requiredTavernLevel - current.buildings.tavern;
                if (tavernSlots() <= 0) missing.tavernSlots = 1;
                return ok({ cost: hero.recruitCost, missing });
            }
            if (kind === 'forge') {
                const equipment = byId(config.equipment, id);
                if (!equipment) return fail('UNKNOWN_ID', '蓝图不存在');
                const missing = missingOf(current.resources, equipment.forgeCost);
                // 三把锁和钱一起返回，界面照它显示就不会说“材料够却不能锻”。
                if (current.knownBlueprintIds.indexOf(id) < 0) missing.blueprintLocked = 1;
                if (!current.maps[equipment.sourceMapId]?.firstCleared) missing.sourceMapLocked = 1;
                const workshop = config.buildings.find((b) => b.id === 'workshop');
                const level = workshop?.levels[current.buildings.workshop - 1];
                if (!level || level.forgeQuality < equipment.quality) missing.qualityLocked = 1;
                return ok({ cost: equipment.forgeCost, missing });
            }
            if (kind === 'enhance') {
                const item = current.items[id];
                if (!item) return fail('UNKNOWN_ID', '装备不存在');
                const cost = multiplyBag(byId(config.equipment, item.blueprintId)!.enhanceBaseCost, item.enhanceLevel + 1);
                return ok({ cost, missing: missingOf(current.resources, cost) });
            }
            return promotionCost(id) as Result<CostView>;
        },
    };
}
