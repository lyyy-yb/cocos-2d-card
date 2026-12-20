import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { Color, Mask, Node } from 'cc';
import type { Decree, EstatePlan, EstatePriority, SupplyWait } from '../domain';
import { buildings, entryPriority, EstatePlanner, priorityNames, resources } from './estatePlanner';
import type { PageParams } from './page';
import { Ink, inkButton, inkCenterText, inkPanel, inkTab } from './inkstyle';
import { ExpeditionLandscape } from './expeditionLandscape';
import { isDarkTheme, ThemeColors } from '../../ui/framework/Theme';
import { uiManager } from '../../ui/framework/UIManager';
import { SgPage, PAGE_TOP, ROUTE } from './page';
import { button, cardFrame, chip, iconGlyph, label, labelLeft, make, Palette, Radius, roundRect } from '../../ui/Ui';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { quickJumpBar, resourceName } from './components';
import { cardLines } from './layout';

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
    private planner!: EstatePlanner;
    private manual = false;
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
        const source = typeof p.from === 'object' ? p.from : undefined;
        const requested = source?.route === ROUTE.workshop || source?.route === ROUTE.quests ? source.objectId : undefined;
        this.planner = new EstatePlanner(p.session, entryPriority(p.session, requested));
        this.manual = !!p.estateMapId && !requested;
        this.notice = '';
    }

    destroy(): void {
        this.banner?.dispose();
        super.destroy();
    }

    private renderEstates(content: Node): void {
        const planner = this.planner;
        const plan = planner.preview();
        if (!plan.ok) {
            label(content, plan.message, 24, Ink.dim, 0, PAGE_TOP - 96);
            inkButton(content, '重新查看', 242, 60, 0, PAGE_TOP - 178, () => {
                this.selectEntry(this.params);
                this.governing = true;
                this.render();
            });
            return;
        }
        const { cities, lines, pending, seconds, supply, supplyBottlenecks } = plan.value.preview;
        const selected = cities.find(c => c.id === this.estateId) ?? cities.find(c => c.cleared) ?? cities[0];
        this.estateId = selected.id;
        const policies = { balanced: '均衡', civil: '民生', military: '军需' };
        const names = { silver: '商市', wood: '林场', food: '屯田', iron: '冶坊' } as Record<string, string>;
        const mode = planner.draft[selected.id] ?? selected.decree;
        const civil = resourceName(selected.civil);
        const arms = resourceName(selected.military);
        const available = this.pageLayout!.regionHeight;
        const compact = available < 1170;
        const short = available < 970;
        const height = compact ? 126 : 178;
        const step = compact ? 82 : 92;
        let y = this.renderPlan(content, plan.value, PAGE_TOP + 62);
        if (this.manual) {
            y -= height / 2;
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
                const change = planner.draft[city.id];
                const sub = city.cleared ? (change ? '拟改 · ' : '') + policies[change ?? city.decree] : '未收复';
                label(node, sub, 19, active ? white : change ? Ink.loss : Ink.dim, 0, -16);
            });
            y -= Math.ceil(cities.length / 4) * step + 8;
            const pendingMode = (v: Decree) => {
                if (!selected.cleared) {
                    uiManager.toast('请先通关' + selected.mapName);
                    return;
                }
                planner.edit(selected.id, v);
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
            y -= 116;
        }
        const half = short ? 161 : 186;
        y -= half;
        const table = inkPanel(content, 686, half * 2, 0, y, 'estate-forecast');
        labelLeft(table, '全城入仓试算', 298, 27, Ink.gold, -317, half - 44);
        for (const hours of [1, 8] as const) {
            inkTab(table, hours + ' 小时', this.planner.hours === hours, 120, 50, hours === 1 ? 116 : 256, half - 44, () => {
                this.planner.hours = hours;
                this.render();
            }, 21);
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
        const tip = seconds < planner.hours * 3600 ? '离线 ' + planner.hours + ' 小时，按仓库上限结算 ' + Math.floor(seconds / 3600) + ' 小时'
            : '按现有仓容计算，草药保障线照常生产';
        inkCenterText(table, tip, 640, 20, Ink.dim, 0, short ? -129 : -147);
        y -= half + (compact ? 44 : 56);
        const hint = Object.values(pending).some(n => n > 0) ? '待领产出已计入试算，尚未入仓' : '只看试算不会领取产出';
        inkCenterText(content, hint, 672, 20, Ink.dim, 0, y + 12);
        inkButton(content, '查看庄园生产', 328, 58, -176, y - 52, () => {
            this.governing = false;
            this.scrollToTop();
            this.render();
        });
        inkButton(content, '查看仓库', 328, 58, 176, y - 52, () => this.params.nav.openWarehouse());
    }

    private renderPlan(content: Node, plan: EstatePlan, top: number): number {
        const { preview, priority, name, shortage, blocked } = plan;
        const { changes, lines, cities, supply } = preview;
        const planner = this.planner;
        const building = buildings.find(id => id === priority);
        const resource = resources.find(id => id === priority);
        const choose = (id: EstatePriority) => {
            planner.select(id);
            this.scrollToTop();
            this.render();
        };
        const groups: Array<[string, EstatePriority]> = [
            ['城建备料', building ?? 'workshop'], ['追踪装备', 'tracked'],
            ['指定增产', resource ?? 'food'], ['全城均衡', 'balanced'],
        ];
        groups.forEach(([title, id], i) => inkTab(content, title, priority === id, 164, 54,
            (i - 1.5) * 174, top, () => choose(id), 22));
        let y = top - 44;
        const options = building ? buildings : resource ? resources : [];
        if (options.length) {
            options.forEach((id, i) => inkTab(content, priorityNames[id], priority === id, 164, 48,
                (i - 1.5) * 174, y - 20, () => choose(id), 21));
            y -= 60;
        }
        const time = (v: SupplyWait) => typeof v === 'number' ? v ? v + ' 分钟' : '已备齐'
            : v === 'limit' ? '超离线上限' : v === 'capacity' ? '仓容不足' : '另需采集';
        const notes: string[] = [];
        if (blocked) notes.push(blocked);
        else if (supply) {
            const lacks = Object.entries(shortage).map(([k,v]) => resourceName(k) + v).join('、');
            if (lacks) notes.push('计入待领后还缺 ' + lacks);
            else if (plan.needsCollection) notes.push('领取庄园产出后即可备齐。');
            const diff = typeof supply.current === 'number' && typeof supply.proposed === 'number'
                ? supply.current - supply.proposed : 0;
            const bottleneck = preview.supplyBottlenecks?.proposed.map(b => resourceName(b.key)).join('、');
            notes.push('预计备齐  ' + time(supply.current) + (changes ? ' → ' + time(supply.proposed) : '') +
                (diff ? ` · ${diff > 0 ? '提前' : '延后'} ${Math.abs(diff)} 分钟` : bottleneck ? ' · 等待' + bottleneck : ''));
        } else if (resource) {
            const line = lines.find(l => l.key === resource)!;
            notes.push(`每小时 ${line.before}${changes ? ' → ' + line.after : ''} · 只调整可增产${resourceName(resource)}的分城`);
        } else notes.push('均衡会恢复各地基础产量。想加快升级，可选城建备料。');
        if (changes) {
            const shifts = lines.filter(l => l.before !== l.after).map(l => resourceName(l.key) +
                (l.after > l.before ? ' +' : ' ') + (l.after - l.before));
            notes.push(shifts.length ? '每小时  ' + shifts.join('  ') : '全城合计时产不变');
            const towns = cities.filter(c => c.cleared && planner.draft[c.id] && planner.draft[c.id] !== c.decree);
            const text = towns.map(c => {
                const mode = planner.draft[c.id];
                return c.name + '→' + (mode === 'balanced' ? '均衡' : resourceName(mode === 'civil' ? c.civil : c.military));
            });
            for (let i = 0; i < text.length; i += 3) notes.push(text.slice(i, i + 3).join('　'));
        } else if (!blocked) notes.push('先看草案，确认后才会改变产量。');
        const rows = notes.flatMap(s => cardLines(s, 630, 21));
        const height = 152 + rows.length * 32;
        const panel = cardFrame(content, 686, height, 0, y - height / 2, { accent: Palette.gold, topRibbon: true });
        const head = height / 2 - 40;
        labelLeft(panel, name, 440, 26, Ink.gold, -316, head);
        labelLeft(panel, changes ? `草案 · ${changes} 地` : '当前安排', 168, 21, changes ? Ink.loss : Ink.dim, 162, head);
        rows.forEach((text, i) => labelLeft(panel, text, 636, 21,
            blocked && i === 0 ? Ink.loss : text.startsWith('预计') ? Ink.jade : Ink.paper, -316, head - 42 - i * 32));
        const by = -height / 2 + 46;
        const recommend = () => {
            const reason = planner.recommend();
            if (reason) { uiManager.toast(reason); return; }
            this.scrollToTop();
            this.render();
        };
        if (changes) {
            inkButton(panel, '撤回草案', 160, 54, -236, by, () => { planner.undo(); this.render(); }, 'normal', 20);
            if (!planner.automatic) inkButton(panel, '一键调配', 174, 54, -52, by, recommend, 'normal', 20);
            inkButton(panel, '确认颁行 · ' + changes + ' 地', planner.automatic ? 456 : 268, 56,
                planner.automatic ? 88 : 182, by, () => {
                    const result = planner.apply(plan);
                    if (result.ok) {
                        const gained = result.value.gained;
                        uiManager.toast(`已更新 ${changes} 地` + (Object.keys(gained).length ? ' · 入仓 ' + gainText(gained) : ''));
                    } else this.failToast(result, '颁行');
                    this.scrollToTop();
                    this.render();
                }, 'primary', 22);
        } else if (!cities.some(c => c.cleared)) {
            inkButton(panel, '前往涿郡', 628, 56, 0, by, () => this.params.nav.openExpedition('map-01'), 'primary');
        } else if ((blocked && (priority === 'tracked' || building)) || supply?.current === 0) {
            if (plan.needsCollection) inkButton(panel, '去庄园领取', 298, 56, -162, by, () => {
                this.governing = false; this.scrollToTop(); this.render();
            });
            inkButton(panel, '查看' + (building ? priorityNames[building] : '工坊'),
                plan.needsCollection ? 298 : 628, 56, plan.needsCollection ? 162 : 0, by, () => {
                const { nav, session } = this.params;
                if (building === 'warehouse') nav.openWarehouse();
                else if (building === 'tavern') nav.openTavern();
                else if (building === 'manor') { this.governing = false; this.scrollToTop(); this.render(); }
                else nav.openWorkshop(priority === 'tracked' ? session.state.trackedGoal?.blueprintId : undefined);
            }, 'primary');
        } else if (blocked || supply?.current === 'capacity') {
            inkButton(panel, '查看仓库', 628, 56, 0, by, () => this.params.nav.openWarehouse());
        } else {
            inkButton(panel, '一键调配', 628, 56, 0, by, recommend, 'primary', 24);
        }
        y -= height + 42;
        inkButton(content, this.manual ? '收起手动调配' : '手动调配 · 逐城查看', 686, 56, 0, y, () => {
            this.manual = !this.manual; this.render();
        });
        inkCenterText(content, changes ? '确认时先收旧产出 · 离开城务会放弃草案' : '只调整以后每小时的产量，换令免费',
            680, 19, Ink.dim, 0, y - 52);
        return y - 80;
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
