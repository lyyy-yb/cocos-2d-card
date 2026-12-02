import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, Palette, rect } from '../../ui/Ui';
import type { ItemState } from '../domain';

/**
 * 工坊页（M2）：四个工作区页签（打造 / 装备 / 强化重铸 / 道具），
 * 统一详情、比较、锁定、筛选与结果预览，不再把所有动作堆在一条长列表里。
 */
export class WorkshopView extends SgPage {
    private tab: 'forge' | 'equip' | 'enhance' | 'items' = 'forge';
    /** 当前选中的装备（强化重铸区用）。 */
    private selectedUid: string | null = null;
    /** 勾选待批量分解的装备。 */
    private checked = new Set<string>();

    protected render(): void {
        const content = this.beginRender('工坊');
        const tabs: Array<[typeof this.tab, string]> = [
            ['forge', '打造'], ['equip', '装备'], ['enhance', '强化重铸'], ['items', '道具'],
        ];
        let x = -330;
        for (const [key, text] of tabs) {
            const btn = button(content, text, 156, 50, x, PAGE_TOP + 10, () => {
                this.tab = key;
                this.render();
            }, this.tab === key ? Palette.accent : Palette.panelLight, 22);
            this.skinNode(btn, this.tab === key ? 'btn-primary' : 'btn-normal');
            x += 166;
        }
        let y = PAGE_TOP - 60;
        if (this.tab === 'forge') y = this.renderForge(content, y);
        else if (this.tab === 'equip') y = this.renderEquip(content, y);
        else if (this.tab === 'enhance') y = this.renderEnhance(content, y);
        else y = this.renderItems(content, y);
    }

    private renderForge(parent: Node, y0: number): number {
        const { session, config } = this.params;
        const state = session.state;
        let y = y0;
        label(parent, '蓝图（品质受工坊等级限制；固定来源可在详情查看）', 24, Palette.dim, -320, y);
        y -= 58;
        for (const blueprintId of state.knownBlueprintIds) {
            const row = config.equipment.find((e) => e.id === blueprintId);
            if (!row) continue;
            const view = session.costOf('forge', blueprintId);
            const missing = view.ok ? view.value.missing : {};
            const locked = Object.keys(missing).length > 0;
            rect(parent, 690, 82, Palette.panel, 0, y);
            const setText = row.setId ? ' · 套装' : '';
            label(parent, `${row.name}（${slotName(row.slot)} · 品质 ${row.quality}${setText}）`, 23, Palette.gold, -320, y + 18);
            const reason = locked ? `缺 ${Object.keys(missing).join('/')}` : `银两 ${row.forgeCost.silver ?? 0} · 精铁 ${row.forgeCost.iron ?? 0}`;
            label(parent, reason, 20, locked ? Palette.dim : Palette.text, -320, y - 14);
            const btn = button(parent, locked ? '打造' : '详情', 110, 44, 250, y, () => {
                if (locked) {
                    const r = session.forge(blueprintId);
                    this.params.audio.sfx(r.ok ? 'material' : 'click');
                    if (!r.ok) this.failToast(r, '打造');
                    this.render();
                } else {
                    this.params.nav.openEquipmentDetail({ itemUid: this.firstItemOfBlueprint(blueprintId), from: 'workshop' });
                }
            }, locked ? Palette.panelLight : Palette.accent, 21);
            this.skinNode(btn, locked ? 'btn-normal' : 'btn-primary');
            y -= 92;
        }
        return y;
    }

