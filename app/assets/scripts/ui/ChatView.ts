import { Node, UITransform } from 'cc';
import { ChatMessage, socialApi } from '../net/SocialApi';
import { protoWs } from '../net/ProtoWsTransport';
import { button, clear, label, make, Palette, rect } from './Ui';

/**
 * 世界聊天页（波 5 上线，波 6 WS 化，挂「社」入口）：
 * 进频道拉一次 history → 订阅 PUSH_CHAT_MESSAGE（10030）实时收新消息。
 *
 * <p>服务端口径：冷却 3s / 每分钟 10 条 / 敏感词命中即拒（客户端只展示 msg）；
 * 历史 Redis 挂了降级查库；WS 断线期间的消息**推不达不算丢**——重连成功后补拉一次 history 兜底。
 *
 * <p>订阅生命周期：render() 建一次订阅（推送 + WS 状态）、dispose() 统一退订。
 * WsClient 的推送监听不随 socket 重建，断线期间保持订阅即可，**不要在状态回调里反复 subscribe**
 * （回调会堆积）。自己发言服务端不回推（广播跳过发送者），所以发送成功后仍本地刷新一次。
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
    private list!: Node;
    /** 快捷语冷却中的按钮置灰（服务端冷却 3s，客户端按 3.2s 兜底）。 */
    private cooldownUntil = 0;
    /** render() 建立的全部退订函数；dispose() 统一撤销，防跨页泄漏。 */
    private unsubs: (() => void)[] = [];
    /** 打开页面时 WS 是否已连接：决定哪次 onStatus(true) 算「重连成功」。 */
    private connectedAtOpen = false;
    /** 推送触发的重绘合并：连续多条推送只刷新一次（整表重绘走 history 单一来源）。 */
    private repaintTimer: ReturnType<typeof setTimeout> | null = null;
    /** 刷新序号：并发刷新时只有最后一次的数据允许上屏，旧响应不盖新数据。 */
    private refreshSeq = 0;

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

        label(this.root, '冷却 3 秒 · 敏感词拦截 · 服务端实时推送', 16, Palette.dim, 0, -390);

        // 进频道先拉一次历史（REST/WS 同一来源）
        void this.refreshList(this.list);

        // 波 6：5 秒轮询下线，改订阅 10030 世界聊天推送。
        this.connectedAtOpen = protoWs.connected;
        this.unsubs.push(protoWs.subscribeChatMessages(() => this.scheduleRepaint()));
        // 重连成功（断→连转变）补拉一次 history 兜底：断线期间的消息推不达，
        // 已落库，历史接口是唯一真相。首连不补拉（初始刷新刚拉过）。
        this.unsubs.push(protoWs.onStatus((connected) => {
            if (connected && !this.connectedAtOpen) {
                this.scheduleRepaint();
            }
            this.connectedAtOpen = connected;
        }));
    }

    /** 生命周期收口：退订推送与状态监听（SocialView 切 tab / 关页时调用）。 */
    dispose(): void {
        for (const unsub of this.unsubs.splice(0)) {
            unsub();
        }
        if (this.repaintTimer) {
            clearTimeout(this.repaintTimer);
            this.repaintTimer = null;
        }
    }

    private scheduleRepaint(): void {
        if (this.repaintTimer) {
            return;
        }
        this.repaintTimer = setTimeout(() => {
            this.repaintTimer = null;
            if (this.list?.isValid) {
                void this.refreshList(this.list);
            }
        }, 150);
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
        // 自己的消息服务端不回推（广播跳过发送者）：发送成功后本地刷新一次
        if (this.list.isValid) { await this.refreshList(this.list); }
    }

    private async refreshList(list: Node): Promise<void> {
        const seq = ++this.refreshSeq;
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
        if (!list.isValid || seq !== this.refreshSeq) { return; }
        clear(list);
        label(list, `最近 ${items.length} 条 · ${source === 'redis' ? 'Redis 历史' : '库'} · 实时推送`,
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
