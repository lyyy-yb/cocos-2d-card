/**
 * P0-3 断网与错版处理 · 统一检查的离线模拟。
 *
 * 为什么在临时样本里做：正式构建产物是提审基线，缺图/哈希错/错版混用
 * 只能改副本；公网校验只读，测试不依赖外网也不碰正式产物。
 * Q5（2026-12-16 复核）：错版与回退样本改为合成双版本小样本（与真实拆包产物同构、
 * 版本号按「清单哈希前 16 位」口径自算），不再依赖本机已有的新旧构建目录——
 * 全新环境也能跑通；真实两版资源的发布/回滚演练仍由 check:remote 在出包时做。
 */
import { createHash } from 'node:crypto';
import {
    copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync,
    readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const images = require('../tools/verify-remote-images.cjs') as {
    verifyRemoteImages: (o?: Record<string, unknown>) => Promise<{ version: string; count: number }>;
    verifyPayloadDir: (buildDir: string, version: string) => { version: string; count: number };
    listPayloadVersions: (buildDir: string) => string[];
};
const portraits = require('../tools/verify-remote-portraits.cjs') as {
    verifyRemotePortraits: (o?: Record<string, unknown>) => Promise<{ version: string; count: number }>;
};

const APP = resolve(__dirname, '..');
const tmpDirs: string[] = [];
const quiet = () => {};

function sha(data: Buffer) {
    return createHash('sha256').update(data).digest('hex');
}

/**
 * 合成一份与真实拆包产物同构的最小完整包 + 派生包 + 载荷（Q5）。
 * version = sha256(SHA256SUMS) 前 16 位，与 verifyPayloadDir 的版本口径一致；
 * 派生包 game.js 按 pack-remote-images 的注入方式生成，保证启动脚本一致性检查可过。
 */
function makeImagesFixture(keys: string[]): { root: string; version: string } {
    const root = mkdtempSync(join(tmpdir(), 'sgcity-p03-'));
    tmpDirs.push(root);
    const files = new Map(keys.map((key, i) => [key, Buffer.from('image-bytes-' + i + ':' + key)]));
    const manifest = [...files.entries()].map(([key, bytes]) => `${sha(bytes)}  ${key}`).join('\n');
    // 版本号按「SHA256SUMS 文件内容（含结尾换行）的哈希前 16 位」自算，与 verifyPayloadDir 同口径。
    const manifestFile = manifest + '\n';
    const version = sha(Buffer.from(manifestFile)).slice(0, 16);
    const payloadDir = join(root, 'sgcity', version);
    for (const [key, bytes] of files) {
        const target = join(root, 'wechatgame', key);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, bytes);
        const local = join(payloadDir, key);
        mkdirSync(dirname(local), { recursive: true });
        writeFileSync(local, bytes);
    }
    writeFileSync(join(payloadDir, 'SHA256SUMS'), manifestFile);
    const sourceGame = "require('./engine-adapter');\nconsole.log('fixture');\n";
    mkdirSync(join(root, 'wechatgame'), { recursive: true });
    writeFileSync(join(root, 'wechatgame', 'game.js'), sourceGame);
    const { installImages } = require('../tools/pack-remote-images.cjs') as { installImages: (...a: unknown[]) => unknown };
    const derivedGame = sourceGame.replace("require('./engine-adapter');", () =>
        "require('./engine-adapter');" +
        '\n        /* sgcity remote images */ (' + installImages.toString() + ")(cc, 'https://yebinceshi.top/sgcity/" + version + "/');");
    mkdirSync(join(root, 'wechatgame-remote'), { recursive: true });
    writeFileSync(join(root, 'wechatgame-remote', 'game.js'), derivedGame);
    return { root, version };
}

