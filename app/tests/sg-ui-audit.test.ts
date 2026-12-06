/**
 * 运行时界面体检的纯函数部分（F-05）。
 *
 * <p>树遍历要在 Cocos 里跑（Node/UI Transform），这部分靠浏览器与真机上的
 * `globalThis.__sgAudit` 验证；这里钉住「文字会不会被缩到看不清」这条算式。
 */
import { describe, expect, it } from 'vitest';
import { estimateTextWidth, fitFontSize, isModalMask, isScrollContentFrame, MIN_RENDER_FONT } from '../assets/scripts/standalone/ui/auditMath';

describe('界面体检 · 滚动内容帧不算卡片', () => {
    it('viewport 下的 content 是滚动内容帧，纵向溢出不算问题', () => {
        expect(isScrollContentFrame('content', 'viewport')).toBe(true);
    });

    it('普通面板不是滚动内容帧，纵向溢出仍要报', () => {
        expect(isScrollContentFrame('panel', 'content')).toBe(false);
        expect(isScrollContentFrame('content', 'root')).toBe(false);
    });

    it('全屏遮罩按名字认出来（盖住整屏是本职，不算误触重叠）', () => {
        expect(isModalMask('candidate-mask')).toBe(true);
        expect(isModalMask('confirm-mask')).toBe(true);
        expect(isModalMask('btn:back')).toBe(false);
    });
});

describe('界面体检 · 文字宽度与缩放', () => {
    it('中文按字号算宽，ASCII 约 0.55 倍', () => {
        expect(estimateTextWidth('四个字啊', 20)).toBe(80);
        expect(estimateTextWidth('abcd', 20)).toBeCloseTo(44, 0);
    });

    it('多行文字按最宽的一行算（竖排牌匾不算成一行）', () => {
        expect(estimateTextWidth('试\n炼\n塔', 30)).toBe(30);
        expect(estimateTextWidth('短\n比较长的一行', 20)).toBe(120);
    });

    it('放得下就保持原字号', () => {
        expect(fitFontSize('四个字', 100, 20)).toBe(20);
    });

    it('放不下按宽度等比缩小（和 Cocos 的 SHRINK 一致）', () => {
        // 10 个字要 200 宽，框只有 100 → 字号减半。
        expect(fitFontSize('一二三四五六七八九十', 100, 20)).toBe(10);
    });

    it('缩到看不清的要能被发现（静态门禁查不出来）', () => {
        const long = '横扫千军的吕布';
        const eff = fitFontSize(long, 90, 22);
        expect(eff).toBeLessThan(MIN_RENDER_FONT);
    });
});
