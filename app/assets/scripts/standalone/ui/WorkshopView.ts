import { uiManager } from '../../ui/framework/UIManager';
import { equipProblem, gearRole, gearHint, weaponDisplay } from '../domain/weaponRules';
import { Node } from 'cc';
import { SgPage, PAGE_TOP, type PageParams } from './page';
import { button, label, labelLeft, outline, Palette, Radius, rect, roundRect } from '../../ui/Ui';
import type { ItemState } from '../domain';
import { heroStats } from '../domain/state';
import { equipmentSet } from '../domain';
import {
    affixRow,
    confirmOverlay,
    costRow,
    emptyState,
    equipmentCard,
    equipmentIconName,
    equipmentQualityColor,
    equipmentQualityName,
    missingName,
    resourceGap,
    resourceName,
    setRow,
    slotName,
    statName,
} from './components';
import { Ink, inkInset } from './inkstyle';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { nearestUnlockGap, quoteTradeOff, type QuoteTradeOff } from '../domain/unlock';
import type { ResourceBag } from '../domain/config';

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
    /** 当前选中的装备（强化重铸区用）。 */
    private selectedUid: string | null = null;
    /** 勾选待批量分解的装备。 */
    private checked = new Set<string>();

    init(params: unknown): void {
        const p = params as PageParams;
        this.focusBlueprintId = p.focusBlueprintId ?? '';
        this.tab = p.workshopTab ?? 'forge';
        if (p.forgeHeroUid && p.session.state.heroes[p.forgeHeroUid]) {
            if (p.workshopTab === 'enhance') this.selectedUid = p.session.state.heroes[p.forgeHeroUid].equipment.weapon ?? null;
            this.slotFilter = p.config.equipment.find(e => e.id === p.focusBlueprintId)?.slot ?? 'weapon';
        }
        super.init(params);
    }

    protected renderContent(): void {
        const content = this.beginInkRender('工坊', 'bg-workshop-interior');
        // 顶部常驻持有资源摘要：4 块无边线独立色块。
        const res = this.params.session.state.resources;
        const resEntries: Array<[string, number]> = [
            ['银两', res.silver], ['木材', res.wood], ['精铁', res.iron], ['蓝图', res.blueprint],
        ];
        const resW = (690 - 3 * 8) / 4;
        resEntries.forEach(([name, val], i) => {
            const rx = -345 + resW / 2 + i * (resW + 8);
            const cell = roundRect(content, resW, 44, Radius.chip, Palette.panel, rx, PAGE_TOP + 54, `ws-res:${i}`);
            labelLeft(cell, name, 60, 18, Palette.dim, -resW / 2 + 12, 0);
            labelLeft(cell, String(val), 88, 20, Palette.gold, -resW / 2 + 64, 0);
        });
        const tabs: Array<[typeof this.tab, string]> = [
            ['forge', '打造'], ['equip', '装备'], ['enhance', '强化重铸'], ['items', '道具'],
        ];
        // 四等分满宽：起点/步长按内容宽 690 算，避免最左页签溢出屏幕被裁
        const tabW = (690 - 3 * 12) / 4;
        let x = -345 + tabW / 2;
        for (const [key, text] of tabs) {
            const btn = button(content, text, tabW, 50, x, PAGE_TOP - 4, () => {
                this.tab = key;
                this.scrollToTop();
                this.render();
            }, this.tab === key ? Palette.vermilion : Palette.silkLight, 22);
            this.skinNode(btn, this.tab === key ? 'btn-primary' : 'btn-normal');
            x += tabW + 12;
        }
        // 建筑升级条提到页签正下方（P0-7），再画内容；空态提示自然落到升级条之下。
        buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, this.params.session.state.buildings, 'workshop'), {
            y: PAGE_TOP - 84,
            ink: true,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = this.params.session.upgradeBuilding('workshop');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        let y = PAGE_TOP - 168;
        // QX1-b：工坊有待办的地图前置（虎牢已通、赤壁等工坊 N 级）时，把正在看的配方
        // （定位蓝图或主动追踪）与升级费用并排比较。仅两项分别可付、合计不够时突出取舍；
        // 原本就缺料时单列原缺口；无指定配方不擅选比较对象。只查看，不预留不扣款。
        if (this.tab === 'forge') {
            const duty = nearestUnlockGap(this.params.session.state, this.params.config);
            const recipeId = this.focusBlueprintId
                || this.params.session.getTrackedGoalView()?.blueprintId || '';
            if (duty?.bossOk && duty.building?.id === 'workshop' && recipeId) {
                const upQuote = this.params.session.costOf('building', 'workshop');
                const forgeQuote = this.params.session.costOf('forge', recipeId);
                const forgeLock = forgeQuote.ok ? undefined
                    : (forgeQuote.missing as Record<string, number | undefined>).workshopLevelLocked
                        ? `工坊 ${(forgeQuote.missing as Record<string, number | undefined>).workshopLevelLocked} 级才解锁该品质`
                        : '蓝图尚未解锁';
                const trade = quoteTradeOff(
                    upQuote.ok ? upQuote.value.cost : null,
                    forgeQuote.ok ? forgeQuote.value.cost : null,
                    forgeLock,
                    this.params.session.state.resources,
                );
                const recipeName = this.params.config.equipment.find((e) => e.id === recipeId)?.name ?? recipeId;
                const lines = dualQuoteLines(duty.building, recipeName, trade);
                for (const text of lines) {
                    labelLeft(content, text, 690, 20, Palette.gold, -345, y);
                    y -= 34;
                }
                if (lines.length) y -= 12;
            }
        }
        const credit = this.params.session.state.enhancementRefund;
        if (credit) {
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
        this.showingResult = true;
        session.ackGuide('workshop');
        const item = result.value;
        const cost = Object.entries(row.forgeCost).filter(([,n]) => n).map(([k,n]) => resourceName(k) + ' ' + n);
        const hint = formHint || gearHint(row);
        const stats = Object.entries(row.stats).filter(([,n]) => n).map(([k,n]) => statName(k) + '+' + n);
        const affixes = (item.affixes ?? []).map(a => statName(a.stat) + '+' + a.value);
        this.selectedUid = item.uid;
        this.keepAffix = 0;
        this.render();
        confirmOverlay(this.root, {
            title: '打造完成 · ' + row.name,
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
        if (state.maps['map-02']?.firstCleared && state.buildings.workshop < 2) {
            const quote = session.costOf('building','workshop');
            if (quote.ok) {
                labelLeft(parent, `赤壁需要工坊二级 · 请预留${Object.entries(quote.value.cost).map(([k,v]) => resourceName(k) + v).join('、')}`,
                    680, 21, Palette.gold, -340, y);
                y -= 42;
            }
        }
        const team = state.formation.filter((id): id is string => !!id && !!state.heroes[id]);
        if (team.length && this.slotFilter === 'all' && !this.focusBlueprintId && !state.maps['map-03']?.firstCleared) {
            const hero = state.heroes[team[this.compareIndex % team.length]];
            const current = heroStats(state, config, hero);
            const card = roundRect(parent, 690, 294, Radius.card, Palette.panel, 0, y - 118);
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
            button(parent, text, 162, 44, sx, sy, () => {
                this.slotFilter = key;
                this.focusBlueprintId = '';
                this.scrollToTop();
                this.render();
            }, this.slotFilter === key ? Palette.vermilion : Palette.panelLight, 19);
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
        const blueprintIds = this.slotFilter === 'all'
            ? orderedIds
            : orderedIds.filter((id) => config.equipment.find((e) => e.id === id)?.slot === this.slotFilter);
        for (const blueprintId of blueprintIds) {
            const row = config.equipment.find((e) => e.id === blueprintId);
            if (!row || (fit && equipProblem(config, fit.id, row))) continue;
            const view = session.costOf('forge', blueprintId);
            const missing = view.ok ? view.value.missing : {};
            const locked = Object.keys(missing).length > 0;
            const focused = blueprintId === this.focusBlueprintId;
            const card = rect(parent, 690, 94, focused ? Palette.panelLight : Palette.panel, 0, y);
            this.skinNode(card, 'panel-main');
            const iconBox = roundRect(parent, 70, 70, Radius.avatar, Palette.ink, -296, y, `bp-icon:${blueprintId}`);
            const form = fit && weaponDisplay(fit, row, owner.slotLevels?.weapon);
            this.skinNode(iconBox, equipmentIconName(row.slot, form || row.name));
            const help = fit && form && form !== row.name ? fit.name + '用' + form : gearHint(row);
            const setText = (help ? ' · ' + help : '') + (row.setId ? ' · ' + equipmentSet(row.setId)[0] : '');
            labelLeft(parent, `${focused ? '已定位 · ' : ''}${row.name}（${slotName(row.slot)} · ${equipmentQualityName(row.quality)}${setText}）`,
                440, 22, focused ? Palette.gold : equipmentQualityColor(row.quality), -250, y + 20);
            // 费用与缺口分开写：缺什么、缺多少都用中文名（原来是 `缺 silver/iron`）。
            if (locked) {
                resourceGap(parent, missing, { x: -6, y: y - 16, width: 520 });
            } else {
                costRow(parent, row.forgeCost, { x: -6, y: y - 16, width: 520 });
            }
            const action = missing.qualityLocked ? '等级不足' : locked ? '缺材料' : '打造';
            const btn = button(parent, action, 110, 44, 260, y, () => {
                this.craft(blueprintId, help);
            }, locked ? Palette.panelLight : Palette.accent, 21);
            this.skinNode(btn, locked ? 'btn-disabled' : 'btn-primary');
            y -= 104;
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
            labelLeft(parent, '待解锁蓝图预览（探索首通或试炼塔掉落）', 690, 21, Palette.gold, -345, y);
            y -= 72;
            for (const row of previews) {
                const card = rect(parent, 690, 86, Palette.panel, 0, y);
                this.skinNode(card, 'panel-main');
                const iconBox = roundRect(parent, 66, 66, Radius.avatar, Palette.ink, -296, y, `prev-icon:${row.id}`);
                outline(iconBox, 66, 66, equipmentQualityColor(row.quality), 2);
                const name = fit ? weaponDisplay(fit, row) : row.name;
                this.skinNode(iconBox, equipmentIconName(row.slot, name));
                labelLeft(parent, `${name}（${slotName(row.slot)} · ${equipmentQualityName(row.quality)}）`,
                    460, 22, equipmentQualityColor(row.quality), -250, y + 18);
                const srcName = row.sourceMapId.startsWith('tower-')
                    ? `试炼塔第 ${row.sourceMapId.slice(6)} 层首通`
                    : config.maps.find((m) => m.id === row.sourceMapId)?.name ?? '探索获取';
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
        labelLeft(parent, '彩色专属（绑定武将，只能打造）', 690, 21, Palette.gold, -345, y);
        y -= 78;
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
            const card = rect(parent, 690, 112, Palette.panel, 0, y);
            this.skinNode(card, 'panel-main');
            const iconBox = roundRect(parent, 76, 76, Radius.avatar, Palette.ink, -294, y, `sig-icon:${gear.id}`);
            outline(iconBox, 76, 76, equipmentQualityColor(gear.quality), 2);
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
            const btn = button(parent, owned ? '已拥有' : (canForge ? '打造' : '未达成'), 110, 44, 250, y + 6, () => {
                if (!canForge) {
                    this.failToast({ ok: false, message: status }, '打造');
                    return;
                }
                this.craft(gear.id);
            }, canForge ? Palette.accent : Palette.panelLight, 21);
            this.skinNode(btn, canForge ? 'btn-primary' : 'btn-disabled');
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
        labelLeft(parent, `装备 ${items.length} 件 · 勾选后批量分解`, 690, 21, Palette.dim, -345, y);
        y -= 88;
        for (const item of items) {
            const row = config.equipment.find((e) => e.id === item.blueprintId);
            if (!row) continue;
            const wearer = this.wearerOf(item.uid);
            const owner = wearer && config.heroes.find(h => h.id === state.heroes[wearer].heroId);
            const protectedReason = this.protectReason(item);
            // 装备卡走共享组件：词条行、锁定、穿戴状态全站一个口径（§3.5.6）。
            equipmentCard(parent, {
                itemUid: item.uid,
                name: owner && wearer ? weaponDisplay(owner, row, state.heroes[wearer].slotLevels?.weapon) : row.name,
                slot: row.slot,
                slotName: slotName(row.slot),
                quality: row.quality,
                qualityName: equipmentQualityName(row.quality),
                enhanceLevel: wearer && row.quality ? state.heroes[wearer].slotLevels?.[row.slot] ?? 0 : 0,
                affixes: (item.affixes ?? []).map((a) => ({ stat: a.stat, value: a.value })),
                setId: row.setId && equipmentSet(row.setId)[0],
                setPieces: wearer && row.setId ? session.getSetBonus(wearer).find(b => b.setId === row.setId)?.pieces : undefined,
                locked: item.locked,
                wearer: owner ? owner.name : undefined,
            }, { y, width: 690, skin: (n, name) => this.skinNode(n, name) });
            this.itemDetailButton(parent, item.uid, 140, y);
            const check = button(parent, protectedReason ? '保护' : (this.checked.has(item.uid) ? '✓ 已选' : '□ 分解'),
                116, 42, 252, y, () => {
                    if (protectedReason) { this.failToast({ ok: false, message: protectedReason }, '分解'); return; }
                    if (this.checked.has(item.uid)) this.checked.delete(item.uid);
                    else this.checked.add(item.uid);
                    this.render();
                }, protectedReason ? Palette.dim : Palette.panelLight, 19);
            this.skinNode(check, 'btn-normal');
            y -= row.setId ? 164 : 128;
        }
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
        y -= 68;
        const item: ItemState = state.items[this.selectedUid!];
        const row = config.equipment.find((e) => e.id === item.blueprintId)!;
        rect(parent, 690, 176, Palette.panelLight, 0, y - 10);
        const info = session.getEquipmentDetail(item.uid)!;
        const level = info.enhanceLevel;
        const ownerUid = this.wearerOf(item.uid);
        const owner = ownerUid ? config.heroes.find(h => h.id === state.heroes[ownerUid].heroId) : undefined;
        const ownerName = owner?.name;
        const name = owner ? weaponDisplay(owner, row, level) : row.name;
        const title = owner && row.slot === 'weapon' && !row.ownerHeroId && !level ? owner.weaponTitle : undefined;
        labelLeft(parent, `${ownerName || '未穿戴'} · ${name} +${level}（上限 +${info.maxEnhanceLevel}）`, 640, 26, equipmentQualityColor(row.quality), -320, y + 40);
        // 词条逐行写清实际值与取值范围（共享组件，§3.5.6）。
        const affixes = item.affixes ?? [];
        if (affixes.length > 0) {
            affixRow(parent, affixes[0], { y: y + 2 });
        } else {
            labelLeft(parent, '无可重铸词条', 690, 19, Palette.dim, -345, y + 2);
        }
        if (affixes.length > 1) {
            affixRow(parent, affixes[1], { y: y - 26 });
        }
        labelLeft(parent, title ? `强化至 +1 题名「${title}」 · 换装保留` : `部位强化 +${level * 5}% · 换装后保留在武将身上`, 660, 19, Palette.dim, -330, y - 62);
        y -= 160;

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
        const enh = button(parent, costView.ok ? `强化（${costText}）` : ownerUid ? costView.message : '先去穿戴', 300, 52, -160, y, () => {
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
        }, canEnhance ? Palette.accent : Palette.dim, 20);
        this.skinNode(enh, canEnhance ? 'btn-primary' : 'btn-disabled');

        const hold = affixes.length > 1 ? this.keepAffix : 0;
        const reforge = button(parent, affixes.length ? '重铸 · 保留第 ' + (hold + 1) + ' 条' : '无可重铸词条', 300, 52, 160, y, () => {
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
        this.skinNode(reforge, 'btn-normal');
        y -= 68;
        if (affixes.length > 1) button(parent, '切换保留词条', 300, 48, 160, y, () => {
            this.keepAffix = 1 - hold;
            this.render();
        }, Palette.panelLight, 20);

        const lock = button(parent, item.locked ? '解锁装备' : '锁定装备', 300, 48, -160, y, () => {
            const r = session.setItemLocked(item.uid, !item.locked);
            if (!r.ok) this.failToast(r, '锁定');
            this.render();
        }, Palette.panelLight, 20);
        this.skinNode(lock, 'btn-normal');

        y -= 73;
        labelLeft(parent, '选择装备 · 已穿戴优先', 500, 22, Palette.jade, -330, y);
        this.itemDetailButton(parent, item.uid, 268, y);
        y -= 66;
        // 选择装备：完整候选、两列铺开，走页面滚动区访问末项（UI-05 去固定截断）。
        candidates.forEach((it, index) => {
            const rr = config.equipment.find((e) => e.id === it.blueprintId)!;
            const col = index % 2;
            const row = Math.floor(index / 2);
            const uid = this.wearerOf(it.uid);
            const hero = uid ? state.heroes[uid] : undefined;
            const wearer = hero ? config.heroes.find(h => h.id === hero.heroId) : undefined;
            const value = hero && rr.quality ? hero.slotLevels?.[rr.slot] ?? 0 : 0;
            const btn = button(parent, `${wearer?.name ?? '未穿戴'} · ${wearer ? weaponDisplay(wearer, rr, value) : rr.name} +${value}`, 320, 52,
                -170 + col * 340, y - row * 62, () => {
                    this.selectedUid = it.uid;
                    this.keepAffix = 0;
                    this.scrollToTop();
                    this.render();
                }, this.selectedUid === it.uid ? Palette.vermilion : Palette.panelLight, 19);
            this.skinNode(btn, this.selectedUid === it.uid ? 'btn-primary' : 'btn-normal');
        });
        y -= 66 + Math.max(0, Math.ceil(candidates.length / 2) - 1) * 62;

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
        labelLeft(parent, '库存与用途', 640, 24, Palette.jade, -340, y);
        y -= 78;
        for (const [name, amount, hint, action, run] of stock) {
            const card = roundRect(parent, 690, 94, Radius.card, Palette.panel, 0, y);
            labelLeft(card, name + '  × ' + amount, 450, 24, Palette.text, -321, 19);
            labelLeft(card, hint, 460, 20, Palette.dim, -321, -19);
            button(card, action, 158, 54, 242, 0, run, Palette.panelLight, 22);
            y -= 106;
        }
        const relics = Object.values(state.items).filter(i => config.equipment.some(e => e.id === i.blueprintId && e.quality === 0));
        labelLeft(parent, '奇物  ·  ' + relics.length + ' 件', 660, 23, Palette.jade, -334, y + 14);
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

/** 费用/缺额统一转中文（银两/木材/精铁…），数量为 0 的项不出现。 */
function fmtBag(bag: ResourceBag | Record<string, number | undefined> | null): string {
    if (!bag) return '—';
    const NAMES: Record<string, string> = {
        silver: '银两', wood: '木材', iron: '精铁', blueprint: '图纸残页', herb: '草药', food: '食物',
    };
    const parts = Object.entries(bag)
        .filter(([, n]) => (n ?? 0) > 0)
        .map(([k, n]) => `${NAMES[k] ?? k}${n}`);
    return parts.join(' · ') || '无';
}

/**
 * QX1-b 的取舍文案。三种情形分别对应计划文档的验收样例：
 * 分别可付合计不够 → 两个顺序的缺额并列（420/120/30 样例）；
 * 一项被品质/蓝图锁住 → 说明先升工坊（600/120/72 样例）；
 * 原本就缺料 → 单列原缺口（490/485/565 样例）。合计够时不输出（460/120/48 样例，无冲突警告）。
 */
function dualQuoteLines(
    building: { name: string; need: number; current: number },
    recipeName: string,
    trade: QuoteTradeOff,
): string[] {
    if (!trade.upgradeCost) return [];
    const upgradeText = `升${building.name}${building.need}级需 ${fmtBag(trade.upgradeCost)}`;
    if (trade.forgeLockedReason) {
        return [`${upgradeText}；「${recipeName}」${trade.forgeLockedReason}。`, `先升工坊，再用剩余材料打造（打造需 ${fmtBag(trade.forgeCost)}）。`];
    }
    if (trade.tradeOff && trade.forgeAfterUpgrade && trade.upgradeAfterForge) {
        // 三行短句：一行塞两个顺序的缺额会把字号缩到 16 号并顶出卡片（运行时体检实测）。
        return [
            `工坊升级与「${recipeName}」（需 ${fmtBag(trade.forgeCost)}）分别可付、合计不够：`,
            `先升工坊则打造缺 ${fmtBag(trade.forgeAfterUpgrade)}；先打造则升级缺 ${fmtBag(trade.upgradeAfterForge)}。`,
            `只查看，不扣款。`,
        ];
    }
    if (!trade.bothPayable) {
        const forgeText = `造「${recipeName}」缺 ${fmtBag(trade.forgeMissing)}`;
        return [`升工坊缺 ${fmtBag(trade.upgradeMissing)}；${forgeText}。`];
    }
    return [];
}