/** 在样本里另加一个自洽的旧版本载荷目录（只写 sgcity/<v>/，不动完整包），返回旧版本号。 */
function addOldPayloadVersion(root: string, keys: string[]): string {
    const files = new Map(keys.map((key, i) => [key, Buffer.from('old-image-bytes-' + i + ':' + key)]));
    const manifest = [...files.entries()].map(([key, bytes]) => `${sha(bytes)}  ${key}`).join('\n');
    const manifestFile = manifest + '\n';
    const version = sha(Buffer.from(manifestFile)).slice(0, 16);
    const payloadDir = join(root, 'sgcity', version);
    for (const [key, bytes] of files) {
        const local = join(payloadDir, key);
        mkdirSync(dirname(local), { recursive: true });
        writeFileSync(local, bytes);
    }
    writeFileSync(join(payloadDir, 'SHA256SUMS'), manifestFile);
    return version;
}

afterAll(() => {
    for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
});

function offlineImageFetcher(root: string, version: string) {
    const prefix = '/sgcity/' + version + '/';
    return async (url: string) => {
        const at = url.indexOf(prefix);
        const key = at < 0 ? '' : url.slice(at + prefix.length);
        const file = join(root, 'sgcity', version, key);
        if (!key || key.includes('..') || !existsSync(file)) {
            return { status: 404, contentType: '', bytes: Buffer.alloc(0) };
        }
        const bytes = readFileSync(file);
        return { status: 200, contentType: /\.jpe?g$/i.test(key) ? 'image/jpeg' : 'image/png', bytes };
    };
}

async function failureOf(promise: Promise<unknown>) {
    try {
        await promise;
        return '';
    } catch (err) {
        return String((err as Error)?.message || err);
    }
}

describe('P0-3 · 远程构建统一检查', () => {
    it('命令串起包体、发布扫描、两份图片校验与版本记录', () => {
        const pkg = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8'));
        expect(pkg.scripts['check:remote']).toContain('check-remote.cjs');
        const src = readFileSync(join(APP, 'tools', 'check-remote.cjs'), 'utf8');
        for (const token of [
            'check-sgcity-size.cjs', 'check-sgcity-release.cjs',
            'verifyRemoteImages({', 'verifyRemotePortraits({', 'verifyPayloadDir(',
        ]) {
            expect(src, token).toContain(token);
        }
    });
});

