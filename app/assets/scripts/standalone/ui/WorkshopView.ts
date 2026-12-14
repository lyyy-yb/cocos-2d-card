import { Node } from 'cc';
import { SgPage, PAGE_TOP, type PageParams } from './page';
import { button, label, labelLeft, outline, Palette, Radius, rect, roundRect } from '../../ui/Ui';
import type { ItemState } from '../domain';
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
import { buildingUpgradeModel, buildingUpgradeRow } from './building';

/**
 * 工坊页（M2）：四个工作区页签（打造 / 装备 / 强化重铸 / 道具），
 * 统一详情、比较、锁定、筛选与结果预览，不再把所有动作堆在一条长列表里。
 */
export class WorkshopView extends SgPage {
    private tab: 'forge' | 'equip' | 'enhance' | 'items' = 'forge';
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
        super.init(params);
    }

    protected renderContent(): void {
        const content = this.beginRender('工坊', 'bg-workshop-interior');
        const tabs: Array<[typeof this.tab, string]> = [
            ['forge', '打造'], ['equip', '装备'], ['enhance', '强化重铸'], ['items', '道具'],
        ];
        // 四等分满宽：起点/步长按内容宽 690 算，避免最左页签溢出屏幕被裁
        const tabW = (690 - 3 * 12) / 4;
        let x = -345 + tabW / 2;
        for (const [key, text] of tabs) {
            const btn = button(content, text, tabW, 50, x, PAGE_TOP + 10, () => {
                this.tab = key;
                this.render();
            }, this.tab === key ? Palette.vermilion : Palette.silkLight, 22);
            this.skinNode(btn, this.tab === key ? 'btn-primary' : 'btn-normal');
            x += tabW + 12;
        }
        // 建筑升级条提到页签正下方（P0-7），再画内容；空态提示自然落到升级条之下。
        buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, this.params.session.state.buildings, 'workshop'), {
            y: PAGE_TOP - 66,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = this.params.session.upgradeBuilding('workshop');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        let y = PAGE_TOP - 174;
        if (this.tab === 'forge') y = this.renderForge(content, y);
        else if (this.tab === 'equip') y = this.renderEquip(content, y);
        else if (this.tab === 'enhance') y = this.renderEnhance(content, y);
        else y = this.renderItems(content, y);
    }

    private renderForge(parent: Node, y0: number): number {
        const { session, config } = this.params;
        const state = session.state;
        let y = y0;
        labelLeft(parent, '蓝图（品质受工坊等级限制；固定来源可在详情查看）', 690, 21, Palette.dim, -345, y);
        y -= 40;
        const focusKnown = this.focusBlueprintId && state.knownBlueprintIds.indexOf(this.focusBlueprintId) >= 0;
        if (focusKnown) {
            const focusName = config.equipment.find((e) => e.id === this.focusBlueprintId)?.name ?? '奖励蓝图';
            labelLeft(parent, `已定位：${focusName}`, 690, 21, Palette.gold, -345, y);
            y -= 42;
        }
        // 奖励入口跳入时把目标蓝图提前，避免玩家在长列表里再找一遍。
        const blueprintIds = focusKnown
            ? [this.focusBlueprintId, ...state.knownBlueprintIds.filter((id) => id !== this.focusBlueprintId)]
            : state.knownBlueprintIds;
        for (const blueprintId of blueprintIds) {
            const row = config.equipment.find((e) => e.id === blueprintId);
            if (!row) continue;
            const view = session.costOf('forge', blueprintId);
            const missing = view.ok ? view.value.missing : {};
            const locked = Object.keys(missing).length > 0;
            const focused = blueprintId === this.focusBlueprintId;
            const card = rect(parent, 690, 94, focused ? Palette.panelLight : Palette.panel, 0, y);
            this.skinNode(card, 'panel-main');
            const iconBox = roundRect(parent, 70, 70, Radius.avatar, Palette.ink, -296, y, `bp-icon:${blueprintId}`);
            outline(iconBox, 70, 70, equipmentQualityColor(row.quality), 2);
            this.skinNode(iconBox, equipmentIconName(row.slot, row.name));
            const setText = row.setId ? ' · 套装' : '';
            labelLeft(parent, `${focused ? '已定位 · ' : ''}${row.name}（${slotName(row.slot)} · ${equipmentQualityName(row.quality)}${setText}）`,
                440, 22, focused ? Palette.gold : equipmentQualityColor(row.quality), -250, y + 20);
            // 费用与缺口分开写：缺什么、缺多少都用中文名（原来是 `缺 silver/iron`）。
            if (locked) {
                resourceGap(parent, missing, { x: 70, y: y - 16, width: 520 });
            } else {
                costRow(parent, row.forgeCost, { x: 70, y: y - 16, width: 520 });
            }
            const btn = button(parent, locked ? '缺材料' : '打造', 110, 44, 260, y, () => {
                const r = session.forge(blueprintId);
                if (r.ok) {
                    // 新手引导「打造与套装」：真的打出来才算学会。
                    session.ackGuide('workshop');
                }
                this.params.audio.sfx(r.ok ? 'material' : 'click');
                if (!r.ok) this.failToast(r, '打造');
                if (r.ok && focused) {
                    this.focusBlueprintId = '';
                    this.tab = 'equip';
                    this.render();
                    this.params.nav.openEquipmentDetail({ itemUid: r.value.uid, from: 'workshop' });
                    return;
                }
                this.render();
            }, locked ? Palette.panelLight : Palette.accent, 21);
            this.skinNode(btn, locked ? 'btn-disabled' : 'btn-primary');
            y -= 104;
        }
        y = this.renderColorGear(parent, y);
        // 展示未解锁的常规蓝图预览（按七槽各取前排代表，方便玩家查看装备立绘与掉落来源）。
        const knownSet = new Set(state.knownBlueprintIds);
        const previews = config.equipment
            .filter((e) => !knownSet.has(e.id) && e.quality < 6 && !e.ownerHeroId)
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
                this.skinNode(iconBox, equipmentIconName(row.slot, row.name));
                labelLeft(parent, `${row.name}（${slotName(row.slot)} · ${equipmentQualityName(row.quality)}）`,
                    460, 22, equipmentQualityColor(row.quality), -250, y + 18);
                const srcName = config.maps.find((m) => m.id === row.sourceMapId)?.name ?? row.sourceMapId;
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
    private renderColorGear(parent: Node, y0: number): number {
        const { session, config } = this.params;
        const state = session.state;
        const ownedHeroIds = new Set(Object.values(state.heroes).map((h) => h.heroId));
        const colorGears = config.equipment.filter((e) => e.quality >= 6 && !!e.ownerHeroId && ownedHeroIds.has(e.ownerHeroId!));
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
                const r = session.forge(gear.id);
                this.params.audio.sfx(r.ok ? 'material' : 'click');
                if (!r.ok) this.failToast(r, '打造');
                this.render();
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
        y -= 56;
        for (const item of items) {
            const row = config.equipment.find((e) => e.id === item.blueprintId);
            if (!row) continue;
            const wearer = this.wearerOf(item.uid);
            const protectedReason = this.protectReason(item);
            // 装备卡走共享组件：词条行、锁定、穿戴状态全站一个口径（§3.5.6）。
            equipmentCard(parent, {
                itemUid: item.uid,
                name: row.name,
                slot: row.slot,
                slotName: slotName(row.slot),
                quality: row.quality,
                qualityName: equipmentQualityName(row.quality),
                enhanceLevel: item.enhanceLevel,
                affixes: (item.affixes ?? []).map((a) => ({ stat: a.stat, value: a.value })),
                setId: row.setId,
                locked: item.locked,
                wearer: wearer ?? undefined,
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
            y -= 128;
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
            const lines = picked.map((x) => `${x.row.name} · ${equipmentQualityName(x.row.quality)}${x.item.enhanceLevel ? ` +${x.item.enhanceLevel}` : ''}`);
            const risky = picked.filter((x) => x.row.quality >= 5 || (x.item.enhanceLevel ?? 0) >= 1);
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
                    message: `本次 ${picked.length} 件里有 ${risky.length} 件是红色/彩色或已强化，分解后不可撤销。`,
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
        const candidates = Object.values(state.items);
        if (candidates.length === 0) {
            emptyState(parent, '还没有装备：先去「打造」页签做一件，再回来强化重铸。', {
                y: y - 20, action: '去打造', onAction: () => { this.tab = 'forge'; this.render(); },
                actionSkin: 'btn-primary', skin: (n, name) => this.skinNode(n, name),
            });
            return y - 200;
        }
        if (!this.selectedUid || !state.items[this.selectedUid]) this.selectedUid = candidates[0].uid;
        const item: ItemState = state.items[this.selectedUid];
        const row = config.equipment.find((e) => e.id === item.blueprintId)!;
        rect(parent, 690, 130, Palette.panelLight, 0, y);
        labelLeft(parent, `${row.name} +${item.enhanceLevel}（上限 +${config.balance.maxEnhanceLevel}）`, 640, 28, equipmentQualityColor(row.quality), -320, y + 40);
        // 词条逐行写清实际值与取值范围（共享组件，§3.5.6）。
        const affixes = item.affixes ?? [];
        if (affixes.length > 0) {
            affixRow(parent, affixes[0], { y: y + 2 });
        } else {
            labelLeft(parent, '词条：无（旧装备，重铸一次即可生成）', 690, 19, Palette.dim, -345, y + 2);
        }
        if (affixes.length > 1) {
            affixRow(parent, affixes[1], { y: y - 26 });
        }
        const bonus = Math.floor(item.enhanceLevel * 5);
        labelLeft(parent, `强化只提高基础属性：当前 +${bonus}%`, 690, 19, Palette.dim, -345, y - 34);
        y -= 160;

        // 选择装备：完整候选、两列铺开，走页面滚动区访问末项（UI-05 去固定截断）。
        candidates.forEach((it, index) => {
            const rr = config.equipment.find((e) => e.id === it.blueprintId)!;
            const col = index % 2;
            const row = Math.floor(index / 2);
            const btn = button(parent, `${rr.name} +${it.enhanceLevel}`, 320, 52,
                -170 + col * 340, y - row * 62, () => {
                    this.selectedUid = it.uid;
                    this.render();
                }, this.selectedUid === it.uid ? Palette.vermilion : Palette.panelLight, 19);
            this.skinNode(btn, this.selectedUid === it.uid ? 'btn-primary' : 'btn-normal');
        });
        y -= 66 + Math.max(0, Math.ceil(candidates.length / 2) - 1) * 62;

        const costView = session.costOf('enhance', item.uid);
        const costText = costView.ok ? Object.entries(costView.value.cost)
            .map(([k, v]) => `${resourceName(k)} ${v}`).join(' ') : '费用未知';
        const canEnhance = item.enhanceLevel < config.balance.maxEnhanceLevel;
        const enh = button(parent, canEnhance ? `强化（${costText}）` : '已满强化', 300, 52, -160, y, () => {
            // 微信小游戏没有 window.confirm，确认一律走全屏模态框（U-12 / F-11）。
            const doEnhance = (): void => {
                const r = session.enhanceEquipment(item.uid);
                this.params.audio.sfx(r.ok ? 'material' : 'click');
                if (!r.ok) this.failToast(r, '强化');
                this.render();
            };
            if (!session.state.settings.confirmNormalEnhance) { doEnhance(); return; }
            confirmOverlay(this.root, {
                title: '确认强化',
                message: `强化「${row.name}」到 +${item.enhanceLevel + 1}，消耗 ${costText}。`,
                detail: [`强化只提高基础属性，不影响词条与套装`],
                confirmText: '强化',
                onConfirm: doEnhance,
            });
        }, canEnhance ? Palette.accent : Palette.dim, 20);
        this.skinNode(enh, canEnhance ? 'btn-primary' : 'btn-disabled');

        const reforge = button(parent, '重铸（锁第 1 条）', 300, 52, 160, y, () => {
            const r = session.reforgeAffix(item.uid, 0);
            if (!r.ok) { this.failToast(r, '重铸'); return; }
            const changed = r.value.after[1];
            label(parent, `重铸结果：${statName(changed.stat)}+${changed.value}`, 20, Palette.heal, 0, y + 76);
            this.render();
        }, Palette.panelLight, 20);
        this.skinNode(reforge, 'btn-normal');
        y -= 78;

        const lock = button(parent, item.locked ? '解锁装备' : '锁定装备', 300, 48, -160, y, () => {
            const r = session.setItemLocked(item.uid, !item.locked);
            if (!r.ok) this.failToast(r, '锁定');
            this.render();
        }, Palette.panelLight, 20);
        this.skinNode(lock, 'btn-normal');

        // 套装进度（只从穿戴的四防具计算）
        const wearer = this.wearerOf(item.uid);
        if (wearer) {
            const bonuses = session.getSetBonus(wearer);
            for (const b of bonuses.slice(0, 3)) {
                setRow(parent, b.name, b.pieces, { y: y + 60, width: 690 });
                label(parent, b.bonus, 20, b.active ? Palette.heal : Palette.dim, 0, y + 36);
                y -= 30;
            }
        }
        return y - 40;
    }

    private renderItems(parent: Node, y0: number): number {
        let y = y0;
        labelLeft(parent, '探索道具与奇物', 690, 21, Palette.dim, -345, y);
        y -= 56;
        rect(parent, 690, 80, Palette.panel, 0, y);
        labelLeft(parent, '回城卷轴 / 火把 / 帐篷由工坊配方制作，奇物固定来源唯一且不可分解。', 640, 20, Palette.text, -320, y);
        y -= 100;
        const state = this.params.session.state;
        const unlockedRecipes = this.params.config.equipment.filter((row) => {
            const story = row.unlockCondition?.signatureUnlockId;
            return row.quality === 6 && story && state.signatureUnlocks.includes(story);
        }).length;
        labelLeft(parent, `已拥有唯一装备 ${state.ownedUniqueEquipment.length} 件 · 已解锁专属蓝图 ${unlockedRecipes} 款`, 640,
            20, Palette.dim, -320, y);
        if (state.knownBlueprintIds.length === 0) {
            emptyState(parent, '还没有可打造的蓝图：探索首通与试炼塔首通会掉落图纸残页。', { y: y - 70 });
            y -= 70;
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
                return this.params.config.heroes.find((r) => r.id === h.heroId)?.name ?? h.uid;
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
