import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { uiManager } from '../../ui/framework/UIManager';
import { equipProblem, gearRole, gearHint, weaponDisplay } from '../domain/weaponRules';
import { Node } from 'cc';
import { SgPage, PAGE_TOP, ROUTE, type PageParams } from './page';
import { button, label, labelLeft, Palette, panel, Radius, roundRect } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import type { ItemState } from '../domain';
import { heroStats } from '../domain/state';
import { equipmentSet } from '../domain';
import {
    affixRow,
    confirmOverlay,
    costRow,
    emptyState,
    equipIconTile,
    equipmentIconName,
    equipmentQualityColor,
    equipmentQualityName,
    missingName,
    quickJumpBar,
    resourceGap,
    resourceName,
    sectionTitle,
    setRow,
    slotName,
    statName,
} from './components';
import { Ink, inkTab } from './inkstyle';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { workshopSupply, workshopQuoteLines, sourceLabelFor } from '../domain/unlock';
import { cardLines } from './layout';


type ForgeSlotFilter = 'all' | 'weapon' | 'armor' | 'helmet' | 'leggings' | 'boots' | 'mount' | 'trinket';
const FORGE_SLOTS: Array<[ForgeSlotFilter, string]> = [
    ['all', '全部'], ['weapon', '武器'], ['armor', '防具'], ['helmet', '头盔'],
    ['leggings', '绑腿'], ['boots', '战靴'], ['mount', '战马'], ['trinket', '奇物'],
];

/**
 * 工坊页（M2）：四个工作区页签（打造 / 装备 / 强化重铸 / 道具），
 * 统一详情、比较、锁定、筛选与结果预览，不再把所有动作堆在一条长列表里。
 */
export class WorkshopView extends SgPage {
    private tab: 'forge' | 'equip' | 'enhance' | 'items' = 'forge';
    private compareIndex = 0;
    private onlySuitable = true;
    private showingResult = false;
    private keepAffix = 0;
    private slotFilter: ForgeSlotFilter = 'all';
    /** 从战后奖励入口跳入时要定位的蓝图；普通入口为空。 */
    private focusBlueprintId = '';
    /** 当前选中的配方（打造主从工作台用）。 */
    private selectedBlueprintId = '';
    /** 当前选中的装备（装备管理与强化重铸主从工作台用）。 */
    private selectedUid: string | null = null;
    /** 勾选待批量分解的装备。 */
    private checked = new Set<string>();

    init(params: unknown): void {
        const p = params as PageParams;
        this.focusBlueprintId = p.config.equipment.find(row => row.id === p.focusBlueprintId)?.id ?? '';
        this.tab = p.workshopTab ?? 'forge';
        if (p.forgeHeroUid && p.session.state.heroes[p.forgeHeroUid]) {
            if (p.workshopTab === 'enhance') this.selectedUid = p.session.state.heroes[p.forgeHeroUid].equipment.weapon ?? null;
            this.slotFilter = p.config.equipment.find(e => e.id === p.focusBlueprintId)?.slot ?? 'weapon';
        }
        super.init(params);
    }

    protected renderContent(): void {
        const content = this.beginInkRender('工坊', 'bg-workshop-interior');
        const { nav } = this.params;
        quickJumpBar(content, [
            { label: '工坊', active: true, onTap: () => undefined },
            { label: '仓库', onTap: () => nav.openWarehouse() },
            { label: '封地', onTap: () => nav.openManor() },
            { label: '名册', onTap: () => nav.openHeroRoster() },
        ], { y: PAGE_TOP + 46 });

        // 顶部常驻持有资源摘要：4 块无边线紧凑色块。
        const res = this.params.session.state.resources;
        const resEntries: Array<[string, number]> = [
            ['银两', res.silver], ['木材', res.wood], ['精铁', res.iron], ['蓝图', res.blueprint],
        ];
        const resW = (690 - 3 * 8) / 4;
        resEntries.forEach(([name, val], i) => {
            const rx = -345 + resW / 2 + i * (resW + 8);
            const cell = roundRect(content, resW, 46, Radius.button, Palette.panel, rx, PAGE_TOP - 8, `ws-res:${i}`);
            label(cell, `${name}  ${val}`, 18, Palette.gold, 0, 0);
        });
        const tabs: Array<[typeof this.tab, string]> = [
            ['forge', '打造'], ['equip', '装备'], ['enhance', '强化重铸'], ['items', '道具'],
        ];
        const tabW = (690 - 3 * 12) / 4;
        let x = -345 + tabW / 2;
        for (const [key, text] of tabs) {
            inkTab(content, text, this.tab === key, tabW, 48, x, PAGE_TOP - 62, () => {
                this.tab = key;
                this.scrollToTop();
                this.render();
            }, 21);
            x += tabW + 12;
        }
        const upgradeH = buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, this.params.session.state.buildings, 'workshop'), {
            y: PAGE_TOP - 144,
            ink: true,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = this.params.session.upgradeBuilding('workshop');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        let y = PAGE_TOP - 144 - Math.round(upgradeH / 2) - 34;
        if (this.tab === 'forge') {
            const { session, config } = this.params;
            const tracked = session.getTrackedGoalView();
            const recipeId = this.focusBlueprintId || (tracked && !tracked.done ? tracked.blueprintId : '');
            if (recipeId) {
                for (const text of workshopQuoteLines(session, config, recipeId)) {
                    for (const line of cardLines(text, 678, 20)) {
                        labelLeft(content, line, 690, 20, Palette.gold, -345, y);
                        y -= 30;
                    }
                }
            }
        }
        const credit = this.params.session.state.enhancementRefund;
        if (credit) {
            y -= 14;
            button(content, `领取旧强化补偿 · 银两 ${credit.silver} · 精铁 ${credit.iron}`, 650, 52, 0, y, () => {
                const r = this.params.session.claimEnhancementRefund();
                if (!r.ok) this.failToast(r, '领取');
                this.render();
            }, Palette.accent, 21);
            y -= 80;
        }
        if (this.tab !== 'forge') y -= this.inlineGuide(content, y + 16);
        if (this.tab === 'forge') y = this.renderForge(content, y);
        else if (this.tab === 'equip') y = this.renderEquip(content, y);
        else if (this.tab === 'enhance') y = this.renderEnhance(content, y);
        else y = this.renderItems(content, y);
    }

