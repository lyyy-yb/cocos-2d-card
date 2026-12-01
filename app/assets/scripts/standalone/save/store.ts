/**
 * 存档引擎。主档加备份两个槽，先备份再写主档，损坏可回退，迁移逐版本执行。
 *
 * 写入顺序（见 doc/contracts/sgcity-save.md 第 3 节）：
 *   1. 校验状态，不合法直接失败，不写任何东西；
 *   2. 把当前主档原文写进备份槽（没有主档就跳过）；
 *   3. 把新状态写进主档槽。
 * 第 2 步失败则一步都不做；第 3 步失败则旧档仍在备份槽里。
 * 第 2 步只在该主档本身可用时执行：坏主档不许覆盖备份（见 save 内注释）。
 */
import type { LoadOutcome, StatePersistence } from '../contract/persistence';
import type { StorageBackend } from '../contract/storage';
import type { SaveSchema } from './schema';
import { isEnvelope } from './schema';

export interface SaveStoreOptions {
    /** 主档键名 */
    mainKey?: string;
    /** 备份键名 */
    backupKey?: string;
}

export const DEFAULT_MAIN_KEY = 'sgcity.save.main';
export const DEFAULT_BACKUP_KEY = 'sgcity.save.backup';

type ReadOutcome<S> =
    | { ok: true; state: S; migratedFrom?: number }
    | { ok: false; reason: string };

/** 读一个槽位。任何异常都变成失败，不往上抛。 */
function readSlot<S>(backend: StorageBackend, key: string, schema: SaveSchema<S>): ReadOutcome<S> {
    let text: string | null = null;
    try {
        text = backend.get(key);
    } catch {
        return { ok: false, reason: 'read-failed' };
    }
    if (text === null) {
        return { ok: false, reason: 'missing' };
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return { ok: false, reason: 'parse-failed' };
    }
    if (!isEnvelope(parsed)) {
        return { ok: false, reason: 'shape-invalid' };
    }
    const version = parsed.saveVersion;
    if (version > schema.saveVersion) {
        return { ok: false, reason: 'version-ahead' };
    }
    let state: unknown = parsed.state;
    let migratedFrom: number | undefined;
    if (version < schema.saveVersion) {
        let current = version;
        while (current < schema.saveVersion) {
            const step = schema.migrate[current];
            if (typeof step !== 'function') {
                return { ok: false, reason: 'missing-migration-' + current };
            }
            try {
                state = step(state);
            } catch {
                return { ok: false, reason: 'migration-failed-' + current };
            }
            current++;
        }
        migratedFrom = version;
    }
    if (!schema.validate(state)) {
        return { ok: false, reason: 'invalid-state' };
    }
    return migratedFrom === undefined ? { ok: true, state: state as S } : { ok: true, state: state as S, migratedFrom };
}

/** 槽位里有没有内容。读不出来也算有：宁可报 unrecoverable，也不要报空档误导玩家。 */
function slotHasContent(backend: StorageBackend, key: string): boolean {
    try {
        return backend.get(key) !== null;
    } catch {
        return true;
    }
}

export function createSaveStore<S>(backend: StorageBackend, schema: SaveSchema<S>, options?: SaveStoreOptions): StatePersistence<S> {
    const mainKey = options && options.mainKey ? options.mainKey : DEFAULT_MAIN_KEY;
    const backupKey = options && options.backupKey ? options.backupKey : DEFAULT_BACKUP_KEY;

    return {
        load(): LoadOutcome<S> {
            const main = readSlot<S>(backend, mainKey, schema);
            if (main.ok) {
                return main.migratedFrom === undefined
                    ? { ok: true, state: main.state, source: 'main' }
                    : { ok: true, state: main.state, source: 'main', migratedFrom: main.migratedFrom };
            }
            const backup = readSlot<S>(backend, backupKey, schema);
            if (backup.ok) {
                return backup.migratedFrom === undefined
                    ? { ok: true, state: backup.state, source: 'backup' }
                    : { ok: true, state: backup.state, source: 'backup', migratedFrom: backup.migratedFrom };
            }
            if (!slotHasContent(backend, mainKey) && !slotHasContent(backend, backupKey)) {
                return { ok: false, reason: 'empty' };
            }
            return { ok: false, reason: 'unrecoverable', detail: main.reason + ' / ' + backup.reason };
        },

        save(state: S): boolean {
            if (!schema.validate(state)) {
                return false;
            }
            let text: string | undefined;
            try {
                text = JSON.stringify({ saveVersion: schema.saveVersion, state });
            } catch {
                return false;
            }
            if (typeof text !== 'string') {
                return false;
            }
            let currentMain: string | null = null;
            try {
                currentMain = backend.get(mainKey);
            } catch {
                return false;
            }
            // 只有主档本身读得回来（能解析、能迁移、校验通过）才拿它去覆盖备份槽。
            // 否则“从备份恢复后的第一次保存”会把唯一的好档（备份）冲掉：主档是坏的，却原样进了备份槽，
            // 紧接着主档写入再失败，两槽全坏，存档彻底丢失（集成评审实测）。
            if (currentMain !== null && readSlot(backend, mainKey, schema).ok) {
                try {
                    backend.set(backupKey, currentMain);
                } catch {
                    return false;
                }
            }
            try {
                backend.set(mainKey, text);
            } catch {
                return false;
            }
            return true;
        },
    };
}
