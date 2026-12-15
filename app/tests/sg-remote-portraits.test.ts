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

describe(`远程高清立绘 · 运行时建帧`, () => {
    it(`loadRemote 回调给的是 ImageAsset，不能当 Texture2D 塞进 SpriteFrame`, () => {
        // 为什么用源码断言兜住：这条链路要 import `cc`，纯 TS 单测碰不到，
        // 而写错的后果不是「图取不到」而是渲染循环每帧抛错、整个游戏冻住。
        const src = readFileSync(join(APP, `assets`, `scripts`, `core`, `AssetRepo.ts`), `utf8`);
        expect(src, 'loadRemote 回调是 ImageAsset，标成 Texture2D 会让 _texture.getHash 缺失、渲染循环断链').not.toMatch(/loadRemote<Texture2D>/);
        expect(src, '远程立绘必须用引擎的 createWithImage 转成合规 SpriteFrame').toMatch(/SpriteFrame\.createWithImage\(/);
    });
});