    private craft(id: string, formHint?: string): void {
        if (this.showingResult) return;
        const { session, config, nav } = this.params;
        const row = config.equipment.find(e => e.id === id);
        if (!row) return;
        const result = session.forge(id);
        this.params.audio.sfx(result.ok ? 'material' : 'click');
        if (!result.ok) { this.failToast(result, '打造'); return; }
        session.ackGuide('workshop');
        const item = result.value;
        this.selectedUid = item.uid;
        this.keepAffix = 0;
        const affixes = (item.affixes ?? []).map(a => statName(a.stat) + '+' + a.value);
        // 常规打造（白/蓝/紫/橙）取消阻塞弹窗，用顶部 Toast + 选品联动实现零打断连贯打造；高阶红/彩神装保留仪式弹层。
        if (row.quality < 5) {
            this.render();
            uiManager.toast(`打造完成 · ${row.name}${affixes.length ? `（${affixes.join(' ')}）` : ''} 已入库`);
            return;
        }
        this.showingResult = true;
        const cost = Object.entries(row.forgeCost).filter(([,n]) => n).map(([k,n]) => resourceName(k) + ' ' + n);
        const hint = formHint || gearHint(row);
        const stats = Object.entries(row.stats).filter(([,n]) => n).map(([k,n]) => statName(k) + '+' + n);
        this.render();
        confirmOverlay(this.root, {
            title: '神兵落成 · ' + row.name,
            message: equipmentQualityName(row.quality) + ' · ' + slotName(row.slot) + '已入背包' + (hint ? '  ·  ' + hint : ''),
            detail: ['基础  ' + stats.join('   '), affixes.length ? '词条  ' + affixes.join('   ') : '', '消耗  ' + cost.join('   ')].filter(Boolean),
            cancelText:'继续打造', confirmText:'查看装备',
            onCancel: () => { this.showingResult = false; },
            onConfirm: () => {
                this.showingResult = false;
                this.focusBlueprintId = '';
                this.tab = 'equip';
                this.scrollToTop();
                this.render();
                nav.openEquipmentDetail({itemUid:item.uid,from:'workshop'});
            },
        });
    }

