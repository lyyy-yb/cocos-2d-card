import { Node } from 'cc';
import { MailItem, wave2Api } from '../net/Wave2Api';
import { configService } from '../config/ConfigService';
import { rewardText } from './LobbyView';
import { UIBase } from './framework/UIBase';
import { label, Palette, rect } from './Ui';

/** 邮件页（波 2）：列表（未读/已领标记）+ 领取附件（幂等走 rid，服务端保证）。 */
export class MailView extends UIBase {
    constructor(private readonly onChanged: () => void) {
        super();
    }

    init(_params: unknown): void {
        void this.render();
    }

    async render(): Promise<void> {
        for (const c of this.root.children.slice()) { c.destroy(); }
        let list;
        try {
            list = await wave2Api.mailList();
        } catch (e) {
            label(this.root, `读取邮件失败：${(e as Error).message}`, 24, Palette.accent, 0, 0);
            return;
        }
        const mails = list.mails ?? [];
        if (mails.length === 0) {
            label(this.root, '邮箱是空的', 26, Palette.dim, 0, 0);
            return;
        }
        mails.slice(0, 8).forEach((m: MailItem, i) => {
            const title = configService.term(m.titleTerm);
            const claimed = m.claimed;
            const y = 280 - i * 150;
            const card = rect(this.root, 620, 130, claimed ? Palette.panel : Palette.panelLight, 0, y, `mail:${m.mailId}`);
            label(card, title, 24, Palette.gold, -150, 40);
            label(card, claimed ? '附件已领取' : (m.items?.length ? '有附件待领' : '无附件'), 18,
                claimed ? Palette.dim : Palette.gold, -150, 6);
            label(card, m.createdAt?.slice(0, 10) ?? '', 16, Palette.dim, 150, -40);
            if (!claimed && m.dropId) {
                const b = rect(card, 160, 60, Palette.accent, 240, 0, `claim:${m.mailId}`);
                label(b, '领取', 24, Palette.text);
                b.on(Node.EventType.TOUCH_END, async () => {
                    try {
                        const r = await wave2Api.mailClaim(m.mailId);
                        this.toast(`已领取：${rewardText(r.rewards)}`);
                        this.onChanged();
                    } catch (e) {
                        this.toast((e as Error).message);
                    }
                });
            }
        });
        label(this.root, `共 ${list.total} 封 · 未读 ${list.unread ?? 0}`, 18, Palette.dim, 0, -300, 'cnt');
    }

    private toast(msg: string): void {
        const n = rect(this.root, 460, 80, Palette.panel, 0, -480, 'mailtoast');
        label(n, msg, 22, Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}
