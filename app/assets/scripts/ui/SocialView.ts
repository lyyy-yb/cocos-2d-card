import { Node } from 'cc';
import { ChatView } from './ChatView';
import { FriendsView } from './FriendsView';
import { UIBase } from './framework/UIBase';
import { clear, label, make, Palette, rect } from './Ui';

/**
 * 社交页薄壳（波 5）：聊天 / 好友两个 tab，内部复用 ChatView / FriendsView。
 * 返回键或「返回」触发 onClosed（UIManager 的 full 层栈负责生命周期）。
 *
 * <p>波 6 集成实测（2026-12-01）：本类原先是普通类（root 由构造器传入），
 * 而 App.ts 注册走的是 UIBase 生命周期（attachRoot / destroy）——
 * `v.attachRoot is not a function` 让整页空渲染（只剩垫底）。入口按钮（社）
 * 在波 5b 一直缺失，页面从未被真正打开过，这个断裂静默到今天才暴露。
 * 已正规化继承 UIBase；清理统一走 UIBase 的 onCleanup 链。
 */
export class SocialView extends UIBase {
    private body!: Node;
    private chatView: ChatView | null = null;
    private friendsView: FriendsView | null = null;

    constructor(private readonly onClosed: () => void) {
        super();
        // 订阅退订挂进 UIBase 清理链：destroy 时统一回收（与 showTab 的显式 dispose 同一套）。
        this.onCleanup(() => this.disposeTabs());
    }

    init(_params: unknown): void {
        this.render();
    }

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
        this.disposeTabs();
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
    private disposeTabs(): void {
        this.chatView?.dispose();
        this.friendsView?.dispose();
        this.chatView = null;
        this.friendsView = null;
    }
}
