import { Label, Node } from 'cc';
import { label, make, Palette, rect } from '../Ui';

/**
 * 红点视图（0b-5）：小红圈 + 数字。值由 RedDotTree attach 驱动
 * （UIBase.bindRedDot 负责绑定与销毁解绑，本视图只管渲染）。
 */
export class RedDotView {
    readonly node: Node;
    private readonly countLabel: Label;
    private readonly bg: Node;

    private constructor(node: Node, bg: Node, countLabel: Label) {
        this.node = node;
        this.bg = bg;
        this.countLabel = countLabel;
    }

    /** 创建挂在 anchor 右上角的红点（offset 为相对锚点的像素偏移）。 */
    static create(parent: Node, size = 34, offsetX = 0, offsetY = 0): RedDotView {
        const node = make('reddot', parent, size, size, offsetX, offsetY);
        const bg = rect(node, size, size, Palette.accent);
        const countLabel = label(node, '', Math.floor(size * 0.6));
        const view = new RedDotView(node, bg, countLabel);
        view.setValue(0);
        return view;
    }

    /** 更新显示。0/负值 = 隐藏；>99 显示 99+。 */
    setValue(value: number): void {
        const visible = value > 0;
        this.node.active = true; // 节点本身常驻，内容显隐（避免父级布局跳动）
        this.bg.active = visible;
        if (visible) {
            this.countLabel.string = value > 99 ? '99+' : String(value);
        } else {
            this.countLabel.string = '';
        }
    }
}
