import { Node, UITransform } from 'cc';
import { FriendInfo, socialApi } from '../net/SocialApi';
import { button, clear, label, make, Palette, rect } from './Ui';

/**
 * 好友页（波 5，挂「社」入口）：好友列表（删除）+ 收到的申请（同意/拒绝）+ 按名搜索申请。
 * 上限/去重/拉黑语义全在服务端（schema-chat-friends.md F1~F11），客户端只展示。
 */
export class FriendsView {
    constructor(private readonly root: Node) {}

    render(): void {
        clear(this.root);
        label(this.root, '好友', 30, Palette.gold, 0, 400);
        void this.refresh();
    }

    private async refresh(): Promise<void> {
        clear(this.root);
        label(this.root, '好友', 30, Palette.gold, 0, 400);
        let list: { friends: FriendInfo[]; maxCount: number };
        let reqs: { items: { playerId: number; name: string }[] };
        try {
            const fl = await socialApi.friendList();
            list = fl as FriendList;
            reqs = await socialApi.friendRequests();
        } catch (e) {
            label(this.root, `读取好友失败：${(e as Error).message}`, 20, Palette.accent, 0, 0);
            return;
        }
        const friends = list.friends ?? [];

        label(this.root, `好友 ${friends.length}/${list.maxCount}`, 24, Palette.gold, -200, 340);
        friends.slice(0, 6).forEach((f, i) => {
            const y = 290 - i * 70;
            const row = rect(this.root, 420, 60, Palette.panelLight, -140, y, `fr:${f.playerId}`);
            label(row, f.name, 22, Palette.text, -160, 0);
            const rm = button(row, '删除', 90, 44, 150, 0, async () => {
                try {
                    await socialApi.friendRemove(f.playerId);
                    this.toast(`已删除 ${f.name}`);
                } catch (e) {
                    this.toast((e as Error).message, true);
                }
                void this.refresh();
            }, Palette.panel, 18);
            rm.getComponent(UITransform)?.setContentSize(90, 44);
        });

        label(this.root, '收到的申请', 24, Palette.gold, -200, -160);
        reqs.items.slice(0, 4).forEach((r, i) => {
            const y = -200 - i * 64;
            const row = rect(this.root, 420, 56, Palette.panel, -140, y, `freq:${r.playerId}`);
            label(row, `${r.name} 请求加好友`, 20, Palette.text, -160, 0);
            const ok = button(row, '同意', 90, 44, 110, 0, async () => {
                try {
                    await socialApi.friendAgree(r.playerId);
                    this.toast(`已同意 ${r.name}`);
                } catch (e) {
                    this.toast((e as Error).message, true);
                }
                void this.refresh();
            }, Palette.accent, 18);
            ok.getComponent(UITransform)?.setContentSize(90, 44);
            const no = button(row, '拒绝', 90, 44, 190, 0, async () => {
                await socialApi.friendReject(r.playerId);
                void this.refresh();
            }, Palette.panelLight, 18);
            no.getComponent(UITransform)?.setContentSize(90, 44);
        });
        if (reqs.items.length === 0) {
            label(this.root, '暂无好友申请', 18, Palette.dim, -200, -160);
        }

        // 按 playerId 直接加（契约 F9：id 直加无需搜索——占位阶段的数字键盘完全可控，
        // 规避原生输入框；名前缀搜索服务端已有，待 UI 正式化接 EditBox）
        label(this.root, '输入玩家 ID 加好友', 22, Palette.dim, -200, -180);
        const pad = make('pad', this.root, 420, 260, -140, -350);
        rect(pad, 420, 260, Palette.panel, 0, 0);
        let buffer = '';
        const bufLabel = label(pad, '', 26, Palette.text, 0, 100);
        const redraw = (): void => {
            bufLabel.string = buffer.length === 0 ? '输入玩家 ID' : buffer;
            bufLabel.node.color = buffer.length === 0 ? Palette.dim : Palette.text;
        };
        redraw();
        const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '删', '0', '加'];
        keys.forEach((k, i) => {
            const b = button(pad, k, 118, 56, -140 + (i % 3) * 130, 40 - Math.floor(i / 3) * 62,
                () => {
                    if (k === '删') {
                        buffer = buffer.slice(0, -1);
                        redraw();
                        return;
                    }
                    if (k === '加') {
                        const id = Number(buffer);
                        if (buffer.length === 0 || !Number.isFinite(id) || id <= 0) {
                            this.toast('先输入玩家 ID', true);
                            return;
                        }
                        void (async () => {
                            try {
                                await socialApi.friendRequest(id);
                                this.toast(`已向玩家 ${id} 发出申请`);
                                buffer = '';
                                redraw();
                            } catch (e) {
                                this.toast((e as Error).message, true);
                            }
                        })();
                        return;
                    }
                    if (buffer.length < 10) {
                        buffer += k;
                        redraw();
                    }
                }, i === 11 ? Palette.accent : Palette.panelLight, 24);
            b.getComponent(UITransform)?.setContentSize(118, 56);
        });
    }

    private toast(msg: string, warn = false): void {
        const n = rect(this.root, 520, 70, Palette.panel, 0, -430, 'fr-toast');
        label(n, msg, 20, warn ? Palette.accent : Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}

