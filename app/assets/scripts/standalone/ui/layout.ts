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

import { estimateTextWidth } from './auditMath';
import type { GridCellView } from '../domain/types';

/** 主图、道路、缩略图与全图仅绘制同一批已揭示的格子。 */
export function revealedCells(cells: readonly GridCellView[]): GridCellView[] {
    return cells.filter(cell => cell.state !== 'unknown');
}

/** 出征物资折算摘要（与 session.startExpedition 同口径，供选图页总览与地图卡展示）。 */
export function expeditionSupplySummary(
    foodStock: number,
    rationsPerFood = 1,
    maxRations = 60,
    carryCapacity = 60,
): { foodCost: number; rations: number; steps: number; capacity: number; line: string } {
    const stock = Math.max(0, Math.floor(foodStock));
    const rate = Math.max(1, Math.floor(rationsPerFood));
    const rations = Math.min(stock * rate, maxRations);
    const foodCost = Math.ceil(rations / rate);
    return {
        foodCost,
        rations,
        steps: rations,
        capacity: carryCapacity,
        line: `库存食物 ${stock} → 出发带粮 ${rations}（约走 ${rations} 格） · 负重上限 ${carryCapacity}`,
    };
}

/** 探索格手绘图标解析：拆开伏兵/奇遇/线索，并为八图机关提供触发前后两态地标。 */
export function gridCellIconOf(cell: Pick<GridCellView, 'type' | 'taken' | 'cleared' | 'danger' | 'label'>): string | null {
    if (cell.danger) return 'sgcity-grid-ambush';
    if (cell.type === 'fireShip') {
        return cell.taken ? 'sgcity-landmark-fireship-cleared' : 'sgcity-landmark-fireship-active';
    }
    const label = cell.label ?? '';
    if (cell.type === 'quest' && label.includes('烽火')) {
        return cell.taken ? 'sgcity-landmark-beacon-lit' : 'sgcity-landmark-beacon-off';
    }
    if (cell.type === 'quest' && label.includes('水渠')) {
        return cell.taken ? 'sgcity-landmark-canal-on' : 'sgcity-landmark-canal-off';
    }
    if (cell.type === 'quest' && label.includes('粮营')) {
        return cell.taken ? 'sgcity-landmark-camp-burned' : 'sgcity-landmark-camp-active';
    }
    if ((cell.type === 'quest' || cell.type === 'hidden') && label.includes('阵眼')) {
        return cell.taken ? 'sgcity-landmark-rune-lit' : 'sgcity-landmark-rune-off';
    }
    if (cell.type === 'quest' && label.includes('药泉')) {
        return cell.taken ? 'sgcity-landmark-spring-on' : 'sgcity-landmark-spring-off';
    }
    if (cell.type === 'quest' && label.includes('星台')) {
        return cell.taken ? 'sgcity-landmark-star-lit' : 'sgcity-landmark-star-off';
    }
    if (cell.taken && ['chest', 'mine', 'herb', 'forage', 'hidden'].includes(cell.type)) return null;
    if (cell.cleared && ['battle', 'elite', 'boss'].includes(cell.type)) return null;
    const names: Record<string, string> = {
        battle: 'sgcity-grid-battle', elite: 'sgcity-grid-elite', boss: 'sgcity-grid-boss',
        event: 'sgcity-grid-event', chest: 'sgcity-grid-chest', mine: 'sgcity-grid-mine',
        herb: 'sgcity-grid-herb', forage: 'sgcity-grid-forage', hidden: 'sgcity-grid-chest',
        entry: 'sgcity-grid-entry', gate: 'sgcity-grid-entry', quest: 'sgcity-grid-clue',
        wind: 'sgcity-grid-event',
    };
    return names[cell.type] ?? null;
}

/** 选图卡高度加间距。失效的旧目标回到列表顶部。 */
export const MAP_CARD_STEP = 170;
export function mapFocusOffset(mapIds: readonly string[], focus?: string): number {
    return Math.max(0, focus ? mapIds.indexOf(focus) : 0) * MAP_CARD_STEP;
}

/** 卡片按可用宽度分行，保持连续数字/符号整体不被拆断，预留一字给句末标点，避免整段被 SHRINK 压小。 */
export function cardLines(text: string, width = 636, size = 22): string[] {
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
        const tokens = paragraph.match(/[+-]?\d[\d.,→/+%-]*|[\s\S]/g) ?? [];
        let line = '';
        let used = 0;
        for (const token of tokens) {
            const next = estimateTextWidth(token, size);
            const limit = token.length === 1 && /[。，、；！？）】]/.test(token) ? width : width - size;
            if (line && used + next > limit) {
                lines.push(line.trimEnd());
                line = '';
                used = 0;
            }
            if (!line && !token.trim()) continue;
            if (next > limit && token.length > 1 && !line) {
                for (const ch of token) {
                    const cw = estimateTextWidth(ch, size);
                    if (line && used + cw > limit) {
                        lines.push(line.trimEnd());
                        line = '';
                        used = 0;
                    }
                    line += ch;
                    used += cw;
                }
                continue;
            }
            line += token;
            used += next;
        }
        if (line) lines.push(line.trimEnd());
    }
    return lines;
}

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
    /** 微信胶囊下沿（设计单位）：标题栏要让开它，否则右上角的按钮被胶囊压住。 */
    capsuleBottom?: number;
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
 * <p>ENEMY_STAGE_Y 是敌群脚下那条地面线（内容帧坐标）：新的地面层里远处是营栅、
 * 中间是踩出来的雪路，敌人要落在雪路上，才像站在同一纵深里。
 */