    private renderForge(parent: Node, y0: number): number {
        const { session, config } = this.params;
        const state = session.state;
        let y = y0;
        const supply = workshopSupply(session, config);
        if (supply) {
            const { cityId, text } = supply;
            if (cityId) y -= 14;
            labelLeft(parent, text, cityId ? 520 : 680, 20, Palette.gold, -340, y);
            if (cityId) button(parent, '去备料', 138, 52, 268, y, () =>
                this.params.nav.openManor(cityId, { route: ROUTE.workshop, objectId: 'workshop' }), Palette.panelLight, 21);
            y -= cityId ? 60 : 44;
        }
        const team = state.formation.filter((id): id is string => !!id && !!state.heroes[id]);
        if (team.length && this.slotFilter === 'all' && !this.focusBlueprintId && !state.maps['map-03']?.firstCleared) {
            const hero = state.heroes[team[this.compareIndex % team.length]];
            const current = heroStats(state, config, hero);
            const card = panel(parent, 690, 294, 0, y - 118);
            labelLeft(card, (session.getHeroDetail(hero.uid)?.name ?? '武将') + ' · 与当前穿戴比（不计新词条）', 496, 22, Palette.jade, -322, 106);
            button(card, '切换武将', 150, 48, 248, 106, () => { this.compareIndex++; this.render(); }, Palette.panelLight, 20);
            const profile = config.heroes.find(h => h.id === hero.heroId)!;
            const cloth = gearRole(profile).armor === 'cloth';
            const set = profile.jobId === 'bow' ? 'youlie' : cloth ? 'renxin' : 'yiyong';
            [cloth ? 'eq-01-cloth' : 'eq-01-ar','m8-' + set + '-armor','eq-01-se'].forEach((id,i) => {
                const row = config.equipment.find(e => e.id === id);
                if (!row || !state.knownBlueprintIds.includes(id)) return;
                const old = state.items[hero.equipment[row.slot] ?? ''];
                const prior = config.equipment.find(e => e.id === old?.blueprintId);
                const preview = { ...state, items: { ...state.items, sample: {uid:'sample',blueprintId:id,enhanceLevel:0,affixes:[]} } };
                const stats = heroStats(preview, config, { ...hero, equipment:{...hero.equipment,[row.slot]:'sample'} });
                const delta = (key: keyof typeof stats) => {
                    const change = stats[key] - current[key];
                    return change > 0 ? '+' + change : String(change);
                };
                const lineY = 51 - i * 68;
                const cost = `${row.forgeCost.silver ?? 0} 银 ${row.forgeCost.iron ?? 0} 铁`;
                labelLeft(card, row.name + ' · ' + cost + ' · ' + (prior ? '换下' + prior.name : '空位'), 480, 20, Palette.text, -322, lineY);
                labelLeft(card, `生命${delta('hp')}　攻${delta('atk')}　防${delta('def')}　速${delta('spd')}`, 485, 19, Palette.dim, -322, lineY-27);
                button(card, '看配方', 140, 48, 248, lineY-10, () => { this.focusBlueprintId = id; this.render(); }, Palette.panelLight, 20);
            });
            y -= 321;
        }
        y -= this.inlineGuide(parent, y + 12);
        labelLeft(parent, '蓝图（品质受工坊等级限制，按部位筛选）', 690, 21, Palette.dim, -345, y);
        y -= 44;
        // 部位筛选两排 4 列，避免 20+ 张蓝图平铺难找。
        FORGE_SLOTS.forEach(([key, text], idx) => {
            const col = idx % 4;
            const rowIdx = Math.floor(idx / 4);
            const sx = -258 + col * 172;
            const sy = y - rowIdx * 52;
            inkTab(parent, text, this.slotFilter === key, 162, 44, sx, sy, () => {
                this.slotFilter = key;
                this.focusBlueprintId = '';
                this.scrollToTop();
                this.render();
            }, 19);
        });
        y -= 126;
        // 武器和防具默认展示当前武将可用的配方，保留全览用于提前备装。
        // Creator 会把集合展开编译成数组拼接，显式用 Array.from 取得每个武将编号。
        const smiths = Array.from(new Set([this.params.forgeHeroUid, ...team, ...Object.keys(state.heroes)]
            .filter((uid): uid is string => !!uid && !!state.heroes[uid])));
        const owner = state.heroes[smiths[this.compareIndex % smiths.length]];
        const selected = owner && config.heroes.find(h => h.id === owner.heroId);
        const filtering = selected && (['weapon','armor','helmet','leggings','boots'].includes(this.slotFilter)
            || (this.slotFilter === 'mount' && !!this.params.forgeHeroUid));
        if (selected && filtering) {
            const role = gearRole(selected);
            const armor = role.armor === 'iron' ? '铁甲' : '布衣';
            labelLeft(parent, selected.name + ' · ' + role.job + ' · ' + role.name + ' · ' + armor, 378, 20, Palette.jade, -340, y + 4);
            button(parent, '切换武将', 144, 46, 106, y + 4, () => {
                this.compareIndex = (this.compareIndex + 1) % smiths.length;
                this.onlySuitable = true;
                this.render();
            }, Palette.panelLight, 19);
            button(parent, this.onlySuitable ? '显示全部' : '只看适用', 144, 46, 265, y + 4, () => {
                this.onlySuitable = !this.onlySuitable;
                this.render();
            }, Palette.panelLight, 19);
            y -= 76;
        }
        const fit = filtering && this.onlySuitable ? selected : undefined;
        const focusKnown = this.focusBlueprintId && state.knownBlueprintIds.indexOf(this.focusBlueprintId) >= 0;
        if (focusKnown) {
            const focusName = config.equipment.find((e) => e.id === this.focusBlueprintId)?.name ?? '奖励蓝图';
            const owned = this.firstItemOfBlueprint(this.focusBlueprintId);
            const who = owned && this.wearerOf(owned);
            const hint = who ? '已穿戴，可改选防具' : owned ? '已有成品，点详情试穿' : '已学会配方';
            labelLeft(parent, `${focusName} · ${hint}`, 515, 21, Palette.gold, -345, y);
            if (owned) this.itemDetailButton(parent, owned, 267, y);
            y -= 76;
        }
        // 奖励入口跳入时把目标蓝图提前，避免玩家在长列表里再找一遍。
        const orderedIds = focusKnown
            ? [this.focusBlueprintId, ...state.knownBlueprintIds.filter((id) => id !== this.focusBlueprintId)]
            : state.knownBlueprintIds;
        const rawIds = this.slotFilter === 'all'
            ? orderedIds
            : orderedIds.filter((id) => config.equipment.find((e) => e.id === id)?.slot === this.slotFilter);
        const blueprintIds = rawIds.filter((id) => {
            const row = config.equipment.find((e) => e.id === id);
            return !!row && (!fit || !equipProblem(config, fit.id, row));
        });
        if (!blueprintIds.includes(this.selectedBlueprintId)) {
            this.selectedBlueprintId = (focusKnown && blueprintIds.includes(this.focusBlueprintId))
                ? this.focusBlueprintId
                : (blueprintIds[0] ?? '');
        }

        // 七雄风上预览台：展示当前选中蓝图的大图、基础数值、所需材料与一键打造 CTA
        const selRow = config.equipment.find((e) => e.id === this.selectedBlueprintId);
        if (selRow) {
            const stageH = 216;
            const stageY = y - stageH / 2 + 24;
            const stage = panel(parent, 694, stageH, 0, stageY, 'forge-stage');
            const view = session.costOf('forge', selRow.id);
            const missing = view.ok ? view.value.missing : {};
            const locked = Object.keys(missing).length > 0;
            const focused = selRow.id === this.focusBlueprintId;
            const form = fit && weaponDisplay(fit, selRow, owner?.slotLevels?.weapon);
            const qColor = equipmentQualityColor(selRow.quality);
            const iconBox = roundRect(stage, 114, 114, Radius.avatar, ThemeColors.recessBg, -264, 24, `stage-bp-icon:${selRow.id}`);
            void assetRepo.uiFrame(equipmentIconName(selRow.slot, form || selRow.name)).then((frame) => {
                if (iconBox.isValid && frame) attachSprite(iconBox, frame, 108, 108);
            });
            const help = fit && form && form !== selRow.name ? fit.name + '用' + form : gearHint(selRow);
            const setText = (help ? ' · ' + help : '') + (selRow.setId ? ' · ' + equipmentSet(selRow.setId)[0] : '');
            labelLeft(stage, `${focused ? '【定位】' : ''}${selRow.name}（${slotName(selRow.slot)} · ${equipmentQualityName(selRow.quality)}${setText}）`,
                492, 23, focused ? Palette.jade : qColor, -186, 68);
            const statLine = Object.entries(selRow.stats).filter(([, v]) => (v ?? 0) > 0)
                .map(([k, v]) => `${statName(k)} +${v}`).join('   ') || '查看成品详情';
            labelLeft(stage, `基础属性：${statLine}`, 492, 20, Palette.text, -186, 30);
            if (locked) {
                resourceGap(stage, missing, { x: 44, y: -10, width: 492 });
            } else {
                costRow(stage, selRow.forgeCost, { x: 44, y: -10, width: 492 });
            }
            const action = missing.qualityLocked ? '工坊等级不足' : locked ? '材料不足' : '立即打造';
            button(stage, action, 224, 50, 214, -64, () => {
                this.craft(selRow.id, help);
            }, locked ? Palette.panelLight : Palette.accent, 21);
            const ownSel = this.firstItemOfBlueprint(selRow.id);
            if (ownSel) {
                button(stage, '看已有成品', 164, 50, -100, -64, () => {
                    this.params.nav.openEquipmentDetail({ itemUid: ownSel, from: 'workshop' });
                }, Palette.panelLight, 19);
            }
            y -= stageH + 16;
        }

        // 下方 4 列装备图纸宫格：点击任一格子即更新上方工作台
        if (blueprintIds.length) {
            sectionTitle(parent, `可选图纸 · ${blueprintIds.length} 张（点击切换配方）`, { y: y - 4 });
            y -= 104;
            blueprintIds.forEach((blueprintId, i) => {
                const row = config.equipment.find((e) => e.id === blueprintId)!;
                const view = session.costOf('forge', blueprintId);
                const missing = view.ok ? view.value.missing : {};
                const locked = Object.keys(missing).length > 0;
                const form = fit && weaponDisplay(fit, row, owner?.slotLevels?.weapon);
                const cx = (i % 4 - 1.5) * 175;
                const cy = y - Math.floor(i / 4) * 168;
                equipIconTile(parent, {
                    itemUid: blueprintId,
                    slot: row.slot,
                    name: form || row.name,
                    quality: row.quality,
                    selected: blueprintId === this.selectedBlueprintId,
                    badgeRight: blueprintId === this.focusBlueprintId ? '定位' : locked ? '缺料' : '可造',
                    x: cx,
                    y: cy,
                    onTap: () => {
                        this.selectedBlueprintId = blueprintId;
                        this.render();
                    },
                });
            });
            y -= Math.ceil(blueprintIds.length / 4) * 168 + 8;
        }
        y = this.renderColorGear(parent, y, fit?.id);
        // 展示未解锁的常规蓝图预览（按七槽各取前排代表，方便玩家查看装备立绘与掉落来源）。
        const knownSet = new Set(state.knownBlueprintIds);
        const previews = config.equipment
            .filter((e) => !knownSet.has(e.id) && !e.unique && e.quality < 6 && !e.ownerHeroId &&
                (this.slotFilter === 'all' || e.slot === this.slotFilter) && (!fit || !equipProblem(config, fit.id, e)))
            .slice(0, 8);
        if (previews.length > 0) {
            y -= 18;
            sectionTitle(parent, '待解锁蓝图预览（探索首通或试炼塔掉落）', { y });
            y -= 74;
            for (const row of previews) {
                panel(parent, 690, 86, 0, y);
                const iconBox = roundRect(parent, 66, 66, Radius.avatar, ThemeColors.recessBg, -296, y, `prev-icon:${row.id}`);
                const name = fit ? weaponDisplay(fit, row) : row.name;
                this.skinNode(iconBox, equipmentIconName(row.slot, name));
                labelLeft(parent, `${name}（${slotName(row.slot)} · ${equipmentQualityName(row.quality)}）`,
                    460, 22, equipmentQualityColor(row.quality), -250, y + 18);
                const srcName = sourceLabelFor(config, row);
                labelLeft(parent, `来源：${srcName}`, 460, 19, Palette.dim, -250, y - 16);
                label(parent, '未解锁', 19, Palette.dim, 265, y);
                y -= 96;
            }
        }
        return y;
    }

