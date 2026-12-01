/**
 * 存档引擎测试夹具。玩具状态只有几行迁移，判据只关心版本推进与深相等。
 */
import type { SaveSchema } from '../assets/scripts/standalone/save/index';

export interface ToyV1 {
    level: number;
    legacyName: string;
}

export interface ToyV2 {
    level: number;
    tags: string[];
}

export interface ToyV3 {
    level: number;
    tags: string[];
    note: string;
}

export function toyValidate(raw: unknown): raw is ToyV3 {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return false;
    }
    const obj = raw as Record<string, unknown>;
    if (typeof obj.level !== 'number' || !Number.isInteger(obj.level) || obj.level < 0) {
        return false;
    }
    if (!Array.isArray(obj.tags) || obj.tags.some((tag) => typeof tag !== 'string')) {
        return false;
    }
    return typeof obj.note === 'string';
}

export function v1ToV2(raw: unknown): unknown {
    const v1 = (raw ?? {}) as Partial<ToyV1>;
    const level = typeof v1.level === 'number' ? v1.level : 0;
    const legacyName = typeof v1.legacyName === 'string' ? v1.legacyName : '';
    return { level, tags: legacyName ? [legacyName] : [] };
}

export function v2ToV3(raw: unknown): unknown {
    const v2 = (raw ?? {}) as Partial<ToyV2>;
    const level = typeof v2.level === 'number' ? v2.level : 0;
    const tags = Array.isArray(v2.tags) ? v2.tags : [];
    return { level, tags, note: '' };
}

/** 完整的三版迁移表。 */
export function toySchemaV3(): SaveSchema<ToyV3> {
    return {
        saveVersion: 3,
        validate: toyValidate,
        migrate: {
            1: v1ToV2,
            2: v2ToV3,
        },
    };
}

/** 可注入故障的存储后端：可以按写入次序抛异常或写一半。 */
export interface FaultyBackend {
    store: Map<string, string>;
    /** 第 n 次 set 的故障方式 */
    faults: Map<number, 'throw' | 'partial'>;
    /** 每次 set 之后的存储快照，用来枚举写入过程的中间态 */
    snapshots: Record<string, string>[];
    /** 已发生的 set 次数。故障按全局次序注入，索引从这里往后数 */
    writeCount: number;
    get(key: string): string | null;
    set(key: string, value: string): void;
    remove(key: string): void;
}

export function makeFaultyBackend(seed: Record<string, string> = {}): FaultyBackend {
    const store = new Map<string, string>(Object.entries(seed));
    const faults = new Map<number, 'throw' | 'partial'>();
    const snapshots: Record<string, string>[] = [];
    let writes = 0;
    const backend: FaultyBackend = {
        store,
        faults,
        snapshots,
        writeCount: 0,
        get: (key) => (store.has(key) ? store.get(key)! : null),
        set: (key, value) => {
            writes++;
            backend.writeCount = writes;
            const fault = faults.get(writes);
            try {
                if (fault === 'throw') {
                    throw new Error('storage quota exceeded');
                }
                if (fault === 'partial') {
                    store.set(key, value.slice(0, Math.max(1, Math.floor(value.length / 2))));
                    throw new Error('interrupted mid write');
                }
                store.set(key, value);
            } finally {
                snapshots.push(Object.fromEntries(store));
            }
        },
        remove: (key) => {
            store.delete(key);
        },
    };
    return backend;
}
