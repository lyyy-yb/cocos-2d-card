/**
 * 分区标题必须与下方内容留出净空（回归防护）。
 *
 * <p>2026-12-12 实测：武将详情页每个分区标题都被下面的卡片压住——标题下方的短金线
 * 整条被盖住，「职业与转职」那行字只剩上半截（被压掉 44%）。运行时体检报的是零问题：
 * 体检查的是文字溢出、可点区重叠与安全区，不查「标题被后画的卡片盖住」，
 * 所以这条只能靠源码门禁守住。
 *
 * <p>口径：标题块（含下方那道金线）自中心向下占 INK_SECTION_TITLE_H；
 * 标题下方的内容一律走 inkSectionContentY（净空 INK_SECTION_CLEARANCE），
 * 下一条标题一律走 inkNextTitleY（净空 INK_BLOCK_GAP）。
 */
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import {
    INK_BLOCK_GAP,
    INK_SECTION_CLEARANCE,
    INK_SECTION_TEXT_H,
    INK_SECTION_TITLE_H,
    inkNextTitleY,
    inkSectionContentY,
} from '../assets/scripts/standalone/ui/layout';

const UI_DIR = resolve(__dirname, '../assets/scripts/standalone/ui');

describe('暖墨分区标题 · 留位', () => {
    it('净空常量不得低于「看着不贴」的底线', () => {
        expect(INK_SECTION_CLEARANCE).toBeGreaterThanOrEqual(12);
        expect(INK_BLOCK_GAP).toBeGreaterThanOrEqual(12);
        // 标题块高度至少要盖住文字本身，否则标题下沿算出来是错的。
        expect(INK_SECTION_TITLE_H).toBeGreaterThanOrEqual(INK_SECTION_TEXT_H / 2);
    });

    it('标题下方的内容上沿在标题块下沿之下，并留够净空', () => {
        const titleY = 100;
        const contentH = 96;
        const contentTop = inkSectionContentY(titleY, contentH) + contentH / 2;
        const titleBottom = titleY - INK_SECTION_TITLE_H;
        expect(contentTop).toBeLessThanOrEqual(titleBottom);
        expect(titleBottom - contentTop).toBe(INK_SECTION_CLEARANCE);
    });

    it('下一条标题的文字上沿在上一块内容下沿之下', () => {
        const prevBottom = 0;
        const nextTitleTop = inkNextTitleY(prevBottom) + INK_SECTION_TEXT_H / 2;
        expect(prevBottom - nextTitleTop).toBe(INK_BLOCK_GAP);
    });

    it('武将详情页的每个分区标题都走留位函数，不再按固定步长往下减', () => {
        const src = readFileSync(join(UI_DIR, 'HeroDetailView.ts'), 'utf8');
        const parts = src.split('inkSectionTitle(').slice(1);
        expect(parts.length).toBeGreaterThan(4);
        for (const part of parts) {
            const segment = part.split('inkSectionTitle(')[0];
            const title = segment.split('\n')[0];
            expect(
                segment.includes('inkSectionContentY') || segment.includes('INK_SECTION_CLEARANCE'),
                `分区标题「${title}」下面的内容没有走留位函数，会被卡片压住`,
            ).toBe(true);
            expect(
                !/y\s*-=\s*\d/.test(segment),
                `分区标题「${title}」后面还在用 y -= 固定步长，卡片会压住标题`,
            ).toBe(true);
        }
    });

    it('武将页的网格标题与首行卡片之间也要留净空', () => {
        const src = readFileSync(join(UI_DIR, 'HeroRosterView.ts'), 'utf8');
        expect(src.includes('INK_SECTION_TITLE_H + INK_SECTION_CLEARANCE')).toBe(true);
    });
});
