import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { Color, Mask, Node } from 'cc';
import type { Decree, EstateDraft, SupplyWait } from '../domain';
import type { PageParams } from './page';
import { Ink, inkButton, inkCenterText, inkPanel, inkTab } from './inkstyle';
import { ExpeditionLandscape } from './expeditionLandscape';
import { isDarkTheme, ThemeColors } from '../../ui/framework/Theme';
import { uiManager } from '../../ui/framework/UIManager';
import { SgPage, PAGE_TOP, ROUTE } from './page';
import { button, cardFrame, chip, iconGlyph, label, labelLeft, make, Palette, Radius, roundRect } from '../../ui/Ui';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { confirmOverlay, quickJumpBar, resourceName } from './components';
import { cardLines } from './layout';
import { nearestUnlockGap } from '../domain/unlock';
import type { ResourceBag } from '../domain/config';

/**
 * 资源结算清单：中文名 + 数量。
 *
 * <p>原来直接把 JSON 甩给玩家（silver:36 这种），看不懂也不知道收了什么。
 */
export function gainText(gained: Record<string, number | undefined>): string {
    const parts = Object.entries(gained)
        .filter(([, v]) => (v ?? 0) > 0)
        .map(([k, v]) => `${resourceName(k)} +${v}`);
    return parts.length > 0 ? parts.join(' · ') : '无产出';
}

/** 庄园页（P3-4）：生产线、工人分配与离线结算口径。 */
export class ManorView extends SgPage {
    private notice = '';
    private estateId = '';
    private governing = false;
    private draft: EstateDraft = {};
    private hours: 1 | 8 = 8;
    /** QX2-a：临时备料目标（工坊升级）。页内状态，离开分城恢复主动追踪，不写档。 */
    private tempTarget: 'tracked' | 'workshop' = 'tracked';
    private banner?: ExpeditionLandscape;
    private tabs?: Node;

    init(params: unknown): void {
        this.selectEntry(params as PageParams);
        super.init(params);
    }

    onShow(params?: unknown): void {
        if (params && params !== this.params) this.selectEntry(params as PageParams);
        super.onShow(params);
    }

    private selectEntry(p: PageParams): void {
        this.estateId = p.estateMapId ?? '';
        this.governing = !!p.estateMapId;
        this.draft = {};
        this.tempTarget = typeof p.from === 'object' && p.from?.route === ROUTE.workshop &&
            p.from.objectId === 'workshop' ? 'workshop' : 'tracked';
        this.notice = '';
    }

    destroy(): void {
        this.banner?.dispose();
        super.destroy();
    }

