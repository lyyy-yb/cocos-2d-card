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
 *
 * 2026-12-01 微信开发者工具实测：读不到的键返回的是空字符串而不是 null，
 * 存档引擎因此把“从未存过”误判成“两槽都损坏”，新装设备直接进恢复引导。
 * 契约约定“读不到返回 null”，归一动作放在适配层。
 */
export function createPlatformStorage(): PlatformStorage {
    try {
        const ls = sys.localStorage;
        if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function'
            && typeof ls.removeItem === 'function') {
            const normalized = {
                getItem(key: string): string | null {
                    const value = ls.getItem(key);
                    // 空字符串按“没有”处理：我们存进去的值永远是 JSON 文本，不会是空串
                    return value === '' || value === undefined ? null : value;
                },
                setItem(key: string, value: string): void {
                    ls.setItem(key, value);
                },
                removeItem(key: string): void {
                    ls.removeItem(key);
                },
            };
            return { storage: fromWebStorage(normalized), kind: 'local' };
        }
    } catch (e) {
        console.warn('[storage] 平台本地存储不可用，退到内存', e);
    }
    return { storage: createMemoryStorage(), kind: 'memory' };
}
