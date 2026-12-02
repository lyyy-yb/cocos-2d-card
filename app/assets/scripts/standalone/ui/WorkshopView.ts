import { SgPage, PAGE_TOP } from './page';
import { button, label, Palette, rect } from '../../ui/Ui';

/**
 * 工坊页（full 层）：蓝图锻造、装备强化与分解、穿戴入口。
 */
export class WorkshopView extends SgPage {
    protected render(): void {
        const content = this.beginRender('工坊');
        const { session, config } = this.params;
        const state = session.state;
        let y = PAGE_TOP;

        // —— 锻造 ——
        label(content, '锻造（蓝图来自宝箱与 Boss 首通）', 26, Palette.dim, 0, y);
        y -= 60;
        const known = state.knownBlueprintIds;
        if (known.length === 0) {
            label(content, '还没有蓝图：探索宝箱与击败 Boss 会给。', 24, Palette.dim, 0, y);
            y -= 70;
        }
        for (const blueprintId of known) {
            const row = config.equipment.find((e) => e.id === blueprintId);
            if (!row) continue;
            const already = Object.values(state.items).some((item) => item.blueprintId === blueprintId);
            rect(content, 690, 72, Palette.panel, 0, y);
            label(content, `${row.name}（${slotNameOf(row.slot)} · 品质 ${row.quality}）`, 24, Palette.gold, -280, y);
            const cost = Object.entries(row.forgeCost).map(([k, v]) => `${kName(k)} ${v}`).join('  ');
            label(content, cost, 22, Palette.dim, 40, y + 0);
            if (already) {
                label(content, '已拥有', 22, Palette.heal, 250, y);
            } else {
                button(content, '锻造', 120, 48, 250, y, () => {
                    const r = session.forge(blueprintId);
                    this.params.audio.sfx(r.ok ? 'material' : 'click');
                    if (!r.ok) { this.failToast(r, '锻造'); }
                    this.render();
                }, Palette.accent, 24);
            }
            y -= 84;
        }

        // —— 已有装备 ——
        label(content, '装备（强化提升属性 10%/级；已穿戴的不能分解）', 26, Palette.dim, 0, y);
        y -= 60;
        const items = Object.values(state.items);
        if (items.length === 0) {
            label(content, '还没有装备，先锻造一件。', 24, Palette.dim, 0, y);
            y -= 70;
        }
        const wearerOf = (itemUid: string): string | null => {
            for (const h of Object.values(state.heroes)) {
                if (Object.values(h.equipment).indexOf(itemUid) >= 0) return h.uid;
            }
            return null;
        };
        const heroName = (uid: string) => {
            const h = state.heroes[uid];
            return h ? config.heroes.find((x) => x.id === h.heroId)?.name ?? uid : uid;
        };
        for (const item of items) {
            const row = config.equipment.find((e) => e.id === item.blueprintId)!;
            const wearer = wearerOf(item.uid);
            rect(content, 690, 88, Palette.panel, 0, y);
            label(content, `${row.name} +${item.enhanceLevel}`, 26, Palette.gold, -280, y + 14);
            const enhCost = Object.entries(row.enhanceBaseCost).map(([k, v]) => `${kName(k)} ${v * (item.enhanceLevel + 1)}`).join('  ');
            label(content, `${wearer ? `穿戴中：${heroName(wearer)}` : '未穿戴'} · 强化 ${enhCost}`, 22, Palette.dim, -280, y - 16);
            if (item.enhanceLevel < config.balance.maxEnhanceLevel) {
                button(content, '强化', 110, 48, 200, y - 6, () => {
                    const r = session.enhanceEquipment(item.uid);
                    this.params.audio.sfx(r.ok ? 'material' : 'click');
                    if (!r.ok) { this.failToast(r, '强化'); }
                    this.render();
                }, Palette.panelLight, 24);
            } else {
                label(content, '满强化', 22, Palette.heal, 200, y - 6);
            }
            if (wearer) {
                button(content, '卸下', 110, 48, 20, y - 6, () => {
                    const r = session.unequipItem(wearer, row.slot);
                    if (!r.ok) { this.failToast(r, '卸下'); }
                    this.render();
                }, Palette.panelLight, 24);
            } else {
                button(content, '分解', 110, 48, 20, y - 6, () => {
                    const r = session.decomposeEquipment(item.uid);
                    this.params.audio.sfx(r.ok ? 'material' : 'click');
                    if (!r.ok) { this.failToast(r, '分解'); }
                    this.render();
                }, Palette.panelLight, 24);
            }
            y -= 100;
        }
    }
}

function slotNameOf(slot: string): string {
    return ({ weapon: '武器', armor: '铠甲', seal: '军印' } as Record<string, string>)[slot] ?? slot;
}

function kName(id: string): string {
    return ({ silver: '银两', food: '食物', wood: '木材', iron: '精铁', blueprint: '蓝图' } as Record<string, string>)[id] ?? id;
}
