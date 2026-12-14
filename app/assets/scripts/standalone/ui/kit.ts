import { EventTouch, Label, Node, UITransform, sys, view } from 'cc';
import { UIBase } from '../../ui/framework/UIBase';
import { button, iconGlyph, label, make, Palette, rect, roundRect, Radius } from '../../ui/Ui';
import { Color } from 'cc';
import { ScrollArea } from './scroll';
import { capsuleSafeRightInset, computePageLayout, TITLE_H } from './layout';
import type { PageLayout } from './layout';

/** 内容底：亮色素材（雪地、黄昏城）上的文字没有底就几乎读不清，压一层 75% 暗色。 */
const CONTENT_SHADE = new Color(10, 12, 16, 210);

/**
 * 功能页公共骨架：整层页的底、标题栏（左上返回 + 居中标题）与内容容器。
 *
 * <p>页面渲染一律「clear 后重画」：页面小，重画一遍比局部刷新简单可靠。
 * 排版用简单的游标：`let y = PAGE_TOP; ... y -= 52;`，页面自己维护自己的游标。
 * 骨架只建一次（见 SgPage.beginRender），所以这里只管建，不管清。
 *
 * <p>布局不再写死坐标：标题栏与内容区都按**当前可见高度**算（见 {@link computePageLayout}），
 * 长屏上标题贴着安全区下缘、内容铺到屏幕底部，参考屏（750×1334）上的位置与旧版一致。
 */

/** 内容区第一行的 y（内容帧中心往上 470，见 layout.PAGE_TOP）。 */
export { PAGE_TOP } from './layout';
/** 布局计算：页面按真实可见高度排版，标题栏/内容区位置都由它给出。 */
export { computePageLayout } from './layout';
export type { PageInsets, PageLayout } from './layout';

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
    contentShade: Node;
    /** 标题栏底色块节点。 */
    titleBar: Node;
    /** 返回按钮节点。 */
    backButton: Node;
    /** 标题文字节点（全屏页面需要连同标题栏一起隐藏）。 */
    titleLabel: Node;
    /** 内容区上沿在页面根坐标系里的 y（引导条与视窗高度都按它算）。 */
    contentTop: number;
    /** 本页布局结果（标题位置、内容区上下沿、内容帧基点）。 */
    layout: PageLayout;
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

/**
 * 真机安全区（刘海 / 手势条）换算成设计单位。
 *
 * <p>sys.getSafeAreaRect() 以设计分辨率为单位（view.getVisibleSize()），
 * 与 screen.windowSize 的物理像素不同；后者相减会把安全区算成整屏 inset。
 */
export function pageInsets(): { top: number; bottom: number; capsuleBottom: number } {
    try {
        const safe = sys.getSafeAreaRect();
        const visible = view.getVisibleSize();
        return {
            top: Math.max(0, visible.height - (safe.y + safe.height)),
            bottom: Math.max(0, safe.y),
            capsuleBottom: capsuleBottomInset(),
        };
    } catch (e) {
        return { top: 0, bottom: 0, capsuleBottom: capsuleBottomInset() };
    }
}

/**
 * 微信胶囊按钮的下沿（设计单位）。
 *
 * <p>真机用胶囊的真实位置；浏览器里没有胶囊，就按常见机型兜底
 * （约屏高 10%），这样浏览器看到的排布与真机一致——胶囊遮挡这类问题
 * 只有在按真机尺寸排版时才暴露得出来。
 */
export function capsuleBottomInset(): number {
    const visible = view.getVisibleSize();
    const fallback = Math.round(visible.height * 0.1);
    const wx = (globalThis as typeof globalThis & { wx?: {
        getMenuButtonBoundingClientRect?: () => { bottom: number };
        getWindowInfo?: () => { windowHeight: number };
        getSystemInfoSync?: () => { windowHeight: number };
    } }).wx;
    try {
        const bottom = wx?.getMenuButtonBoundingClientRect?.().bottom ?? 0;
        const height = wx?.getWindowInfo?.() ?? wx?.getSystemInfoSync?.();
        if (bottom > 0 && height && height.windowHeight >= bottom) {
            return Math.round(bottom * visible.height / height.windowHeight);
        }
    } catch {
        // 非微信环境：走兜底。
    }
    return fallback;
}

