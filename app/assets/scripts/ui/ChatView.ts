import { Node, UITransform } from 'cc';
import { ChatMessage, socialApi } from '../net/SocialApi';
import { button, clear, label, make, Palette, rect } from './Ui';

/**
 * 世界聊天页（波 5，挂「社」入口）：进频道拉历史 → 快捷喊话点击发送 → 5s 轮询新消息。
 *
 * <p>服务端口径：冷却 3s / 每分钟 10 条 / 敏感词命中即拒（客户端只展示 msg）；
 * 历史 Redis 挂了降级查库；WS 推送号段已占（10030），MVP 先 5s 轮询 history，迁移后改推送。
 *
 * <p>输入用**快捷喊话**（放置卡牌常见模式）：不引入原生 EditBox——原生输入框在
 * Android 上是弹系统输入法的复杂路径，占位 UI 阶段先绕开（自定义输入待 UI 正式化）。
 * 冷却/敏感词/频控全在服务端，快捷语只是内容的候选集。
 */
const QUICK_LINES = [
    '大家好，初来乍到',
    '有人一起推关吗',
    '求好友，互相关照',
    '群雄割据见',
    '今天体力用完了吗',
    '招募出 ★5 了！',
];

export class ChatView {
    private static readonly POLL_MS = 5000;
    private timer: ReturnType<typeof setInterval> | null = null;
    private list!: Node;
    /** 快捷语冷却中的按钮置灰（服务端冷却 3s，客户端按 3.2s 兜底）。 */
    private cooldownUntil = 0;

    constructor(private readonly root: Node) {}

    render(): void {
        clear(this.root);
        label(this.root, '世界频道', 30, Palette.gold, 0, 400);

        this.list = make('list', this.root, 700, 480, 0, 90);

        label(this.root, '快捷喊话', 22, Palette.dim, -240, -170);
        QUICK_LINES.forEach((line, i) => {
            const b = button(this.root, line, 330, 60, i % 2 === 0 ? -180 : 180,
                -230 - Math.floor(i / 2) * 74, () => this.send(line), Palette.panelLight, 20);
            b.getComponent(UITransform)?.setContentSize(330, 60);
        });

        label(this.root, '冷却 3 秒 · 敏感词拦截 · 每 5 秒刷新', 16, Palette.dim, 0, -390);
        void this.refreshList(this.list);
        this.timer = setInterval(() => {
            if (this.root.isValid) { void this.refreshList(this.list); }
        }, ChatView.POLL_MS);
    }

    onDestroy(): void {
        this.stopPoll();
    }

    private async send(line: string): Promise<void> {
        if (Date.now() < this.cooldownUntil) {
            this.toast('说得太快，歇口气', true);
            return;
        }
        this.cooldownUntil = Date.now() + 3200;
        try {
            await socialApi.send(line);
        } catch (e) {
            this.toast((e as Error).message, true);
            return;
        }
        if (this.list.isValid) { await this.refreshList(this.list); }
    }

    private async refreshList(list: Node): Promise<void> {
        let items: ChatMessage[];
        let source = '';
        try {
            const h = await socialApi.history(30);
            items = (h.items ?? []).slice().reverse();
            source = h.source ?? '';
        } catch (e) {
            if (list.isValid) {
                label(list, `读取聊天失败：${(e as Error).message}`, 20, Palette.accent, 0, 0);
            }
            return;
        }
        if (!list.isValid) { return; }
        clear(list);
        label(list, `最近 ${items.length} 条 · ${source === 'redis' ? 'Redis 历史' : '库'} · 每 5 秒刷新`,
            14, Palette.dim, 0, 260);
        items.slice(-18).forEach((m, i) => {
            const y = 230 - i * 26;
            label(list, m.playerName, 18, Palette.gold, -300, y);
            label(list, m.content, 18, Palette.text, -80, y);
        });
        if (items.length === 0) {
            label(list, '还没有人说话，来当第一个', 18, Palette.dim, 0, 0);
        }
    }

    private toast(msg: string, warn = false): void {
        const n = rect(this.root, 520, 70, Palette.panel, 0, -430, 'chat-toast');
        label(n, msg, 20, warn ? Palette.accent : Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}
