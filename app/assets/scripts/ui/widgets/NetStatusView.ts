import { Label, Node } from 'cc';
import { label, make, Palette, rect } from '../Ui';

/**
 * WS 网络状态条（阶段 1 B1）。
 *
 * 只在“曾经连上过 WS 后断开/重连”时出现；启动阶段的 connecting 不打扰玩家。
 * 状态由 {@link subscribe} 注入，组件不理解业务、不直接持有 WebSocket。
 */

export type NetStatusText = '' | '已连接' | '连接中…' | '重连中…' | '连接已关闭';

export class NetStatusView {
    readonly node: Node;
    private readonly text: Label;
    private readonly unsubscribe: () => void;
    private destroyed = false;
    private seenConnected = false;

    private constructor(node: Node, text: Label, unsubscribe: () => void) {
        this.node = node;
        this.text = text;
        this.unsubscribe = unsubscribe;
        this.setVisible(false, '');
    }

    static create(parent: Node, subscribe: (cb: (state: string) => void) => () => void): NetStatusView {
        const node = make('NetStatus', parent, 640, 52, 0, 620);
        rect(node, 640, 52, Palette.panel);
        const text = label(node, '', 20, Palette.dim);
        // 先构造再订阅：WS onState 会同步回放当前状态，此时 view 还未完成赋值。
        const view = new NetStatusView(node, text, () => {});
        view.attach(subscribe);
        return view;
    }

    attach(subscribe: (cb: (state: string) => void) => () => void): void {
        this.unsubscribe();
        this.unsubscribe = subscribe((state) => this.onState(state));
    }

    destroy(): void {
        if (this.destroyed || !this.node.isValid) {
            return;
        }
        this.destroyed = true;
        this.unsubscribe();
        this.node.destroy();
    }

    private onState(state: string): void {
        if (this.destroyed || !this.node.isValid || !this.text.node.isValid) {
            return;
        }
        if (state === 'connected') {
            this.seenConnected = true;
            this.setVisible(false, '');
            return;
        }
        if (!this.seenConnected) {
            // 登录前的首次 connecting 不展示；避免玩家还没连 WS 就看到告警。
            return;
        }
        const text = state === 'connecting' ? '连接中…'
            : state === 'reconnecting' ? '重连中…'
                : state === 'closed' ? '连接已关闭'
                    : '';
        this.setVisible(text !== '', text);
    }

    private setVisible(visible: boolean, text: string): void {
        this.node.active = visible;
        this.text.string = text;
    }
}
