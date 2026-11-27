import { beforeAll, describe, expect, it } from 'vitest';
import { classifyChangedFiles, HotUpdater, HotUpdateManifest } from '../assets/scripts/net/HotUpdater';

/**
 * 热更 CDN 端到端（0b-2）。走真实网络访问 8.145.55.171:8090 的 nginx CDN。
 * 默认跳过（CI 无网络/无服务器时不能挂）；跑法：
 *   CDN_E2E=1 npx vitest run tests/hotupdater-cdn.e2e.test.ts
 */
const CDN_URL = 'http://8.145.55.171:8090/hotupdate-manifest.json';
const RUN_E2E = !!process.env.CDN_E2E;

// Node 没有 localStorage / XMLHttpRequest，HotUpdater 用的是裸标识符——这里各垫一个内存版/fetch 版
const store = new Map<string, string>();
beforeAll(() => {
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
    };
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = class {
        status = 0;
        responseText = '';
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        ontimeout: (() => void) | null = null;
        timeout = 0;
        private method = 'GET';
        private url = '';
        open(m: string, u: string): void { this.method = m; this.url = u; }
        async send(): Promise<void> {
            try {
                const res = await fetch(this.url, { method: this.method, signal: AbortSignal.timeout(this.timeout || 8000) });
                this.status = res.status;
                this.responseText = await res.text();
                this.onload?.();
            } catch {
                this.onerror?.();
            }
        }
    };
});

describe('HotUpdater bundle 分类（R10：主包不可热更）', () => {
    it('业务 bundle 变化归类为可热更；主包/resources/internal 显式 blocked', () => {
        const result = classifyChangedFiles([
            'index.html',
            'src/chunks/bundle.js',
            'assets/main/index.js',
            'assets/internal/index.js',
            'assets/resources/index.js',
            'assets/ui/config.json',
            'assets/role/index.js',
            'assets/stage/import/xx.json',
        ]);
        expect(result.changedBundles).toEqual(['role', 'stage', 'ui']);
        expect(result.blockedFiles).toEqual([
            'assets/internal/index.js',
            'assets/main/index.js',
            'assets/resources/index.js',
            'index.html',
            'src/chunks/bundle.js',
        ]);
    });
});

describe.skipIf(!RUN_E2E)('HotUpdater × 真实 CDN 端到端', () => {
    it('远端清单可拉取且形状正确', async () => {
        const remote = await HotUpdater.fetchRemoteManifest(CDN_URL);
        expect(remote.version).toMatch(/^0\.\d+\.\d+$/);
        expect(Object.keys(remote.files).length).toBeGreaterThan(20);
        expect(remote.files['index.html']).toMatch(/^[0-9a-f]{32}$/);
    });

    it('首次（本地无清单）→ diff = 全量需要更新', async () => {
        const remote = await HotUpdater.fetchRemoteManifest(CDN_URL);
        const d = HotUpdater.diff(HotUpdater.getLocal(), remote);
        expect(d.needsUpdate).toBe(true);
        expect(d.changed.length).toBe(Object.keys(remote.files).length);
        expect(d.removed.length).toBe(0);
    });

    it('应用后 → 再 diff 无变化（幂等闭环）', async () => {
        const remote = await HotUpdater.fetchRemoteManifest(CDN_URL);
        HotUpdater.markApplied(remote);
        const d = HotUpdater.diff(HotUpdater.getLocal(), remote);
        expect(d.needsUpdate).toBe(false);
        expect(d.changed.length).toBe(0);
    });

    it('篡改本地一个 md5 → diff 精确指出该文件需要重下', async () => {
        const remote = await HotUpdater.fetchRemoteManifest(CDN_URL);
        const tampered: HotUpdateManifest = JSON.parse(JSON.stringify(remote));
        const victim = Object.keys(tampered.files)[0];
        tampered.files[victim] = '00000000000000000000000000000000';
        HotUpdater.saveLocal(tampered);
        const d = HotUpdater.diff(HotUpdater.getLocal(), remote);
        expect(d.needsUpdate).toBe(true);
        expect(d.changed).toEqual([victim]);
    });

    it('版本号变化但内容没变 → needsUpdate 仍为真（按版本闸门走）', async () => {
        const remote = await HotUpdater.fetchRemoteManifest(CDN_URL);
        const older: HotUpdateManifest = { ...remote, version: '0.14.9', files: { ...remote.files } };
        HotUpdater.saveLocal(older);
        const d = HotUpdater.diff(HotUpdater.getLocal(), remote);
        expect(d.needsUpdate).toBe(true);
        expect(d.changed.length).toBe(0);
        HotUpdater.markApplied(remote); // 还原
    });
});
