import { BlockInputEvents, Node, UITransform } from 'cc';
import { configService } from '../config/ConfigService';
import { CardRow, GameApi } from '../net/GameApi';
import { assetRepo, attachSprite } from '../core/AssetRepo';
import { UIBase } from './framework/UIBase';
import { skinBackground, skinNode } from './framework/UISkin';
import { button, CampColor, label, make, Palette, rect } from './Ui';
import { rewardText } from './LobbyView';

/**
 * 武将详情/升级（full 层弹窗）：大头像 + 名字/星级/职业/阵营 + 升级按钮。
 * 升级花费由服务端给；点击升级后刷新并回传新等级。
 */
export class CardDetailView extends UIBase {
    private card!: CardRow;
    private onExit: () => void = () => undefined;
    private body!: Node;

    bindSkeleton(): void {
        skinBackground(this.root, 'bg-city', 750, 1334);
        const mask = make('mask', this.root, 750, 1334);
        mask.addComponent(BlockInputEvents);
        const panel = make('panel', this.root, 680, 900, 0, -20);
        skinNode(panel, 'panel-main');
        panel.getComponent(UITransform)?.setContentSize(680, 900);
        this.body = make('body', this.root, 660, 760, 0, -40);
        button(this.root, '关闭', 120, 60, 250, 420, () => this.onExit(), Palette.panelLight, 24);
    }

    public init(params: unknown): void {
        const p = (params ?? {}) as { card: CardRow; onExit?: () => void };
        this.card = p.card;
        this.onExit = p.onExit ?? (() => undefined);
        this.render();
    }

    private render(): void {
        const c = this.card;
        const role = configService.role(c.role_id);
        const rarity = role?.rarity ?? 0;
        const camp = CampColor[role?.camp ?? ''] ?? Palette.panelLight;
        // 大头像框
        const frame = rect(this.body, 300, 300, camp, 0, 240);
        skinNode(frame, rarity >= 6 ? 'card-r6' : rarity >= 5 ? 'card-r5' : rarity >= 4 ? 'card-r4' : 'card-r0');
        frame.getComponent(UITransform)?.setContentSize(300, 300);
        assetRepo.roleIconFrame(c.role_id).then((f) => {
            if (frame.isValid && f) { attachSprite(frame, f, 260, 260, 'icon', 0, 0); }
        });
        label(this.body, configService.roleName(c.role_id), 40, Palette.gold, 0, 60);
        label(this.body, '★'.repeat(Math.min(6, rarity)), 26, rarity >= 6 ? Palette.crit : Palette.gold, 0, 20);
        label(this.body, role ? `${role.profession} · ${role.camp} · ${role.historyTag}` : '', 22, Palette.text, 0, -20);
        label(this.body, `等级 ${c.level}`, 28, Palette.text, 0, -70);
        const cost = c.upgradeCost ?? 0;
        const b = button(this.body, cost > 0 ? `升级（${cost} 银两）` : '升级', 320, 90, 0, -170, async () => {
            try {
                await GameApi.upgradeCard(c.card_uid);
                // 刷新：重新拉卡表找到本卡
                const all = await GameApi.cards();
                const fresh = all.find((x) => x.card_uid === c.card_uid);
                if (fresh) {
                    this.card = fresh;
                    const n = make('toast', this.root, 460, 80, 0, -480);
                    rect(n, 460, 80, Palette.panel);
                    label(n, `升级成功 → Lv${fresh.level}`, 22, Palette.gold);
                    setTimeout(() => n.isValid && n.destroy(), 2000);
                    this.render();
                }
            } catch (e) {
                const n = make('toast', this.root, 460, 80, 0, -480);
                rect(n, 460, 80, Palette.panel);
                label(n, (e as Error).message, 22, Palette.accent);
                setTimeout(() => n.isValid && n.destroy(), 2200);
            }
        }, Palette.accent, 28);
        b.getComponent(UITransform)?.setContentSize(320, 90);
        void rewardText;
    }
}
