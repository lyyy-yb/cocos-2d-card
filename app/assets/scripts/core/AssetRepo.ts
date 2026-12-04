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

    /**
     * 取 bundle。
     *
     * <p>名字用 string 而不是引擎的 AssetBundleName 联合：项目自己的 bundle
     * （config / role / skill / ui…）是编辑器按 assets/bundles 生成的，
     * 引擎声明里的联合只认内置 bundle，写死会编译不过。
     */
    private bundle(name: string): Promise<AssetManager.Bundle> {
        const found = this.bundles.get(name);
        if (found) {
            return Promise.resolve(found);
        }
        return new Promise((resolve, reject) => {
            assetManager.loadBundle(name as AssetBundleName, (err, b) => {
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
    private resolveFrame(bundleName: string, res: ResolvedAsset): Promise<SpriteFrame | null> {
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

    private loadFrame(bundleName: string, path: string): Promise<SpriteFrame> {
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

    /**
     * 武将头像（卡列表/招募/阵容用）。本地单机口径：只读包内资源，失败落 fallback。
     *
     * @param assetKey 武将 id（如 H126）：包内资源目录按 id 命名，必须带上才命中本人素材。
     */
    roleIconFrame(artId: string | number, assetKey?: string): Promise<SpriteFrame | null> {
        return this.loadManifest()
            .then((m) => this.resolveFrame('role', roleAsset(m, artId, 'icon', assetKey)));
    }

    /**
     * 武将卡面（酒馆/编队/详情页的大图）。
     *
     * <p>包内多数武将有头像（role/H126/icon）但没有卡面：卡面取不到时退回本人头像，
     * 再取不到才落通用剪影，避免详情页只看到一个灰色占位。
     */
    roleCardFrame(artId: string | number, assetKey?: string): Promise<SpriteFrame | null> {
        return this.roleFrameByPreference(artId, ['card', 'icon'], assetKey);
    }

    /** 战斗头像优先使用小图，缺图时可裁切该武将的卡面。 */
    rolePortraitFrame(artId: string | number, assetKey?: string): Promise<SpriteFrame | null> {
        return this.roleFrameByPreference(artId, ['icon', 'card'], assetKey);
    }

    /** 只显示验过图的酒馆肖像。旧角色图集仍可供其他用途。 */
    async roleRecruitPortraitFrame(artId: string | number, heroId: string): Promise<SpriteFrame | null> {
        const portrait = await this.tryRoleFrame(`${heroId}/portrait`);
        if (portrait) return portrait;
        return ['10001', '10008', '10009', '10010', '10012'].includes(String(artId))
            ? this.tryRoleFrame(`${artId}/icon`)
            : null;
    }

    roleDetailPortraitFrame(artId: string | number, heroId: string): Promise<SpriteFrame | null> {
        return this.tryRoleFrame(`${artId}/detail`).then((frame) =>
            frame ?? this.roleRecruitPortraitFrame(artId, heroId));
    }

    private roleFrameByPreference(artId: string | number, slots: readonly ('card' | 'icon')[],
                                  assetKey?: string): Promise<SpriteFrame | null> {
        return this.loadManifest().then(async (m) => {
            for (const slot of slots) {
                const paths = [roleAsset(m, artId, slot, assetKey).path, roleAsset(m, artId, slot).path];
                for (const path of new Set(paths)) {
                    if (path.startsWith('_fallback/')) continue;
                    const frame = await this.tryRoleFrame(path);
                    if (frame) return frame;
                }
            }
            return this.tryRoleFrame(`_fallback/${slots[0]}`);
        });
    }

    private tryRoleFrame(path: string): Promise<SpriteFrame | null> {
        const key = `role:exact:${path}`;
        let pending = this.frames.get(key);
        if (!pending) {
            pending = this.loadFrame('role', path).catch(() => null);
            this.frames.set(key, pending);
        }
        return pending;
    }

    /** 武将战斗图（没有骨架时的战斗单位底图）。 */
    roleBattleFrame(artId: string | number, assetKey?: string): Promise<SpriteFrame | null> {
        return this.loadManifest()
            .then((m) => this.resolveFrame('role', roleAsset(m, artId, 'battle', assetKey)));
    }

    /**
     * ui bundle 里的界面素材（换肤用的背景/面板/按钮/页签等）。失败给 null，调用方保留色块。
     * 与 UISkin 同源：ui bundle 的 atlas/<name> 是 texture 类型，取 `/texture` 子资源。
     */
    uiFrame(name: string): Promise<SpriteFrame | null> {
        return this.loadFrame('ui', `atlas/${name}`)
            .catch((e) => {
                console.warn('[AssetRepo] ui 素材缺失', name, (e as Error)?.message ?? e);
                return null;
            });
    }

    /**
     * 网格探索图标（config bundle 的 grid/ 目录）。
     *
     * 图标是本地图片大模型产出的 96px webp，没进 ui/atlas，不能走 uiFrame；
     * 失败保留色块，不白屏。
     */
    gridIconFrame(name: string): Promise<SpriteFrame | null> {
        return this.loadFrame('config', `grid/${name}`)
            .catch((e) => {
                console.warn('[AssetRepo] 网格图标缺失', name, (e as Error)?.message ?? e);
                return null;
            });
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