export const ENEMY_STAGE_Y = -60;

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
        // 站位高度对着新的地面层：营栅在上、路径在中，敌人要站在路径上，
        // 不能压在营栅前像贴在背景上（旧值 435 是按老底图定的）。
        return { x: (col - (countInRow - 1) / 2) * 230, y: ENEMY_STAGE_Y - row * 196, scale: 1 };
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
        // 随从退到两侧并站得比前排更远（更高），首领体量更大、脚仍踩在同一条地面线上。
        out[idx] = { x: side * 279, y: ENEMY_STAGE_Y - 85 - rank * 148, scale: 0.8 };
    });
    out[bossIndex] = { x: 0, y: ENEMY_STAGE_Y - 31, scale: 1.26 };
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
 * 分区标题块的视觉高度（自标题中心向下）。
 *
 * <p>标题不是一行字：文字下方还压着一道短金线，整块自中心向下占 28 单位。
 * 排版要按这个高度留位，标题才不会被下面的卡片压住（2026-12-12 实测：
 * 武将详情页「职业与转职」被职业卡压掉 44%，金线整条被盖住）。
 */
export const INK_SECTION_TITLE_H = 28;

/**
 * 标题块下沿到下方内容的净空。
 *
 * <p>小于 10 就贴着卡片了；20 约半个行高，看着有呼吸，又不浪费纵向空间。
 */
export const INK_SECTION_CLEARANCE = 20;

/**
 * 一个内容块下沿到下一条分区标题的净空。
 */
export const INK_BLOCK_GAP = 18;

/**
 * 分区标题文字块的高度（字号 26 + 行高余量），用来算标题的上下沿。
 */
export const INK_SECTION_TEXT_H = 34;

/**
 * 标题下方的内容中心 y。
 *
 * @param titleY 标题中心 y（内容帧坐标）
 * @param contentH 下方内容块的高度
 */
export function inkSectionContentY(titleY: number, contentH: number): number {
    return titleY - INK_SECTION_TITLE_H - INK_SECTION_CLEARANCE - contentH / 2;
}

/**
 * 下一条分区标题的中心 y。
 *
 * @param prevBottom 上一个内容块的下沿 y
 */
export function inkNextTitleY(prevBottom: number): number {
    return prevBottom - INK_BLOCK_GAP - INK_SECTION_TEXT_H / 2;
}
/** 底部弹层底边到页面底端的距离（设计单位，不含安全区）。 */
export const BOTTOM_SHEET_BOTTOM_GAP = 38;

/**
 * 底部弹层（路径预览 / 扎营 / 事件 / 战斗）该放多高。
 *
 * <p>引导条挂在页面根节点、最后画，盖在内容之上：内容里的底部弹层会被它压住，
 * 玩家点不到「开始移动」——引导条本体还会吞掉落在它上面的触摸。
 * 所以引导条在时，弹层至少要抬到引导条上沿之上。
 *
 * @param pageHeight 页面可视高度（设计单位）
 * @param bottomInset 底部安全区（设计单位）
 * @param sheetHeight 弹层高度
 * @param guideTopY 引导条上沿在内容帧里的 y；没有引导条时传 null
 * @returns 弹层中心在内容帧里的 y
 */
export function bottomSheetCenterY(params: {
    pageHeight: number;
    bottomInset: number;
    sheetHeight: number;
    guideTopY: number | null;
}): number {
    const bottomY = -params.pageHeight / 2 + params.bottomInset + BOTTOM_SHEET_BOTTOM_GAP;
    const minBottom = params.guideTopY === null ? -Infinity : params.guideTopY;
    const lift = Math.max(0, minBottom - bottomY);
    return bottomY + lift + params.sheetHeight / 2;
}

/**
 * 微信胶囊在屏幕右侧占多宽（占屏宽的比例）。
 *
 * <p>真机上胶囊固定在右上角、宽约 87 逻辑像素；浏览器里没有胶囊，
 * 但布局必须按真机留出同样的位置，否则浏览器截图看着没问题、真机却被胶囊压住。
 */
export const CAPSULE_FALLBACK_RATIO = 0.24;

