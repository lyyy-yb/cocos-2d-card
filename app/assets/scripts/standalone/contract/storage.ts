/**
 * 本地存储后端接口（存档引擎 ⇄ 平台适配层的接缝，集成方维护）。
 *
 * 存档引擎（standalone/save）只依赖本文件；平台适配层（standalone/platform）负责提供实现。
 * 语义与 Web Storage 一致：同步读写、字符串值、读不到返回 null。
 * 写失败（例如微信存储超限）必须抛异常，由存档引擎决定降级——适配层不要吞掉。
 */
export interface StorageBackend {
    get(key: string): string | null;
    set(key: string, value: string): void;
    remove(key: string): void;
}

/** 平台 localStorage 的最小形状（Cocos 的 sys.localStorage 只保证这三个方法）。 */
export interface WebStorageLike {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
}

/** 把 Web Storage 形状的存储包成 {@link StorageBackend}。 */
export function fromWebStorage(s: WebStorageLike): StorageBackend {
    return {
        get: (key) => s.getItem(key),
        set: (key, value) => s.setItem(key, value),
        remove: (key) => s.removeItem(key),
    };
}

/** 内存后端：平台存储不可用时的兜底，以及单测用。进程退出即丢失。 */
export interface MemoryStorage extends StorageBackend {
    /** 当前全部键值（调试与断言用）。 */
    dump(): Record<string, string>;
}

export function createMemoryStorage(seed?: Readonly<Record<string, string>>): MemoryStorage {
    const map = new Map<string, string>(Object.entries(seed ?? {}));
    return {
        get: (key) => (map.has(key) ? map.get(key)! : null),
        set: (key, value) => { map.set(key, value); },
        remove: (key) => { map.delete(key); },
        dump: () => Object.fromEntries(map),
    };
}
