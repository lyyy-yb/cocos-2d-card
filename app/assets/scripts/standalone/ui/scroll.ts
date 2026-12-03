import { EventTouch, Label, Mask, Node, UITransform } from 'cc';
import { finishScrollTouch, scrollGesture } from '../../ui/Ui';
import {
    clampOffset,
    isDragGesture,
    measureExtent,
    OffsetRange,
    PlainBox,
    scrollRange,
} from '../../ui/widgets/ScrollMath';

/**
 * 把 Cocos 节点转成可测量的纯数据树。
 *
 * <p>Label 的 UITransform 高度要等布局结算才有值，刚重画完量到的多半是 0，
 * 所以额外带上 lineHeight 兜底（见 {@link PlainBox.textHeight}）。
 */
function toPlainBox(node: Node): PlainBox {
    const transform = node.getComponent(UITransform);
    const text = node.getComponent(Label);
    return {
        x: node.position.x,
        y: node.position.y,
        width: transform ? transform.width : 0,
        height: transform ? transform.height : 0,
        anchorX: transform ? transform.anchorX : 0.5,
        anchorY: transform ? transform.anchorY : 0.5,
        active: node.activeInHierarchy,
        textHeight: text ? text.lineHeight : 0,
        children: node.children.map(toPlainBox),
    };
}

/**
 * 功能页的纵向滚动区。
 *
 * <p>基线 §3.5.3：「超过一屏必须真实滚动并有底部留白；固定操作栏不遮最后一项；
 * 重绘不得跳回顶部。」原来所有页面都是「clear 后重画 + 固定游标」，一屏放不下的
 * 列表末项在真机上直接看不见——这一类把它补上。
 *
 * <p>做法：视窗节点带矩形遮罩（Mask）裁掉溢出部分，内容节点整体上下平移。
 * 不用引擎自带的 ScrollView，因为现有页面的内容坐标锚点在中心（PAGE_TOP = 470
 * 是「距中心往上的距离」），ScrollView 要求内容顶边对齐视窗顶边，换锚点会把
 * 探索页的网格坐标一起改掉。
 *
 * <p>拖动与点击不互相误触：拖动超过阈值后，本次触摸对应的点击会被作废
 * （见 {@link finishScrollTouch}）。
 */
export class ScrollArea {
    /** 带遮罩的视窗节点。 */
    readonly viewport: Node;
    /** 被平移的内容节点。 */
    readonly content: Node;
    private readonly mask: Mask;
    private offset = 0;
    private range: OffsetRange = { min: 0, max: 0 };
    private startOffset = 0;
    private startY = 0;
    private enabled = true;
    /** 视窗上沿在父坐标系里的 y：改高度时上沿不动，只往下收。 */
    private readonly topEdge: number;
    /** 内容帧相对视窗中心的基点：长屏上内容帧整体上移，滚动区间要跟着它算。 */
    private baseY: number;

    constructor(viewport: Node, content: Node) {
        this.viewport = viewport;
        this.content = content;
        const height = viewport.getComponent(UITransform)?.height ?? 0;
        this.topEdge = viewport.position.y + height / 2;
        this.baseY = content.position.y;
        // 遮罩会自己建一个 Graphics 并清空它，所以视窗节点上不能另有色块。
        this.mask = viewport.getComponent(Mask) ?? viewport.addComponent(Mask);
        this.mask.type = Mask.Type.GRAPHICS_RECT;
        this.bindTouch();
    }

    /** 当前是否可滚动（内容比视窗高）。 */
    get scrollable(): boolean {
        return this.enabled && this.range.min < this.range.max;
    }

    /** 当前滚动偏移。 */
    get scrollOffset(): number {
        return this.offset;
    }

    /**
     * 开关滚动。
     *
     * <p>关掉时遮罩一并停用、偏移归零：探索页的网格模式要铺满全屏，
     * 遮罩会把越界的 HUD 裁掉，那种页面用整页自己的镜头，不走列表滚动。
     */
    setEnabled(enabled: boolean): void {
        this.enabled = enabled;
        this.mask.enabled = enabled;
        if (!enabled) {
            this.setOffset(0);
            this.range = { min: 0, max: 0 };
        }
    }

    /** 内容重画后重新量高度并夹住偏移（重绘不得跳回顶部）。 */
    refresh(): void {
        if (!this.enabled) {
            return;
        }
        const viewportHeight = this.viewport.getComponent(UITransform)?.height ?? 0;
        if (viewportHeight <= 0) {
            return;
        }
        const extent = measureExtent(this.content.children.map(toPlainBox));
        this.range = scrollRange(viewportHeight, extent, this.baseY);
        this.setOffset(this.offset);
    }

    /**
     * 改视窗高度（上沿不动）。
     *
     * <p>引导条要占页面底部的一条固定高度，所以有引导时把视窗收矮一点，
     * 让内容区不被横幅盖住；可滚范围跟着重算，末项仍然够得到。
     */
    setViewportHeight(height: number): void {
        const transform = this.viewport.getComponent(UITransform);
        if (!transform || height <= 0) {
            return;
        }
        if (Math.abs(transform.height - height) < 0.5) {
            return;
        }
        const oldCentre = this.viewport.position.y;
        transform.setContentSize(transform.width, height);
        const newCentre = this.topEdge - height / 2;
        this.viewport.setPosition(this.viewport.position.x, newCentre);
        // 内容帧的世界位置不能跟着视窗中心跑：引导条出现/收起时视窗中心会移，
        // 内容必须留在原处，否则整页内容会跳一截（真机表现：酒馆资源条被裁掉）。
        this.baseY += oldCentre - newCentre;
        this.refresh();
    }

    /** 视窗当前高度。 */
    get viewportHeight(): number {
        return this.viewport.getComponent(UITransform)?.height ?? 0;
    }

    /** 直接设定偏移（会夹到合法区间）。 */
    setOffset(offset: number): void {
        this.offset = clampOffset(offset, this.range);
        this.content.setPosition(0, this.baseY + this.offset);
    }

    private bindTouch(): void {
        this.viewport.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            if (!this.enabled) {
                return;
            }
            const id = e.getID();
            if (id === null) {
                return;
            }
            scrollGesture.activeId = id;
            scrollGesture.moved = false;
            scrollGesture.suppressId = -1;
            this.startOffset = this.offset;
            this.startY = e.getUILocation().y;
        });

        this.viewport.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            if (!this.enabled) {
                return;
            }
            const id = e.getID();
            if (id === null || scrollGesture.activeId !== id) {
                return;
            }
            const dy = e.getUILocation().y - this.startY;
            if (!scrollGesture.moved && !isDragGesture(0, dy)) {
                return;
            }
            scrollGesture.moved = true;
            this.setOffset(this.startOffset + dy);
        });

        const end = (e: EventTouch): void => {
            finishScrollTouch(e.getID());
        };
        this.viewport.on(Node.EventType.TOUCH_END, end);
        this.viewport.on(Node.EventType.TOUCH_CANCEL, end);
    }
}
