/**
 * 资产路径解析（纯逻辑，Node 单测覆盖）。
 *
 * <p>资产清单 `doc/assets/asset-manifest.json` 由资产管线生成（1d-1）。运行时若
 * config bundle 里带同名 JsonAsset 则按清单解析；没有清单时按冻结契约
 * （`doc/assets/content-asset-contract.json`）的路径约定直接构造，两者本就一致。
 *
 * <p>任何槽位都保证给出 `_fallback` 路径，主路径失败就落 fallback，
 * fallback 也失败由加载层返回 null——调用方保留色块底，缺失资产不白屏（联调验收 #9）。
 */

export type AssetBundleName = 'role' | 'skill' | 'ui';
export type RoleSlot = 'icon' | 'card' | 'battle' | 'stand' | 'figure';
export type SkillSlot = 'icon' | 'effect';

/** manifest 单条目里客户端关心的字段（bytes/sha256 等不进运行时）。 */
export interface ManifestEntry {
    placeholder?: boolean;
    source?: string;
}

/** asset-manifest.json 的运行时形状（只取需要的键，多余键忽略）。 */
export interface AssetManifest {
    version?: string;
    roles?: Record<string, ManifestEntry & { icon?: string; card?: string; battle?: string; stand?: string; figure?: string }>;
    skills?: Record<string, ManifestEntry & { icon?: string; effect?: string }>;
}

export interface ResolvedAsset {
    /** bundle 内加载路径（不含扩展名），如 `10001/icon`。 */
    path: string;
    /** 同槽位 fallback 路径（`_fallback/icon`），主路径失败时使用。 */
    fallbackPath: string;
    /** 清单标记的占位图（灰模）；无清单或未标记时为 false。 */
    placeholder: boolean;
}

/** manifest 路径是 bundles 根相对（`role/10001/icon.png`）→ 去掉 bundle 前缀与扩展名。 */
export function toBundleLoadPath(manifestPath: string, bundle: AssetBundleName): string {
    const prefix = `${bundle}/`;
    const withoutPrefix = manifestPath.startsWith(prefix) ? manifestPath.slice(prefix.length) : manifestPath;
    // 清单里的扩展名不止 png（武将头像是 webp）：都要去掉，
    // 否则路径带着 .webp 去找资源必然落空（真机「武将不显示图片」的一半原因）。
    return withoutPrefix.replace(/\.[a-zA-Z0-9]+$/, '');
}

/** 武将槽位解析：清单优先，缺清单/缺条目时按约定 `role/{artId}/{slot}.png`。artId 是数字 id 或怪物 id 字符串。 */
export function roleAsset(
    m: AssetManifest | null, artId: string | number, slot: RoleSlot, assetKey?: string,
): ResolvedAsset {
    const roleId = String(artId);
    // 清单里武将条目有两套键：武将 id（H126）与 artId（126）。
    // 包内资源目录用的是武将 id 那一套（role/H126/icon.webp），
    // 按 artId 查会命中「role/126/icon.webp」这种指向空目录的死路径，
    // 于是头像永远退到占位图（真机「武将不显示图片」）。
    // 因此：给了武将 id 就先按 id 查，再退回 artId；都没给就按 artId。
    const key = assetKey ?? roleId;
    const entry = m?.roles?.[key] ?? (assetKey ? m?.roles?.[roleId] : undefined);
    const manifestPath = entry?.[slot];
    return {
        path: manifestPath ? toBundleLoadPath(manifestPath, 'role') : `${key}/${slot}`,
        fallbackPath: `_fallback/${slot}`,
        placeholder: entry?.placeholder ?? false,
    };
}

/** 技能槽位解析：清单优先，缺省约定 `skill/{skillId}/{slot}.png`。 */
export function skillAsset(m: AssetManifest | null, skillId: number, slot: SkillSlot): ResolvedAsset {
    const entry = m?.skills?.[String(skillId)];
    const manifestPath = entry?.[slot];
    return {
        path: manifestPath ? toBundleLoadPath(manifestPath, 'skill') : `${skillId}/${slot}`,
        fallbackPath: `_fallback/${slot}`,
        placeholder: entry?.placeholder ?? false,
    };
}

/** JsonAsset.json 未必干净：只收下形如清单的对象，其余视为"没有清单"。 */
export function asManifest(json: unknown): AssetManifest | null {
    if (json == null || typeof json !== 'object') {
        return null;
    }
    const m = json as AssetManifest;
    if (typeof m !== 'object' || (m.roles != null && typeof m.roles !== 'object')) {
        return null;
    }
    return m;
}
