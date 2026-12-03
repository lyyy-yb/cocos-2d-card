/**
 * 页面布局门禁（真机「上面空这么多空间」的回归防护）。
 *
 * <p>布局计算是纯函数：给它可视高度与安全区，它给出标题栏位置、内容区上下沿
 * 与内容帧基点。这里钉住三件事：
 * 1. 参考屏（750×1334）上的位置与旧版一致——不因为修长屏而把短屏搞坏；
 * 2. 长屏（1080×2400 → 可见高约 1667）上标题栏贴着安全区下缘，不再空出 260；
 * 3. 任何屏高下首行都落在内容区上沿下方 97（页面行距口径不变）。
 */
import { describe, expect, it } from 'vitest';
import {
    computePageLayout,
    CONTENT_FRAME_HALF,
    FIRST_ROW_GAP,
    PAGE_TOP,
    TITLE_CENTRE_FROM_TOP,
    TITLE_CONTENT_GAP,
    TITLE_H,
} from '../assets/scripts/standalone/ui/layout';

describe('布局 · 参考屏 750×1334', () => {
    const l = computePageLayout(1334, { top: 0, bottom: 0 });

    it('标题栏位置与旧版一致（y=545）', () => {
        expect(l.titleY).toBe(545);
    });

    it('内容区上沿与旧版一致（标题栏底边下方 50）', () => {
        expect(l.regionTop).toBe(l.titleY - TITLE_H / 2 - TITLE_CONTENT_GAP);
        expect(l.regionTop).toBe(467);
    });

    it('内容帧原点仍在页面中心下方 100（各页面 PAGE_TOP 坐标不用改）', () => {
        expect(l.regionTop - CONTENT_FRAME_HALF).toBe(-100);
        expect(l.contentBaseY).toBe(l.regionHeight / 2 - CONTENT_FRAME_HALF);
    });
});

describe('布局 · 长屏 1080×2400（可见高约 1667）', () => {
    const l = computePageLayout(1667, { top: 0, bottom: 0 });

    it('标题栏中心距屏幕顶端固定，不再留 260 的空档', () => {
        expect(l.titleY).toBe(1667 / 2 - TITLE_CENTRE_FROM_TOP);
        // 旧版标题栏写死 y=545 → 顶部空 833-545-28=260；
        // 新版标题栏中心恒在顶端下方 122（上沿 94），与参考屏一致。
        expect(l.height / 2 - l.titleY).toBe(TITLE_CENTRE_FROM_TOP);
        expect(l.height / 2 - l.titleY - TITLE_H / 2).toBe(TITLE_CENTRE_FROM_TOP - TITLE_H / 2);
    });

    it('内容区铺到屏幕底部，不留底部空档', () => {
        expect(l.regionBottom).toBe(-1667 / 2 + 16);
        expect(l.regionHeight).toBe(l.regionTop - l.regionBottom);
    });

    it('首行恒在内容区上沿下方 97', () => {
        // 首行在根坐标 = 帧原点 + PAGE_TOP
        const firstRow = (l.regionTop - CONTENT_FRAME_HALF) + PAGE_TOP;
        expect(firstRow).toBe(l.regionTop - FIRST_ROW_GAP);
    });
});

describe('布局 · 安全区', () => {
    it('刘海屏：标题栏下移到安全区之下', () => {
        const l = computePageLayout(1667, { top: 120, bottom: 60 });
        expect(l.titleY).toBe(1667 / 2 - (120 + 62));
        expect(l.regionBottom).toBe(-1667 / 2 + 16 + 60);
    });

    it('安全区不大时沿用参考屏位置', () => {
        const l = computePageLayout(1334, { top: 40, bottom: 0 });
        expect(l.titleY).toBe(545);
    });
});
