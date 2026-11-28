import {
    assetManager,
    AssetManager,
    JsonAsset,
    Layers,
    Node,
    Sprite,
    SpriteFrame,
    Texture2D,
    UITransform,
} from 'cc';
import {
    AssetBundleName,
    AssetManifest,
    asManifest,
    ResolvedAsset,
    roleAsset,
    skillAsset,
} from './AssetPaths';

/**
 * bundle 资源加载器：按清单/约定解析路径，失败自动落 `_fallback`，
 * 再失败返回 null——调用方保留色块底，缺失资产不白屏（联调验收 #9）。
 *
 * <p>管线产出的 png meta 是 texture 类型，运行时走 ImageAsset → Texture2D →
 * SpriteFrame。请求结果（含失败=null）都进缓存，避免反复走失败链路。
 */
export class AssetRepo {
    private bundles = new Map<string, AssetManager.Bundle>();
    /** key = `bundle:内部路径`；失败也缓存为 null，不重复走失败链路。 */
    private frames = new Map<string, Promise<SpriteFrame | null>>();
    private manifest: AssetManifest | null = null;
    private manifestPromise: Promise<AssetManifest | null> | null = null;

    /** config bundle 的 `asset-manifest` JsonAsset 可选加载；没有就按约定路径。 */
    async loadManifest(): Promise<AssetManifest | null> {
        if (!this.manifestPromise) {
            this.manifestPromise = this.doLoadManifest();
        }
        return this.manifestPromise;
    }

    private async doLoadManifest(): Promise<AssetManifest | null> {
        try {
            const bundle = await this.bundle('config');
            const asset = await new Promise<JsonAsset>((resolve, reject) => {
                bundle.load('asset-manifest', JsonAsset, (err, a) => (err ? reject(err) : resolve(a)));
            });
            this.manifest = asManifest(asset.json);
        } catch (e) {
            console.log('[AssetRepo] manifest 不可用，走约定路径', (e as Error)?.message ?? e);
            this.manifest = null;
        }
        console.log('[AssetRepo] manifest =', this.manifest ? (this.manifest.version ?? '无版本') : 'null');
        return this.manifest;
    }

    private bundle(name: AssetBundleName): Promise<AssetManager.Bundle> {
        const found = this.bundles.get(name);
        if (found) {
            return Promise.resolve(found);
        }
        return new Promise((resolve, reject) => {
            assetManager.loadBundle(name, (err, b) => {
                if (err || !b) {
                    reject(err ?? new Error(`bundle ${name} 缺失`));
                } else {
                    this.bundles.set(name, b);
                    resolve(b);
                }
            });
        });
    }

    /** 主路径失败自动落 fallback；两层都失败给 null。 */
    private resolveFrame(bundleName: AssetBundleName, res: ResolvedAsset): Promise<SpriteFrame | null> {
        const key = `${bundleName}:${res.path}`;
        const cached = this.frames.get(key);
        if (cached) {
            return cached;
        }
        const p = this.loadFrame(bundleName, res.path)
            .catch((e1) => {
                console.warn('[AssetRepo] 主路径失败', key, (e1 as Error)?.message ?? e1);
                return this.loadFrame(bundleName, res.fallbackPath);
            })
            .catch((e2) => {
                console.warn('[AssetRepo] fallback 也失败', key, (e2 as Error)?.message ?? e2);
                return null;
            });
        this.frames.set(key, p);
        return p;
    }

    private loadFrame(bundleName: AssetBundleName, path: string): Promise<SpriteFrame> {
        console.log('[AssetRepo] loadFrame 开始', bundleName, path);
        return this.bundle(bundleName).then((b) => new Promise<SpriteFrame>((resolve, reject) => {
            console.log('[AssetRepo] bundle 就绪，调用 load', bundleName, path);
            // 直接取图片的 texture 子资源（meta type=texture，paths 表含 `{path}/texture`）：
            // 原生平台由引擎内部组装贴图，绕开 ImageAsset.data 的 web/原生差异
            b.load(`${path}/texture`, Texture2D, (err, tex) => {
                console.log('[AssetRepo] load 回调 err=', err ? String(err) : 'null', 'tex=', tex ? 'yes' : 'no');
                try {
                    if (err || !tex) {
                        reject(err ?? new Error(`资源 ${bundleName}/${path} 加载失败`));
                        return;
                    }
                    const sf = new SpriteFrame();
                    sf.texture = tex;
                    console.log('[AssetRepo] 帧就绪', bundleName, path, `${tex.width}x${tex.height}`);
                    resolve(sf);
                } catch (e) {
                    reject(e as Error);
                }
            });
        }));
    }

    /** 武将头像（卡列表/招募/阵容用）。 */
    roleIconFrame(roleId: number): Promise<SpriteFrame | null> {
        return this.loadManifest().then((m) => this.resolveFrame('role', roleAsset(m, roleId, 'icon')));
    }

    /** 武将战斗图（战斗单位底图用）。 */
    roleBattleFrame(roleId: number): Promise<SpriteFrame | null> {
        return this.loadManifest().then((m) => this.resolveFrame('role', roleAsset(m, roleId, 'battle')));
    }

    /** 技能图标（预留：英雄详情页/战斗技能名提示用）。 */
    skillIconFrame(skillId: number): Promise<SpriteFrame | null> {
        return this.loadManifest().then((m) => this.resolveFrame('skill', skillAsset(m, skillId, 'icon')));
    }
}

/** 全局单例。 */
export const assetRepo = new AssetRepo();

/** 把 SpriteFrame 挂成 parent 的底层美术节点（index 0 = 压在色块上、其余子节点下）。 */
export function attachSprite(parent: Node, frame: SpriteFrame, w: number, h: number, name = 'art',
                             x = 0, y = 0): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    n.addComponent(UITransform).setContentSize(w, h);
    const sp = n.addComponent(Sprite);
    sp.sizeMode = Sprite.SizeMode.CUSTOM;
    sp.spriteFrame = frame;
    n.setPosition(x, y, 0);
    parent.insertChild(n, 0);
    console.log('[AssetRepo] attach', name, `${w}x${h}`, 'at', x, y, 'parent', parent.name, 'valid', parent.isValid);
    return n;
}
