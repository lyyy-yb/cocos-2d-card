import { Label, Mask, Node, UITransform } from 'cc';
import { fitFontSize, estimateTextWidth, isModalMask, isScrollContentFrame, MIN_RENDER_FONT } from './auditMath';

/**
 * 运行时界面体检（F-05：静态 R-06 查不到的那部分）。
 *
 * <p>静态门禁只看源码里的固定值：按钮声明尺寸、声明字号、声明坐标。
 * 渲染之后真正发生的事它看不到：
 * - 文字被 SHRINK 缩到看不清（静态查的是声明字号，不是实际字号）；
 * - 文字溢出自己的框，压到旁边的字或卡片边上；
 * - 可点区太小、或两个可点区互相重叠；
 * - 元素越出页面安全区。
 *
 * <p>页面重画后跑一次（不是每帧），结果写进 {@link latestAudit}，并挂到
 * `globalThis.__sgAudit`：浏览器里直接读，真机上走设置页的体检入口。
 */

export interface AuditIssue {
    /** 问题类别。 */
    kind: 'text-too-small' | 'text-overflow' | 'overlap' | 'out-of-safe-area';
    /** 节点路径，便于定位。 */
    where: string;
    /** 人读的说明。 */
    detail: string;
}

/** 体检结果（页面重画后更新）。 */
export const latestAudit: {
    issues: AuditIssue[];
    at: number;
    page: string;
    /** 本次体检耗时（毫秒）——手机上也要看得住 */
    ms: number;
    /** 体检自身出错时的信息（正常为空） */
    error: string;
    /** 上一次的条数，用来避免同一页反复重画时刷屏 */
    lastCount: number;
} = { issues: [], at: 0, page: '', ms: 0, error: '', lastCount: 0 };

/** 可点区最小尺寸（与静态门禁 R-06 的 U-05 同口径）。 */
export const MIN_TOUCH_W = 88;
export const MIN_TOUCH_H = 44;
/** 文字算式在 auditMath（纯函数，可单测，需要时从那里 import）。 */
interface Box { x0: number; y0: number; x1: number; y1: number; }

/**
 * 自己算世界坐标盒子。
 *
 * <p>不用 node.worldPosition：布局这一帧还没算完，引擎给的世界坐标可能是旧的，
 * 体检就会拿旧位置报错。这里沿父链自己累加，结果只跟节点树有关，稳定可复现。
 */