describe('P0-3 · 分包图三种错版模拟（合成双版本样本）', () => {
    const KEYS = [
        'subpackages/config/native/cfg/a.png',
        'subpackages/config/native/cfg/b.png',
        'subpackages/ui/native/ui/c.png',
    ];
    const OLD_KEYS = [KEYS[0], KEYS[1], 'subpackages/config/native/cfg/d.png'];

    it('缺图：远程载荷少一张，检查失败并指出具体文件', async () => {
        const { root, version } = makeImagesFixture(KEYS);
        const key = KEYS[1];
        rmSync(join(root, 'sgcity', version, key));
        const msg = await failureOf(images.verifyRemoteImages({
            buildDir: root,
            fetcher: offlineImageFetcher(root, version),
            checkPayloads: false,
            checkCurrentPayload: false,
            logger: quiet,
        }));
        expect(msg).toContain('缺图');
        expect(msg, '报错必须带具体文件').toContain(key);
    });

    it('单图哈希错误：篡改一张图，检查失败并指出具体文件', async () => {
        const { root, version } = makeImagesFixture(KEYS);
        const key = KEYS[2];
        writeFileSync(join(root, 'sgcity', version, key), Buffer.from('tampered-image'));
        const msg = await failureOf(images.verifyRemoteImages({
            buildDir: root,
            fetcher: offlineImageFetcher(root, version),
            checkPayloads: false,
            checkCurrentPayload: false,
            logger: quiet,
        }));
        expect(msg).toContain('哈希不一致');
        expect(msg, '报错必须带具体文件').toContain(key);
    });

    it('旧派生包与新完整包混用：检查失败并指出具体文件', async () => {
        const { root, version } = makeImagesFixture(KEYS);
        const oldVersion = addOldPayloadVersion(root, OLD_KEYS);
        const game = join(root, 'wechatgame-remote', 'game.js');
        writeFileSync(game, readFileSync(game, 'utf8').replace(version, oldVersion));
        const msg = await failureOf(images.verifyRemoteImages({
            buildDir: root,
            fetcher: offlineImageFetcher(root, oldVersion),
            logger: quiet,
        }));
        expect(msg).toMatch(/分包图片已变化|派生包缺文件/);
        expect(msg, '报错必须带具体文件').toMatch(/subpackages\//);
    });

    it('旧包回退：旧资源目录保留且切回旧版后校验通过', async () => {
        const { root, version } = makeImagesFixture(KEYS);
        const oldVersion = addOldPayloadVersion(root, OLD_KEYS);
        const versions = images.listPayloadVersions(root);
        expect(versions).toContain(version);
        expect(versions, '旧资源目录必须保留，否则无法回退').toContain(oldVersion);
        for (const v of versions) {
            expect(() => images.verifyPayloadDir(root, v)).not.toThrow();
        }

        // 用旧载荷重建旧完整包的图片，派生包改回旧版本，模拟一次真实回退。
        const source = join(root, 'wechatgame');
        const oldPayload = join(root, 'sgcity', oldVersion);
        const oldSet = new Set(OLD_KEYS);
        for (const file of readdirSync(source, { recursive: true, withFileTypes: true })) {
            if (!file.isFile()) continue;
            const abs = join((file as unknown as { parentPath: string }).parentPath, file.name);
            const key = abs.slice(source.length + 1).split('\\').join('/');
            if (/^subpackages\/.*\.(png|jpe?g|webp)$/i.test(key) && !oldSet.has(key)) rmSync(abs);
        }
        for (const key of OLD_KEYS) {
            const target = join(source, key);
            mkdirSync(dirname(target), { recursive: true });
            copyFileSync(join(oldPayload, key), target);
        }
        const game = join(root, 'wechatgame-remote', 'game.js');
        writeFileSync(game, readFileSync(game, 'utf8').replace(version, oldVersion));

        const result = await images.verifyRemoteImages({
            buildDir: root,
            fetcher: offlineImageFetcher(root, oldVersion),
            logger: quiet,
        });
        expect(result.version).toBe(oldVersion);
        expect(result.count).toBe(OLD_KEYS.length);
    });
});

describe('P0-3 · 高清立绘两份校验的失败定位', () => {
    function makePortraitFixture() {
        const dir = mkdtempSync(join(tmpdir(), 'sgcity-p03-hd-'));
        tmpDirs.push(dir);
        const payload = join(dir, 'sgcity-hd', '0123456789abcdef');
        const file = join(payload, 'role', 'H003', 'detail.jpg');
        mkdirSync(dirname(file), { recursive: true });
        const bytes = Buffer.from('fake-jpeg-bytes');
        writeFileSync(file, bytes);
        const manifestPath = join(dir, 'remote-portraits.json');
        writeFileSync(manifestPath, JSON.stringify({
            version: '0123456789abcdef',
            base: 'https://yebinceshi.top/sgcity/',
            entries: { H003: { path: 'role/H003/detail.jpg', sha256: sha(bytes), bytes: bytes.length } },
        }));
        const fetcher = async (url: string) => {
            const prefix = '/sgcity/0123456789abcdef/';
            const at = url.indexOf(prefix);
            const key = at < 0 ? '' : url.slice(at + prefix.length);
            const local = join(payload, key);
            if (!key || !existsSync(local)) return { status: 404, bytes: Buffer.alloc(0) };
            return { status: 200, bytes: readFileSync(local) };
        };
        return { file, manifestPath, fetcher };
    }

    it('高清图缺图：失败信息带到最终异常并指出武将与路径', async () => {
        const f = makePortraitFixture();
        rmSync(f.file);
        const msg = await failureOf(portraits.verifyRemotePortraits({
            manifestPath: f.manifestPath, fetcher: f.fetcher, logger: quiet, errorLogger: quiet,
        }));
        expect(msg).toContain('H003');
        expect(msg).toContain('role/H003/detail.jpg');
    });

    it('高清图哈希错误：失败信息带到最终异常并指出武将与路径', async () => {
        const f = makePortraitFixture();
        writeFileSync(f.file, Buffer.from('tampered-jpeg'));
        const msg = await failureOf(portraits.verifyRemotePortraits({
            manifestPath: f.manifestPath, fetcher: f.fetcher, logger: quiet, errorLogger: quiet,
        }));
        expect(msg).toContain('哈希不一致');
        expect(msg).toContain('H003');
    });
});
