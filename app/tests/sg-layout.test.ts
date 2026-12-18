/**
 * 页面布局门禁（真机「上面空这么多空间」的回归防护）。
 *
 * <p>布局计算是纯函数：给它可视高度与安全区，它给出标题栏位置、内容区上下沿
 * 与内容帧基点。这里钉住三件事：
 * 1. 参考屏（750×1334）上的位置与旧版一致——不因为修长屏而把短屏搞坏；
 * 2. 长屏（1080×2400 → 可见高约 1667）上标题栏贴着安全区下缘，不再空出 260；
 * 3. 任何屏高下首行都落在内容区上沿下方 97（页面行距口径不变）。
 */
import type { GridCellView } from '../assets/scripts/standalone/domain/types';
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { estimateTextWidth } from '../assets/scripts/standalone/ui/auditMath';
import {
    cardLines,
    bottomSheetCenterY,
    BOTTOM_SHEET_BOTTOM_GAP,
    CAPSULE_FALLBACK_RATIO,
    capsuleSafeRightInset,
    expeditionSupplySummary,
    gridCellIconOf,
    CITY_CLAIM_ROW_HALF,
    CITY_CLAIM_ROW_OFFSET,
    cityLayout,
    citySceneShift,
    galleryLayout,
    landscapeCover,
    revealedCells,
    computePageLayout,
    CONTENT_FRAME_HALF,
    FIRST_ROW_GAP,
    PAGE_TOP,
    sideActionColumn,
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

describe('布局 · 底部弹层与引导条（真机「开始移动」点不到」的回归防护）', () => {
    const H = 1334;
    const SHEET_H = 210;

    it('没有引导条时，弹层位置与旧公式一致（不因为修遮挡把短屏搞坏）', () => {
        const center = bottomSheetCenterY({ pageHeight: H, bottomInset: 0, sheetHeight: SHEET_H, guideTopY: null });
        const legacy = -H / 2 + 0 + 143 + (SHEET_H - 210) / 2;
        expect(center).toBe(legacy);
        expect(center - SHEET_H / 2).toBe(-H / 2 + BOTTOM_SHEET_BOTTOM_GAP);
    });

    it('引导条在时，弹层底边抬到引导条上沿之上（按钮不会被压住）', () => {
        // 引导条上沿比弹层底边高 60：弹层必须抬至少 60 才不会被压住。
        const guideTopY = -H / 2 + BOTTOM_SHEET_BOTTOM_GAP + 60;
        const center = bottomSheetCenterY({ pageHeight: H, bottomInset: 0, sheetHeight: SHEET_H, guideTopY });
        expect(center - SHEET_H / 2).toBeGreaterThanOrEqual(guideTopY);
    });

    it('抬升量刚好够，不多抬', () => {
        const guideTopY = -H / 2 + BOTTOM_SHEET_BOTTOM_GAP + 60;
        const base = bottomSheetCenterY({ pageHeight: H, bottomInset: 0, sheetHeight: SHEET_H, guideTopY: null });
        const lifted = bottomSheetCenterY({ pageHeight: H, bottomInset: 0, sheetHeight: SHEET_H, guideTopY });
        expect(lifted - base).toBe(60);
    });

    it('引导条上沿本来就在弹层底边之下时不动弹层', () => {
        const base = bottomSheetCenterY({ pageHeight: H, bottomInset: 0, sheetHeight: SHEET_H, guideTopY: null });
        const same = bottomSheetCenterY({ pageHeight: H, bottomInset: 0, sheetHeight: SHEET_H, guideTopY: base - SHEET_H / 2 - 10 });
        expect(same).toBe(base);
    });
});

describe('布局 · 微信胶囊预留与探索页右上操作列', () => {
    it('真机按胶囊真实左边界换算成设计单位', () => {
        // 390 逻辑宽的窗口，胶囊左边界 303：右侧占 87px，750 设计宽里占 167。
        const inset = capsuleSafeRightInset({ windowWidthPx: 390, designWidth: 750, capsuleLeftPx: 303 });
        expect(inset).toBe(Math.round(87 * 750 / 390));
    });

    it('拿不到胶囊信息时按保守比例预留（浏览器与真机排布一致）', () => {
        expect(capsuleSafeRightInset({ windowWidthPx: 0, designWidth: 750 }))
            .toBe(Math.round(750 * CAPSULE_FALLBACK_RATIO));
    });

    it('右上操作列的右缘留在胶囊预留区左边（原来贴着右缘，真机上被胶囊压住）', () => {
        const reserve = capsuleSafeRightInset({ windowWidthPx: 0, designWidth: 750 });
        const center = sideActionColumn({ contentWidth: 750, capsuleReserve: reserve, buttonWidth: 120 });
        expect(center + 120 / 2).toBeLessThanOrEqual(750 / 2 - reserve);
        expect(center).toBeLessThan(295);
    });
});

describe('探索页的视野', () => {
    it('绘制道路和地标前滤掉未知格，保留相邻可走格、记忆格和受阻格', () => {
        const states = ['current', 'openable', 'unknown', 'memory', 'visible', 'blocked'] as const;
        const cells: GridCellView[] = states.map((state, x) => ({
            x, y: 1, state, type: state === 'unknown' ? 'boss' : 'plain', taken: false, cleared: false,
        }));
        expect(revealedCells(cells).map(c => c.x)).toEqual([0, 1, 3, 4, 5]);
        expect(revealedCells([cells[2]])).toEqual([]);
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

describe('武将画卷', () => {
    it.each([[750, 1667, 152, 64], [750, 1334, 104, 24], [820, 1040, 82, 0]])(
        '完整竖图和翻页按钮留在安全区 %i × %i', (w, h, capsuleBottom, bottom) => {
            const frame = galleryLayout(w, h, { top: 50, capsuleBottom, bottom });
            expect(frame.width / frame.height).toBeCloseTo(2 / 3);
            expect(frame.center + frame.height / 2 + 56).toBeLessThan(h / 2 - capsuleBottom);
            expect(frame.controls - 30).toBeGreaterThan(-h / 2 + bottom);
            expect(frame.width).toBeLessThan(w);
        },
    );
});

describe('首页安全区', () => {
    it.each([[750, 1667, 152, 64], [750, 1334, 104, 24], [820, 1180, 82, 0]])(
        '上下栏留在可操作区域 %i × %i', (width, height, capsuleBottom, bottom) => {
            const { scale, headerY, footerY } = cityLayout(width, height, { top: 50, capsuleBottom, bottom });
            expect(headerY + 38 * scale).toBeLessThan(height / 2 - capsuleBottom);
            expect(footerY - 63 * scale).toBeCloseTo(-height / 2 + bottom);
            const towerTop = height * (0.5 - 577 / 2720) + 44 * scale;
            expect(towerTop).toBeLessThan(headerY - 38 * scale);
            const warehouseBottom = height * (0.5 - 1772 / 2720) - 44 * scale;
            expect(warehouseBottom).toBeGreaterThan(footerY + 145 * scale);
        });
});

describe('主城 · 头部「领取产出」行与试炼塔匾额的让位（Q4 回归）', () => {
    const CAPSULE_RATIO = 0.1; // kit.pageInsets 浏览器兜底：约屏高 10% 的胶囊下沿

    it('360×640：塔匾让位后与头部行下缘恰好留出安全间隔（实机测量校准：重叠原为 26）', () => {
        // 浏览器 360×640 → FIXED_WIDTH 下可视设计区 750×1333，胶囊兜底 ≈133。
        const height = Math.round(750 * (640 / 360));
        const capsuleBottom = Math.round(height * CAPSULE_RATIO);
        const { scale, headerY } = cityLayout(750, height, { top: 0, bottom: 0, capsuleBottom });
        const shift = citySceneShift(scale, headerY, height / scale);
        expect(shift, '短屏必须触发让位').toBeGreaterThan(20);
        const headerBottom = headerY / scale - CITY_CLAIM_ROW_OFFSET - CITY_CLAIM_ROW_HALF;
        const towerTop = (height / scale) * (0.5 - 577 / 2720) + 41;
        // 让位量正好把塔匾上缘压到「行下缘 - 12」：不多让、不少让。
        expect(towerTop - shift).toBeCloseTo(headerBottom - 12, 5);
    });

    it.each([[390, 844], [412, 915]])(
        '%i×%i：长屏位移不超过 10 设计单位（<5px，肉眼不可见），塔匾不与头部行重叠', (w, h) => {
            const height = Math.round(750 * (h / w));
            const capsuleBottom = Math.round(height * CAPSULE_RATIO);
            const { scale, headerY } = cityLayout(750, height, { top: 0, bottom: 0, capsuleBottom });
            const shift = citySceneShift(scale, headerY, height / scale);
            expect(shift).toBeLessThan(10);
            const headerBottom = headerY / scale - CITY_CLAIM_ROW_OFFSET - CITY_CLAIM_ROW_HALF;
            const towerTop = (height / scale) * (0.5 - 577 / 2720) + 41;
            expect(towerTop - shift, '让位后不得再有重叠').toBeLessThanOrEqual(headerBottom - 12 + 1e-6);
        });
});

describe('转职与装备说明分行', () => {
    it('保留整段效果和显式换行，不靠缩小字号塞入卡片', () => {
        const effect = '4 件 · 生命低于 30% 时，为前排提供护盾并提升防御。'.repeat(3);
        for (const width of [532, 636]) {
            const lines = cardLines(effect + '\n另起一行', width);
            expect(lines.pop()).toBe('另起一行');
            expect(lines.join('').replace(/ /g, '')).toBe(effect.replace(/ /g, ''));
            expect(lines.every(line => estimateTextWidth(line, 22) <= width)).toBe(true);
        }
    });
});

describe('探索山水底图', () => {
    it.each([[375, 550], [360, 640], [390, 844], [412, 915]])('%i×%i 靠上铺满且不拉伸', (w, h) => {
        const size = landscapeCover(w, h, 546, 970);
        expect(size.y + size.height / 2).toBeCloseTo(h / 2);
        expect(size.width).toBeGreaterThanOrEqual(w - 0.001);
        expect(size.height).toBeGreaterThanOrEqual(h - 0.001);
        expect(Math.min(size.width / w, size.height / h)).toBeCloseTo(1);
        expect(size.width / size.height).toBeCloseTo(546 / 970);
    });

    it('已开放章节使用不同的本地山水画与独立的纹理标识', () => {
        const atlas = join(__dirname, '../assets/bundles/ui/atlas');
        const maps: { id: string }[] = JSON.parse(readFileSync(join(__dirname, '../../shared-config/sgcity/map.json'), 'utf8'));
        const images = new Set<string>(), textures = new Set<string>();
        for (const map of maps) {
            const name = 'bg-landscape-' + map.id;
            const file = join(atlas, name + '.jpg');
            const meta = JSON.parse(readFileSync(file + '.meta', 'utf8'));
            expect(meta.subMetas['6c48a'].displayName).toBe(name);
            textures.add(meta.subMetas['6c48a'].uuid);
            images.add(readFileSync(file, 'base64'));
        }
        expect(textures.size).toBe(maps.length);
        expect(images.size).toBe(maps.length);
    });
});

describe('探索格风险分拆与两态地标图标（M0-4）', () => {
    it('伏兵/奇遇/线索使用独立图标，烽火与火船按已触发态切换两态地标', () => {
        const ambush = gridCellIconOf({ type: 'event', taken: false, cleared: false, danger: true, label: '奇遇' });
        const event = gridCellIconOf({ type: 'event', taken: false, cleared: false, danger: false, label: '奇遇' });
        const clue = gridCellIconOf({ type: 'quest', taken: false, cleared: false, danger: false, label: '线索' });
        const beaconOff = gridCellIconOf({ type: 'quest', taken: false, cleared: false, danger: false, label: '西烽火' });
        const beaconLit = gridCellIconOf({ type: 'quest', taken: true, cleared: false, danger: false, label: '西烽火' });
        const shipActive = gridCellIconOf({ type: 'fireShip', taken: false, cleared: false, danger: false, label: '火船' });
        const shipCleared = gridCellIconOf({ type: 'fireShip', taken: true, cleared: false, danger: false, label: '火船' });

        expect(ambush).toBe('sgcity-grid-ambush');
        expect(event).toBe('sgcity-grid-event');
        expect(clue).toBe('sgcity-grid-clue');
        expect(beaconOff).toBe('sgcity-landmark-beacon-off');
        expect(beaconLit).toBe('sgcity-landmark-beacon-lit');
        expect(shipActive).toBe('sgcity-landmark-fireship-active');
        expect(shipCleared).toBe('sgcity-landmark-fireship-cleared');
        expect(new Set([ambush, event, clue, beaconOff, beaconLit, shipActive, shipCleared]).size).toBe(7);

        const gridDir = join(__dirname, '../assets/bundles/config/grid');
        for (const name of [ambush, clue, beaconOff, beaconLit, shipActive, shipCleared]) {
            const png = join(gridDir, name + '.png');
            const meta = JSON.parse(readFileSync(png + '.meta', 'utf8'));
            expect(meta.subMetas['6c48a'].displayName).toBe(name);
        }

        const lateLandmarks: Array<[Parameters<typeof gridCellIconOf>[0], string]> = [
            [{ type: 'quest', taken: false, cleared: false, danger: false, label: '北水渠' }, 'sgcity-landmark-canal-off'],
            [{ type: 'quest', taken: true, cleared: false, danger: false, label: '北水渠' }, 'sgcity-landmark-canal-on'],
            [{ type: 'quest', taken: false, cleared: false, danger: false, label: '西粮营' }, 'sgcity-landmark-camp-active'],
            [{ type: 'quest', taken: true, cleared: false, danger: false, label: '西粮营' }, 'sgcity-landmark-camp-burned'],
            [{ type: 'hidden', taken: false, cleared: false, danger: false, label: '中阵眼' }, 'sgcity-landmark-rune-off'],
            [{ type: 'hidden', taken: true, cleared: false, danger: false, label: '中阵眼' }, 'sgcity-landmark-rune-lit'],
            [{ type: 'quest', taken: false, cleared: false, danger: false, label: '西药泉' }, 'sgcity-landmark-spring-off'],
            [{ type: 'quest', taken: true, cleared: false, danger: false, label: '西药泉' }, 'sgcity-landmark-spring-on'],
            [{ type: 'quest', taken: false, cleared: false, danger: false, label: '第一星台' }, 'sgcity-landmark-star-off'],
            [{ type: 'quest', taken: true, cleared: false, danger: false, label: '第一星台' }, 'sgcity-landmark-star-lit'],
        ];
        for (const [cell, expected] of lateLandmarks) {
            expect(gridCellIconOf(cell)).toBe(expected);
            const meta = JSON.parse(readFileSync(join(gridDir, expected + '.png.meta'), 'utf8'));
            expect(meta.subMetas['6c48a'].displayName).toBe(expected);
        }
    });

    it('出征物资折算摘要按库存食物与上限计算粮草步数（M1-3）', () => {
        const full = expeditionSupplySummary(220, 1, 60, 60);
        expect(full.rations).toBe(60);
        expect(full.foodCost).toBe(60);
        expect(full.line).toContain('约走 60 格');
        expect(full.line).toContain('负重上限 60');

        const low = expeditionSupplySummary(18, 1, 60, 60);
        expect(low.rations).toBe(18);
        expect(low.foodCost).toBe(18);
        expect(low.line).toContain('约走 18 格');
    });
});
