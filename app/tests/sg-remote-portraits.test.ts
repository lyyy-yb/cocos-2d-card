/**
 * 远程高清立绘清单：解析与取址口径。
 *
 * <p>为什么单独测：清单错了不会报错，只会「图取不到」或者「拿错图当高清」，
 * 这种错必须在上线前用纯逻辑用例卡死。
 */
import { existsSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import {
    parseRemotePortraits,
    presentPortrait,
    remoteFrameRequest,
    remoteFrameWithFallback,
    remotePortraitIds,
    remotePortraitUrl,
} from '../assets/scripts/core/RemotePortraits';

const APP = resolve(__dirname, '..');
const MANIFEST_PATH = join(APP, 'assets', 'bundles', 'config', 'remote-portraits.json');

const VALID = {
    version: '0123456789abcdef',
    base: 'https://yebinceshi.top/sgcity/',
    entries: {
        H003: { path: 'role/H003/detail.jpg', sha256: 'a'.repeat(64), bytes: 53251 },
    },
};

describe('远程高清立绘清单 · 解析', () => {
    it('合规清单原样通过', () => {
        const m = parseRemotePortraits(VALID);
        expect(m).not.toBeNull();
        expect(m?.version).toBe('0123456789abcdef');
        expect(m?.entries.H003.bytes).toBe(53251);
    });

    it('不是 https、版本号不合规、路径越界、哈希不对，一律整份作废', () => {
        expect(parseRemotePortraits({ ...VALID, base: 'http://yebinceshi.top/sgcity/' })).toBeNull();
        expect(parseRemotePortraits({ ...VALID, base: 'https://yebinceshi.top/sgcity' })).toBeNull();
        expect(parseRemotePortraits({ ...VALID, version: 'XYZ' })).toBeNull();
        expect(parseRemotePortraits({ ...VALID, entries: { H003: { ...VALID.entries.H003, path: '../secret.jpg' } } })).toBeNull();
        expect(parseRemotePortraits({ ...VALID, entries: { H003: { ...VALID.entries.H003, path: 'role/../../x.jpg' } } })).toBeNull();
        expect(parseRemotePortraits({ ...VALID, entries: { H003: { ...VALID.entries.H003, path: 'config/secret.json' } } })).toBeNull();
        expect(parseRemotePortraits({ ...VALID, entries: { H003: { ...VALID.entries.H003, sha256: 'short' } } })).toBeNull();
        expect(parseRemotePortraits({ ...VALID, entries: { H003: { ...VALID.entries.H003, bytes: 0 } } })).toBeNull();
        expect(parseRemotePortraits({ ...VALID, entries: { H003: { ...VALID.entries.H003, bytes: 1.5 } } })).toBeNull();
        expect(parseRemotePortraits(null)).toBeNull();
        expect(parseRemotePortraits([])).toBeNull();
    });
});

describe('远程高清立绘清单 · 取址', () => {
    it('地址按 base + 版本 + 路径拼出', () => {
        const m = parseRemotePortraits(VALID);
        expect(remotePortraitUrl(m, 'H003')).toBe(
            'https://yebinceshi.top/sgcity/0123456789abcdef/role/H003/detail.jpg',
        );
    });

    it('分包原生图片布局（subpackages/role/…）也认，其余目录不认', () => {
        const m = parseRemotePortraits({
            ...VALID,
            entries: { H003: { path: 'subpackages/role/native/01/01e83f3c.png', sha256: 'a'.repeat(64), bytes: 25844 } },
        });
        expect(remotePortraitUrl(m, 'H003')).toBe(
            'https://yebinceshi.top/sgcity/0123456789abcdef/subpackages/role/native/01/01e83f3c.png',
        );
    });

    it('清单里没有的人不给地址（落回包内基础画像）', () => {
        const m = parseRemotePortraits(VALID);
        expect(remotePortraitUrl(m, 'H999')).toBeNull();
        expect(remotePortraitUrl(null, 'H003')).toBeNull();
        expect(remotePortraitIds(m)).toEqual(['H003']);
        expect(remotePortraitIds(null)).toEqual([]);
    });
});

describe('远程高清立绘清单 · 包内那份', () => {
    it('包内清单能解析，且每条登记项都指向 role/ 下的 detail', () => {
        if (!existsSync(MANIFEST_PATH)) {
            console.log('[远程高清] 包内还没有清单，跳过');
            return;
        }
        const raw = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
        const m = parseRemotePortraits(raw);
        expect(m, '包内清单不合规').not.toBeNull();
        for (const id of remotePortraitIds(m)) {
            expect(m?.entries[id].path, id + ' 路径不合规').toMatch(/^role\/[\w-]+\/detail\.jpg$/);
        }
    });
});

describe('远程高清立绘 · 取图缓存口径', () => {
    it('同一地址共用一次请求，失败后清缓存能重试', async () => {
        const cache = new Map<string, Promise<string | null>>();
        let calls = 0;
        let fail = true;
        const fetchFrame = () => { calls += 1; return Promise.resolve(fail ? null : 'frame'); };
        expect(await remoteFrameRequest(cache, 'u1', fetchFrame)).toBeNull();
        expect(calls).toBe(1);
        // 失败已清掉缓存：再取一次会重新发起
        fail = false;
        expect(await remoteFrameRequest(cache, 'u1', fetchFrame)).toBe('frame');
        expect(calls).toBe(2);
        // 成功的结果留在缓存里，不再发请求
        expect(await remoteFrameRequest(cache, 'u1', fetchFrame)).toBe('frame');
        expect(calls).toBe(2);
    });

    it('超时只让本次调用落回包内，取图回来后缓存里就是可用的帧', async () => {
        const cache = new Map<string, Promise<string | null>>();
        let fire: (() => void) | null = null;
        let resolveFetch: ((v: string | null) => void) | null = null;
        const fetchFrame = () => new Promise<string | null>((res) => { resolveFetch = res; });
        const setTimer = (fn: () => void) => { fire = fn; return 1; };
        const clearTimer = () => { fire = null; };
        const first = remoteFrameWithFallback(cache, 'u1', fetchFrame, 100, setTimer, clearTimer);
        expect(fire, '定时器没有挂上').toBeTruthy();
        fire!();                       // 超时
        expect(await first).toBeNull();
        const pending = cache.get('u1');
        expect(pending, '超时的结果不该被写进长期缓存').toBeTruthy();
        resolveFetch!('frame');        // 取图后来到
        expect(await pending).toBe('frame');
        const again = remoteFrameWithFallback(cache, 'u1', fetchFrame, 100, setTimer, clearTimer);
        expect(await again, '取图回来后应直接命中缓存').toBe('frame');
    });

    it('取图失败会清掉缓存，下次调用重新发起', async () => {
        const cache = new Map<string, Promise<string | null>>();
        let calls = 0;
        const fetchFrame = async () => { calls += 1; return null; };
        const setTimer = () => 1;
        const clearTimer = () => { /* 不需要真的计时 */ };
        expect(await remoteFrameWithFallback(cache, 'u1', fetchFrame, 100, setTimer, clearTimer)).toBeNull();
        expect(await remoteFrameWithFallback(cache, 'u1', fetchFrame, 100, setTimer, clearTimer)).toBeNull();
        expect(calls, '失败后应该重新发起取图').toBe(2);
    });

    it('同一地址并发只发一次请求', async () => {
        const cache = new Map<string, Promise<string | null>>();
        let calls = 0;
        const fetchFrame = () => { calls += 1; return Promise.resolve('frame'); };
        const setTimer = () => 1;
        const clearTimer = () => { /* 不需要真的计时 */ };
        const [a, b] = await Promise.all([
            remoteFrameWithFallback(cache, 'u1', fetchFrame, 100, setTimer, clearTimer),
            remoteFrameWithFallback(cache, 'u1', fetchFrame, 100, setTimer, clearTimer),
        ]);
        expect([a, b]).toEqual(['frame', 'frame']);
        expect(calls, '并发请求应共用一次取图').toBe(1);
    });
});

describe(`远程高清立绘 · 运行时建帧`, () => {
    it(`loadRemote 回调给的是 ImageAsset，不能当 Texture2D 塞进 SpriteFrame`, () => {
        // 为什么用源码断言兜住：这条链路要 import `cc`，纯 TS 单测碰不到，
        // 而写错的后果不是「图取不到」而是渲染循环每帧抛错、整个游戏冻住。
        const src = readFileSync(join(APP, `assets`, `scripts`, `core`, `AssetRepo.ts`), `utf8`);
        expect(src, 'loadRemote 回调是 ImageAsset，标成 Texture2D 会让 _texture.getHash 缺失、渲染循环断链').not.toMatch(/loadRemote<Texture2D>/);
        expect(src, '远程立绘必须用引擎的 createWithImage 转成合规 SpriteFrame').toMatch(/SpriteFrame\.createWithImage\(/);
    });
});

it('弱网先画基础图，高清返回后升级；高清先到时不会倒退', async () => {
    const frames: (string | null)[] = [];
    let finish!: (v: string) => void;
    const delayed = new Promise<string>(resolve => { finish = resolve; });
    presentPortrait(Promise.resolve('基础'), delayed, f => frames.push(f));
    await Promise.resolve();
    expect(frames).toEqual(['基础']);
    finish('高清');
    await delayed;
    expect(frames).toEqual(['基础', '高清']);
    frames.length = 0;
    presentPortrait(Promise.resolve('基础'), Promise.resolve('高清'), f => frames.push(f));
    await Promise.resolve();
    expect(frames).toEqual(['高清']);
});

it('请求抛错后清除缓存并允许重试', async () => {
    const cache = new Map<string, Promise<string | null>>();
    expect(await remoteFrameRequest(cache, 'url', async () => { throw Error('断网'); })).toBeNull();
    expect(await remoteFrameRequest(cache, 'url', async () => '恢复')).toBe('恢复');
});
