import { Color, Graphics, Node, Sprite, SpriteFrame, UITransform } from 'cc';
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
        if (['equip-needle','equip-axe','equip-heavy','equip-whip','equip-halberd','equip-blade','equip-feather','equip-fan','equip-bow','equip-shield','equip-spear','equip-staff','equip-robe'].includes(name)) {
            drawWeapon(node, name, Math.min(w, h));
            return;
        }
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

/** 方寸图标按实际槽位尺寸绘制。 */
function drawWeapon(parent: Node, name: string, size: number): void {
    const node = new Node(name);
    node.layer = parent.layer;
    parent.addChild(node);
    node.setScale(size / 100, size / 100, 1);
    const g = node.addComponent(Graphics);
    const gold = new Color(239, 193, 112);
    const pearl = new Color(221, 242, 229);
    const jade = new Color(92, 181, 164);
    g.fillColor = new Color(29, 51, 54);
    g.roundRect(-50, -50, 100, 100, 9);
    g.fill();
    if (name === 'equip-needle') {
        for (const x of [-20,0,20]) {
            g.strokeColor = pearl; g.lineWidth = 3;
            g.moveTo(x,18); g.lineTo(x,-26); g.stroke();
            g.strokeColor = gold; g.lineWidth = 7;
            g.moveTo(x,13); g.lineTo(x,x ? 29 : 39); g.stroke();
        }
        g.fillColor = jade; g.roundRect(-32,-39,64,36,5); g.fill();
        g.fillColor = gold; g.rect(-32,-13,64,5); g.fill();
        g.fillColor = pearl; g.circle(0,-24,6); g.fill();
    } else if (name === 'equip-feather') {
        for (const dx of [-36,-18,0,18,36]) {
            const y = 42 - Math.abs(dx) / 2;
            g.fillColor = dx % 36 === 0 ? pearl : jade;
            g.moveTo(0,-22); g.bezierCurveTo(dx-14,1,dx-9,y-12,dx,y);
            g.bezierCurveTo(dx+10,y-12,dx+12,1,0,-22); g.fill();
        }
        g.strokeColor = gold; g.lineWidth = 6;
        g.moveTo(-9,-20); g.lineTo(9,-20); g.moveTo(0,-20); g.lineTo(0,-40); g.stroke();
    } else if (name === 'equip-blade') {
        g.fillColor = pearl;
        g.moveTo(-14,-18); g.lineTo(41,42); g.bezierCurveTo(41,16,20,-3,-5,-24); g.close(); g.fill();
        g.strokeColor = gold; g.lineWidth = 7;
        g.moveTo(-10,-21); g.lineTo(-33,-42); g.moveTo(-24,-11); g.lineTo(-1,-31); g.stroke();
    } else if (name === 'equip-halberd' || name === 'equip-heavy' || name === 'equip-axe' || name === 'equip-whip') {
        g.strokeColor = gold; g.lineWidth = 6;
        g.moveTo(-32,-39); g.lineTo(23,26); g.stroke();
        g.fillColor = pearl;
        if (name === 'equip-halberd') {
            g.moveTo(13,15); g.lineTo(13,27); g.lineTo(38,45); g.lineTo(26,18); g.close(); g.fill();
            g.moveTo(37,24); g.bezierCurveTo(48,-1,25,-18,6,-12);
            g.lineTo(22,3); g.lineTo(13,10); g.lineTo(18,16); g.lineTo(28,9); g.close(); g.fill();
        } else if (name === 'equip-whip') {
            g.strokeColor = pearl; g.lineWidth = 7;
            g.moveTo(-13,-16); g.lineTo(34,40); g.stroke();
            g.strokeColor = jade; g.lineWidth = 5;
            for (let i = -1; i < 5; i++) {
                g.moveTo(i*7-5,i*8+4); g.lineTo(i*7+5,i*8-4); g.stroke();
            }
        } else {
            if (name === 'equip-axe') {
                g.moveTo(4,13); g.lineTo(16,27); g.lineTo(44,20);
                g.bezierCurveTo(44,3,32,-12,14,-18); g.close();
            } else {
                g.moveTo(-16,20); g.lineTo(2,40); g.lineTo(43,5); g.lineTo(26,-15); g.close();
            }
            g.fill(); g.fillColor = jade; g.circle(14,14,7); g.fill();
        }
    } else if (name === 'equip-shield') {
        g.fillColor = jade;
        g.strokeColor = gold; g.lineWidth = 5;
        g.moveTo(0,41); g.lineTo(35,27); g.lineTo(31,-10); g.lineTo(0,-42);
        g.lineTo(-31,-10); g.lineTo(-35,27); g.close(); g.fill(); g.stroke();
        g.moveTo(0,38); g.lineTo(0,-39); g.stroke();
        g.fillColor = pearl; g.circle(0,5,13); g.fill();
        g.fillColor = gold; g.circle(0,5,7); g.fill();
    } else if (name === 'equip-robe') {
        g.fillColor = pearl;
        g.moveTo(-11,36); g.lineTo(-40,17); g.lineTo(-30,-10); g.lineTo(-19,-3);
        g.lineTo(-26,-37); g.lineTo(26,-37); g.lineTo(19,-3); g.lineTo(30,-10);
        g.lineTo(40,17); g.lineTo(11,36); g.lineTo(0,25); g.close(); g.fill();
        g.strokeColor = jade; g.lineWidth = 5;
        g.moveTo(-11,35); g.lineTo(0,18); g.lineTo(11,35); g.lineTo(-13,-4); g.stroke();
        g.strokeColor = gold; g.moveTo(-21,-6); g.lineTo(21,-6); g.stroke();
    } else if (name === 'equip-spear' || name === 'equip-staff') {
        g.strokeColor = gold; g.lineWidth = 6;
        g.moveTo(-32,-40); g.lineTo(19,21); g.stroke();
        if (name === 'equip-staff') {
            g.fillColor = jade; g.circle(19,22,16); g.fill(); g.stroke();
            g.fillColor = pearl; g.circle(16,26,6); g.fill();
        } else {
            g.fillColor = pearl;
            g.moveTo(12,12); g.lineTo(15,30); g.lineTo(39,44); g.lineTo(28,16); g.close(); g.fill();
            g.strokeColor = new Color(229,81,58); g.lineWidth = 7;
            g.moveTo(10,12); g.lineTo(-16,14); g.lineTo(-28,8); g.stroke();
        }
    } else if (name === 'equip-fan') {
        // 展扇的扇骨在下方金钉收拢。
        for (let i = 0; i < 10; i++) {
            const a = (i - 5) * 0.21, b = a + 0.21;
            const point = (t: number, r: number) => g.lineTo(Math.sin(t) * r, -26 + Math.cos(t) * r);
            g.fillColor = i % 2 ? pearl : jade;
            g.moveTo(0, -26);
            point(a, 52); point((a+b)/2, 55); point(b, 51);
            g.close(); g.fill();
            g.strokeColor = gold; g.lineWidth = 2;
            g.moveTo(0, -26); point(a, 52); point((a+b)/2, 56); point(b, 52); g.stroke();
        }
        g.fillColor = gold; g.circle(0, -26, 5); g.fill();
        g.lineWidth = 3; g.moveTo(0,-30); g.lineTo(-5,-42); g.stroke();
    } else {
        g.strokeColor = pearl; g.lineWidth = 2;
        g.moveTo(-36,32); g.lineTo(-26,-26); g.lineTo(32,-36); g.stroke();
        g.strokeColor = gold; g.lineWidth = 6;
        g.moveTo(-39,33); g.bezierCurveTo(15,29,29,15,33,-39); g.stroke();
        g.strokeColor = jade; g.lineWidth = 4;
        g.moveTo(-36,-36); g.lineTo(34,34); g.stroke();
        g.fillColor = pearl;
        g.moveTo(40,40); g.lineTo(18,34); g.lineTo(34,18); g.close(); g.fill();
        g.strokeColor = gold; g.lineWidth = 3;
        g.moveTo(-38,-26); g.lineTo(-26,-26); g.lineTo(-26,-38); g.stroke();
    }
}
