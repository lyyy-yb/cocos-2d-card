import { Node } from 'cc';
import { BENEFIT_NAME, BenefitItem, commerceApi } from '../net/CommerceApi';
import { rewardText } from './LobbyView';
import { UIBase } from './framework/UIBase';
import { label, Palette, rect } from './Ui';

/**
 * 权益中心（波 3c 商业化领取面板）：首充 / 月卡每日领 / 成长基金按等级 / VIP 权益 / 限时礼包。
 *
 * <p>数据全来自 {@code /api/commercial/benefits}（服务端逐行给 status + reason），
 * 客户端不持有任何条件判断——铁律：数值/开关不进客户端。
 * 权益表 {@code commercial-benefit.json} 的 dropId 未填实时，领取会被服务端明确拒绝
 * （不静默发空包），按钮照常给，服务端的话直接展示。
 *
 * <p>支付开关只管「买」，不管「领已买的」——权益领取不受 {@code const.payment.enabled} 限制。
 */
export class BenefitsView extends UIBase {
    constructor(private readonly onClose: () => void) {
        super();
    }

    init(_params: unknown): void {
        void this.render();
    }

    async render(): Promise<void> {
        for (const c of this.root.children.slice()) { c.destroy(); }
        label(this.root, '权益中心', 40, Palette.gold, 0, 420);
        const back = rect(this.root, 120, 56, Palette.panelLight, -280, 420, 'btn:back');
        label(back, '返回', 24, Palette.text);
        back.on(Node.EventType.TOUCH_END, () => this.onClose());

        let items: BenefitItem[];
        try {
            const list = await commerceApi.benefits();
            items = list.items ?? [];
        } catch (e) {
            label(this.root, `读取权益失败：${(e as Error).message}`, 24, Palette.accent, 0, 0);
            return;
        }
        if (items.length === 0) {
            label(this.root, '暂无可领取的权益', 26, Palette.dim, 0, 0);
            return;
        }
        // 服务端按模板分组有序返回；FUND_TIER 多档按 tier 升序自然排好
        items.slice(0, 9).forEach((b, i) => {
            const y = 300 - i * 105;
            const name = benefitName(b);
            const row = rect(this.root, 660, 92,
                b.status === 'CLAIMABLE' ? Palette.panelLight : Palette.panel, 0, y, `benefit:${b.claimKey ?? i}`);
            label(row, name, 24, Palette.gold, -220, 20);
            label(row, statusText(b), 17,
                b.status === 'CLAIMABLE' ? Palette.text : Palette.dim, -220, -14);
            const btnX = 250;
            if (b.status === 'CLAIMABLE') {
                const c = rect(row, 130, 56, Palette.accent, btnX, 0, `claim:${b.claimKey ?? i}`);
                label(c, '领取', 22, Palette.text);
                c.on(Node.EventType.TOUCH_END, async () => {
                    try {
                        const r = await commerceApi.claimBenefit(b.template, b.tier, b.refId);
                        // 服务端回放口径：换 rid 重复领不报错，replayed=true + rewards=[]——提示语区分开
                        this.toast(r.replayed ? '该权益已经领取过了' : `已领取：${rewardText(r.rewards ?? [])}`);
                    } catch (e) {
                        this.toast((e as Error).message);
                    }
                    await this.render();
                });
            } else {
                label(row, b.status === 'CLAIMED' ? '已领取' : '未达成', 20, Palette.dim, btnX, 0);
            }
        });
        label(this.root, '支付通道未开放 · 已购权益到账后在此领取', 16, Palette.dim, 0, -520, 'note');
    }

    private toast(msg: string): void {
        const n = rect(this.root, 520, 80, Palette.panel, 0, -460, 'toast');
        label(n, msg, 20, Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}

/** 行标题：模板名 + 档位/等级修饰。 */
function benefitName(b: BenefitItem): string {
    const base = BENEFIT_NAME[b.template] ?? b.template;
    if (b.template === 'FUND_TIER') { return `${base} · ${b.needLevel} 级档`; }
    if (b.template === 'VIP_BENEFIT') { return `${base} · VIP${b.needVipLevel}`; }
    return base;
}

/** 副文案：锁定原因（服务端文案，截短）/ 时间窗 / 每日口径提示。 */
function statusText(b: BenefitItem): string {
    if (b.status === 'LOCKED' && b.reason) {
        const r = b.reason.length > 26 ? `${b.reason.slice(0, 26)}…` : b.reason;
        return `未达成：${r}`;
    }
    if (b.template === 'MONTH_CARD_DAILY' && b.status === 'CLAIMED') { return '今日已领 · 明天再来'; }
    if (b.template === 'GIFT_CLAIM' && b.endAt) { return `活动期至 ${b.endAt.slice(0, 10)}`; }
    if (b.status === 'CLAIMED') { return '已领取'; }
    return '可领取';
}
