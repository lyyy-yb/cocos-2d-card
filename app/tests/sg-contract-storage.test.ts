import { describe, expect, it } from 'vitest';
import { createMemoryStorage, fromWebStorage, StorageBackend } from '../assets/scripts/standalone/contract/storage';

/** 平台 localStorage 的最小假实现：行为与真 window.localStorage 一致。 */
function fakeWebStorage(): { s: Map<string, string>; like: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } } {
    const s = new Map<string, string>();
    return {
        s,
        like: {
            getItem: (k) => (s.has(k) ? s.get(k)! : null),
            setItem: (k, v) => { s.set(k, v); },
            removeItem: (k) => { s.delete(k); },
        },
    };
}

/** 对任意后端都成立的性质：写的读得回来，删的读不回，读不到给 null 而不是 undefined。 */
function behavesLikeStorage(b: StorageBackend, key: string): void {
    expect(b.get(key)).toBeNull();
    b.set(key, 'v1');
    expect(b.get(key)).toBe('v1');
    b.set(key, 'v2');
    expect(b.get(key)).toBe('v2');
    b.remove(key);
    expect(b.get(key)).toBeNull();
    b.remove(key);
    expect(b.get(key)).toBeNull();
}

describe('sgcity 存储后端接缝', () => {
    it('内存后端满足存储性质，键之间互不干扰', () => {
        const m = createMemoryStorage();
        behavesLikeStorage(m, 'k1');
        m.set('k2', 'x');
        expect(m.get('k1')).toBeNull();
        expect(m.dump()).toEqual({ k2: 'x' });
    });

    it('内存后端的种子数据是拷贝，外部改原对象不影响后端', () => {
        const seed: Record<string, string> = { a: '1' };
        const m = createMemoryStorage(seed);
        seed.a = 'changed';
        expect(m.get('a')).toBe('1');
        const d = m.dump();
        d.a = 'mutated';
        expect(m.get('a')).toBe('1');
    });

    it('Web Storage 适配：读写删都落到底层存储', () => {
        const f = fakeWebStorage();
        const b = fromWebStorage(f.like);
        behavesLikeStorage(b, 'k');
        b.set('k', 'v');
        expect(f.s.get('k')).toBe('v');
    });

    it('Web Storage 适配不吞异常：底层写失败必须向上抛（存档引擎据此降级）', () => {
        const like = {
            getItem: () => null,
            setItem: () => { throw new Error('exceed storage quota'); },
            removeItem: () => undefined,
        };
        const b = fromWebStorage(like);
        expect(() => b.set('k', 'v')).toThrow('exceed storage quota');
    });
});
