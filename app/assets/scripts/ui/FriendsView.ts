import { Label, Node, UITransform } from 'cc';
import { FriendInfo, FriendList, socialApi } from '../net/SocialApi';
import { protoWs } from '../net/ProtoWsTransport';
import { button, clear, fillRect, label, make, Palette, rect } from './Ui';

/**
 * 好友页（波 5 上线，波 6 WS 化，挂「社」入口）：
 * 好友列表（删除/拉黑）+ 收到的申请（同意/拒绝）+ 按 playerId 直接申请。
 *
 * <p>波 6 订阅 10032（收到申请）/ 10033（申请结果）实时刷新列表；断线期间的推送
 * 推不达不算丢——重连成功补拉一次列表兜底（与聊天页同一模式）。页面打开时也会全量拉一次，
 * 所以离线期间的申请/结果在进页时必然补齐。
 *
 * <p>拉黑的二次确认不弹独立弹窗（占位 UI 无弹窗组件）：首次点按置为「确认拉黑」高亮，
 * 3 秒内再点才执行，超时自动复位。上限/去重/拉黑语义全在服务端（schema-chat-friends.md F1~F11），
 * 客户端只展示。
 */
export class FriendsView {
    /** render() 建立的全部退订函数；dispose() 统一撤销。 */
    private unsubs: (() => void)[] = [];
    /** 打开页面时 WS 是否已连接：决定哪次 onStatus(true) 算「重连成功」。 */
    private connectedAtOpen = false;
    /** 推送触发的刷新合并：连续多条推送只重拉一次。 */
    private refreshTimer: ReturnType<typeof setTimeout> | null = null;
    /** 刷新序号：并发刷新时只有最后一次的数据允许上屏，旧响应不盖新数据。 */
    private refreshSeq = 0;

    constructor(private readonly root: Node) {}

    render(): void {
        clear(this.root);
        label(this.root, '好友', 30, Palette.gold, 0, 400);
        void this.refresh();

        this.connectedAtOpen = protoWs.connected;
        this.unsubs.push(protoWs.subscribeFriendRequests((p) => {
            this.toast(`收到 ${p.fromPlayerName} 的好友申请`);
            this.scheduleRefresh();
        }));
        this.unsubs.push(protoWs.subscribeFriendResults((p) => {
            this.toast(p.result === 'ACCEPTED' ? `${p.playerName} 同意了你的申请` : `${p.playerName} 拒绝了你的申请`);
            this.scheduleRefresh();
        }));
        this.unsubs.push(protoWs.onStatus((connected) => {
            if (connected && !this.connectedAtOpen) {
                this.scheduleRefresh();
            }
            this.connectedAtOpen = connected;
        }));
    }

    /** 生命周期收口：退订推送与状态监听（SocialView 切 tab / 关页时调用）。 */
    dispose(): void {
        for (const unsub of this.unsubs.splice(0)) {
            unsub();
        }
        if (this.refreshTimer) {
            clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
        }
    }

    private scheduleRefresh(): void {
        if (this.refreshTimer) {
            return;
        }
        this.refreshTimer = setTimeout(() => {
            this.refreshTimer = null;
            if (this.root.isValid) {
                void this.refresh();
            }
        }, 150);
    }

    private async refresh(): Promise<void> {
        const seq = ++this.refreshSeq;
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
        if (seq !== this.refreshSeq) { return; }
        const friends = list.friends ?? [];

        label(this.root, `好友 ${friends.length}/${list.maxCount}`, 24, Palette.gold, -200, 340);
        friends.slice(0, 6).forEach((f, i) => {
            const y = 290 - i * 70;
            const row = rect(this.root, 420, 60, Palette.panelLight, -140, y, `fr:${f.playerId}`);
            label(row, f.name, 20, Palette.text, -185, 0);
            const rm = button(row, '删除', 70, 44, 100, 0, () => {
                void (async () => {
                    try {
                        await socialApi.friendRemove(f.playerId);
                        this.toast(`已删除 ${f.name}`);
                    } catch (e) {
                        this.toast((e as Error).message, true);
                    }
                    void this.refresh();
                })();
            }, Palette.panel, 16);
            rm.getComponent(UITransform)?.setContentSize(70, 44);

            // 拉黑不可逆（删好友 + 单向屏蔽，且本页无解除入口）：两段式确认——
            // 首点置「确认拉黑」高亮，3 秒内再点才执行，超时复位。
            // 状态放在本行闭包里（与数字键盘 buffer 同款写法），刷新重建行时自然复位。
            let blockArmed = false;
            let disarmTimer: ReturnType<typeof setTimeout> | null = null;
            const setBlockUi = (armedNow: boolean): void => {
                if (!blk.isValid) {
                    return;
                }
                const l = blk.getChildByName('label')?.getComponent(Label);
                if (l) {
                    l.string = armedNow ? '确认拉黑' : '拉黑';
                }
                fillRect(blk, armedNow ? Palette.accent : Palette.panel);
            };
            const blk = button(row, '拉黑', 70, 44, 172, 0, () => {
                if (!blockArmed) {
                    blockArmed = true;
                    setBlockUi(true);
                    if (disarmTimer) {
                        clearTimeout(disarmTimer);
                    }
                    disarmTimer = setTimeout(() => {
                        blockArmed = false;
                        setBlockUi(false);
                    }, 3000);
                    return;
                }
                if (disarmTimer) {
                    clearTimeout(disarmTimer);
                    disarmTimer = null;
                }
                void (async () => {
                    try {
                        await socialApi.friendBlock(f.playerId);
                        this.toast(`已拉黑 ${f.name}`);
                    } catch (e) {
                        this.toast((e as Error).message, true);
                    }
                    void this.refresh();
                })();
            }, Palette.panel, 16);
            blk.getComponent(UITransform)?.setContentSize(70, 44);
        });

        label(this.root, '收到的申请', 24, Palette.gold, -200, -160);
        reqs.items.slice(0, 4).forEach((r, i) => {
            const y = -200 - i * 64;
            const row = rect(this.root, 420, 56, Palette.panel, -140, y, `freq:${r.playerId}`);
            label(row, `${r.name} 请求加好友`, 20, Palette.text, -160, 0);
            const ok = button(row, '同意', 70, 44, 110, 0, () => {
                void (async () => {
                    try {
                        await socialApi.friendAgree(r.playerId);
                        this.toast(`已同意 ${r.name}`);
                    } catch (e) {
                        this.toast((e as Error).message, true);
                    }
                    void this.refresh();
                })();
            }, Palette.accent, 16);
            ok.getComponent(UITransform)?.setContentSize(70, 44);
            const no = button(row, '拒绝', 70, 44, 185, 0, () => {
                void (async () => {
                    try {
                        await socialApi.friendReject(r.playerId);
                    } catch (e) {
                        this.toast((e as Error).message, true);
                    }
                    void this.refresh();
                })();
            }, Palette.panelLight, 16);
            no.getComponent(UITransform)?.setContentSize(70, 44);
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
