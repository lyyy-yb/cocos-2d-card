import {
    assetManager,
    AssetManager,
    ImageAsset,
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
    skillAsset,
} from './AssetPaths';
import {
    roleBattlePlan,
    roleCardPlan,
    roleDetailPortraitPlan,
    roleIconPlan,
    rolePortraitPlan,
    roleRecruitPortraitPlan,
    roleStandPlan,
} from './RoleAssetPlan';
import type { RoleSlotPlan } from './RoleAssetPlan';
import { parseRemotePortraits, remoteFrameRequest, remoteFrameWithFallback, remotePortraitUrl } from './RemotePortraits';
import type { RemotePortraitManifest } from './RemotePortraits';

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
    /** 远程高清立绘清单：包里只有基础画像，512×768 大图在服务器上。 */
    private remoteManifest: RemotePortraitManifest | null = null;
    private remoteManifestPromise: Promise<RemotePortraitManifest | null> | null = null;
    /** 远程帧缓存：URL → Promise<SpriteFrame|null>，同一张图不重复下载。 */
    private remoteFrames = new Map<string, Promise<SpriteFrame | null>>();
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
            .then((m) => this.loadPlan('role', roleIconPlan(m, artId, assetKey)));
    }

    /**
     * 武将卡面（酒馆/编队/详情页的大图）。
     *
     * <p>包内多数武将有头像（role/H126/icon）但没有卡面：卡面取不到时退回本人头像，
     * 再取不到才落通用剪影，避免详情页只看到一个灰色占位。
     */
    roleCardFrame(artId: string | number, assetKey?: string): Promise<SpriteFrame | null> {
        return this.loadManifest()
            .then((m) => this.loadPlan('role', roleCardPlan(m, artId, assetKey)));
    }

    /** 战斗头像优先使用小图，缺图时可裁切该武将的卡面。 */
    rolePortraitFrame(artId: string | number, assetKey?: string): Promise<SpriteFrame | null> {
        return this.loadManifest()
            .then((m) => this.loadPlan('role', rolePortraitPlan(m, artId, assetKey)));
    }

    /** 只显示验过图的酒馆肖像。旧角色图集仍可供其他用途。 */
    roleRecruitPortraitFrame(artId: string | number, heroId: string): Promise<SpriteFrame | null> {
        return this.loadPlan('role', roleRecruitPortraitPlan(artId, heroId));
    }

    /**
     * 详情肖像：远程高清优先，取不到落回包内基础画像。
     *
     * <p>为什么这样排：高清大图 512×768 全进包会顶破 20MB 整包预算，
     * 所以大图放服务器（清单见 core/RemotePortraits.ts），包里只留基础画像。
     * 离线、域名没进白名单、404 都算取不到——落回基础画像，不白屏。
     */
    roleDetailPortraitFrame(
        artId: string | number,
        heroId: string,
        onRemote?: (frame: SpriteFrame) => void,
    ): Promise<SpriteFrame | null> {
        return this.loadRemotePortrait(heroId, onRemote)
            .then(frame => frame ?? this.loadPlan('role', roleDetailPortraitPlan(artId, heroId)));
    }

    /** 读远程高清清单。清单不在包里或坏了就当没有高清，只用包内画像。 */
    private async loadRemoteManifest(): Promise<RemotePortraitManifest | null> {
        if (!this.remoteManifestPromise) {
            this.remoteManifestPromise = this.doLoadRemoteManifest();
        }
        return this.remoteManifestPromise;
    }

    private async doLoadRemoteManifest(): Promise<RemotePortraitManifest | null> {
        try {
            const bundle = await this.bundle('config');
            const asset = await new Promise<JsonAsset>((resolve, reject) => {
                bundle.load('remote-portraits', JsonAsset, (err, a) => (err ? reject(err) : resolve(a)));
            });
            this.remoteManifest = parseRemotePortraits(asset.json);
        } catch (e) {
            console.log('[AssetRepo] 远程高清清单不可用，用包内画像', (e as Error)?.message ?? e);
            this.remoteManifest = null;
        }
        return this.remoteManifest;
    }

    /**
     * 取远程高清立绘；取不到返回 null，调用方落回包内基础画像。
     *
     * <p>onRemote：服务器慢、或首帧在兜底窗口里没回来时，画面先落回包内方图；
     * 迟到的远程高清到了会再回调一次，调用方可以据此把方图换成高清。
     */
    private loadRemotePortrait(heroId: string, onRemote?: (frame: SpriteFrame) => void): Promise<SpriteFrame | null> {
        return this.loadRemoteManifest().then(manifest => {
            const url = remotePortraitUrl(manifest, heroId);
            if (!url) return null;
            const request = remoteFrameRequest<SpriteFrame>(
                this.remoteFrames,
                url,
                () => this.fetchRemoteFrame(url),
            );
            if (onRemote) void request.then((frame) => { if (frame) onRemote(frame); });
            // 超时兜底：服务器不回就当没有高清，不能让详情页一直等下去。
            // 但超时只对本次调用生效，不写进长期缓存（口径见 RemotePortraits）。
            return remoteFrameWithFallback<SpriteFrame>(
                this.remoteFrames,
                url,
                () => this.fetchRemoteFrame(url),
                15000,
                (fn, ms) => setTimeout(fn, ms),
                (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
            );
        });
    }

    /**
     * 拉一张远程立绘。
     *
     * <p>引擎 3.8 的 `assetManager.loadRemote` 只有回调式（返回 void），
     * 这里自己包成 Promise；URL 带扩展名就不用再传 ext。
     *
     * <p>为什么必须用 `SpriteFrame.createWithImage`：loadRemote 回调拿到的是
     * ImageAsset（不是 Texture2D）。把 ImageAsset 直接塞进 `SpriteFrame.texture`，
     * 渲染时 `_texture.getHash` 不存在，每帧抛错把 Cocos 的 rAF 链打断——
     * 画面停在最后一帧、整个游戏冻住。createWithImage 内部会补出合规的纹理与 UV，
     * 实测帧数正常推进。
     */
    private fetchRemoteFrame(url: string): Promise<SpriteFrame | null> {
        return new Promise<SpriteFrame | null>((resolve) => {
            const dot = url.lastIndexOf('.');
            const ext = dot >= 0 ? url.slice(dot).toLowerCase() : '.jpg';
            console.log('[AssetRepo] 远程高清开始取图', url, ext);
            assetManager.loadRemote<ImageAsset>(url, { ext }, (err, image) => {
                console.log('[AssetRepo] 远程高清回调', url, err ? ('失败 ' + err.message) : ('成功 ' + image?.width + 'x' + image?.height));
                if (err || !image) {
                    console.warn('[AssetRepo] 远程高清立绘取不到，落回包内', url, err?.message ?? '');
                    resolve(null);
                    return;
                }
                try {
                    resolve(SpriteFrame.createWithImage(image));
                } catch (e) {
                    console.warn('[AssetRepo] 远程高清立绘建帧失败，落回包内', url, (e as Error)?.message ?? e);
                    resolve(null);
                }
            });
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

    /** 主路径失败自动落 fallback；两层都失败给 null。技能槽位还在用这条路径。 */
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

    /** 武将战斗图（没有骨架时的战斗单位底图）。 */
    roleBattleFrame(artId: string | number, assetKey?: string): Promise<SpriteFrame | null> {
        return this.loadManifest()
            .then((m) => this.loadPlan('role', roleBattlePlan(m, artId, assetKey)));
    }

    /**
     * 战斗全身立绘：站在场景里的那一档。
     *
     * <p>没有就返回 null，调用方继续用骨架——立绘是加分项，不该把有骨架的单位顶掉。
     */
    roleStandFrame(artId: string | number, assetKey?: string): Promise<SpriteFrame | null> {
        return this.loadManifest()
            .then((m) => this.loadPlan('role', roleStandPlan(m, artId, assetKey)));
    }

    /**
     * 按计划依次取材：候选路径都取不到才落兜底；没有兜底就返回 null，
     * 调用方保留占位（缺图不白屏）。
     *
     * <p>只有「本来该有图」的槽位才告警（有兜底的那种）；酒馆肖像、详情肖像
     * 本来就没有兜底——多数武将没有本人肖像，缺是常态，喊出来只会淹掉真告警。
     * 离线清点见 `npm run check:role-assets`。
     */
    private async loadPlan(bundleName: string, plan: RoleSlotPlan): Promise<SpriteFrame | null> {
        for (const path of plan.candidates) {
            const frame = await this.tryRoleFrame(path);
            if (frame) return frame;
            if (plan.fallback !== null) console.warn('[AssetRepo] 槽位素材缺失', bundleName, path);
        }
        if (plan.fallback === null) return null;
        const fallback = await this.tryRoleFrame(plan.fallback);
        if (!fallback) console.warn('[AssetRepo] 兜底素材也缺失', bundleName, plan.fallback);
        return fallback;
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
