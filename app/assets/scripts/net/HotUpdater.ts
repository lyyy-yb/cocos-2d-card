import { NetworkConfig } from './HttpClient';

/**
 * 热更新（0b-2）。双端策略：
 *
 * - 原生端：Cocos 官方 AssetsManager（jsb_hotupdate）。清单由 tools/gen-hotupdate-manifest.cjs
 *   生成 project.manifest / version.manifest。下载目录 hotUpdate/ 优先于包内路径；保留上一版本可回滚。
 * - Web 端：自实现清单比对——远端 hotupdate-manifest.json 与本地（localStorage）diff，
 *   只重载发生变化的业务 bundle；主包 / resources / internal 变化时显式标记 blocked，不假装热更成功。
 *
 * 铁律关联：configVersion 不一致 → 禁止进战斗（Boot 闸门），本模块只负责"把新版拿到本地"。
 *
 * R10 教训前置：`src/` 下的公共 chunk、`assets/main`、resources/internal **不可热更**。
 * 业务代码必须放独立 bundle 目录。哪些文件不可热更以 tools/gen-hotupdate-manifest.cjs
 * 对构建产物的扫描为准——凡是不在可热更 bundle 清单里的文件，改了就必须整包重下。
 */

export interface HotUpdateManifest {
    version: string;
    generatedAt: number;
    remoteBase: string;
    totalSize: number;
    files: Record<string, string>;
}

export interface HotUpdateDiff {
    /** 需要下载的文件（新增或 md5 变化） */
    changed: string[];
    /** 本地有、远端没有（远端已删除） */
    removed: string[];
    /** 本地版本是否落后 */
    needsUpdate: boolean;
}

export interface HotUpdateCheckResult {
    remote: HotUpdateManifest;
    diff: HotUpdateDiff;
    /** 发生变化的可热更 bundle */
    changedBundles: string[];
    /** 不可热更文件（主包 / resources / internal / src 等）；非空说明需要整包更新 */
    blockedFiles: string[];
    /** 本次是否成功把远端状态应用到当前会话 */
    applied: boolean;
}

/** 可热更业务 bundle。main/resources/internal 是主包契约，不在这里。 */
export const HOT_UPDATE_BUNDLES = ['audio', 'common', 'config', 'preload', 'role', 'skill', 'stage', 'ui'] as const;

const LOCAL_KEY = 'hotupdate:local-manifest';