    private renderEstates(content: Node): void {
        const { session, config } = this.params;
        // QX2-a：带着缺口进城务。虎牢已通只差工坊时，可临时把备料目标切到「升级工坊」，
        // 离开恢复主动追踪；临时目标只影响本次预览，不写追踪不落档。
        const duty = nearestUnlockGap(session.state, config);
        const workshopDuty = duty?.bossOk && duty.building?.id === 'workshop' ? duty.building : null;
        let target: { name: string; cost: ResourceBag } | undefined;
        if (this.tempTarget === 'workshop' && workshopDuty) {
            const quote = session.costOf('building', 'workshop');
            if (quote.ok) target = { name: `升级工坊${workshopDuty.need}级`, cost: quote.value.cost };
        }
        const preview = session.previewEstates(this.draft, this.hours, target);
        if (!preview.ok || !preview.value.cities.length) {
            label(content, preview.ok ? '暂无分城' : preview.message, 24, Ink.dim, 0, PAGE_TOP - 96);
            inkButton(content, '重新查看', 242, 60, 0, PAGE_TOP - 178, () => { this.draft = {}; this.render(); });
            return;
        }
        const { cities, lines, pending, changes, seconds, supply, supplyBottlenecks } = preview.value;
        const selected = cities.find(c => c.id === this.estateId) ?? cities.find(c => c.cleared) ?? cities[0];
        this.estateId = selected.id;
        const policies = { balanced: '均衡', civil: '民生', military: '军需' };
        const names = { silver: '商市', wood: '林场', food: '屯田', iron: '冶坊' } as Record<string, string>;
        const mode = this.draft[selected.id] ?? selected.decree;
        const civil = resourceName(selected.civil);
        const arms = resourceName(selected.military);
        const available = this.pageLayout!.regionHeight;
        const compact = available < 1170;
        const short = available < 970;
        const height = compact ? 126 : 178;
        const step = compact ? 82 : 92;
        let y = PAGE_TOP + 94 - height / 2;
        const scene = make('estate-scene', content, 686, height, 0, y);
        scene.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
        const crop = make('estate-crop', scene, 0, 0, 0, 91);
        this.banner = new ExpeditionLandscape();
        void this.banner.mount(crop, selected.id, 686, height, isDarkTheme());
        const plate = roundRect(scene, 244, compact ? 102 : 116, 6, new Color(15, 39, 41, 211), -202, 0, 'estate-plaque');
        const seal = roundRect(plate, 45, 74, 4, new Color(181, 61, 41), -79, 0);
        const white = ThemeColors.white;
        label(seal, selected.cleared ? '属' : '未', 23, white, 0, 15);
        label(seal, selected.cleared ? '地' : '克', 23, white, 0, -15);
        label(plate, selected.name, 34, white, 27, 21);
        label(plate, selected.cleared ? '现行 · ' + policies[selected.decree] : '首通后开放', 21, white, 27, -22);
        if (supply) {
            const info = roundRect(scene, 314, 96, 6, new Color(15, 39, 41, 211), 166, 0, 'supply');
            const time = (wait: SupplyWait) => typeof wait === 'number' ? wait ? wait + ' 分钟' : '已备齐'
                : wait === 'source' ? '另需采集' : wait === 'capacity' ? '仓容不足' : '超离线上限';
            const bottlenecks = supplyBottlenecks?.proposed ?? [];
            const bottleNames = bottlenecks.map(b => resourceName(b.key)).join('、');
            const text = time(supply.current) + (supply.current !== supply.proposed ? ' → ' + time(supply.proposed) : '');
            inkCenterText(info, '备料 · ' + supply.name + (bottleNames ? `（${bottleNames}）` : ''), 294, 19, white, 0, 20);
            inkCenterText(info, text, 294, 22, new Color(162, 236, 212), 0, -18);
        }
        y -= height / 2 + step / 2 + 9;
        cities.forEach((city, i) => {
            const active = selected.id === city.id;
            const node = inkTab(content, '', active, 162, step - 10, (i % 4 - 1.5) * 174, y - step * Math.floor(i / 4), () => {
                this.estateId = city.id;
                this.render();
            });
            label(node, city.name, 24, active ? white : city.cleared ? Ink.paper : Ink.dim, 0, 16);
            const change = this.draft[city.id];
            const sub = city.cleared ? (change ? '拟改 · ' : '') + policies[change ?? city.decree] : '未收复';
            label(node, sub, 19, active ? white : change ? Ink.loss : Ink.dim, 0, -16);
        });
        y -= Math.ceil(cities.length / 4) * step + 8;
        const pendingMode = (v: Decree) => {
            if (!selected.cleared) {
                uiManager.toast('请先通关' + selected.mapName);
                return;
            }
            if (v === selected.decree) delete this.draft[selected.id];
            else this.draft[selected.id] = v;
            this.render();
        };
        const choices: Decree[] = ['balanced','civil','military'];
        const subtitles = ['保持原产量', civil + ' +' + selected.amount, arms + ' +' + selected.amount];
        choices.forEach((option, i) => {
            const active = option === mode && selected.cleared;
            const optionNode = inkTab(content, '', active, 218, 88, (i - 1) * 232, y, () => pendingMode(option));
            const place = i === 0 ? '' : ' · ' + names[i === 1 ? selected.civil : selected.military];
            label(optionNode, policies[option] + place, 24, active ? white : Ink.paper, 0, 17);
            label(optionNode, subtitles[i], 20, active ? white : Ink.dim, 0, -18);
        });
        const explanation = !selected.cleared ? '首通「' + selected.mapName + '」后可在这里调配产量'
            : mode === 'balanced' ? selected.name + '每小时可在' + civil + '和' + arms + '间调配 ' + selected.amount + '，不扣库存'
            : selected.name + '每小时    ' + (mode === 'civil' ? civil : arms) + ' +' + selected.amount + '    '
              + (mode === 'civil' ? arms : civil) + ' −' + selected.amount + '    ·    换令免费';
        inkCenterText(content, explanation, 670, 22, Ink.paper, 0, y - 79);
        const half = short ? 161 : 186;
        y -= half + (compact ? 96 : 110);
        const table = inkPanel(content, 686, half * 2, 0, y, 'estate-forecast');
        labelLeft(table, '全城入仓试算', 298, 27, Ink.gold, -317, half - 44);
        for (const hours of [1, 8] as const) {
            inkTab(table, hours + ' 小时', this.hours === hours, 100, 50, hours === 1 ? 58 : 168, half - 44, () => {
                this.hours = hours;
                this.render();
            }, 21);
        }
        if (workshopDuty) {
            // QX2-a：备料目标临时切换（虎牢已通、只差工坊时）。离开分城即恢复主动追踪。
            // 布局：8 小时页签右缘 218，chip 从 220 起，热区不重叠；短文案不缩字号。
            const useWorkshop = this.tempTarget === 'workshop';
            const targetChip = inkTab(table, '', useWorkshop, 124, 50, 282, half - 44, () => {
                this.tempTarget = useWorkshop ? 'tracked' : 'workshop';
                this.render();
            }, 18);
            label(targetChip, '备料·工坊', 18, useWorkshop ? ThemeColors.white : Ink.dim, 0, 0);
        }
        const xs = [-284, -142, 82, 268];
        const widths = [86, 178, 252, 110];
        ['资源', '时产 现→拟', '收后/不领累计', '增减'].forEach((text, i) =>
            inkCenterText(table, text, widths[i], 20, Ink.dim, xs[i], short ? 70 : 87));
        lines.forEach((line, i) => {
            const yy = short ? 30 - i * 38 : 40 - i * 45;
            if (i % 2 === 0) roundRect(table, 646, short ? 36 : 43, 5, Ink.deep, 0, yy);
            const delta = line.proposedGain - line.currentGain;
            const value = line.before === line.after ? String(line.before) : line.before + ' → ' + line.after;
            inkCenterText(table, resourceName(line.key), widths[0], 21, Ink.paper, xs[0], yy);
            inkCenterText(table, value, widths[1], 21, Ink.paper, xs[1], yy);
            // 仓容溢出只属于收后方案，不能给另一条「不领」的预测贴错标签。
            const room = line.overflow ? ' · 满仓' : '';
            const pend = pending[line.key] ?? 0;
            const afterTotal = pend + line.proposedGain;
            // QX2-c：分列「现在可收 + 之后预计 = 收后累计」与「不领累计」。
            const collectText = (pend > 0
                ? `待领${pend}+${line.proposedGain}=${afterTotal}`
                : `现在收后 +${afterTotal}`) + room;
            inkCenterText(table, collectText, widths[2], 17, line.overflow ? Ink.loss : Ink.paper, xs[2], yy + (short ? 9 : 11));
            inkCenterText(table, `不领 +${line.noCollectGain}`, widths[2], 17, Ink.dim, xs[2], yy - (short ? 9 : 11));
            inkCenterText(table, delta ? (delta > 0 ? '+' : '') + delta : '—', widths[3], 21,
                delta > 0 ? Ink.jade : delta < 0 ? Ink.loss : Ink.dim, xs[3], yy);
        });
        const tip = seconds < this.hours * 3600 ? '离线 ' + this.hours + ' 小时，按仓库上限结算 ' + Math.floor(seconds / 3600) + ' 小时'
            : '按现有仓容计算，草药保障线照常生产';
        inkCenterText(table, tip, 640, 20, Ink.dim, 0, short ? -129 : -147);
        y -= half + (compact ? 44 : 56);
        if (changes) {
            inkButton(content, '撤回草案', 208, 64, -235, y, () => { this.draft = {}; this.render(); });
            inkButton(content, '颁行政令 · ' + changes + ' 地', 448, 64, 112, y, () => {
                const detail = cities.filter(c => this.draft[c.id]).map(c =>
                    c.name + '   ' + policies[c.decree] + ' → ' + policies[this.draft[c.id]]);
                confirmOverlay(this.root, {
                    title: '确认颁行政令',
                    message: '先结清原有产出，新政令从现在起生效。',
                    detail, confirmText: '确认颁行',
                    onConfirm: () => {
                        const result = session.issueDecrees(this.draft);
                        if (!result.ok) { this.failToast(result, '颁行'); return; }
                        this.draft = {};
                        this.scrollToTop();
                        this.render();
                        const got = result.value.gained;
                        uiManager.toast('已更新 ' + changes + ' 地' + (Object.keys(got).length ? ' · 入仓 ' + gainText(got) : ''));
                    },
                });
            }, 'primary', 24);
        } else {
            inkButton(content, '查看庄园生产', 328, 62, -176, y, () => {
                this.governing = false;
                this.scrollToTop();
                this.render();
            });
            inkButton(content, '查看仓库', 328, 62, 176, y, () => this.params.nav.openWarehouse());
        }
        const hint = Object.keys(pending).length ? '已预留待领产出的仓容' : '试算不会领取资源';
        inkCenterText(content, changes ? hint + ' · 离开城务会放弃未颁行的草案' : hint + ' · 可同时调整多地', 676, 19, Ink.dim, 0, y - 62);
    }

