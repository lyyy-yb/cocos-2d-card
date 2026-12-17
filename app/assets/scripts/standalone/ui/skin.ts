import { Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { AssetRepo } from '../../core/AssetRepo';

/**
 * 切片换肤助手：给色块页面统一叠上 ui bundle 的素材。
 *
 * <p>原则：
 * - 素材是“叠在色块上”而不是“替换色块”：色块留着当兜底，素材节点插在最底层；
 * - 素材缺失时保留色块，不白屏、不报错（AssetRepo.uiFrame 失败给 null）；
 * - 异步加载。每个页面持有自己的实例，页面销毁时调 {@link dispose}，
 *   素材回来时不再往已销毁的节点上挂图。
 */
/** 已退役的冷蓝黑旧皮肤切图：直接走暖墨描金圆角绘制，避免黑角瑕疵与冷暖割裂。 */
const LEGACY_COLD_SKINS = new Set([
    'panel-main', 'panel-dialog', 'btn-normal', 'btn-primary', 'btn-disabled', 'title-bar',
]);

export class Skin {
    private disposed = false;

    constructor(private readonly repo: AssetRepo) {
    }

    /** 给节点叠上素材，铺满节点当前尺寸。失败保留色块。 */
    onto(node: Node | null, name: string): void {
        if (this.disposed || !node || !node.isValid || LEGACY_COLD_SKINS.has(name)) {
            return;
        }
        const ut = node.getComponent(UITransform);
        const w = ut?.width ?? 0;
        const h = ut?.height ?? 0;
        void this.repo.uiFrame(name).then((frame) => {
            if (this.disposed || !frame || !node.isValid) {
                return;
            }
            this.mount(node, frame, w, h);
        });
    }

    /** 给节点叠上素材，并按素材原始尺寸显示（图标、页签这类不拉伸的图）。 */
    ontoNativeSize(node: Node | null, name: string): void {
        if (this.disposed || !node || !node.isValid) {
            return;
        }
        void this.repo.uiFrame(name).then((frame) => {
            if (this.disposed || !frame || !node.isValid) {
                return;
            }
            const size = frame.originalSize;
            this.mount(node, frame, size.width, size.height);
        });
    }

    /** 叠 config bundle 的网格图标（96px 格子图），失败保留色块与文字。 */
    ontoGridIcon(node: Node | null, name: string): void {
        if (this.disposed || !node || !node.isValid) {
            return;
        }
        void this.repo.gridIconFrame(name).then((frame) => {
            if (this.disposed || !frame || !node.isValid) {
                return;
            }
            const ut = node.getComponent(UITransform);
            this.mount(node, frame, ut?.width ?? 44, ut?.height ?? 44);
        });
    }

    private mount(node: Node, frame: SpriteFrame, w: number, h: number): void {
        // 重复换肤时先摘掉上一次的图，避免叠多层
        for (const c of node.children.slice()) {
            if (c.name === '__skin__') {
                c.removeFromParent();
                c.destroy();
            }
        }
        const n = new Node('__skin__');
        n.layer = node.layer;
        n.addComponent(UITransform).setContentSize(w, h);
        const sp = n.addComponent(Sprite);
        sp.sizeMode = Sprite.SizeMode.CUSTOM;
        sp.spriteFrame = frame;
        node.insertChild(n, 0);
    }

    /** 页面重画或销毁时调：未完成的加载回来后不再挂图。 */
    dispose(): void {
        this.disposed = true;
    }
}
