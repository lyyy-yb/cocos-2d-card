import { Node } from 'cc';
import { ActivityInfo, wave2Api } from '../net/Wave2Api';
import { rewardText } from './LobbyView';
import { UIBase } from './framework/UIBase';
import { label, Palette, rect } from './Ui';

/**
 * 活动页（活动框架，波 3）：已注册的活动实例列表 + 分档领奖。
 *
 * <p>模板 enabled=0 时服务端不注册实例，列表为空 -> 本页显示「暂无活动」，
 * 大厅入口按钮随之隐藏（LobbyView 的 btn:activity 显隐逻辑）。
 * 签到模板与 TaskView 现有签到页两套并存（波 1 SigninService 口径 vs 活动 3 模板口径），
 * 合并口径是后续独立任务，本轮不合并。
 */
export class ActivityView extends UIBase {
    constructor(private readonly onClose: () => void) {
        super();
    }

    init(_params: unknown): void {
        void this.render();
    }

    async render(): Promise<void> {
        for (const c of this.root.children.slice()) { c.destroy(); }
        label(this.root, '活动', 40, Palette.gold, 0, 420);
        const back = rect(this.root, 120, 56, Palette.panelLight, -280, 420, 'btn:back');
        label(back, '返回', 24, Palette.text);
        back.on(Node.EventType.TOUCH_END, () => this.onClose());

        let items: ActivityInfo[];
        try {
            const r = await wave2Api.activityList();
            items = r.items ?? [];
        } catch (e) {
            label(this.root, `读取活动失败：${(e as Error).message}`, 24, Palette.accent, 0, 0);
            return;
        }
        if (items.length === 0) {
            label(this.root, '暂无活动 · 敬请期待', 26, Palette.dim, 0, 0);
            return;
        }
        items.slice(0, 6).forEach((a, i) => {
            const y = 280 - i * 150;
            const card = rect(this.root, 660, 130, Palette.panelLight, 0, y, `activity:${a.activityId}`);
            label(card, activityName(a), 24, Palette.gold, -180, 40);
            label(card, activitySub(a), 17, Palette.dim, -180, 6);
            const ts = a.targets ?? [];
            ts.slice(0, 3).forEach((t, j) => {
                const b = rect(card, 96, 52,
                    t.claimed ? Palette.panel : (t.claimable ? Palette.accent : Palette.panel),
                    60 + j * 110, 12, `actclaim:${a.activityId}:${t.target}`);
                label(b, tierLabel(t), 18, t.claimed ? Palette.dim : Palette.text);
                if (!t.claimed && t.claimable) {
                    b.on(Node.EventType.TOUCH_END, async () => {
                        try {
                            const r = await wave2Api.activityClaim(a.activityId, t.target);
                            const rewards = (r && r.rewards) || [];
                            this.toast(`已领取：${rewardText(rewards)}`);
                        } catch (e) {
                            this.toast((e as Error).message);
                        }
                        await this.render();
                    });
                }
            });
        });
    }

    private toast(msg: string): void {
        const n = rect(this.root, 520, 80, Palette.panel, 0, -460, 'toast');
        label(n, msg, 20, Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}

/** 活动名：优先词条，退化到类型名。 */
function activityName(a: ActivityInfo): string {
    const names: Record<string, string> = {
        SIGNIN: '七日签到', ACCUM_RECHARGE: '累充有礼', EXCHANGE: '限时兑换',
    };
    return (a.nameTerm ? String(a.nameTerm) : '') || names[a.type] || a.type;
}

/** 副文案：时间窗 / 可领状态摘要。 */
function activitySub(a: ActivityInfo): string {
    const ts = a.targets ?? [];
    const c = ts.filter((t) => t.claimable && !t.claimed).length;
    if (c > 0) { return `可领 ${c} 档`; }
    if (a.endAt) { return `至 ${a.endAt.slice(0, 10)}`; }
    return '进行中';
}

/** 档位按钮文案。 */
function tierLabel(t: { claimed: boolean; target: number }): string {
    return t.claimed ? '已领' : `第${t.target}档`;
}