    private renderEquip(parent: Node, y0: number): number {
        const { session, config } = this.params;
        const state = session.state;
        let y = y0;
        const items = Object.values(state.items);
        if (items.length === 0) {
            label(parent, '背包为空，先去打造。', 24, Palette.dim, 0, y);
            return y - 50;
        }
        label(parent, `装备 ${items.length} 件 · 勾选后批量分解`, 24, Palette.dim, -320, y);
        y -= 56;
        for (const item of items) {
            const row = config.equipment.find((e) => e.id === item.blueprintId);
            if (!row) continue;
            const wearer = this.wearerOf(item.uid);
            const protectedReason = this.protectReason(item);
            rect(parent, 690, 78, Palette.panel, 0, y);
            const affix = (item.affixes ?? []).map((a) => `${statName(a.stat)}+${a.value}`).join(' ');
            label(parent, `${row.name} +${item.enhanceLevel} · ${slotName(row.slot)}${item.locked ? ' · 已锁' : ''}`,
                22, Palette.gold, -320, y + 16);
            label(parent, `${wearer ? `穿戴：${wearer}` : '未穿戴'} · ${affix}`, 19, Palette.dim, -320, y - 14);
            this.itemDetailButton(parent, item.uid, 140, y);
            const check = button(parent, protectedReason ? '保护' : (this.checked.has(item.uid) ? '✓ 已选' : '□ 分解'),
                116, 42, 252, y, () => {
                    if (protectedReason) { this.failToast({ ok: false, message: protectedReason }, '分解'); return; }
                    if (this.checked.has(item.uid)) this.checked.delete(item.uid);
                    else this.checked.add(item.uid);
                    this.render();
                }, protectedReason ? Palette.dim : Palette.panelLight, 19);
            this.skinNode(check, 'btn-normal');
            y -= 88;
        }
        const count = this.checked.size;
        const confirm = button(parent, count > 0 ? `批量分解（${count} 件）` : '批量分解', 640, 52, 0, y - 6, () => {
            if (count === 0) return;
            const r = session.decomposeItems(Array.from(this.checked));
            if (r.ok) {
                this.checked.clear();
                const gained = Object.entries(r.value.gained).filter(([, v]) => (v ?? 0) > 0)
                    .map(([k, v]) => `${kName(k)} +${v}`).join(' ');
                label(parent, `分解所得：${gained || '无'}`, 22, Palette.heal, 0, y - 60);
            } else {
                this.failToast(r, '分解');
            }
            this.render();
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
            label(parent, '还没有装备，先去打造。', 24, Palette.dim, 0, y);
            return y - 50;
        }
        if (!this.selectedUid || !state.items[this.selectedUid]) this.selectedUid = candidates[0].uid;
        const item: ItemState = state.items[this.selectedUid];
        const row = config.equipment.find((e) => e.id === item.blueprintId)!;
        rect(parent, 690, 130, Palette.panelLight, 0, y);
        label(parent, `${row.name} +${item.enhanceLevel}（上限 +${config.balance.maxEnhanceLevel}）`, 28, Palette.gold, -320, y + 40);
        const affixes = (item.affixes ?? []).map((a) => `${statName(a.stat)}+${a.value}`).join('  ');
        label(parent, `词条：${affixes || '无（旧装备）'}`, 21, Palette.text, -320, y + 2);
        const bonus = Math.floor(item.enhanceLevel * 5);
        label(parent, `强化只提高基础属性：当前 +${bonus}%`, 20, Palette.dim, -320, y - 34);
        y -= 160;

        // 选择装备
        let sx = -330;
        for (const it of candidates.slice(0, 4)) {
            const rr = config.equipment.find((e) => e.id === it.blueprintId)!;
            const btn = button(parent, `${rr.name} +${it.enhanceLevel}`.slice(0, 10), 160, 44, sx, y, () => {
                this.selectedUid = it.uid;
                this.render();
            }, this.selectedUid === it.uid ? Palette.accent : Palette.panelLight, 18);
            this.skinNode(btn, 'btn-normal');
            sx += 170;
        }
        y -= 66;

        const costView = session.costOf('enhance', item.uid);
        const costText = costView.ok ? Object.entries(costView.value.cost)
            .map(([k, v]) => `${kName(k)} ${v}`).join(' ') : '费用未知';
        const canEnhance = item.enhanceLevel < config.balance.maxEnhanceLevel;
        const enh = button(parent, canEnhance ? `强化（${costText}）` : '已满强化', 300, 52, -160, y, () => {
            const r = session.enhanceEquipment(item.uid);
            this.params.audio.sfx(r.ok ? 'material' : 'click');
            if (!r.ok) this.failToast(r, '强化');
            this.render();
        }, canEnhance ? Palette.accent : Palette.dim, 20);
        this.skinNode(enh, 'btn-primary');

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
                label(parent, `套装 ${b.name}：${b.pieces}/4 件 · ${b.bonus}`, 20, b.active ? Palette.heal : Palette.dim, 0, y + 60);
                y -= 30;
            }
        }
        return y - 40;
    }

    private renderItems(parent: Node, y0: number): number {
        let y = y0;
        label(parent, '探索道具与奇物', 24, Palette.dim, -320, y);
        y -= 56;
        rect(parent, 690, 80, Palette.panel, 0, y);
        label(parent, '回城卷轴 / 火把 / 帐篷由工坊配方制作，奇物固定来源唯一且不可分解。',
            20, Palette.text, -320, y);
        y -= 100;
        const state = this.params.session.state;
        label(parent, `已拥有唯一装备 ${state.ownedUniqueEquipment.length} 件 · 已解锁专属蓝图 ${state.signatureUnlocks.length} 件`,
            20, Palette.dim, -320, y);
        return y - 50;
    }

    private firstItemOfBlueprint(blueprintId: string): string {
        const item = Object.values(this.params.session.state.items).find((i) => i.blueprintId === blueprintId);
        return item?.uid ?? '';
    }

    private itemDetailButton(parent: Node, itemUid: string, x: number, y: number): void {
        const btn = button(parent, '详情', 100, 42, x, y, () => {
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
        return null;
    }
}

function slotName(slot: string): string {
    return ({ weapon: '武器', helmet: '头盔', armor: '防具', leggings: '绑腿', boots: '战靴',
        mount: '战马', trinket: '奇物', seal: '军印' } as Record<string, string>)[slot] ?? slot;
}
function statName(stat: string): string {
    return ({ hp: '生命', atk: '攻击', def: '防御', spd: '速度' } as Record<string, string>)[stat] ?? stat;
}
function kName(id: string): string {
    return ({ silver: '银两', food: '食物', wood: '木材', iron: '精铁', blueprint: '蓝图' } as Record<string, string>)[id] ?? id;
}
