import type { SaveSchema } from '../contract/persistence';
import type { DomainConfig } from './config';
import type { GameState } from './types';
import { SAVE_VERSION, validateGameState, validateStateReferences } from './state';
import { RESOURCE_KEYS } from './utils';

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * v1 → v2：生产收益不再每次调用各自取整，零头要进存档。
 * 老档没有这个字段，按 0 起步；如果某个老档已经手工带过合法零头，原样保留，不吞资源。
 */
function migrate1to2(raw: unknown): unknown {
    if (!isRecord(raw)) return raw;
    const existing = raw.productionRemainder;
    const remainder: Record<string, number> = {};
    const validExisting = isRecord(existing);
    for (const key of RESOURCE_KEYS) {
        const value = validExisting ? existing[key] : undefined;
        remainder[key] = Number.isInteger(value) && (value as number) >= 0 ? (value as number) : 0;
    }
    return { ...raw, productionRemainder: remainder };
}

/**
 * v2 → v3（sg4c，网格与重伤）：
 * - 英雄补 injured=0（旧档英雄全健康）；
 * - resources.herb 缺省补 3（契约 §9：草药给 3），productionRemainder.herb 补 0；
 * - 进行中的线性远征直接结束：旧线性远征的奖励本来就是即时入仓的，
 *   结束它不会丢奖励，只是要求玩家重新出征；新的网格远征按 v3 字段走。
 * - 网格远征若已带 v3 字段，只补齐缺省值，不覆盖已有进度。
 */
function migrate2to3(raw: unknown): unknown {
    if (!isRecord(raw)) return raw;
    const next: Record<string, unknown> = { ...raw };

    if (isRecord(next.heroes)) {
        const heroes: Record<string, unknown> = {};
        for (const [uid, hero] of Object.entries(next.heroes)) {
            heroes[uid] = isRecord(hero) && hero.injured === undefined ? { ...hero, injured: 0 } : hero;
        }
        next.heroes = heroes;
    }
    if (isRecord(next.resources)) {
        const resources = { ...next.resources };
        if (!Number.isInteger(resources.herb)) resources.herb = 3;
        next.resources = resources;
    }
    if (isRecord(next.productionRemainder)) {
        const remainder = { ...next.productionRemainder };
        if (!Number.isInteger(remainder.herb)) remainder.herb = 0;
        next.productionRemainder = remainder;
    }
    if (isRecord(next.expedition) && next.expedition.mode === undefined) {
        // 旧线性远征：按契约 §9 直接结束，按已入仓奖励保留（线性远征奖励已即时入仓）。
        next.expedition = null;
    }
    return { ...next, saveVersion: 3 };
}

/**
 * v3 → v4（全量契约）：
 * - 原 formation 复制为主队，另外两套创建为空方案；
 * - v4 字段先在此给出结构性默认值，人物资质、装备词条、酒馆候选等内容相关补齐
 *   由 createSession 的 reconcileState(config) 完成（此处不依赖配置表）。
 * - 旧 promotion 不冒充新转职阶，等级/经验/装备/重伤/战术全部保留。
 */
function migrate3to4(raw: unknown): unknown {
    if (!isRecord(raw)) return raw;
    const next: Record<string, unknown> = { ...raw };
    const formation = Array.isArray(raw.formation) ? raw.formation.slice() : [];
    const size = 4;
    while (formation.length < size) formation.push(null);
    const squads = [{
        id: 'squad-1', name: '主队',
        slots: formation, tactics: {}, expectedEquipment: {}, autoMode: {},
    }, {
        id: 'squad-2', name: '编队 2',
        slots: new Array(size).fill(null), tactics: {}, expectedEquipment: {}, autoMode: {},
    }, {
        id: 'squad-3', name: '编队 3',
        slots: new Array(size).fill(null), tactics: {}, expectedEquipment: {}, autoMode: {},
    }];
    next.formation = formation;
    next.squads = squads;
    next.activeSquadId = 'squad-1';
    next.essence = Number.isInteger(raw.essence) ? raw.essence : 0;
    next.essenceLedger = Array.isArray(raw.essenceLedger) ? raw.essenceLedger : [];
    next.nextEssenceSeq = 1;
    next.tavern = {
        candidates: [], groupNo: 0, manualRefreshCount: 0, lastAutoRefreshDate: '',
        pityCount: 0, rngState: 0, recruitedCandidateIds: [],
    };
    next.workshop = { forgeExp: 0, proficiencyLevel: 1, totalForged: 0, rngState: 0 };
    next.manor = { workers: {}, changedAt: Number.isInteger(raw.updatedAt) ? raw.updatedAt : 0 };
    next.tower = {
        maxUnlocked: 0, maxCleared: 0, floors: {}, floorRun: null, layoutVersion: 1,
        lastFailedFloor: null, resumeFloor: 1, sweepCursor: null, pendingSettlementKey: null,
    };
    next.quests = { completed: [], claimed: [] };
    next.collection = { discovered: [], claimed: [] };
    next.ownedUniqueEquipment = [];
    next.signatureUnlocks = [];
    next.settings = {
        bgm: true, sfx: true, bgmVolume: 80, sfxVolume: 90, mapSpeed: 1,
        defaultBattleSpeed: 1, damageNumbers: true, shake: true, reduceMotion: false,
        largeFont: false, colorAssist: false, pauseOnTarget: true,
        confirmNormalEnhance: true, resettableGuide: true,
        ...(isRecord(raw.settings) ? raw.settings : {}),
    };
    return { ...next, saveVersion: 4 };
}

