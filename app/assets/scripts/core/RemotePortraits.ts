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
