import { Node, UITransform } from 'cc';
import { UIBase } from '../../ui/framework/UIBase';
import { button, label, make, Palette, rect } from '../../ui/Ui';

/**
 * 功能页公共骨架：整层页的标题栏（左上返回 + 居中标题）与内容容器。
 *
 * <p>页面渲染一律「clear 后重画」：页面小，重画一遍比局部刷新简单可靠。
 * 排版用简单的游标：`let y = PAGE_TOP; ... y -= 52;`，页面自己维护自己的游标。
 */

/** 内容区第一行的 y。1334 高度下：顶部标题栏 120 + 安全区余量。 */
export const PAGE_TOP = 540;
/** 标准行距。 */
export const PAGE_STEP = 52;
/** 标准整宽按钮高度。 */
export const BTN_H = 60;

export interface FullPage {
    /** 内容容器（标题栏以下整宽）。重渲染时 clear(content) 再画。 */
    content: Node;
    /** 内容宽（750 − 左右边距）。 */
    width: number;
}

export function buildFullPage(view: UIBase, title: string, onBack: () => void): FullPage {
    const ut = view.root.getComponent(UITransform);
    const w = ut?.width ?? 750;
    const h = ut?.height ?? 1334;

    const content = make('content', view.root, w, h - 200);
    content.setPosition(0, -100);

    // 安全区与微信胶囊：返回按钮固定左上、标题居中，都避开顶部安全区 + 胶囊高度
    view.applySafeArea(96, 16);
    rect(view.root, 750, 56, Palette.panel, 0, 545, 'title-bg');
    button(view.root, '‹ 返回', 150, 44, -280, 545, onBack, Palette.panelLight, 26);
    label(view.root, title, 34, Palette.gold, 0, 545);
    return { content, width: w - 60 };
}

/** 在 y 处放一行文字。 */
export function line(parent: Node, y: number, text: string, size = 26, color = Palette.text, x = 0): Label {
    return label(parent, text, size, color, x, y);
}

/** 在 y 处放整宽按钮（文字左对齐由按钮内部样式决定，这里是居中）。 */
export function wideButton(parent: Node, y: number, text: string, onClick: () => void, color = Palette.panelLight): Node {
    return button(parent, text, 640, BTN_H, 0, y, onClick, color, 28);
}
