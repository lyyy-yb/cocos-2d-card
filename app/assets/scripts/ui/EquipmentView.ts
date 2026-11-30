import { Node, UITransform } from 'cc';
import { configService } from '../config/ConfigService';
import { CardRow, GameApi } from '../net/GameApi';
import { ATTR_NAME, EquipCardView, EquipItem, growthApi, SLOT_NAME } from '../net/GrowthApi';
import { uiManager } from './framework/UIManager';
import { button, clear, label, make, Palette, rect } from './Ui';

const SLOT_ORDER = ['WEAPON', 'ARMOR', 'ACCESSORY', 'HELMET'];

/**
 * 装备页（波 4，挂在背包 tab）：左侧武将列表 → 右侧四槽位 + 套装 + 汇总加成；
 * 空槽位「选择」从背包未穿戴装备里挑一件穿上；已穿戴可「卸下」/「强化」。
 *
 * <p>契约以服务端为准（EquipmentService）：equip/card 返回 {cardUid, equipped[], sets{}, bonus{}}，
 * equip/list 每行含 slot/tier/enhanceLevel/maxEnhanceLevel/attrs/equipped/cardUid。
 * 属性/上限/加成全部服务端给；内容线属性表未出时 attrs 为 null → 槽位显示「属性待出表」。
 */
export class EquipmentView {
    constructor(private readonly root: Node) {}