    /**
     * 彩色专属区（总表 §6）：绝世/封神的绑定武器与战马，只能打造。
     * 条件不满足也列出来，并把「还差什么」写清楚，玩家不用去查攻略。
     */
    private renderColorGear(parent: Node, y0: number, heroId?: string): number {
        const { session, config } = this.params;
        const state = session.state;
        const ownedHeroIds = new Set(Object.values(state.heroes).map((h) => h.heroId));
        const colorGears = config.equipment.filter((e) => e.quality >= 6 && !!e.ownerHeroId && ownedHeroIds.has(e.ownerHeroId)
            && (!heroId || heroId === e.ownerHeroId) && (this.slotFilter === 'all' || this.slotFilter === e.slot));
        if (colorGears.length === 0) return y0;
        let y = y0;
        sectionTitle(parent, '彩色专属（绑定武将，只能打造）', { y });
        y -= 82;
        const resourceIds = ['silver', 'food', 'wood', 'iron', 'blueprint', 'herb', 'essence'];
        for (const gear of colorGears) {
            const cond = gear.unlockCondition ?? {};
            const needWorkshop = cond.workshopLevel ?? 1;
            const needRank = cond.professionRank ?? 1;
            const ownerName = config.heroes.find((h) => h.id === gear.ownerHeroId)?.name ?? '专属武将';
            const owner = Object.values(state.heroes).find((h) => h.heroId === gear.ownerHeroId);
            const view = session.costOf('forge', gear.id);
            const missing = view.ok ? view.value.missing : {};
            const lack = resourceIds.filter((k) => (missing[k] ?? 0) > 0);
            const owned = state.ownedUniqueEquipment.indexOf(gear.equipmentId ?? gear.id) >= 0;
            const storyId = gear.unlockCondition?.signatureUnlockId;
            const storyDone = !storyId || state.signatureUnlocks.indexOf(storyId) >= 0;
            const storyName = storyId?.replace(/^story:/, '') ?? '';
            const workshopOk = state.buildings.workshop >= needWorkshop;
            const rankOk = (owner?.professionRank ?? 0) >= needRank;
            const canForge = !owned && storyDone && workshopOk && rankOk && lack.length === 0;
            panel(parent, 690, 112, 0, y);
            const iconBox = roundRect(parent, 76, 76, Radius.avatar, ThemeColors.recessBg, -294, y, `sig-icon:${gear.id}`);
            this.skinNode(iconBox, equipmentIconName(gear.slot, gear.name));
            labelLeft(parent, `${gear.name}（${slotName(gear.slot)} · ${equipmentQualityName(gear.quality)} · ${ownerName}专属）`, 440, 22, equipmentQualityColor(gear.quality), -246, y + 32);
            if (gear.description) {
                labelLeft(parent, gear.description, 440, 18, Palette.dim, -246, y + 4);
            }
            let status: string;
            let statusColor = Palette.dim;
            if (owned) status = '已拥有：同款彩色专属不可重复打造';
            else if (!storyDone) status = `专属剧情《${storyName}》尚未解锁`;
            else if (!workshopOk) status = `还差：工坊 ${needWorkshop} 级（当前 ${state.buildings.workshop} 级）`;
            else if (!rankOk) status = `还差：${ownerName} 完成 ${needRank} 阶转职（当前 ${owner?.professionRank ?? 0} 阶）`;
            else if (lack.length > 0) status = `材料不足：${lack.map((k) => missingName(k)).join('、')}`;
            else { status = '条件齐备，可以打造'; statusColor = Palette.heal; }
            labelLeft(parent, status, 440, 19, statusColor, -246, y - 26);
            button(parent, owned ? '已拥有' : (canForge ? '打造' : '未达成'), 110, 44, 250, y + 6, () => {
                if (!canForge) {
                    this.failToast({ ok: false, message: status }, '打造');
                    return;
                }
                this.craft(gear.id);
            }, canForge ? Palette.accent : Palette.panelLight, 21);
            y -= 114;
        }
        return y;
    }

