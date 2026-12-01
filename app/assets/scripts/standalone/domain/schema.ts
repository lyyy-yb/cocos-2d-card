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
 * 只校验结构、不依赖配置表的存档描述。单测与不依赖内容的场景用。
 * 迁移表按版本逐级执行；发过版本之后只能追加，不能删改已有步长。
 */
export const sgcitySaveSchema: SaveSchema<GameState> = {
    saveVersion: SAVE_VERSION,
    validate: validateGameState,
    migrate: { 1: migrate1to2, 2: migrate2to3 } as Record<number, (state: unknown) => unknown>,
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
        migrate: { 1: migrate1to2, 2: migrate2to3 } as Record<number, (state: unknown) => unknown>,
    };
}
