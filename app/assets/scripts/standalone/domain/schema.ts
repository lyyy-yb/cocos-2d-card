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
 * 只校验结构、不依赖配置表的存档描述。单测与不依赖内容的场景用。
 * 迁移表按版本逐级执行；发过版本之后只能追加，不能删改已有步长。
 */
export const sgcitySaveSchema: SaveSchema<GameState> = {
    saveVersion: SAVE_VERSION,
    validate: validateGameState,
    migrate: { 1: migrate1to2 } as Record<number, (state: unknown) => unknown>,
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
        migrate: { 1: migrate1to2 } as Record<number, (state: unknown) => unknown>,
    };
}