    private renderEquip(parent: Node, y0: number): number {
        const { session, config } = this.params;
        const state = session.state;
        let y = y0;
        const items = Object.values(state.items);
        if (items.length === 0) {
            emptyState(parent, '背包为空：先去「打造」页签做一件装备，或去探索拿图纸残页。', {
                y: y - 20, action: '去打造', onAction: () => { this.tab = 'forge'; this.render(); },
                actionSkin: 'btn-primary', skin: (n, name) => this.skinNode(n, name),
            });
            return y - 200;
        }
        if (!items.some((it) => it.uid === this.selectedUid)) {
            this.selectedUid = items[0].uid;
        }
        const activeItem = items.find((it) => it.uid === this.selectedUid) ?? items[0];
        const activeRow = config.equipment.find((e) => e.id === activeItem.blueprintId);
        if (activeRow) {
            const wearer = this.wearerOf(activeItem.uid);
            const owner = wearer && config.heroes.find((h) => h.id === state.heroes[wearer].heroId);
            const enhanceLv = wearer && activeRow.quality ? state.heroes[wearer].slotLevels?.[activeRow.slot] ?? 0 : 0;
            const protectedReason = this.protectReason(activeItem);
            const stageH = 204;
            const stageY = y - stageH / 2 + 24;
            const stage = panel(parent, 694, stageH, 0, stageY, 'equip-stage');
            const iconBox = roundRect(stage, 106, 106, Radius.avatar, ThemeColors.recessBg, -268, 22, `eq-stage:${activeItem.uid}`);
            const dispName = owner && wearer ? weaponDisplay(owner, activeRow, state.heroes[wearer].slotLevels?.weapon) : activeRow.name;
            void assetRepo.uiFrame(equipmentIconName(activeRow.slot, dispName)).then((frame) => {
                if (iconBox.isValid && frame) attachSprite(iconBox, frame, 100, 100);
            });
            const qColor = equipmentQualityColor(activeRow.quality);
            labelLeft(stage, `${dispName}${enhanceLv > 0 ? ` +${enhanceLv}` : ''}`, 480, 25, qColor, -192, 66);
            labelLeft(stage, `${equipmentQualityName(activeRow.quality)} · ${slotName(activeRow.slot)}${owner ? ` · 佩戴:${owner.name}` : ''}${activeItem.locked ? ' · 已锁定' : ''}`,
                480, 19, Palette.dim, -192, 34);
            const affixSummary = (activeItem.affixes ?? []).map((a) => `${statName(a.stat)}+${a.value}`).join('  ') || '无随机词条';
            labelLeft(stage, `词条：${affixSummary}`, 480, 19, Palette.text, -192, 0);
            if (activeRow.setId) {
                const pieces = wearer ? session.getSetBonus(wearer).find((b) => b.setId === activeRow.setId)?.pieces ?? 0 : 0;
                setRow(stage, equipmentSet(activeRow.setId)[0], pieces, { x: 18, y: -30, width: 480 });
            }
            button(stage, '详情对比', 190, 46, -214, -68, () => {
                this.params.nav.openEquipmentDetail({ itemUid: activeItem.uid, from: 'workshop' });
            }, Palette.panelLight, 20);
            button(stage, activeItem.locked ? '解锁' : '锁定', 150, 46, -24, -68, () => {
                const r = session.setItemLocked(activeItem.uid, !activeItem.locked);
                if (!r.ok) this.failToast(r, '锁定');
                this.render();
            }, Palette.panelLight, 20);
            button(stage, protectedReason ? `受保护(${protectedReason})` : (this.checked.has(activeItem.uid) ? '✓ 取消分解' : '＋ 选入分解'),
                232, 46, 192, -68, () => {
                    if (protectedReason) { this.failToast({ ok: false, message: protectedReason }, '分解'); return; }
                    if (this.checked.has(activeItem.uid)) this.checked.delete(activeItem.uid);
                    else this.checked.add(activeItem.uid);
                    this.render();
                }, protectedReason ? Palette.dim : (this.checked.has(activeItem.uid) ? ThemeColors.tabActiveBg : Palette.panelLight), 19);
            y -= stageH + 14;
        }
        sectionTitle(parent, `装备背包 · ${items.length} 件（点选查看或标记分解）`, { y: y - 4 });
        y -= 104;
        items.forEach((item, i) => {
            const row = config.equipment.find((e) => e.id === item.blueprintId);
            if (!row) return;
            const wearer = this.wearerOf(item.uid);
            const owner = wearer ? config.heroes.find((h) => h.id === state.heroes[wearer].heroId) : undefined;
            const enhanceLv = wearer && row.quality ? state.heroes[wearer].slotLevels?.[row.slot] ?? 0 : 0;
            const dispName = owner && wearer ? weaponDisplay(owner, row, state.heroes[wearer].slotLevels?.weapon) : row.name;
            const badgeRight = this.checked.has(item.uid) ? '拆' : owner ? '穿' : item.locked ? '锁' : '';
            equipIconTile(parent, {
                itemUid: item.uid,
                slot: row.slot,
                name: dispName,
                quality: row.quality,
                enhanceLevel: enhanceLv,
                wearer: owner?.name,
                locked: item.locked,
                selected: item.uid === activeItem.uid,
                badgeRight: badgeRight || undefined,
                x: (i % 4 - 1.5) * 175,
                y: y - Math.floor(i / 4) * 168,
                onTap: () => {
                    this.selectedUid = item.uid;
                    this.render();
                },
            });
        });
        y -= Math.ceil(items.length / 4) * 168 + 12;
        const count = this.checked.size;
        const confirm = button(parent, count > 0 ? `批量分解（${count} 件）` : '批量分解', 640, 52, 0, y - 6, () => {
            if (count === 0) return;
            // F-11 分级确认：白/蓝 直接执行，紫/橙 一次汇总确认，红·彩 或 +1 以上二次确认。
            const picked = Array.from(this.checked)
                .map((uid) => {
                    const item = session.state.items[uid];
                    const row = item ? config.equipment.find((e) => e.id === item.blueprintId) : undefined;
                    return item && row ? { item, row } : null;
                })
                .filter((x): x is { item: ItemState; row: NonNullable<typeof x>['row'] } => x !== null);
            if (picked.length === 0) return;
            const lines = picked.map((x) => `${x.row.name} · ${equipmentQualityName(x.row.quality)}`);
            const risky = picked.filter((x) => x.row.quality >= 5);
            const summary = picked.filter((x) => x.row.quality === 3 || x.row.quality === 4);
            const execute = (): void => {
                const r = session.decomposeItems(picked.map((x) => x.item.uid));
                if (r.ok) {
                    this.checked.clear();
                    const gained = Object.entries(r.value.gained).filter(([, v]) => (v ?? 0) > 0)
                        .map(([k, v]) => `${resourceName(k)} +${v}`).join(' ');
                    label(parent, `分解所得：${gained || '无'}`, 22, Palette.heal, 0, y - 60);
                } else {
                    this.failToast(r, '分解');
                }
                this.render();
            };
            if (risky.length > 0) {
                confirmOverlay(this.root, {
                    title: '确认分解高价值装备',
                    message: `本次 ${picked.length} 件里有 ${risky.length} 件是红色或彩色，分解后不可撤销。`,
                    detail: lines,
                    confirmText: '仍然分解',
                    danger: true,
                    onConfirm: execute,
                });
                return;
            }
            if (summary.length > 0) {
                confirmOverlay(this.root, {
                    title: '确认批量分解',
                    message: `本次分解 ${picked.length} 件，其中紫/橙 ${summary.length} 件；请核对清单。`,
                    detail: lines,
                    confirmText: '确认分解',
                    onConfirm: execute,
                });
                return;
            }
            execute();
        }, Palette.accent, 22);
        this.skinNode(confirm, 'btn-primary');
        return y - 80;
    }

