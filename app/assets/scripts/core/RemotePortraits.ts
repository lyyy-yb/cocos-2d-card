/**
 * 远程高清立绘清单（纯逻辑，可在 Node 里直接测）。
 *
 * <p>为什么要有这一层：每位武将一张 512×768 高清立绘，全进包会把整包顶破 20MB
 * （实测 144 张就 +7.5MB）。所以大图放服务器静态目录，包内只留 192×192 基础画像；
 * 运行时先取远程高清，取不到再落回包内基础画像——单机离线也有脸。
 *
 * <p>清单文件：app/assets/bundles/config/remote-portraits.json，
 * 由 app/tools/pack-remote-portraits.cjs 生成；服务器目录按内容版本号分。
 */

/** 一条远程高清立绘的登记项。 */
export interface RemotePortraitEntry {
    /** 服务器相对路径，如 role/H003/detail.jpg。 */
    path: string;
    /** 文件 SHA-256，发布前逐文件核对用。 */
    sha256: string;
    /** 字节数。 */
    bytes: number;
}

/** 远程高清立绘清单。 */
export interface RemotePortraitManifest {
    /** 内容版本号：清单哈希前 16 位，与服务器目录同名。 */
    version: string;
    /** 服务器根地址，末尾带斜杠。 */
    base: string;
    /** 武将 id → 登记项。 */
    entries: Record<string, RemotePortraitEntry>;
}

const HEX16 = /^[0-9a-f]{16}$/;
const HEX64 = /^[0-9a-f]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 远程路径只允许落在武将资源目录里。
 *
 * <p>两种布局都认：`role/<武将 id>/detail.jpg`（高清立绘自己的目录），
 * 以及 `subpackages/role/...`（分包原生图片的目录，远程图片包按这套布局走）。
 * 其余一律作废——清单是服务器给的，不能让它指到别的目录去。
 */
function isRolePath(path: string): boolean {
    if (path.includes('..')) return false;
    return path.startsWith('role/') || path.startsWith('subpackages/role/');
}

/**
 * 解析清单。任何一条不合规就整份作废（返回 null）——
 * 清单错了宁可退回包内基础画像，也不要把错图当真高清用。
 */
export function parseRemotePortraits(json: unknown): RemotePortraitManifest | null {
    if (!isRecord(json)) return null;
    const version = json.version;
    const base = json.base;
    const entries = json.entries;
    if (typeof version !== 'string' || !HEX16.test(version)) return null;
    if (typeof base !== 'string' || !base.startsWith('https://') || !base.endsWith('/')) return null;
    if (!isRecord(entries)) return null;
    const parsed: Record<string, RemotePortraitEntry> = {};
    for (const heroId of Object.keys(entries)) {
        const raw = entries[heroId];
        if (!heroId || !isRecord(raw)) return null;
        const { path, sha256, bytes } = raw;
        if (typeof path !== 'string' || !isRolePath(path)) return null;
        if (typeof sha256 !== 'string' || !HEX64.test(sha256)) return null;
        if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0) return null;
        parsed[heroId] = { path, sha256, bytes };
    }
    return { version, base, entries: parsed };
}

/** 某位武将的远程高清地址；清单里没有这个人就返回 null。 */
export function remotePortraitUrl(manifest: RemotePortraitManifest | null, heroId: string): string | null {
    if (!manifest) return null;
    const entry = manifest.entries[heroId];
    if (!entry) return null;
    return manifest.base + manifest.version + '/' + entry.path;
}

/** 清单里登记了高清立绘的武将 id。 */
export function remotePortraitIds(manifest: RemotePortraitManifest | null): string[] {
    return manifest ? Object.keys(manifest.entries) : [];
}

/** 远程帧缓存的最小接口（Map 就够，测试里也能用假缓存）。 */
export interface RemoteFrameCache<T> {
    get(key: string): Promise<T | null> | undefined;
    set(key: string, value: Promise<T | null>): void;
    delete(key: string): void;
}

/**
 * 发起（或复用）一次远程取图。
 *
 * <p>缓存的是「取图本身」而不是取图结果：同一地址的并发调用共用一次请求；
 * 取图失败会把缓存清掉，下次调用能重新发起——一次网络抖动不该把这个人永久降级。
 *
 * @param cache 取图结果缓存，键一般是图片地址
 * @param key 缓存键
 * @param fetchFrame 真正发起取图
 */
export function remoteFrameRequest<T>(
    cache: RemoteFrameCache<T>,
    key: string,
    fetchFrame: () => Promise<T | null>,
): Promise<T | null> {
    let pending = cache.get(key);
    if (!pending) {
        pending = fetchFrame().catch(() => null).then((frame) => {
            // 取图失败不留缓存：下次调用要能重新发起
            if (!frame && cache.get(key) === pending) cache.delete(key);
            return frame;
        });
        cache.set(key, pending);
    }
    return pending;
}

/**
 * 取一张远程高清图，带超时兜底。
 *
 * <p>为什么超时不能写进长期缓存：之前把「取图 + 超时」的结果直接缓存，
 * 连点翻页时一次并发八张图，只要有一张超时就被记成「这个人没有高清」，
 * 整个会话里这个武将都只能看包内方图——一次网络抖动变成永久降级。
 *
 * <p>现在的口径：缓存的是取图本身，不是超时结果。
 * 超时只让<b>本次</b>调用落回包内基础画像，取图仍在后台跑，回来后缓存里就是可用的帧；
 * 取图失败会把缓存清掉，下次调用重新发起，不吃一次抖动就永久降级。
 * 同一地址的并发调用共用一次请求，不重复下载。
 *
 * @param cache 取图结果缓存，键一般是图片地址
 * @param key 缓存键
 * @param fetchFrame 真正发起取图
 * @param timeoutMs 超时毫秒
 * @param setTimer 注入计时器：纯逻辑层不直接碰平台 API
 * @param clearTimer 取消计时器
 */
export function remoteFrameWithFallback<T>(
    cache: RemoteFrameCache<T>,
    key: string,
    fetchFrame: () => Promise<T | null>,
    timeoutMs: number,
    setTimer: (fn: () => void, ms: number) => unknown,
    clearTimer: (handle: unknown) => void,
): Promise<T | null> {
    const request = remoteFrameRequest(cache, key, fetchFrame);
    return new Promise<T | null>((resolve) => {
        const handle = setTimer(() => resolve(null), timeoutMs);
        request.then((frame) => {
            clearTimer(handle);
            resolve(frame);
        });
    });
}


/** 本地与高清并行。高清先返回时，迟到的基础图不得覆盖它。 */
export function presentPortrait<T>(
    local: Promise<T | null>, hd: Promise<T | null>, present: (frame: T | null) => void,
): void {
    let upgraded = false;
    void hd.then(frame => {
        if (frame) {
            upgraded = true;
            present(frame);
        }
    });
    void local.then(frame => {
        if (!upgraded) present(frame);
    });
}
