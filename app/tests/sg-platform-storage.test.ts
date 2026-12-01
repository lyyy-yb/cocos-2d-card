/**
 * 平台存储适配层的微信环境行为。模拟器实测：微信的存储读不到键返回空字符串而不是 null，
 * 适配层不做归一的话，存档引擎会把新装设备误判成“两槽全坏”。
 * createPlatformStorage 内部 import 了 cc，所以这里 mock 'cc' 的 sys。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const backing = new Map<string, string>();
vi.mock('cc', () => ({
    sys: {
        localStorage: {
            getItem: (k: string) => (backing.has(k) ? backing.get(k)! : ''),
            setItem: (k: string, v: string) => { backing.set(k, v); },
            removeItem: (k: string) => { backing.delete(k); },
        },
    },
}));

describe('sgcity 平台存储（微信语义：读不到返回空串）', () => {
    beforeEach(() => { backing.clear(); });

    it('新装设备：两个槽都读不到，get 返回 null 而不是空串', async () => {
        const { createPlatformStorage } = await import('../assets/scripts/standalone/platform/storage');
        const b = createPlatformStorage();
        expect(b.kind).toBe('local');
        expect(b.storage.get('sgcity.save.main')).toBeNull();
        expect(b.storage.get('sgcity.save.backup')).toBeNull();
    });

    it('写读删走通，删后读回 null', async () => {
        const { createPlatformStorage } = await import('../assets/scripts/standalone/platform/storage');
        const b = createPlatformStorage();
        b.storage.set('k', 'v');
        expect(b.storage.get('k')).toBe('v');
        b.storage.remove('k');
        expect(b.storage.get('k')).toBeNull();
    });
});