    private renderEnhance(parent: Node, y0: number): number {
        const { session, config } = this.params;
        const state = session.state;
        let y = y0;
        const candidates = Object.values(state.items)
            .filter(item => config.equipment.some(e => e.id === item.blueprintId && e.quality > 0))
            .sort((a,b) => Number(!!this.wearerOf(b.uid)) - Number(!!this.wearerOf(a.uid)));
        if (candidates.length === 0) {
            emptyState(parent, '还没有装备：先去「打造」页签做一件，再回来强化重铸。', {
                y: y - 20, action: '去打造', onAction: () => { this.tab = 'forge'; this.render(); },
                actionSkin: 'btn-primary', skin: (n, name) => this.skinNode(n, name),
            });
            return y - 200;
        }
        if (!candidates.some(c => c.uid === this.selectedUid)) this.selectedUid = candidates[0].uid;
        const item: ItemState = state.items[this.selectedUid!];
        const row = config.equipment.find((e) => e.id === item.blueprintId)!;
        const stageH = 216;
        const stageY = y - stageH / 2 + 24;
        const stage = panel(parent, 694, stageH, 0, stageY, 'enhance-stage');
        const info = session.getEquipmentDetail(item.uid)!;
        const level = info.enhanceLevel;
        const ownerUid = this.wearerOf(item.uid);
        const owner = ownerUid ? config.heroes.find(h => h.id === state.heroes[ownerUid].heroId) : undefined;
        const ownerName = owner?.name;
        const name = owner ? weaponDisplay(owner, row, level) : row.name;
        const title = owner && row.slot === 'weapon' && !row.ownerHeroId && !level ? owner.weaponTitle : undefined;
        const iconBox = roundRect(stage, 108, 108, Radius.avatar, ThemeColors.recessBg, -264, 30, `enh-icon:${item.uid}`);
        void assetRepo.uiFrame(equipmentIconName(row.slot, name)).then((frame) => {
            if (iconBox.isValid && frame) attachSprite(iconBox, frame, 102, 102);
        });
        labelLeft(stage, `${ownerName || '未穿戴'} · ${name}`, 488, 25, equipmentQualityColor(row.quality), -190, 68);
        const nextHint = level < info.maxEnhanceLevel
            ? `强化：+${level} → +${level + 1}（基础属性 +${(level + 1) * 5}%${title ? ` · 解锁题名「${title}」` : ''}）`
            : `已达强化上限 +${info.maxEnhanceLevel}（基础属性 +${level * 5}%）`;
        labelLeft(stage, nextHint, 492, 19, Palette.heal, -190, 36);
        // 词条逐行写清实际值与取值范围（共享组件，§3.5.6）。
        const affixes = item.affixes ?? [];
        if (affixes.length > 0) {
            affixRow(stage, affixes[0], { x: 16, y: 2, width: 490 });
        } else {
            labelLeft(stage, '无可重铸词条', 480, 19, Palette.dim, -190, 2);
        }
        if (affixes.length > 1) {
            affixRow(stage, affixes[1], { x: 16, y: -26, width: 490 });
        }
        labelLeft(stage, '部位强化跟随武将，换装自动继承', 480, 18, Palette.dim, -190, -64);
        y -= stageH + 10;

        const costView = session.costOf('enhance', item.uid);
        const costText = costView.ok ? Object.entries(costView.value.cost)
            .map(([k, v]) => `${resourceName(k)} ${v}`).join(' ') : '费用未知';
        const canEnhance = costView.ok;
        let warning = '';
        if (costView.ok && !Object.values(costView.value.missing).some(n => n > 0)) {
            for (const uid of state.formation) {
                if (!uid) continue;
                const promotion = session.costOf('promote', uid);
                if (!promotion.ok || promotion.value.missing.level) continue;
                const gaps = (['silver', 'iron'] as const).map(key => {
                    const spend = costView.value.cost[key] ?? 0;
                    const gap = (promotion.value.cost[key] ?? 0) + spend - state.resources[key];
                    return spend && gap > 0 ? resourceName(key) + ' ' + gap : '';
                }).filter(Boolean);
                if (!gaps.length) continue;
                const name = config.heroes.find(h => h.id === state.heroes[uid].heroId)?.name;
                warning = '强化后，' + name + '进阶还缺' + gaps.join('、');
                labelLeft(parent, warning, 670, 19, Palette.gold, -335, y);
                y -= 48;
                break;
            }
        }
        button(parent, costView.ok ? `强化（${costText}）` : ownerUid ? costView.message : '先去穿戴', 300, 52, -160, y, () => {
            if (!costView.ok) {
                if (!ownerUid) this.params.nav.openEquipmentDetail({itemUid:item.uid,from:'workshop'});
                else uiManager.toast(costView.message);
                return;
            }
            // 微信小游戏没有 window.confirm，确认一律走全屏模态框（U-12 / F-11）。
            const doEnhance = (): void => {
                const r = session.enhanceEquipment(item.uid);
                this.params.audio.sfx(r.ok ? 'material' : 'click');
                if (!r.ok) this.failToast(r, '强化');
                else if (!title) uiManager.toast(ownerName + '的' + slotName(row.slot) + '已强化至 +' + (level + 1));
                this.render();
                if (r.ok && title) confirmOverlay(this.root, {
                    title: '兵器题名 · ' + title,
                    message: ownerName + '的武器已强化至 +1，基础属性提升 5%。',
                    detail: ['原型 · ' + row.name, '题名跟随武将，换装时保留，卸下后显示原型。'],
                    cancelText: '留在工坊', confirmText: '查看装备',
                    onConfirm: () => this.params.nav.openEquipmentDetail({ itemUid: item.uid, from: 'workshop' }),
                });
            };
            if (!session.state.settings.confirmNormalEnhance) { doEnhance(); return; }
            confirmOverlay(this.root, {
                title: '确认强化',
                message: `强化${ownerName}的${slotName(row.slot)}到 +${level + 1}，消耗 ${costText}。`,
                detail: [warning, title ? '同时解锁兵器题名 · ' + title : '', '强化只提高基础属性，不影响词条与套装'].filter(Boolean),
                confirmText: '强化',
                onConfirm: doEnhance,
            });
        }, canEnhance ? Palette.accent : Palette.panelLight, 20);

        const hold = affixes.length > 1 ? this.keepAffix : 0;
        button(parent, affixes.length ? '重铸 · 保留第 ' + (hold + 1) + ' 条' : '无可重铸词条', 300, 52, 160, y, () => {
            if (!affixes.length) { uiManager.toast('这件装备没有可重铸的词条'); return; }
            confirmOverlay(this.root, {
                title:'重铸 · ' + row.name,
                message:'保留' + statName(affixes[hold].stat) + '+' + affixes[hold].value + '，随机重铸另一条',
                detail:['消耗银两 ' + (40 + row.quality * 20) + '  精铁 ' + (3 + row.quality * 2)],
                confirmText:'确认重铸',
                onConfirm: () => {
                    const r = session.reforgeAffix(item.uid, hold);
                    if (!r.ok) { this.failToast(r, '重铸'); return; }
                    const changed = r.value.after[1 - hold];
                    this.render();
                    uiManager.toast('重铸完成 · ' + statName(changed.stat) + '+' + changed.value);
                },
            });
        }, Palette.panelLight, 20);
        y -= 68;
        if (affixes.length > 1) button(parent, '切换保留词条', 300, 48, 160, y, () => {
            this.keepAffix = 1 - hold;
            this.render();
        }, Palette.panelLight, 20);

        button(parent, item.locked ? '解锁装备' : '锁定装备', 300, 48, -160, y, () => {
            const r = session.setItemLocked(item.uid, !item.locked);
            if (!r.ok) this.failToast(r, '锁定');
            this.render();
        }, Palette.panelLight, 20);

        y -= 74;
        sectionTitle(parent, '选择强化装备 · 已穿戴优先（点击切换上方工作台）', { y });
        this.itemDetailButton(parent, item.uid, 268, y);
        y -= 104;
        candidates.forEach((it, index) => {
            const rr = config.equipment.find((e) => e.id === it.blueprintId)!;
            const uid = this.wearerOf(it.uid);
            const hero = uid ? state.heroes[uid] : undefined;
            const wearer = hero ? config.heroes.find(h => h.id === hero.heroId) : undefined;
            const value = hero && rr.quality ? hero.slotLevels?.[rr.slot] ?? 0 : 0;
            equipIconTile(parent, {
                itemUid: it.uid,
                slot: rr.slot,
                name: wearer ? weaponDisplay(wearer, rr, value) : rr.name,
                quality: rr.quality,
                enhanceLevel: value,
                wearer: wearer?.name,
                locked: it.locked,
                selected: this.selectedUid === it.uid,
                x: (index % 4 - 1.5) * 175,
                y: y - Math.floor(index / 4) * 168,
                onTap: () => {
                    this.selectedUid = it.uid;
                    this.keepAffix = 0;
                    this.scrollToTop();
                    this.render();
                },
            });
        });
        y -= Math.ceil(candidates.length / 4) * 168 + 12;

        // 套装进度（只从穿戴的四防具计算）
        const wearer = this.wearerOf(item.uid);
        if (wearer) {
            const bonuses = session.getSetBonus(wearer);
            y -= 72;
            for (const b of bonuses) {
                setRow(parent, b.name, b.pieces, { y, width: 690 });
                label(parent, b.bonus, 20, b.active ? Palette.heal : Palette.dim, 0, y - 28);
                y -= 68;
            }
        }
        return y - 40;
    }

