import { Node, UITransform } from 'cc';
import { configService } from '../config/ConfigService';
import { CardRow, GameApi } from '../net/GameApi';
import { ATTR_NAME, EquipCardView, EquipItem, growthApi, SLOT_NAME } from '../net/GrowthApi';
import { uiManager } from './framework/UIManager';
import { button, clear, label, make, Palette, rect } from './Ui';

const SLOT_ORDER = ['WEAPON', 'ARMOR', 'ACCESSORY', 'HELMET'];

/**
 * 装备页（波 4，挂在背包 tab）：左侧卡列表（取前 6 张）→ 右侧四槽位 + 套装加成；
 * 点槽位从背包未穿戴装备里挑一件穿上；强化按钮走 /api/equip/enhance。
 *
 * <p>B3 口径：V25 之后装备不再堆在背包（player_item），一律走 /api/equip/*。
 * 属性/强化上限/加成全部由服务端给；内容线属性表未出时 attrs 为 null → 槽位显示「属性待出表」。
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

        // 左：卡列表（最多 6）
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
        const draw = (): void => {
            for (const n of this.root.children.filter((c) => c.name.startsWith('slot:') || c.name.startsWith('pick:'))) {
                clear(n);
                n.destroy();
            }
            SLOT_ORDER.forEach((slot, i) => {
                const s = view.slots.find((x) => x.slot === slot);
                const y = 300 - i * 95;
                const box = rect(this.root, 420, 84, Palette.panelLight, 100, y, `slot:${slot}`);
                label(box, SLOT_NAME[slot] ?? slot, 22, Palette.gold, -160, 22);
                if (s && s.equipUid != null) {
                    const attr = s.attrs ? attrLine(s.attrs) : '属性待出表';
                    label(box, `${s.itemKey} +${s.enhanceLevel}  ${attr}`, 16, Palette.text, 0, -18);
                    const un = button(box, '卸下', 80, 44, 160, 0, async () => {
                        await this.write(() => growthApi.unequip(s.equipUid!), '已卸下', picked.card_uid);
                    }, Palette.panel, 18);
                    un.getComponent(UITransform)?.setContentSize(80, 44);
                    if (s.enhanceLevel != null && s.enhanceLevel < (items.find((x) => x.equipUid === s.equipUid)?.maxEnhanceLevel ?? 0)) {
                        const en = button(box, '强化', 80, 44, 60, 0, async () => {
                            await this.write(() => growthApi.enhance(s.equipUid!), '强化成功', picked.card_uid);
                        }, Palette.accent, 18);
                        en.getComponent(UITransform)?.setContentSize(80, 44);
                    }
                } else {
                    label(box, '空', 18, Palette.dim, -160, -18);
                    const pick = button(box, '选择', 90, 44, 150, 0, () => {
                        picking = picking === slot ? null : slot;
                        draw();
                    }, Palette.panelLight, 18);
                    pick.getComponent(UITransform)?.setContentSize(90, 44);
                }
            });
            // 选择列表：该部位的未穿戴装备
            if (picking) {
                const cands = unused.filter((i) => i.slot === picking).slice(0, 4);
                const list = make(`pick:${picking}`, this.root, 420, 200, 100, -100);
                if (cands.length === 0) {
                    label(list, '背包里没有这个部位的装备', 18, Palette.dim, 0, 0);
                }
                cands.forEach((it, j) => {
                    const row = rect(list, 400, 44, Palette.panel, 0, 70 - j * 50);
                    label(row, `${it.itemKey} +${it.enhanceLevel}`, 18, Palette.text, -120, 0);
                    const ok = button(row, '穿上', 80, 40, 140, 0, async () => {
                        await this.write(() => growthApi.equip(it.equipUid, picked.card_uid), '已穿戴', picked.card_uid);
                    }, Palette.accent, 18);
                    ok.getComponent(UITransform)?.setContentSize(80, 40);
                });
            }
        };
        draw();
        // 套装加成
        label(this.root, '套装', 22, Palette.dim, 100, -90);
        if (view.sets.length === 0) {
            label(this.root, '未激活任何套装', 18, Palette.dim, 100, -130);
        }
        view.sets.forEach((s, i) => {
            label(this.root, `${s.setId} ${s.count} 件 → ${s.bonusTier} 档 ${attrLine(s.bonus)}`, 18, Palette.text, 100, -130 - i * 30);
        });
        label(this.root, `未穿戴装备 ${unused.length} 件 · 属性与上限由服务端给`, 16, Palette.dim, 0, -400);
        // 回武将详情（养成）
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
