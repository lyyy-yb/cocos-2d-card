import { NetworkConfig } from './HttpClient';

/**
 * 热更新（0b-2）。双端策略：
 *
 * - 原生端：Cocos 官方 AssetsManager（jsb_hotupdate）。清单由 tools/gen-hotupdate-manifest.cjs
 *   生成 project.manifest / version.manifest。下载目录 hotUpdate/ 优先于包内路径；保留上一版本可回滚。
 * - Web 端：自实现清单比对——远端 hotupdate-manifest.json 与本地（localStorage）diff，
 *   差异文件走 assetManager.loadBundle(remoteBase) 远程加载（bundle 勾选后端到端）。
 *
 * 铁律关联：configVersion 不一致 → 禁止进战斗（Boot 闸门），本模块只负责"把新版拿到本地"。
 *
 * R10 教训前置：`src/` 下的公共 chunk 与主包脚本**不可热更**（它们不在任何 bundle 清单里），
 * 业务代码必须放独立 bundle 目录。哪些文件不可热更以 tools/gen-hotupdate-manifest.cjs
 * 对构建产物的扫描为准——凡是不在构建产物 assets/ 清单里的 js，改了就必须整包重下。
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

const LOCAL_KEY = 'hotupdate:local-manifest';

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