    private renderItems(parent: Node, y0: number): number {
        let y = y0;
        const { session, nav, config } = this.params;
        const state = session.state;
        const res = state.resources;
        const stock: Array<[string,number,string,string,()=>void]> = [
            ['草药',res.herb,'医帐救治重伤武将','去医帐',()=>nav.openRecover()],
            ['粮草',res.food,'出征时装入行囊，行军消耗','去探索',()=>nav.openExpedition()],
            ['图纸残页',res.blueprint,'制作高阶装备时消耗','看配方',()=>{this.tab='forge';this.scrollToTop();this.render();}],
            ['精髓',state.essence,'在酒馆寻访指定武将','去酒馆',()=>nav.openTavern()],
        ];
        sectionTitle(parent, '库存与用途', { y });
        y -= 78;
        for (const [name, amount, hint, action, run] of stock) {
            const card = panel(parent, 690, 94, 0, y);
            labelLeft(card, name + '  × ' + amount, 450, 24, Palette.text, -321, 19);
            labelLeft(card, hint, 460, 20, Palette.dim, -321, -19);
            button(card, action, 158, 54, 242, 0, run, Palette.panelLight, 22);
            y -= 106;
        }
        const relics = Object.values(state.items).filter(i => config.equipment.some(e => e.id === i.blueprintId && e.quality === 0));
        sectionTitle(parent, '奇物  ·  ' + relics.length + ' 件', { y: y + 14 });
        if (!relics.length) labelLeft(parent, '探索获得的奇物会收在这里，每种只能获得一件。', 669, 21, Palette.dim, -334, y - 36);
        y -= 55;
        for (const item of relics) {
            const detail = session.getEquipmentDetail(item.uid);
            if (!detail) continue;
            labelLeft(parent, detail.name + '  ·  ' + (detail.wearer || '未穿戴'), 473, 23, Palette.text, -322, y);
            this.itemDetailButton(parent, item.uid, 253, y);
            y -= 66;
        }
        return y - 50;
    }

