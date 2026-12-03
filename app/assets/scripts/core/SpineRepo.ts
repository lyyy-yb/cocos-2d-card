import { assetManager, Asset, sp } from 'cc';

/**
 * Spine 骨架资源仓库（波 4，30 将量产 @ bundles/spine-demo/<roleId>/）。
 * 与 AssetRepo 同口径：按 roleId 加载 SkeletonData，带缓存，失败返回 null 不白屏——
 * 调用方（BattleView）拿到 null 就退回静态 battle.png。
 *
 * <p>Creator 3.8.8 怪癖（WorkBuddy 2c-spine 实测）：skeleton.json 与 skeleton.atlas 同名配对后，
 * 路径 `<roleId>/skeleton` 下挂两个 uuid（atlas 的 cc.Asset + json 的 sp.SkeletonData），
 * 带 `type: sp.SkeletonData` 的加载请求会静默挂死。规避：从 bundle config 按 ctor 挑 uuid，
 * `loadAny({uuid, bundle})` 不带 type，再自行校验实例类型。
 */
const BUNDLE = 'spine-demo';
/**
 * 缓存键是 bundle 目录名：英雄是数字 id 的字符串（`10001`），怪物是 `sgc0101` 这类字符串。
 * 领域层的 artId 两类都有，所以这里统一用 string，不再假设数字。
 */
const cache = new Map<string, sp.SkeletonData | null>();
let pending = new Map<string, Promise<sp.SkeletonData | null>>();
let known = false;

/** 预载 bundle（启动或进战斗前调一次即可；重复调无害）。 */
export async function preloadSpineBundle(): Promise<void> {
    if (known) { return; }
    await new Promise<void>((resolve) => {
        assetManager.loadBundle(BUNDLE, () => { known = true; resolve(); });
    });
}

/** 该 artId 是否有骨架（bundle 路径表里有条目）。预载前恒为 false。 */
export function hasSpine(artId: string | number): boolean {
    if (!known) { return false; }
    const bundle = assetManager.getBundle(BUNDLE);
    if (!bundle) { return false; }
    // Cocos 3.8 的 Bundle 没有公开 config 字段，运行时从实例上取（与引擎内部一致）。
    const config = (bundle as unknown as { config?: {
        paths?: { _map?: Record<string, unknown[]> };
    } }).config;
    return ((config?.paths?._map?.[`${artId}/skeleton`]) ?? []).length > 0;
}

/** 取 SkeletonData（缓存）；失败 null。英雄与怪物同一个入口，按 artId 取。 */
export function spineDataOf(artId: string | number): Promise<sp.SkeletonData | null> {
    const roleId = String(artId);
    if (cache.has(roleId)) { return Promise.resolve(cache.get(roleId) ?? null); }
    const inFlight = pending.get(roleId);
    if (inFlight) { return inFlight; }
    const p = new Promise<sp.SkeletonData | null>((resolve) => {
        assetManager.loadBundle(BUNDLE, (err, bundle) => {
            known = true;
            if (err || !bundle) {
                resolve(null);
                return;
            }
            const path = `${roleId}/skeleton`;
            const config = (bundle as unknown as { config?: {
                paths?: { _map?: Record<string, Array<{ uuid: string; ctor?: unknown }>> };
            } }).config;
            const entries = config?.paths?._map?.[path] ?? [];
            const hit = entries.find((e) => e.ctor === sp.SkeletonData);
            if (!hit) {
                resolve(null);
                return;
            }
            assetManager.loadAny({ uuid: hit.uuid, bundle: BUNDLE }, (e2, asset) => {
                const data = asset as Asset | null;
                resolve(e2 || !data || !(data instanceof sp.SkeletonData) ? null : data);
            });
        });
    }).then((d) => {
        cache.set(roleId, d);
        pending.delete(roleId);
        return d;
    });
    pending.set(roleId, p);
    return p;
}

/** 骨架动作名（量产模板四动作；与 build-spine.cjs 一致）。 */
export const SPINE_ACTIONS = ['idle', 'attack', 'skill', 'hit'] as const;
