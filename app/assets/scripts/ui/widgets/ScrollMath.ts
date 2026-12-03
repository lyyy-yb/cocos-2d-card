/**
 * 滚动测量的纯计算（不依赖 Cocos，可直接单测）。
 *
 * <p>为什么单独放一层：基线 §3.5.3 要求「超过一屏必须真实滚动并有底部留白」，
 * 但滚动范围要靠量出内容的真实高度才算得准。这一步必须与引擎解耦——
 * Cocos 节点在 vitest 里根本跑不起来，所以把「量边界 → 算区间 → 夹取」拆成纯函数，
 * 引擎侧只负责把节点转成 {@link PlainBox}。
 *
 * <p>坐标系约定：内容节点的本地坐标，锚点在中心（0.5, 0.5），
 * 因此可见范围是 [-viewportHeight/2, +viewportHeight/2]。
 * 滚动偏移是内容节点相对视窗的纵向位移：0 = 顶部，负数 = 向下滚。
 */

/** 与引擎无关的节点盒子描述。 */
export interface PlainBox {
    /** 相对父节点原点的位置。 */
    x: number;
    y: number;
    width: number;
    height: number;
    anchorX: number;
    anchorY: number;
    /** 节点是否参与渲染（隐藏节点不计入内容高度）。 */
    active: boolean;
    /** 文本节点在布局未结算时的兜底高度（Label.lineHeight）。 */
    textHeight: number;
    children: PlainBox[];
}

/** 内容在自身坐标系里的上下边界。 */
export interface Extent {
    minY: number;
    maxY: number;
}

/** 滚动偏移的合法区间。 */
export interface OffsetRange {
    min: number;
    max: number;
}

/** 拖动判定阈值（设计像素）。小于它算点击，大于它才算拖拽。 */
export const DRAG_THRESHOLD = 12;

/**
 * 单个节点自身在父坐标系里占的上下沿（考虑锚点与高度兜底）。
 *
 * <p>Label 的 UITransform 高度要等布局结算才有值，量的时候可能还是 0；
 * 这时用 {@link PlainBox.textHeight}（lineHeight）兜底，宁可略微高估也不要漏算。
 */
export function boxVerticalSpan(box: PlainBox): { top: number; bottom: number } {
    const height = box.height > 0 ? box.height : box.textHeight;
    if (height <= 0) {
        return { top: 0, bottom: 0 };
    }
    // 锚点 a：锚点在底边往上 a×h 处，所以上沿 = y + (1-a)×h，下沿 = y - a×h。
    return { top: height * (1 - box.anchorY), bottom: -height * box.anchorY };
}

/**
 * 递归累加子树在「传入节点自身坐标系」里的上下边界。
 *
 * <p>子节点的位置是相对父节点原点的，所以逐层把父偏移加上去；
 * 高度为 0 的容器节点不贡献边界，但它下面的文字仍然会被量到。
 */
export function measureExtent(boxes: PlainBox[]): Extent {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const box of boxes) {
        if (!box.active) {
            continue;
        }
        const span = boxVerticalSpan(box);
        let top = span.top;
        let bottom = span.bottom;
        if (box.children.length > 0) {
            const sub = measureExtent(box.children);
            if (sub.maxY > top) {
                top = sub.maxY;
            }
            if (sub.minY < bottom) {
                bottom = sub.minY;
            }
        }
        minY = Math.min(minY, box.y + bottom);
        maxY = Math.max(maxY, box.y + top);
    }
    if (minY === Infinity) {
        return { minY: 0, maxY: 0 };
    }
    return { minY, maxY };
}

/**
 * 视窗高度与内容上下沿已知时的滚动偏移区间。
 *
 * <p>内容比视窗短时区间收敛到 {0, 0}（不滚）；比视窗长时向下滚到内容末尾为止。
 * 内容顶端超出视窗顶端时允许往上滚一点点，保证首行不会被裁掉。
 */
export function scrollRange(viewportHeight: number, extent: Extent): OffsetRange {
    const half = viewportHeight / 2;
    return {
        min: Math.min(0, extent.minY + half),
        max: Math.max(0, extent.maxY - half),
    };
}

/** 把滚动偏移夹到合法区间。 */
export function clampOffset(offset: number, range: OffsetRange): number {
    if (offset < range.min) {
        return range.min;
    }
    if (offset > range.max) {
        return range.max;
    }
    return offset;
}

/**
 * 拖动判定：位移超过阈值才算拖拽。
 *
 * <p>基线 §8.2 要求「点击、拖拽、长按三种手势不互相误触」，
 * 所以点一下轻微抖动不能把列表拖走，拖过之后也不能再触发点击。
 */
export function isDragGesture(dx: number, dy: number, threshold = DRAG_THRESHOLD): boolean {
    return Math.abs(dx) + Math.abs(dy) >= threshold;
}