    async render(cardUid?: number): Promise<void> {
        clear(this.root);
        let cards: CardRow[];
        let items: EquipItem[];
        try {
            [cards, items] = await Promise.all([GameApi.cards(), growthApi.equipList()]);
        } catch (e) {
            label(this.root, `读取装备失败：${(e as Error).message}`, 22, Palette.accent, 0, 0);
            return;
        }
        if (cards.length === 0) {
            label(this.root, '还没有武将', 24, Palette.dim, 0, 0);
            return;
        }
        const picked = cards.find((c) => c.card_uid === cardUid) ?? cards[0];
        const unused = items.filter((i) => !i.equipped);

        // 左：武将列表（最多 6）
        label(this.root, '武将', 22, Palette.dim, -240, 380);
        cards.slice(0, 6).forEach((c, i) => {
            const on = c.card_uid === picked.card_uid;
            const row = rect(this.root, 200, 60, on ? Palette.gold : Palette.panelLight, -240, 320 - i * 70, `eqcard:${c.card_uid}`);
            label(row, configService.roleName(c.role_id), 22, on ? Palette.bg : Palette.text);
            row.on(Node.EventType.TOUCH_END, () => { void this.render(c.card_uid); });
        });

        // 右：四槽位 + 套装
        let view: EquipCardView;
        try {
            view = await growthApi.equipCard(picked.card_uid);
        } catch (e) {
            label(this.root, `读取槽位失败：${(e as Error).message}`, 22, Palette.accent, 100, 0);
            return;
        }
        label(this.root, `${configService.roleName(picked.role_id)} 的装备`, 26, Palette.gold, 100, 380);
        let picking: string | null = null;
        const panel = make('slots', this.root, 440, 420, 100, 120);
        const draw = (): void => {
            clear(panel);
            SLOT_ORDER.forEach((slot, i) => {
                const worn = view.equipped.find((x) => x.slot === slot);
                const y = 160 - i * 95;
                const box = rect(panel, 420, 84, Palette.panelLight, 0, y, `slot:${slot}`);
                label(box, SLOT_NAME[slot] ?? slot, 22, Palette.gold, -160, 22);
                if (worn) {
                    const it = items.find((x) => x.equipUid === worn.equipUid);
                    const attr = it?.attrs ? attrLine(it.attrs) : '属性待出表';
                    label(box, `${worn.itemKey} +${worn.enhanceLevel}`, 16, Palette.text, -20, 22);
                    label(box, attr, 15, Palette.dim, 0, -18);
                    const un = button(box, '卸下', 80, 44, 160, 0, async () => {
                        await this.write(() => growthApi.unequip(worn.equipUid), '已卸下', picked.card_uid);
                    }, Palette.panel, 18);
                    un.getComponent(UITransform)?.setContentSize(80, 44);
                    const max = it?.maxEnhanceLevel ?? 0;
                    if (worn.enhanceLevel < max) {
                        const en = button(box, '强化', 80, 44, 60, 0, async () => {
                            await this.write(() => growthApi.enhance(worn.equipUid), '强化成功', picked.card_uid);
                        }, Palette.accent, 18);
                        en.getComponent(UITransform)?.setContentSize(80, 44);
                    }
                } else {
                    label(box, '空', 18, Palette.dim, -20, 0);
                    const pick = button(box, picking === slot ? '收起' : '选择', 90, 44, 120, 0, () => {
                        picking = picking === slot ? null : slot;
                        draw();
                    }, Palette.panelLight, 18);
                    pick.getComponent(UITransform)?.setContentSize(90, 44);
                }
            });
            // 选择列表：该部位的未穿戴装备
            if (picking) {
                const cands = unused.filter((i) => i.slot === picking).slice(0, 4);
                const list = make('pick', panel, 420, 200, 0, -200);
                rect(list, 420, 200, Palette.panel, 0, 0);
                if (cands.length === 0) {
                    label(list, '背包里没有这个部位的装备', 18, Palette.dim, 0, 60);
                }
                cands.forEach((it, j) => {
                    const row = rect(list, 400, 40, Palette.panelLight, 0, 60 - j * 46);
                    label(row, `${it.itemKey} +${it.enhanceLevel}`, 17, Palette.text, -100, 0);
                    const ok = button(row, '穿上', 76, 36, 150, 0, async () => {
                        await this.write(() => growthApi.equip(it.equipUid, picked.card_uid), '已穿戴', picked.card_uid);
                    }, Palette.accent, 17);
                    ok.getComponent(UITransform)?.setContentSize(76, 36);
                });
            }
        };
        draw();

        // 套装 + 汇总加成
        label(this.root, '套装', 22, Palette.dim, 100, -120);
        const setIds = Object.keys(view.sets);
        if (setIds.length === 0) {
            label(this.root, '未激活任何套装', 18, Palette.dim, 100, -158);
        }
        setIds.slice(0, 3).forEach((id, i) => {
            const s = view.sets[id];
            label(this.root, `套装 ${id}：${s.count} 件 → ${s.bonusTier} 档`, 18, Palette.text, 100, -158 - i * 28);
        });
        const bonus = Object.entries(view.bonus).filter(([, v]) => v !== 0);
        label(this.root, bonus.length > 0 ? `装备加成 ${attrLine(Object.fromEntries(bonus))}` : '装备加成：无', 18,
            Palette.gold, 100, -250);
        label(this.root, `未穿戴装备 ${unused.length} 件 · 属性与上限由服务端给`, 16, Palette.dim, 0, -400);
        const back = button(this.root, '武将养成', 180, 56, -240, -360, () => {
            void uiManager.open('card-detail', { card: picked, onExit: () => uiManager.close('card-detail') });
        }, Palette.panelLight, 20);
        back.getComponent(UITransform)?.setContentSize(180, 56);
    }

    private async write(act: () => Promise<unknown>, okMsg: string, cardUid: number): Promise<void> {
        try {
            await act();
            this.toast(okMsg);
            await this.render(cardUid);
        } catch (e) {
            this.toast((e as Error).message, true);
        }
    }

    private toast(msg: string, warn = false): void {
        const n = rect(this.root, 520, 80, Palette.panel, 0, -480, 'eqtoast');
        label(n, msg, 20, warn ? Palette.accent : Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}

function attrLine(attrs: Record<string, number>): string {
    return Object.entries(attrs)
        .map(([k, v]) => `${ATTR_NAME[k] ?? k}+${v}`)
        .join(' ');
}