/**
 * 胶囊右侧要预留的宽度（设计单位）。
 *
 * @param windowWidthPx 窗口逻辑宽度（真机取 getWindowInfo 的 windowWidth）
 * @param designWidth 设计宽度（750）
 * @param capsuleLeftPx 胶囊左边界（逻辑像素）；没有就按 CAPSULE_FALLBACK_RATIO 保守预留
 */
export function capsuleSafeRightInset(params: {
    windowWidthPx: number;
    designWidth: number;
    capsuleLeftPx?: number;
}): number {
    const design = Math.max(1, params.designWidth);
    if (params.capsuleLeftPx !== undefined && params.capsuleLeftPx > 0 && params.windowWidthPx > 0) {
        const reservePx = Math.max(0, params.windowWidthPx - params.capsuleLeftPx);
        return Math.round(reservePx * design / params.windowWidthPx);
    }
    return Math.round(design * CAPSULE_FALLBACK_RATIO);
}

/**
 * 探索页右上操作列的按钮中心 x（内容帧坐标）。
 *
 * <p>这一列（全图 / 行囊 / 队伍 / 回城卷轴 / 撤退回城 / 目标）原来贴在内容帧右缘，
 * 真机上正好落在微信胶囊下面。整列要让开胶囊预留区：
 * 右缘不超过「帧右缘 − 胶囊预留 − 边距」。
 */
export function sideActionColumn(params: {
    contentWidth: number;
    capsuleReserve: number;
    buttonWidth: number;
    margin?: number;
}): number {
    // 边距留够：胶囊是硬边界，按钮压上去就点不到了（窄屏上最容易蹭到）。
    const margin = params.margin ?? 34;
    const rightEdge = params.contentWidth / 2 - params.capsuleReserve - margin;
    return Math.round(rightEdge - params.buttonWidth / 2);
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
    // 标题栏中心距屏幕顶端的距离：状态栏、微信胶囊都要躲开。
    const titleCentre = Math.max(TITLE_CENTRE_FROM_TOP, insets.top + 62, (insets.capsuleBottom ?? 0) + 40);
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

export function galleryLayout(w: number, h: number, safe: PageInsets) {
    const top = h / 2 - Math.max(safe.top, safe.capsuleBottom ?? 0) - 72;
    const bottom = -h / 2 + safe.bottom + 116;
    const height = Math.min(top - bottom, (w - 36) * 1.5);
    const center = (top + bottom) / 2;
    return { width: height * 2 / 3, height, center, controls: center - height / 2 - 58 };
}
/** 首页上下栏以安全区为边界，中间城图保留原建筑的相对坐标。 */
export function cityLayout(width: number, height: number, safe: PageInsets) {
    const scale = Math.min(width / 750, height / 1334);
    const headerY = height / 2 - Math.max(safe.top, safe.capsuleBottom ?? 0) - 48 * scale;
    const footerY = -height / 2 + safe.bottom + 63 * scale;
    return { scale, headerY, footerY };
}

/** 主城头部「领取产出」行：距信息条中心的间距 / 行半高（CityView 渲染同口径）。 */
export const CITY_CLAIM_ROW_OFFSET = 65;
export const CITY_CLAIM_ROW_HALF = 22;
/** 场景最高匾额（试炼塔）与头部行下缘之间的安全间隔（设计单位）。 */
export const CITY_PLACE_CLEARANCE = 12;
/** 试炼塔匾额在城图（1530×2720）上的锚点 y 与热区半高。 */
const TOWER_ANCHOR_Y = 577;
const TOWER_HIT_HALF = 41;

/**
 * Q4（2026-12-16 复核）：设计高度不足的屏（360×640 这类），头部「领取产出」行会压进
 * 场景最高处匾额（试炼塔）的热区——实测重叠 26 设计单位，__sgAudit 报可点区 overlap。
 * 返回场景画与全部匾额需要的整体下移量：塔匾上缘恰好让到「行下缘 - 12」。
 * 浏览器/真机的胶囊兜底（约屏高 10%）会压低头部行，短屏必触发；匾额跟着画走不脱锚。
 * 实测校准：360×640 位移 ≈ 39；390×844 ≈ 6、412×915 ≈ 1（均 <4px，肉眼不可见）。
 */
export function citySceneShift(scale: number, headerY: number, sceneH: number): number {
    const headerBottom = headerY / scale - CITY_CLAIM_ROW_OFFSET - CITY_CLAIM_ROW_HALF;
    const towerTop = sceneH * (0.5 - TOWER_ANCHOR_Y / 2720) + TOWER_HIT_HALF;
    return Math.max(0, towerTop + CITY_PLACE_CLEARANCE - headerBottom);
}

/** 居中等比铺满，短屏裁去下方近景，保留上方的关楼、星台等地标。 */
export function landscapeCover(w: number, h: number, pictureW: number, pictureH: number) {
    const scale = Math.max(w / pictureW, h / pictureH);
    const height = pictureH * scale;
    return { width: pictureW * scale, height, y: (h - height) / 2 };
}
