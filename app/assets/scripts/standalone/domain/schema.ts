import { SAVE_VERSION, validateGameState } from './state';

/** 交给存档引擎的描述；首版没有旧版本，迁移表必须保持为空。 */
export const sgcitySaveSchema = {
    saveVersion: SAVE_VERSION,
    validate: validateGameState,
    migrate: {} as Record<number, (state: unknown) => unknown>,
};
