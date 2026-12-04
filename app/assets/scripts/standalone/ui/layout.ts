/**
 * 页面布局计算（纯函数，不依赖 Cocos，可直接单测）。
 *
 * <p>真机问题「上面为啥空这么多空间」的根因：页面骨架把标题栏写死在 y=545、
 * 内容视窗固定下移 100，而标题栏与内容区的位置其实该随**可见高度**走。
 * 750×1334 的参考屏上标题栏中心距屏幕顶端 122；换成 1080×2400 真机
 * （按 750 宽换算可见高约 1667）后，标题栏还留在 545，顶部就空出约 260 设计像素。
 *
 * <p>这里把「标题栏位置 / 内容区上下沿 / 内容帧基点」一次性算清：
 * - 标题栏：中心距屏幕顶端固定（避开状态栏与微信胶囊），随可见高度平移；
 * - 内容区：标题栏底边往下 TITLE_CONTENT_GAP，底边避开手势条；
 * - 内容帧：仍是中心锚点（页面各处的 PAGE_TOP=470 是「距帧中心往上的距离」），
 *   只是整帧相对视窗中心偏移 contentBaseY，让首行恒在内容区上沿下方 FIRST_ROW_GAP。
 *   这样任何屏高下页面的行距与首行位置完全一致，且不用改任何一个页面的坐标。
 */

/** 标题栏高度（设计单位）。 */
export const TITLE_H = 56;
/** 标题栏中心距屏幕顶端的距离：避开状态栏与微信胶囊，与 750×1334 参考屏一致。 */
export const TITLE_CENTRE_FROM_TOP = 122;
/** 标题栏底边到内容区上沿的间距。 */
export const TITLE_CONTENT_GAP = 50;
/** 内容区首行距内容区上沿的间距（750×1334 参考屏的口径）。 */
export const FIRST_ROW_GAP = 97;
/** 内容区底边到屏幕底端的留白（避开home指示条与手势条）。 */
export const BOTTOM_GAP = 16;
/** 内容帧半高：PAGE_TOP=470 是「距帧中心往上的距离」，帧半高固定 567。 */
export const CONTENT_FRAME_HALF = 567;

/** 页面首行在内容帧里的坐标（与历史页面代码一致，不随屏高变化）。 */
export const PAGE_TOP = CONTENT_FRAME_HALF - FIRST_ROW_GAP;

/** 真机安全区（刘海 / 手势条），设计单位。 */
export interface PageInsets {
    top: number;
    bottom: number;
}

/** 一页的布局结果，坐标都在页面根节点里（根节点铺满可视区，中心为 0）。 */
export interface PageLayout {
    /** 页面高度（= 可视高度）。 */
    height: number;
    /** 标题栏中心 y。 */
    titleY: number;
    /** 内容区上沿 y。 */
    regionTop: number;
    /** 内容区下沿 y。 */
    regionBottom: number;
    /** 内容区高度。 */
    regionHeight: number;
    /** 内容帧相对视窗中心的基点偏移：正值表示内容帧在视窗中心之上。 */
    contentBaseY: number;
}

/**
 * 敌方舞台站位。
 *
 * <p>普通敌群：横向三列均分、多排。首领战：血量最高的那个是首领，独立舞台居中且体量更大，
 * 随从退到两侧——一眼能分出主次（真机「战斗武将太浮夸」）。
 */
export function stageEnemies(
    specs: Array<{ stats: { hp: number } }>,
    kind: 'battle' | 'elite' | 'boss',
): Array<{ x: number; y: number; scale: number }> {
    const perRow = 3;
    const grid = specs.map((_, i) => {
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const countInRow = Math.min(perRow, specs.length - row * perRow);
        return { x: (col - (countInRow - 1) / 2) * 230, y: 435 - row * 196, scale: 1 };
    });
    if (kind === 'battle' || specs.length === 0) {
        return grid;
    }
    let bossIndex = 0;
    specs.forEach((spec, i) => {
        if (spec.stats.hp > specs[bossIndex].stats.hp) bossIndex = i;
    });
    const out = grid.map(() => ({ x: 0, y: 0, scale: 1 }));
    specs.map((_, i) => i).filter((i) => i !== bossIndex).forEach((idx, k) => {
        const side = k % 2 === 0 ? -1 : 1;
        const rank = Math.floor(k / 2);
        out[idx] = { x: side * 279, y: 350 - rank * 148, scale: 0.8 };
    });
    out[bossIndex] = { x: 0, y: 404, scale: 1.26 };
    return out;
}

/**
 * 按字数折行（中文按字计）。
 *
 * <p>长说明不能一行拉出去（真机「塔玩法说明单行出屏」）：
 * 这里把一段话拆成若干行，由调用方按行高逐行画，行数即高度。
 */
export function wrapText(text: string, maxChars: number): string[] {
    const limit = Math.max(4, Math.floor(maxChars));
    const lines: string[] = [];
    let line = '';
    for (const ch of text) {
        line += ch;
        if (line.length >= limit) {
            lines.push(line);
            line = '';
        }
    }
    if (line.length > 0) {
        lines.push(line);
    }
    return lines;
}

/**
 * 算一页的布局。
 *
 * @param height 可视高度（设计单位）。
 * @param insets 真机安全区（设计单位），非真机传 0。
 */
export function computePageLayout(height: number, insets: PageInsets): PageLayout {
    const h = Math.max(900, height);
    // 标题栏中心距顶端：默认按参考屏；安全区更大时（长刘海屏）以安全区为准。
    const titleCentre = Math.max(TITLE_CENTRE_FROM_TOP, insets.top + 62);
    const titleY = h / 2 - titleCentre;
    const regionTop = titleY - TITLE_H / 2 - TITLE_CONTENT_GAP;
    const regionBottom = -h / 2 + BOTTOM_GAP + insets.bottom;
    const regionHeight = Math.max(240, regionTop - regionBottom);
    return {
        height: h,
        titleY,
        regionTop,
        regionBottom,
        regionHeight,
        contentBaseY: regionHeight / 2 - CONTENT_FRAME_HALF,
    };
}
