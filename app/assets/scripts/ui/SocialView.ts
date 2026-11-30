import { Node } from 'cc';
import { ChatView } from './ChatView';
import { FriendsView } from './FriendsView';
import { clear, label, make, Palette, rect } from './Ui';

/**
 * 社交页薄壳（波 5）：聊天 / 好友 两个 tab，内部复用 ChatView / FriendsView。
 * 返回键或「返回」触发 onClosed（UIManager 的 full 层栈负责生命周期）。
 */
export class SocialView {
    private body!: Node;
    private chatView: ChatView | null = null;
    private friendsView: FriendsView | null = null;

    constructor(private readonly root: Node, private readonly onClosed: () => void) {}

    render(): void {
        clear(this.root);
        label(this.root, '社交', 30, Palette.gold, 0, 420);
        const back = rect(this.root, 120, 56, Palette.panelLight, -280, 420, 'btn:back');
        label(back, '返回', 24, Palette.text);
        back.on(Node.EventType.TOUCH_END, () => this.onClosed());

        const body = make('body', this.root, 700, 800, 0, -20);
        this.body = body;
        this.showTab('chat');
    }

    private showTab(tab: 'chat' | 'friends'): void {
        // 切 tab 会销毁旧内容节点，但推送订阅挂在 WsClient 上、不随节点销毁——
        // 必须先显式退订，否则来回切换会堆积回调（波 6 订阅化的关键约束）。
        this.chatView?.dispose();
        this.friendsView?.dispose();
        this.chatView = null;
        this.friendsView = null;
        clear(this.body);
        const tabBtns = make('tabs', this.body, 700, 64, 0, 360);
        const mk = (code: string, name: string, x: number): void => {
            const on = tab === code;
            const b = rect(tabBtns, 320, 60, on ? Palette.gold : Palette.panelLight, x, 0, `s_tab:${code}`);
            label(b, name, 24, on ? Palette.bg : Palette.text);
            b.on(Node.EventType.TOUCH_END, () => this.showTab(code));
        };
        mk('chat', '世界聊天', -160);
        mk('friends', '好友', 160);

        const content = make('content', this.body, 700, 780, 0, -40);
        if (tab === 'chat') {
            this.chatView = new ChatView(content);
            this.chatView.render();
        } else {
            this.friendsView = new FriendsView(content);
            this.friendsView.render();
        }
    }

    /** 聊天 / 好友页的推送订阅要在切 tab / 关页时退订（防泄漏与回调堆积）。 */
    onDestroy(): void {
        this.chatView?.dispose();
        this.friendsView?.dispose();
        this.friendsView = null;
        this.chatView = null;
    }
}