function worldBox(node: Node): Box | null {
    const ut = node.getComponent(UITransform);
    if (!ut) {
        return null;
    }
    let x = 0;
    let y = 0;
    let sx = 1;
    let sy = 1;
    let cur: Node | null = node;
    while (cur) {
        x += cur.position.x * sx;
        y += cur.position.y * sy;
        sx *= cur.scale.x;
        sy *= cur.scale.y;
        cur = cur.parent;
    }
    const w = ut.width * Math.abs(sx);
    const h = ut.height * Math.abs(sy);
    return { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
}

function pathOf(node: Node): string {
    const parts: string[] = [];
    let cur: Node | null = node;
    while (cur && parts.length < 6) {
        parts.unshift(cur.name);
        cur = cur.parent;
    }
    return parts.join('/');
}

/**
 * 无固定宽度的文字（label()）在父容器里还剩多少可用宽度。
 *
 * <p>文字是居中排的：父容器宽度减去文字中心到父容器中心的距离，就是文字能占的宽度。
 */
function availableWidth(node: Node, root: Node): number {
    const parent = node.parent;
    const parentBox = parent && parent !== root ? worldBox(parent) : null;
    if (!parentBox) {
        return Number.POSITIVE_INFINITY;
    }
    const parentWidth = parentBox.x1 - parentBox.x0;
    const parentCenter = (parentBox.x0 + parentBox.x1) / 2;
    const box = worldBox(node);
    if (!box) {
        return parentWidth;
    }
    const center = (box.x0 + box.x1) / 2;
    return Math.max(0, parentWidth - 2 * Math.abs(center - parentCenter));
}

function intersects(a: Box, b: Box): boolean {
    return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

function contains(outer: Box, inner: Box): boolean {
    return outer.x0 <= inner.x0 && outer.y0 <= inner.y0 && outer.x1 >= inner.x1 && outer.y1 >= inner.y1;
}

/**
 * 祖先-后代之间是否只是「被裁剪」。
 *
 * <p>滚动视窗带 Mask，它的内容超出视窗的部分会被裁掉：看不见也点不到。
 * 那种「重叠」是裁剪关系，不是两个热区互相抢——列表末项被视窗切一半时
 * 就会误报（武将页的 roster 格、编队页的候选卡都会）。
 *
 * <p>没有 Mask 的祖先（比如可点的行里嵌一个按钮）仍然要报：那是真误触。
 */
/**
 * 节点是否被某个「在安全区内的遮罩容器」裁着。
 *
 * <p>滚动视窗带 Mask：内容超出视窗的部分会被裁掉，滚一下就能看见，
 * 所以不算「越出安全区」。长页面里放在下半屏的按钮属于这一类。
 *
 * <p>遮罩容器本身越界时不算——那时内容是真的露在屏外。
 */
function isClippedInSafeArea(node: Node, safeBox: Box): boolean {
    let parent = node.parent;
    while (parent) {
        const mask = parent.getComponent(Mask);
        if (mask) {
            const ut = parent.getComponent(UITransform);
            const box = ut ? worldBox(parent) : null;
            if (!box) return false;
            return box.x0 >= safeBox.x0 - 2 && box.x1 <= safeBox.x1 + 2
                && box.y0 >= safeBox.y0 - 2 && box.y1 <= safeBox.y1 + 2;
        }
        parent = parent.parent;
    }
    return false;
}

function isClippedPair(a: Node, b: Node): boolean {
    const pairs: Array<[Node, Node]> = [[a, b], [b, a]];
    for (const [ancestor, node] of pairs) {
        if (!ancestor.getComponent(Mask)) continue;
        let parent = node.parent;
        while (parent) {
            if (parent === ancestor) return true;
            parent = parent.parent;
        }
    }
    return false;
}

/**
 * 体检一棵节点树。
 *
 * @param root 页面根节点。
 * @param safe 页面安全区尺寸（设计单位；根节点布局未完时用这个兜底）。
 */
export function auditNodeTree(root: Node, safe: { width: number; height: number }): AuditIssue[] {
    const issues: AuditIssue[] = [];
    const safeBox: Box = {
        x0: -safe.width / 2, y0: -safe.height / 2, x1: safe.width / 2, y1: safe.height / 2,
    };
    const interactive: Array<{ node: Node; box: Box }> = [];

    const walk = (node: Node): void => {
        const ut = node.getComponent(UITransform);
        const box = ut ? worldBox(node) : null;
        const label = node.getComponent(Label);
        // 隐藏节点不参与体检：看不见的东西压不到玩家，也不该刷告警。
        if (!node.activeInHierarchy) {
            for (const child of node.children.slice()) {
                walk(child);
            }
            return;
        }

        if (label && ut && box) {
            const text = label.string ?? '';
            const size = label.fontSize;
            const need = estimateTextWidth(text, size);
            // labelLeft/labelRight 建节点时给了固定宽度；label() 建的是 0 宽节点，
            // 宽度要等引擎排版那一帧才量出来 —— 这里一律按自己的估算宽度算。
            const bounded = ut.width > 0;
            const limit = bounded ? ut.width : availableWidth(node, root);
            // 一个两个字的符号（「·」这类分隔点）压不掉，不算溢出。
            const meaningful = text.trim().length > 2;
            if (meaningful && need > limit + 1) {
                if (bounded && label.overflow === Label.Overflow.SHRINK) {
                    const eff = fitFontSize(text, limit, size);
                    if (eff < MIN_RENDER_FONT) {
                        issues.push({
                            kind: 'text-too-small',
                            where: pathOf(node),
                            detail: `「${text.slice(0, 18)}」声明 ${size} 号，实际缩到约 ${eff} 号（低于 ${MIN_RENDER_FONT}）`,
                        });
                    }
                } else {
                    issues.push({
                        kind: 'text-overflow',
                        where: pathOf(node),
                        detail: `「${text.slice(0, 18)}」约需 ${Math.round(need)} 宽，只剩 ${Math.round(limit)}，会溢出压到旁边`,
                    });
                }
            }
            // 文字不能顶出所属卡片。但小方块（图标、导航项）下面的说明文字是设计如此，
            // 不按「卡片」口径查，否则每页都会报一堆假问题。
            const parent = node.parent;
            const parentBox = parent && parent !== root ? worldBox(parent) : null;
            if (parentBox && need > 0 && (parentBox.x1 - parentBox.x0) >= 200) {
                const half = need / 2;
                const cx = (box.x0 + box.x1) / 2;
                const cy = (box.y0 + box.y1) / 2;
                // 滚动内容帧的子节点可以纵向超出它（滚动范围按子节点实际范围算），
                // 只有横向溢出才算问题：文字不能比内容帧还宽。
                const scrollFrame = parent && parent.parent ? isScrollContentFrame(parent.name, parent.parent.name) : false;
                const over = Math.max(
                    0, parentBox.x0 - (cx - half), (cx + half) - parentBox.x1,
                    scrollFrame ? 0 : parentBox.y0 - (cy - size / 2),
                    scrollFrame ? 0 : (cy + size / 2) - parentBox.y1,
                );
                if (over > 4) {
                    issues.push({
                        kind: 'text-overflow',
                        where: pathOf(node),
                        detail: `「${text.slice(0, 18)}」顶出所属卡片 ${Math.round(over)} 像素`,
                    });
                }
            }
        }

        const touchable = node.hasEventListener(Node.EventType.TOUCH_END);
        if (touchable && ut && box) {
            // 触控目标尺寸由静态门禁 R-06 管（含豁免表），这里不重复报；
            // 运行时要查的是「有效热区被别的东西抢走」——那属于重叠。
            interactive.push({ node, box });
            const outside = box.x0 < safeBox.x0 - 2 || box.x1 > safeBox.x1 + 2
                || box.y0 < safeBox.y0 - 2 || box.y1 > safeBox.y1 + 2;
            if (outside && !isModalMask(node.name) && !isClippedInSafeArea(node, safeBox)) {
                issues.push({
                    kind: 'out-of-safe-area',
                    where: pathOf(node),
                    detail: '可点区越出页面安全区',
                });
            }
        }

        for (const child of node.children.slice()) {
            walk(child);
        }
    };

    walk(root);

    const pageW = safeBox.x1 - safeBox.x0;
    const modalMaskIndices: number[] = [];
    for (let i = 0; i < interactive.length; i += 1) {
        const entry = interactive[i];
        if (isModalMask(entry.node.name) && entry.box.x1 - entry.box.x0 >= pageW - 4) {
            modalMaskIndices.push(i);
        }
    }
    const topModalIdx = modalMaskIndices.length > 0 ? modalMaskIndices[modalMaskIndices.length - 1] : -1;

    for (let i = 0; i < interactive.length; i += 1) {
        for (let j = i + 1; j < interactive.length; j += 1) {
            const a = interactive[i];
            const b = interactive[j];
            if (contains(a.box, b.box) || contains(b.box, a.box)) {
                continue;
            }
            // 祖先带 Mask（滚动视窗）时，后代超出部分是被裁掉的，不算误触。
            if (isClippedPair(a.node, b.node)) {
                continue;
            }
            // 全屏遮罩盖住整屏是本职：它本身以及被遮罩挡在底下的旧页面节点不与顶层弹窗互算误触。
            const aMask = isModalMask(a.node.name) && a.box.x1 - a.box.x0 >= pageW - 4;
            const bMask = isModalMask(b.node.name) && b.box.x1 - b.box.x0 >= pageW - 4;
            if (aMask || bMask) {
                continue;
            }
            if (topModalIdx >= 0 && ((i < topModalIdx && j > topModalIdx) || (j < topModalIdx && i > topModalIdx))) {
                continue;
            }
            if (intersects(a.box, b.box)) {
                issues.push({
                    kind: 'overlap',
                    where: `${pathOf(a.node)} ↔ ${pathOf(b.node)}`,
                    detail: '两个可点区互相重叠，可能误触',
                });
            }
        }
    }

    return issues;
}