/**
 * 只校验结构、不依赖配置表的存档描述。单测与不依赖内容的场景用。
 * 迁移表按版本逐级执行；发过版本之后只能追加，不能删改已有步长。
 */
export const sgcitySaveSchema: SaveSchema<GameState> = {
    saveVersion: SAVE_VERSION,
    validate: validateGameState,
    migrate: { 1: migrate1to2, 2: migrate2to3, 3: migrate3to4, 4: migrate4to5 } as Record<number, (state: unknown) => unknown>,
};

/**
 * 正式接线用：在结构校验之外，把“引用了当前表里不存在的英雄 / 装备 / 蓝图”也算作不合法。
 * 这样内容更新后对不上的主档会被存档引擎当作不可用，自动回退到备份；
 * 否则启动流程会卡在一句“存档引用校验失败”上，每次启动都抛，玩家永远进不了游戏。
 */
export function createSgcitySaveSchema(config: DomainConfig): SaveSchema<GameState> {
    return {
        saveVersion: SAVE_VERSION,
        validate: (raw): raw is GameState => validateGameState(raw) && validateStateReferences(raw, config) === null,
        migrate: { 1: migrate1to2, 2: migrate2to3, 3: migrate3to4, 4: migrate4to5 } as Record<number, (state: unknown) => unknown>,
    };
}

/**
 * v4 → v5（可测试版本整改 CA-02）：
 * - 旧 `equipment['seal']` 归入七槽 `trinket`；目标槽被占时放到第一个空槽，都占满则暂存在
 *   `pendingEquipment` 由界面提示玩家处理，绝不静默丢弃；
 * - 旧 `hero.tactics` 只补齐编队方案中缺失的英雄条目，已有方案优先；
 * - 旧 `settings` 缺项补齐由 reconcileState 处理，这里保证形状可过 validate。
 */
function migrate4to5(raw: unknown): unknown {
    if (!isRecord(raw)) return raw;
    const next: Record<string, unknown> = { ...raw };

    if (isRecord(next.heroes)) {
        const heroes: Record<string, unknown> = {};
        for (const [uid, hero] of Object.entries(next.heroes)) {
            if (!isRecord(hero)) { heroes[uid] = hero; continue; }
            const equipment = isRecord(hero.equipment) ? { ...hero.equipment } : {};
            const seal = equipment.seal;
            if (typeof seal === 'string') {
                delete equipment.seal;
                const slots = ['weapon', 'helmet', 'armor', 'leggings', 'boots', 'mount', 'trinket'];
                const target = !equipment.trinket ? 'trinket' : slots.find((s) => !equipment[s]);
                if (target) equipment[target] = seal;
                else {
                    const pending = Array.isArray(next.pendingEquipment) ? next.pendingEquipment.slice() : [];
                    pending.push({ heroUid: uid, itemUid: seal, fromSlot: 'seal' });
                    next.pendingEquipment = pending;
                }
            }
            heroes[uid] = { ...hero, equipment };
        }
        next.heroes = heroes;
    }

    if (Array.isArray(next.squads)) {
        const squads = next.squads.map((rawSquad) => {
            if (!isRecord(rawSquad)) return rawSquad;
            const tactics = isRecord(rawSquad.tactics) ? { ...rawSquad.tactics } : {};
            if (isRecord(raw.heroes)) {
                for (const [uid, hero] of Object.entries(raw.heroes)) {
                    if (isRecord(hero) && tactics[uid] === undefined && isRecord(hero.tactics)) {
                        tactics[uid] = hero.tactics;
                    }
                }
            }
            return { ...rawSquad, tactics };
        });
        next.squads = squads;
    }

    return { ...next, saveVersion: 5 };
}