    private firstItemOfBlueprint(blueprintId: string): string {
        const item = Object.values(this.params.session.state.items).find((i) => i.blueprintId === blueprintId);
        return item?.uid ?? '';
    }

    private itemDetailButton(parent: Node, itemUid: string, x: number, y: number): void {
        const btn = button(parent, '详情', 100, 48, x, y, () => {
            this.params.nav.openEquipmentDetail({ itemUid, from: 'workshop' });
        }, Palette.panelLight, 19);
        this.skinNode(btn, 'btn-normal');
    }

    private wearerOf(itemUid: string): string | null {
        const state = this.params.session.state;
        for (const h of Object.values(state.heroes)) {
            if (Object.values(h.equipment).indexOf(itemUid) >= 0) {
                return h.uid;
            }
        }
        return null;
    }

    private protectReason(item: ItemState): string | null {
        const state = this.params.session.state;
        if (item.locked) return '已锁定';
        if (this.wearerOf(item.uid)) return '穿戴中';
        if (item.equipmentId && state.ownedUniqueEquipment.indexOf(item.equipmentId) >= 0) return '唯一装备';
        const row = this.params.config.equipment.find((e) => e.id === item.blueprintId);
        if (row && row.quality >= 6) return '彩色不可分解';
        for (const squad of state.squads) {
            for (const expected of Object.values(squad.expectedEquipment)) {
                if (Object.values(expected).indexOf(item.uid) >= 0) return '编队期望装备';
            }
        }
        return null;
    }
}
