/**
 * 存档引擎导出面。领域层通过 contract/persistence.ts 的 StatePersistence 消费它，不直接 import 这里。
 */
export { createSaveStore, DEFAULT_BACKUP_KEY, DEFAULT_MAIN_KEY } from './store';
export type { SaveStoreOptions } from './store';
export { isEnvelope } from './schema';
export type { SaveEnvelope, SaveSchema } from './schema';