    protected renderContent(): void {
        this.banner?.dispose();
        this.banner = undefined;
        const content = this.beginInkRender('城务', 'bg-manor-interior', 76);
        // 页签独立于滚动视窗，离开产线或试算表底部时仍能切页。
        this.tabs?.removeFromParent();
        this.tabs?.destroy();
        this.tabs = make('estate-tabs', this.root, 690, 68, 0, this.pageLayout!.regionTop - 34);
        const { session, config } = this.params;
        const count = config.maps.filter(m => m.estate && session.state.maps[m.id]?.firstCleared).length;
        const total = config.maps.filter(m => m.estate).length;
        const switchPage = (govern: boolean) => {
            if (govern === this.governing) return;
            this.governing = govern;
            this.scrollToTop();
            this.render();
        };
        inkTab(this.tabs, '庄园生产', !this.governing, 330, 62, -176, 0, () => switchPage(false), 24);
        inkTab(this.tabs, '分城经营  ' + count + '/' + total, this.governing, 330, 62, 176, 0, () => switchPage(true), 24);
        if (this.governing) {
            this.renderEstates(content);
            return;
        }
        const view = session.getManorView();
        const { nav } = this.params;
        quickJumpBar(content, [
            { label: '封地', active: true, onTap: () => undefined },
            { label: '仓库', onTap: () => nav.openWarehouse() },
            { label: '工坊', onTap: () => nav.openWorkshop() },
            { label: '出征', onTap: () => nav.openExpedition() },
        ], { y: PAGE_TOP + 42 });
        let y = PAGE_TOP - 54;
        // 升级入口进建筑页（§4.1.2：成本与产量不在主页面铺开）。
        const manorUpgradeH = buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, session.state.buildings, 'manor'), {
            y,
            ink: true,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = session.upgradeBuilding('manor');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        y -= Math.round(manorUpgradeH / 2) + 58;
        const summary = cardFrame(content, 694, 88, 0, y, {
            accent: Palette.gold,
            topRibbon: true,
            name: 'manor-summary',
        });
        const idle = Math.max(0, view.maxWorkers - view.totalWorkers);
        labelLeft(summary, `庄园 Lv.${view.level} · 仓库 Lv.${view.warehouseLevel ?? session.state.buildings.warehouse ?? 1} · 工人 ${view.totalWorkers}/${view.maxWorkers}`, 450, 22,
            Palette.gold, -318, 20);
        if (idle > 0) {
            chip(summary, `空闲 ${idle} 人可分配`, 228, 20, {
                color: Ink.deep, textColor: Palette.heal, size: 18, width: 176,
            });
        }
        labelLeft(summary, `离线收益上限 ${Math.round(view.offlineCapSeconds / 3600)} 小时 · 草药保障线不占工人`, 620, 18,
            Palette.dim, -318, -20);
        y -= 68;

        if (this.notice) {
            labelLeft(content, this.notice, 640, 20, Palette.heal, -320, y);
            y -= 42;
        }

        // 地堡2 风格 2 列 × 3 行紧凑产线宫格（5 条产线 + 第 6 格升级预览/仓库联动）
        const cellW = 338;
        const cellH = 186;
        const startY = y - cellH / 2 - 12;
        view.lines.forEach((line, i) => {
            const cx = i % 2 === 0 ? -174 : 174;
            const cy = startY - Math.floor(i / 2) * (cellH + 14);
            const ratio = line.capacity > 0 ? Math.min(1, line.stock / line.capacity) : 0;
            const full = ratio >= 0.99;
            const card = cardFrame(content, cellW, cellH, cx, cy, {
                accent: full ? Palette.gold : line.guarantee ? Palette.heal : Palette.jade,
                topRibbon: true,
                name: `manor-line:${line.key}`,
            });
            const iconBox = roundRect(card, 52, 52, Radius.avatar, ThemeColors.recessBg, -124, 48, `ml-icon:${line.key}`);
            const glyph = iconGlyph(iconBox, line.key, 0, 0, 26, Palette.gold);
            if (!line.guarantee) {
                void assetRepo.uiFrame(`res-${line.key}`).then((frame) => {
                    if (!iconBox.isValid || !frame) return;
                    attachSprite(iconBox, frame, 46, 46);
                    if (glyph.isValid) glyph.active = false;
                });
            }
            labelLeft(card, `${line.name} · ${line.workers} 人`, 210, 21, line.guarantee ? Palette.heal : Palette.text, -88, 60);
            labelLeft(card, `${line.perHourQuarters / 4}/时 · 库 ${line.stock}/${line.capacity}`, 226, 18, full ? Palette.gold : Palette.dim, -88, 30);

            const trackW = 296;
            roundRect(card, trackW, 10, 5, ThemeColors.recessBg, 0, 0, `stock-track:${line.key}`);
            if (ratio > 0) {
                const fillW = Math.max(12, Math.round(trackW * ratio));
                roundRect(card, fillW, 10, 5, full ? Palette.gold : Palette.heal,
                    -trackW / 2 + fillW / 2, 0, `stock-fill:${line.key}`);
            }
            const eta = line.hoursToCap !== null ? `满仓约 ${line.hoursToCap} 小时` : '已满仓或停产';
            labelLeft(card, eta, 200, 17, full ? Palette.gold : Palette.dim, -148, -22);

            if (!line.guarantee) {
                button(card, '− 减工', 136, 44, -76, -60, () => {
                    const next = { ...session.state.manor.workers };
                    next[line.key] = Math.max(0, (next[line.key] ?? 0) - 1);
                    const r = session.assignManorWorkers(next);
                    this.notice = r.ok ? `已调整分配，结算所得 ${gainText(r.value.gained)}` : `调整失败：${r.message}`;
                    this.render();
                }, Palette.panelLight, 19);
                button(card, '+ 增工', 136, 44, 76, -60, () => {
                    const next = { ...session.state.manor.workers };
                    next[line.key] = (next[line.key] ?? 0) + 1;
                    const r = session.assignManorWorkers(next);
                    this.notice = r.ok ? `已调整分配，结算所得 ${gainText(r.value.gained)}` : `调整失败：${r.message}`;
                    this.render();
                }, Palette.panelLight, 19);
            } else {
                const fixedTag = roundRect(card, 296, 44, Radius.chip, ThemeColors.recessBg, 0, -60);
                label(fixedTag, '固定保障线 · 自动补充草药', 18, Palette.heal);
            }
        });

        // 第 6 格：下一级产出对比 + 前往仓库入口
        const previewLines = cardLines(view.upgradePreview, 282, 17).slice(0, 3);
        const slotIdx = view.lines.length;
        const px = slotIdx % 2 === 0 ? -174 : 174;
        const py = startY - Math.floor(slotIdx / 2) * (cellH + 14);
        const previewCard = cardFrame(content, cellW, cellH, px, py, {
            fill: ThemeColors.insetBg,
            name: 'manor-upgrade-preview',
        });
        labelLeft(previewCard, '下级庄园增益', 280, 21, Palette.gold, -148, 60);
        previewLines.forEach((line, idx) => {
            labelLeft(previewCard, line, 296, 17, Palette.dim, -148, 26 - idx * 24);
        });
        button(previewCard, '查看仓库容量', 296, 44, 0, -60, () => nav.openWarehouse(), Palette.panelLight, 19);

        const bottomY = startY - Math.ceil((view.lines.length + 1) / 2) * (cellH + 14) + 34;
        button(content, '领取全部城池产出', 686, 56, 0, bottomY, () => {
            const r = session.collectProduction();
            this.notice = r.ok ? `结算 ${r.value.elapsedSeconds} 秒，获得 ${gainText(r.value.gained)}` : `领取失败：${r.message}`;
            this.render();
        }, Palette.accent, 23);
    }
}
