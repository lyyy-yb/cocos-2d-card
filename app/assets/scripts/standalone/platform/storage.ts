import { sys } from 'cc';
import { createMemoryStorage, fromWebStorage, StorageBackend } from '../contract/storage';

export type StorageKind = 'local' | 'memory';

export interface PlatformStorage {
    storage: StorageBackend;
    /** local = 平台本地存储（微信下为 wx 本地缓存，清缓存会丢）；memory = 兜底内存，退出即丢。 */
    kind: StorageKind;
}

/**
 * 平台存储：Cocos 的 sys.localStorage 在微信小游戏下映射到 wx 本地缓存（同步），
 * 浏览器下是 window.localStorage。拿不到或形状不对时退到内存，不让启动失败。
 *
 * 注意：微信本地缓存总量约 10MB、单键约 1MB；清微信缓存会清掉存档——设置页必须提示。
 */
export function createPlatformStorage(): PlatformStorage {
    try {
        const ls = sys.localStorage;
        if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function'
            && typeof ls.removeItem === 'function') {
            return { storage: fromWebStorage(ls), kind: 'local' };
        }
    } catch (e) {
        console.warn('[storage] 平台本地存储不可用，退到内存', e);
    }
    return { storage: createMemoryStorage(), kind: 'memory' };
}
