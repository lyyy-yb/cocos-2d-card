import { EventTouch, Node } from 'cc';
import { Commodity, TYPE_NAME, commerceApi, fmtYuan } from '../net/CommerceApi';
import { uiManager } from './framework/UIManager';
import { UIBase } from './framework/UIBase';
import { label, Palette, rect } from './Ui';

/**
 * 商城页（波 3 商业化）：commercial.json 商品按类型分组展示。
 * 支付总开关在服务端（const.payment.enabled）——购买点击直接尝试创建订单，
 * 服务端按开关拒绝并返回原因，客户端只展示返回的消息（铁律：数值/开关不进客户端）。
 * 版号与支付资质到位后打开开关即可，界面零改动。
 */
export class ShopView extends UIBase {
    init(_params: unknown): void {
        void this.render();
    }

    async render(): Promise<void> {
        for (const c of this.root.children.slice()) { c.destroy(); }
        label(this.root, '商城', 40, Palette.gold, 0, 420);

        // 福利中心入口（波 3c）：首充/月卡每日领/成长基金/VIP 权益/限时礼包——
        // 「买」在商城，「领已买的」在权益中心，两层分开。
        // 权益领取不受支付开关限制，所以这个入口放在充值开关判断之前。
        const welfare = rect(this.root, 150, 56, Palette.panelLight, 240, 420, 'btn:welfare');
        label(welfare, '福利中心', 22, Palette.text);
        welfare.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            uiManager.open('benefits', {}).catch((err) => uiManager.toast((err as Error).message));
        });

        let rows: Commodity[];
        let locked = false;
        try {
            const list = await commerceApi.list();
            rows = list.items ?? list.rows ?? [];
            locked = Boolean(list.locked) || list.paymentEnabled === false;
        } catch (e) {
            label(this.root, `读取商城失败：${(e as Error).message}`, 24, Palette.accent, 0, 0);
            return;
        }
        if (locked && rows.length === 0) {
            label(this.root, '支付通道未开放 · 版号与支付资质到位后开放', 24, Palette.dim, 0, 40, 'locked');
            label(this.root, '已购权益请在福利中心领取', 20, Palette.dim, 0, -10, 'locked2');
            return;
        }
        if (rows.length === 0) {
            label(this.root, '商城暂未开放', 26, Palette.dim, 0, 0);
            return;
        }

        const groups: [string, string][] = [
            ['FIRST_RECHARGE', '首充特惠（账号限购一次）'],
            ['RECHARGE', '充值'],
            ['MONTH_CARD', '月卡（每日领取）'],
            ['GIFT_PACK', '超值礼包'],
            ['VIP', 'VIP'],
        ];
        let y = 360;
        for (const [type, name] of groups) {
            const group = rows.filter((r) => r.type === type);
            if (group.length === 0) { continue; }
            label(this.root, name, 26, Palette.gold, -330, y - 30);
            group.forEach((c, i) => {
                const card = rect(this.root, 300, 96, Palette.panelLight, -170 + (i % 2) * 340, y - Math.floor(i / 2) * 110);
                label(card, fmtYuan(c.price) + ' 元', 26, Palette.gold, -110, 24);
                label(card, TYPE_NAME[c.type] + (c.vipLevel ? ` VIP${c.vipLevel}` : '')
                    + (c.days ? ` · ${c.days}天` : ''), 16, Palette.dim, -110, -14);
                const b = rect(card, 110, 44, Palette.accent, 90, 0, 'btn');
                label(b, c.limit ? `限${c.limit}次` : '购买', 18, Palette.text);
                b.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                    e.propagationStopped = true;
                    this.buy(c);
                });
            });
            y -= group.length <= 2 ? 130 : group.length * 115 + 30;
        }
        label(this.root, '支付通道未开放 · 版号与支付资质到位后开放', 18, Palette.dim, 0, -520, 'paynote');
    }

    private async buy(c: Commodity): Promise<void> {
        // 支付总开关在服务端：开关关闭时拒绝创建订单并返回原因，客户端只展示。
        try {
            const r = await commerceApi.createOrder(c.id);
            this.toast(`订单已创建 ${String(r.orderId).slice(0, 8)}（待支付）`);
        } catch (e) {
            this.toast((e as Error).message);
        }
    }

    private toast(msg: string): void {
        const n = rect(this.root, 460, 80, Palette.panel, 0, -480, 'toast');
        label(n, msg, 22, Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}