// 微信胶囊给出窗口逻辑像素，游戏 HUD 使用设计坐标。
export function menuBottomInset(): number {
    const wx = (globalThis as typeof globalThis & { wx?: {
        getMenuButtonBoundingClientRect?: () => { bottom: number };
        getWindowInfo?: () => { windowHeight: number };
        getSystemInfoSync?: () => { windowHeight: number };
    } }).wx;
    try {
        const bottom = wx?.getMenuButtonBoundingClientRect?.().bottom ?? 0;
        const height = (wx?.getWindowInfo?.() ?? wx?.getSystemInfoSync?.())?.windowHeight ?? 0;
        return bottom > 0 && height >= bottom ? bottom * view.getVisibleSize().height / height : 0;
    } catch {
        return 0;
    }
}

/**
 * 微信胶囊在右侧占的宽度（设计单位）。
 *
 * <p>真机用胶囊的真实左边界换算；浏览器里没有 wx，按 CAPSULE_FALLBACK_RATIO 预留，
 * 这样浏览器里的排布与真机一致（真机才不会被胶囊压住）。
 */
export function capsuleRightReserve(): number {
    const design = view.getVisibleSize().width || 750;
    const wx = (globalThis as typeof globalThis & { wx?: {
        getMenuButtonBoundingClientRect?: () => { left: number };
        getWindowInfo?: () => { windowWidth: number };
        getSystemInfoSync?: () => { windowWidth: number };
    } }).wx;
    try {
        const rect = wx?.getMenuButtonBoundingClientRect?.();
        const win = wx?.getWindowInfo?.() ?? wx?.getSystemInfoSync?.();
        if (rect && win && win.windowWidth > 0) {
            return capsuleSafeRightInset({
                windowWidthPx: win.windowWidth,
                designWidth: design,
                capsuleLeftPx: rect.left,
            });
        }
    } catch {
        // 非微信环境（浏览器预览）：走保守预留。
    }
    return capsuleSafeRightInset({ windowWidthPx: 0, designWidth: design });
}

export function buildFullPage(view: UIBase, title: string, onBack: () => void, fixedTop = 0): FullPage {
    const size = pageSize(view.root);
    const w = size.w;
    // 关键：根节点已铺满可视区（Boot 按 visibleSize 建 Root），布局按真实高度算。
    const layout = computePageLayout(size.h, pageInsets());

    // 底 + 背景图挂点。full 层由 UIManager 托管一张不透明底，但页面自己这张是换肤用的
    const background = rect(view.root, w, layout.height, Palette.bg, 0, 0, 'page-bg');
    // 内容底：背景素材只留标题栏以上可见，正文一律压在这层上（否则雪地/黄昏底上白字读不清）
    const contentShade = rect(view.root, w, layout.regionHeight, CONTENT_SHADE,
        0, layout.regionTop - layout.regionHeight / 2, 'page-shade');
    // 滚动视窗：矩形遮罩裁掉溢出部分，内容整体上下平移（基线 §3.5.3）。
    // 视窗节点不能挂自己的色块——遮罩会清空该节点上的 Graphics。
    const bodyHeight = layout.regionHeight - fixedTop;
    const viewport = make('viewport', view.root, w, bodyHeight);
    viewport.setPosition(0, layout.regionTop - fixedTop - bodyHeight / 2);
    // 内容帧仍是中心锚点，只是整体按布局偏移（contentBaseY），页面里的 PAGE_TOP 坐标不用改。
    const content = make('content', viewport, w, bodyHeight, 0, layout.contentBaseY - fixedTop / 2);
    const scroll = new ScrollArea(viewport, content);
    const titleBar = rect(view.root, w, TITLE_H, Palette.ink, 0, layout.titleY, 'title-bg');
    // 圆形图标返回键：不再压在标题栏九宫格框线上。
    const backButton = roundRect(view.root, 76, 48, Radius.button, Palette.silkLight, -318, layout.titleY, 'btn:back');
    iconGlyph(backButton, 'back', -10, 0, 28, Palette.gold);
    backButton.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        onBack();
    });
    const titleLabel = make('page-title', view.root, 0, 0, 0, layout.titleY);
    const titleComp = titleLabel.addComponent(Label);
    titleComp.string = title;
    titleComp.fontSize = 34;
    titleComp.lineHeight = 40;
    titleComp.color = Palette.gold;
    return {
        content, viewport, scroll, width: w - 60,
        background, contentShade, titleBar, backButton, titleLabel,
        contentTop: layout.regionTop - fixedTop,
        layout,
    };
}
