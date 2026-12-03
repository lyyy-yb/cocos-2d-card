/**
 * 滚动门禁（基线 §3.5.3 / §8.2）。
 *
 * <p>「超过一屏必须真实滚动并有底部留白」是硬要求，而滚动范围靠量内容真实高度算出来。
 * 这一层把量边界 → 算区间 → 夹取拆成纯函数，所以不需要引擎就能测。
 */
import { describe, expect, it } from 'vitest';
import {
    boxVerticalSpan,
    clampOffset,
    isDragGesture,
    measureExtent,
    PlainBox,
    scrollRange,
} from '../assets/scripts/ui/widgets/ScrollMath';

/** 造一个直接子节点。 */
function box(y: number, height: number, extra: Partial<PlainBox> = {}): PlainBox {
    return {
        x: 0,
        y,
        width: 690,
        height,
        anchorX: 0.5,
        anchorY: 0.5,
        active: true,
        textHeight: 0,
        children: [],
        ...extra,
    };
}

describe('滚动 · 内容边界测量', () => {
    it('按锚点算出节点自身的上下沿', () => {
        expect(boxVerticalSpan(box(100, 64))).toEqual({ top: 32, bottom: -32 });
        // 锚点在顶：节点从原点往下占 64。
        expect(boxVerticalSpan(box(100, 64, { anchorY: 1 }))).toEqual({ top: 0, bottom: -64 });
    });

    it('高度为 0 时用文本行高兜底，不漏算文字', () => {
        const extent = measureExtent([box(200, 0, { textHeight: 34 })]);
        expect(extent.maxY).toBe(217);
        expect(extent.minY).toBe(183);
    });

    it('容器高度为 0 时仍能量到里面的文字', () => {
        const container = box(100, 0);
        container.children = [box(-40, 0, { textHeight: 30 }), box(30, 0, { textHeight: 30 })];
        const extent = measureExtent([container]);
        // 子节点相对容器原点在 -40 与 +30，容器自己位于 +100。
        expect(extent.maxY).toBe(145);
        expect(extent.minY).toBe(45);
    });

    it('隐藏的节点不计入内容高度', () => {
        const extent = measureExtent([box(100, 64), box(-900, 64, { active: false })]);
        expect(extent.minY).toBe(68);
        expect(extent.maxY).toBe(132);
    });

    it('空内容返回零边界，不产生 NaN', () => {
        expect(measureExtent([])).toEqual({ minY: 0, maxY: 0 });
    });
});

describe('滚动 · 可滚区间', () => {
    const VIEW = 1134; // 内容区高度（750×1334 设计分辨率减上下各 100）

    it('内容比视窗短时不滚动', () => {
        const range = scrollRange(VIEW, { minY: 200, maxY: 470 });
        expect(range).toEqual({ min: 0, max: 0 });
    });

    it('内容比视窗长时可以向下滚到底', () => {
        // 视窗半高 567；内容底边 -900 → 最多下滚 333。
        const range = scrollRange(VIEW, { minY: -900, maxY: 470 });
        expect(range.max).toBe(0);
        expect(range.min).toBe(-333);
    });

    it('内容顶端超出视窗顶端时允许往上滚，保证首行不被裁', () => {
        const range = scrollRange(VIEW, { minY: 400, maxY: 700 });
        expect(range.max).toBe(133);
        expect(range.min).toBe(0);
    });

    it('偏移永远被夹在合法区间内', () => {
        const range = { min: -333, max: 0 };
        expect(clampOffset(-999, range)).toBe(-333);
        expect(clampOffset(999, range)).toBe(0);
        expect(clampOffset(-120, range)).toBe(-120);
    });
});

describe('滚动 · 手势判定', () => {
    it('轻微抖动不算拖动，超过阈值才算', () => {
        expect(isDragGesture(0, 5)).toBe(false);
        expect(isDragGesture(4, 4)).toBe(false);
        expect(isDragGesture(0, 12)).toBe(true);
        expect(isDragGesture(-8, -8)).toBe(true);
    });
});
