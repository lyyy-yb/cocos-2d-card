import { HttpClient, nextRid } from '../net/HttpClient';
import { Node } from 'cc';
import { UIBase } from './framework/UIBase';
import { label, Palette, rect } from './Ui';

/**
 * 擂台赛季结算（运营面板，非玩家功能）。
 *
 * 服务端 `POST /api/arena/settle` 默认关闭（开关 game.ops.arena-settle-enabled），
 * 按"名次档 → seasonRewardTiers"发赛季奖励；响应含 settled/alreadySettled/rankedPlayers/rewardedPlayers。
 *
 * 入口：RankView 底部弱化的"赛季结算"按钮（运营测试用；上线后由 GM 后台取代）。
 */
export class ArenaSettleView extends UIBase {
    init(_params: unknown): void {
        void this.render();
    }

    async render(): Promise<void> {
        for (const c of this.root.children.slice()) { c.destroy(); }
        label(this.root, '赛季结算（运营）', 32, Palette.gold, 0, 360);
        label(this.root, '按名次档发赛季奖励；重复调用返回 alreadySettled 且不重复发', 20, Palette.dim, 0, 310);
        const out = rect(this.root, 620, 60, Palette.panel, 0, -200, 'out');
        label(out, '点击下方按钮执行', 22, Palette.dim);
        const b = rect(this.root, 320, 90, Palette.accent, 0, -320, 'btn:settle');
        label(b, '执行赛季结算', 26, Palette.text);
        b.on(Node.EventType.TOUCH_END, async () => {
            try {
                const r = await HttpClient.post<Record<string, unknown>>(
                    '/api/arena/settle', { rid: nextRid() });
                label(out, `settled=${r['settled']} alreadySettled=${r['alreadySettled']}`
                    + ` ranked=${r['rankedPlayers']} 发奖=${r['rewardedPlayers']}`, 20, Palette.text);
            } catch (e) {
                label(out, `失败：${(e as Error).message}`, 20, Palette.accent);
            }
        });
    }
}
