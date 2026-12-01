import type { SaveSchema } from '../contract/persistence';
import type { DomainConfig } from './config';
import type { GameState } from './types';
import { SAVE_VERSION, validateGameState, validateStateReferences } from './state';

/**
 * 只校验结构、不依赖配置表的存档描述。单测与不依赖内容的场景用。
 * 首版没有旧版本，迁移表必须保持为空；一旦发了带迁移的版本，这里和下面都要补。
 */
export const sgcitySaveSchema: SaveSchema<GameState> = {
    saveVersion: SAVE_VERSION,
    validate: validateGameState,
    migrate: {} as Record<number, (state: unknown) => unknown>,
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
        migrate: {},
    };
}