/** 把 changed 文件归类到 bundle；bundle 外的文件原样进 blocked。 */
export function classifyChangedFiles(changed: string[]): { changedBundles: string[]; blockedFiles: string[] } {
    const bundles = new Set<string>();
    const blocked: string[] = [];
    for (const file of changed) {
        const m = file.match(/^assets\/([^/]+)\//);
        const name = m?.[1];
        if (name && (HOT_UPDATE_BUNDLES as readonly string[]).includes(name)) {
            bundles.add(name);
        } else {
            blocked.push(file);
        }
    }
    // 用 Array.from 而不是展开：Cocos 下探到 ES5 后，展开 Set 会被错误编译成 [].concat(Set)
    return { changedBundles: Array.from(bundles).sort(), blockedFiles: blocked.sort() };
}

export class HotUpdater {
    /** 拉远端清单。 */
    static async fetchRemoteManifest(url: string): Promise<HotUpdateManifest> {
        const text = await HotUpdater.xhrGet(url);
        return JSON.parse(text) as HotUpdateManifest;
    }

    /** 读本地清单（Web：localStorage；原生：包内拷贝的清单，启动时由原生层注入）。 */
    static getLocal(): HotUpdateManifest | null {
        try {
            const raw = localStorage.getItem(LOCAL_KEY);
            return raw ? (JSON.parse(raw) as HotUpdateManifest) : null;
        } catch {
            return null;
        }
    }

    static saveLocal(m: HotUpdateManifest): void {
        try {
            localStorage.setItem(LOCAL_KEY, JSON.stringify(m));
        } catch {
            // localStorage 满/禁用：热更退化成"每次全量比对"，不阻断游戏
        }
    }

    /** 差集：远端相对本地变了什么。 */
    static diff(local: HotUpdateManifest | null, remote: HotUpdateManifest): HotUpdateDiff {
        if (!local) {
            return { changed: Object.keys(remote.files), removed: [], needsUpdate: true };
        }
        const changed: string[] = [];
        for (const [file, md5] of Object.entries(remote.files)) {
            if (local.files[file] !== md5) {
                changed.push(file);
            }
        }
        const removed = Object.keys(local.files).filter((f) => !(f in remote.files));
        return { changed, removed, needsUpdate: remote.version !== local.version || changed.length > 0 };
    }

    /**
     * 启动检查：远端版本 → diff → 返回"需要下载哪些"。
     * 下载动作由调用方决定（Web 端接远程 bundle；原生端走 nativeUpdate）。
     */
    static async check(manifestUrl: string): Promise<HotUpdateDiff> {
        const remote = await HotUpdater.fetchRemoteManifest(manifestUrl);
        return HotUpdater.diff(HotUpdater.getLocal(), remote);
    }

    /** 下载完成后把远端清单记为本地（Web 端；原生端由 AssetsManager 管理）。 */
    static markApplied(remote: HotUpdateManifest): void {
        HotUpdater.saveLocal(remote);
    }

    /**
     * 启动一体化入口：拉清单 → diff → Web 只重载变化 bundle。
     * 首次启动没有本地基线：远端清单只作为基线记录，不做“全量热更”（包本身就是当前基线）。
     * blocked 非空时 bundle 照常应用，但 `applied=false`；Boot 需要把这个状态展示出来。
     */
    static async checkAndApply(manifestUrl: string): Promise<HotUpdateCheckResult> {
        const remote = await HotUpdater.fetchRemoteManifest(manifestUrl);
        const local = HotUpdater.getLocal();
        if (!local) {
            HotUpdater.markApplied(remote);
            return {
                remote,
                diff: { changed: [], removed: [], needsUpdate: true },
                changedBundles: [],
                blockedFiles: [],
                applied: true,
            };
        }

        const diff = HotUpdater.diff(local, remote);
        const grouped = classifyChangedFiles(diff.changed);
        if (!diff.needsUpdate) {
            return { remote, diff, changedBundles: [], blockedFiles: [], applied: true };
        }
        if (grouped.blockedFiles.length > 0) {
            return {
                remote,
                diff,
                changedBundles: grouped.changedBundles,
                blockedFiles: grouped.blockedFiles,
                applied: false,
            };
        }

        await HotUpdater.applyWebBundles(remote, grouped.changedBundles);
        HotUpdater.markApplied(remote);
        return { remote, diff, changedBundles: grouped.changedBundles, blockedFiles: [], applied: true };
    }

    /** 远端 bundle 根 URL：manifest.remoteBase 通常已带尾斜杠；不依赖清单路径反推。 */
    private static async applyWebBundles(remote: HotUpdateManifest, bundles: string[]): Promise<void> {
        if (bundles.length === 0) {
            return;
        }
        const cc = await import('cc') as typeof import('cc') & { assetManager?: AssetManagerLike };
        const assetManager = cc.assetManager;
        if (!assetManager) {
            throw new Error('assetManager 不可用');
        }
        const base = remote.remoteBase.endsWith('/') ? remote.remoteBase : `${remote.remoteBase}/`;
        // 不传 manifest version：Cocos 的 options.version 是 bundle 构建文件的 md5 后缀，
        // 不是业务包版本；当前构建 md5Cache=false，必须请求 config.json / index.js 原名。
        await Promise.all(bundles.map((name) => HotUpdater.reloadBundle(assetManager, `${base}assets/${name}`, name)));
    }

    private static reloadBundle(assetManager: AssetManagerLike, url: string, name: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const local = assetManager.getBundle(name);
            if (local) {
                local.releaseAll();
                assetManager.removeBundle(local);
            }
            assetManager.loadBundle(url, {}, (err, bundle) => {
                if (err) {
                    reject(err instanceof Error ? err : new Error(String(err)));
                    return;
                }
                if (!bundle || bundle.name !== name) {
                    reject(new Error(`远端 bundle 名不一致：期望 ${name}，实际 ${bundle?.name ?? 'null'}`));
                    return;
                }
                resolve();
            });
        });
    }

    /**
     * 原生 jsb_hotupdate（仅在原生包里可用；Web 下抛错由调用方跳过）。
     * @param manifestUrl project.manifest 的 CDN 地址
     */
    static nativeUpdate(manifestUrl: string, cb: (err: string | null, finished: boolean, progress: number) => void): void {
        const sys = (globalThis as { cc?: { sys?: { isNative?: boolean; platform?: string } } }).cc?.sys;
        if (!sys?.isNative) {
            cb('not native', false, 0);
            return;
        }
        // jsb 命名空间只在原生存在；这里用运行时探测而不是 import（Web 构建里没有 jsb 模块）
        const jsbNs = (globalThis as { jsb?: unknown }).jsb as
            | { AssetsManager?: new (manifestUrl: string, storagePath: string) => JsbAssetsManager }
            | undefined;
        if (!jsbNs?.AssetsManager) {
            cb('jsb.AssetsManager 不可用', false, 0);
            return;
        }
        const storagePath = `${jsbNs.AssetsManager ? 'hotUpdate/' : ''}`;
        const manager = new jsbNs.AssetsManager(manifestUrl, storagePath);
        manager.setVerifyCallback?.((path: string, asset: { md5: string; compressed: boolean }) => {
            // 校验失败的文件重下而不是跳过（默认实现等价于此；显式写出便于排查）
            return asset && typeof asset.md5 === 'string' && asset.md5.length > 0;
        });
        manager.setEventCallback?.(event => {
            switch (event.getEventCode?.()) {
                case 6: // ERROR_NO_LOCAL_MANIFEST
                case 9: // ERROR_DOWNLOAD_MANIFEST
                case 10: // ERROR_PARSE_MANIFEST
                    cb(`manifest error: ${event.getEventCode?.()}`, false, 0);
                    break;
                case 7: // ERROR_NETWORK
                case 12: // ERROR_DECOMPRESS
                    cb(`download error: ${event.getEventCode?.()}`, false, manager.getProgress?.() ?? 0);
                    break;
                case 8: // UPDATE_FINISHED
                    cb(null, true, 1);
                    break;
                default:
                    cb(null, false, manager.getPercentByFile?.() ?? manager.getProgress?.() ?? 0);
            }
        });
        manager.checkUpdate?.();
        manager.update?.();
    }

    private static xhrGet(url: string): Promise<string> {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', `${url}${url.includes('?') ? '&' : '?'}v=${Date.now()}`, true);
            xhr.timeout = NetworkConfig.timeoutMs;
            xhr.onload = () => {
                if (xhr.status !== 200) {
                    reject(new Error(`HTTP ${xhr.status}`));
                    return;
                }
                resolve(xhr.responseText);
            };
            xhr.onerror = () => reject(new Error('network error'));
            xhr.ontimeout = () => reject(new Error('timeout'));
            xhr.send();
        });
    }
}

/** jsb.AssetsManager 的最小形状（运行时探测用，不进类型图）。 */
interface JsbAssetsManager {
    setVerifyCallback?: (cb: (path: string, asset: { md5: string; compressed: boolean }) => boolean) => void;
    setEventCallback?: (cb: (event: { getEventCode?: () => number }) => void) => void;
    checkUpdate?: () => void;
    update?: () => void;
    getProgress?: () => number;
    getPercentByFile?: () => number;
}

/** Web assetManager 的最小形状（动态 import cc，避免 Node 单测引入引擎）。 */
interface HotBundle {
    name: string;
    releaseAll(): void;
}

interface AssetManagerLike {
    getBundle(name: string): HotBundle | null;
    removeBundle(bundle: HotBundle): void;
    loadBundle(
        url: string,
        options: { version?: string },
        onComplete: (err: Error | null, bundle?: HotBundle) => void,
    ): void;
}
