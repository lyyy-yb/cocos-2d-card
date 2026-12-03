import { EventTouch, Label, Node, UITransform, view } from 'cc';
import { UIBase } from '../../ui/framework/UIBase';
import { button, iconGlyph, label, make, Palette, rect, roundRect, Radius } from '../../ui/Ui';
import { Color } from 'cc';
import { ScrollArea } from './scroll';

/** 内容底：亮色素材（雪地、黄昏城）上的文字没有底就几乎读不清，压一层 75% 暗色。 */
const CONTENT_SHADE = new Color(10, 12, 16, 210);

/**
 * 功能页公共骨架：整层页的底、标题栏（左上返回 + 居中标题）与内容容器。
 *
 * <p>页面渲染一律「clear 后重画」：页面小，重画一遍比局部刷新简单可靠。
 * 排版用简单的游标：`let y = PAGE_TOP; ... y -= 52;`，页面自己维护自己的游标。
 * 骨架只建一次（见 SgPage.beginRender），所以这里只管建，不管清。
 */

/** 内容区第一行的 y（内容容器原点在页面中心下方 100px）。 */
export const PAGE_TOP = 470;
/** 标准行距。 */
export const PAGE_STEP = 52;
/** 标准整宽按钮高度。 */
export const BTN_H = 60;

export interface FullPage {
    /** 内容容器（标题栏以下整宽）。重渲染时 clear(content) 再画。 */
    content: Node;
    /** 带遮罩的滚动视窗。 */
    viewport: Node;
    /** 纵向滚动区（内容超出视窗时可拖动）。 */
    scroll: ScrollArea;
    /** 内容宽（750 − 左右边距）。 */
    width: number;
    /** 页面底色块节点，换肤时把背景图叠在它上面。 */
    background: Node;
    /** 标题栏底色块节点。 */
    titleBar: Node;
    /** 返回按钮节点。 */
    backButton: Node;
    /** 标题文字节点（全屏页面需要连同标题栏一起隐藏）。 */
    titleLabel: Node;
    /** 内容区上沿在页面根坐标系里的 y（引导条与视窗高度都按它算）。 */
    contentTop: number;
}

/**
 * 页面尺寸：页面根节点的 UITransform 在代码建视图时是 0×0（UIManager 只建空节点，
 * 尺寸由 Widget 拉伸而来，而 Widget 要到下一帧才布局）。所以不能拿 `ut?.width ?? 750` 当兜底——
 * 拿到的是 0，底图与内容容器都会变成 0 尺寸：色块不显示、背景素材叠上去也看不见。
 * 这里先读根节点，根节点还没布局就退回设计分辨率（visibleSize）。
 */
export function pageSize(root: Node): { w: number; h: number } {
    const ut = root.getComponent(UITransform);
    const visible = view.getVisibleSize();
    const w = ut && ut.width > 0 ? ut.width : Math.ceil(visible.width);
    const h = ut && ut.height > 0 ? ut.height : Math.ceil(visible.height);
    return { w: w > 0 ? w : 750, h: h > 0 ? h : 1334 };
}

export function buildFullPage(view: UIBase, title: string, onBack: () => void): FullPage {
    const size = pageSize(view.root);
    const w = size.w;
    const h = size.h;

    // 安全区与微信胶囊：返回按钮固定左上、标题居中，都避开顶部安全区 + 胶囊高度
    view.applySafeArea(96, 16);
    // 底 + 背景图挂点。full 层由 UIManager 托管一张不透明底，但页面自己这张是换肤用的
    const background = rect(view.root, w, h, Palette.bg, 0, 0, 'page-bg');
    // 内容底：背景素材只留一圈可见，正文一律压在这层上（否则雪地/黄昏底上白字读不清）
    rect(view.root, w, h - 200, CONTENT_SHADE, 0, -100, 'page-shade');
    // 滚动视窗：矩形遮罩裁掉溢出部分，内容整体上下平移（基线 §3.5.3）。
    // 视窗节点不能挂自己的色块——遮罩会清空该节点上的 Graphics。
    const viewport = make('viewport', view.root, w, h - 200);
    viewport.setPosition(0, -100);
    const content = make('content', viewport, w, h - 200);
    const scroll = new ScrollArea(viewport, content);
    const titleBar = rect(view.root, 750, 56, Palette.ink, 0, 545, 'title-bg');
    // 圆形图标返回键：不再压在标题栏九宫格框线上。
    const backButton = roundRect(view.root, 76, 48, Radius.button, Palette.silkLight, -318, 545, 'btn:back');
    iconGlyph(backButton, 'back', -10, 0, 28, Palette.gold);
    backButton.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        onBack();
    });
    const titleLabel = make('page-title', view.root, 0, 0, 0, 545);
    const titleComp = titleLabel.addComponent(Label);
    titleComp.string = title;
    titleComp.fontSize = 34;
    titleComp.lineHeight = 40;
    titleComp.color = Palette.gold;
    return {
        content, viewport, scroll, width: w - 60,
        background, titleBar, backButton, titleLabel,
        contentTop: -100 + (h - 200) / 2,
    };
}
