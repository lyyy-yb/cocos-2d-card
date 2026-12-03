import { Graphics, Sprite, SpriteFrame, Texture2D, assetManager, Node, UITransform } from 'cc';
import { findByName } from './PrefabSupport';

/**
 * UI 框架层换肤（§2.6）：把色块 Graphics 换成 atlas 素材的 sliced Sprite。
 *
 * 素材在 ui bundle 的 atlas/ 下（2x），运行时构造 SpriteFrame 并按 §7.4 设九宫格 border。
 * 约定：skin.fromTexture('btn-primary') → SpriteFrame；skin.decorate(node, 'panel-main', border) 
 * 直接把节点视觉替换为素材（移除 Graphics，挂 Sprite）。
 */

const atlas = new Map<string, SpriteFrame>();
const BORDER: Record<string, [number, number, number, number]> = {
    'panel-main': [30, 30, 30, 30], 'panel-dialog': [30, 30, 30, 30],
    'btn-primary': [12, 12, 12, 12], 'btn-normal': [12, 12, 12, 12], 'btn-disabled': [12, 12, 12, 12],
    'hud-bar': [20, 20, 20, 20], 'tabbar': [20, 20, 20, 20], 'title-bar': [12, 12, 12, 12],
    'card-r0': [20, 20, 20, 20], 'card-r4': [20, 20, 20, 20], 'card-r5': [20, 20, 20, 20], 'card-r6': [20, 20, 20, 20],
};

let loaded = false;
/** 启动期预载 atlas 全部素材为 SpriteFrame（2x 尺寸，九宫格按 2x border 设）。 */
export async function preloadSkin(): Promise<void> {
    if (loaded) return;
    const b = await new Promise<import('cc').AssetManager.Bundle>((res, rej) => {
        assetManager.loadBundle('ui', (e, bb) => (e || !bb ? rej(e) : res(bb)));
    });
    const names = [...Object.keys(BORDER), 'badge-slot', 'red-dot', 'texture-plain',
        'bg-city', 'bg-field', 'bg-citygate',
        'tabicon-hero', 'tabicon-formation', 'tabicon-bag', 'tabicon-stage', 'tabicon-shop'];
    await Promise.all(names.map((n) => new Promise<void>((resolve) => {
        // 直接取 texture 子资源（与 AssetRepo 同款）：原生平台 ImageAsset.data 路线会崩
        b.load(`atlas/${n}/texture`, Texture2D, (err, tex) => {
            if (err || !tex) { console.warn('[UISkin] 缺素材', n); resolve(); return; }
            const sf = new SpriteFrame();
            sf.texture = tex;
            atlas.set(n, sf);
            resolve();
        });
    })));
    loaded = true;
}

function frameOf(name: string, border?: [number, number, number, number]): SpriteFrame | null {
    const sf = atlas.get(name);
    if (!sf) return null;
    const b = border ?? BORDER[name];
    if (b) {
        // Cocos 3.x 的九宫格边距是 insetLeft/Right/Top/Bottom；
        // 旧写法 sf.border = {...} 在 3.8 上是静默失效（属性根本不存在）。
        sf.insetLeft = b[0];
        sf.insetRight = b[1];
        sf.insetTop = b[2];
        sf.insetBottom = b[3];
    }
    return sf;
}

/** 已存在的节点（原为色块）替换视觉为素材 Sprite（sliced）。保留子节点。 */
export function skinNode(node: Node | null, name: string): Node | null {
    const sf = frameOf(name);
    if (!node || !sf) { console.warn('[UISkin] skinNode 缺素材或节点', name); return null; }
    // rect() 节点自带 Graphics；removeComponent 是延迟销毁，同帧 add Sprite 会撞"已有 renderable"。
    // 做法：清空 Graphics 绘制（透明）并保留组件，Sprite 另挂到专用子节点上渲染。
    const g = node.getComponent(Graphics);
    if (g) { g.clear(); }
    let spNode = node.getChildByName('__skin__');
    if (!spNode) {
        spNode = new Node('__skin__');
        spNode.layer = node.layer;
        spNode.addComponent(UITransform);
        node.insertChild(spNode, 0);
    }
    const ut = node.getComponent(UITransform);
    spNode.getComponent(UITransform)!.setContentSize(ut?.width ?? 0, ut?.height ?? 0);
    let sp = spNode.getComponent(Sprite);
    if (!sp) { sp = spNode.addComponent(Sprite); }
    sp.sizeMode = Sprite.SizeMode.CUSTOM;
    sp.type = (BORDER[name] ? Sprite.Type.SLICED : Sprite.Type.SIMPLE); // 无 border 的图（图标/整图）不能走九宫格
    sp.spriteFrame = sf;
    const t = node.getComponent(UITransform);
    console.log('[UISkin] skinned', name, 'size=', t ? `${t.width}x${t.height}` : 'no-ut');
    return node;
}

/** 铺满 parent 的背景图（SIMPLE）。 */
export function skinBackground(parent: Node, name: string, w: number, h: number): Node | null {
    const sf = frameOf(name);
    if (!parent || !sf) return null;
    const n = new Node(`bg:${name}`);
    n.layer = parent.layer;
    const ut = n.addComponent(UITransform);
    ut.setContentSize(w, h);
    const sp = n.addComponent(Sprite);
    sp.sizeMode = Sprite.SizeMode.CUSTOM;
    sp.spriteFrame = sf;
    parent.insertChild(n, 0);
    return n;
}

/** 找节点（路径或名字均可）后换肤。 */
export function skinByPath(root: Node, path: string, name: string): boolean {
    const n = root.getChildByPath(path) ?? findByName(root, path);
    return !!skinNode(n, name);
}
