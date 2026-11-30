import { BlockInputEvents, Node, UITransform } from 'cc';
import { configService } from '../config/ConfigService';
import { CardRow, GameApi } from '../net/GameApi';
import { CardGrowth, growthApi, Reward } from '../net/GrowthApi';
import { assetRepo, attachSprite } from '../core/AssetRepo';
import { UIBase } from './framework/UIBase';
import { skinBackground, skinNode } from './framework/UISkin';
import { button, CampColor, clear, label, make, Palette, rect } from './Ui';

/**
 * 武将详情（full 层弹窗）：大头像 + 名字/星级/职业/阵营 + 升级 + 波 4 养成面板
 * （升星 / 突破 / 碎片合成 / 分解 / 锁定，数据来自 GET /api/card/growth）。
 *
 * <p>养成成本与上限全由服务端 growth 响应给；内容线未出表时 available=false → 面板显示「未开放」
 * （服务端 provisional 口径，不是错误）。
 */
export class CardDetailView extends UIBase {
    private card!: CardRow;
    private onExit: () => void = () => undefined;
    private body!: Node;
    private growthBox!: Node;

    bindSkeleton(): void {
        skinBackground(this.root, 'bg-city', 750, 1334);
        const mask = make('mask', this.root, 750, 1334);
        mask.addComponent(BlockInputEvents);
        const panel = make('panel', this.root, 680, 1100, 0, -60);
        skinNode(panel, 'panel-main');
        panel.getComponent(UITransform)?.setContentSize(680, 1100);
        this.body = make('body', this.root, 660, 960, 0, -40);
        button(this.root, '关闭', 120, 60, 250, 500, () => this.onExit(), Palette.panelLight, 24);
    }

    public init(params: unknown): void {
        const p = (params ?? {}) as { card: CardRow; onExit?: () => void };
        this.card = p.card;
        this.onExit = p.onExit ?? (() => undefined);
        this.render();
    }

    private render(): void {
        clear(this.body);
        const c = this.card;
        const role = configService.role(c.role_id);
        const rarity = role?.rarity ?? 0;
        const camp = CampColor[role?.camp ?? ''] ?? Palette.panelLight;
        // 大头像框
        const frame = rect(this.body, 300, 300, camp, 0, 300);
        skinNode(frame, rarity >= 6 ? 'card-r6' : rarity >= 5 ? 'card-r5' : rarity >= 4 ? 'card-r4' : 'card-r0');
        frame.getComponent(UITransform)?.setContentSize(300, 300);
        assetRepo.roleIconFrame(c.role_id).then((f) => {
            if (frame.isValid && f) { attachSprite(frame, f, 260, 260, 'icon', 0, 0); }
        });
        label(this.body, configService.roleName(c.role_id), 40, Palette.gold, 0, 120);
        label(this.body, '★'.repeat(Math.min(6, rarity)), 26, rarity >= 6 ? Palette.crit : Palette.gold, 0, 80);
        label(this.body, role ? `${role.profession} · ${role.camp} · ${role.historyTag}` : '', 22, Palette.text, 0, 42);
        label(this.body, `等级 ${c.level}`, 26, Palette.text, -200, 4);
        const cost = c.upgradeCost ?? 0;
        button(this.body, cost > 0 ? `升级 ${cost} 银两` : '升级', 240, 72, 150, -34, async () => {
            await this.afterWrite(() => GameApi.upgradeCard(c.card_uid), '升级成功');
        }, Palette.accent, 24);
        // 养成面板（波 4）：升星/突破/碎片/合成/分解/锁定
        this.growthBox = make('growth', this.body, 660, 560, 0, -300);
        this.renderGrowth(c.card_uid);
    }

    /** 拉服务端 growth 面板数据并渲染；拉不到时显示原因（内容线未出表 / 网络）。 */
    private async renderGrowth(cardUid: number): Promise<void> {
        const box = this.growthBox;
        if (!box || !box.isValid) { return; }
        let g: CardGrowth;
        try {
            g = await growthApi.cardGrowth(cardUid);
        } catch (e) {
            label(box, `养成面板：${(e as Error).message}`, 22, Palette.dim, 0, 240);
            return;
        }
        if (!box.isValid) { return; }
        clear(box);
        if (!g.available) {
            label(box, '养成系统未开放（内容线出表中）', 24, Palette.dim, 0, 240);
            return;
        }
        label(box, `升星 ${g.star}/${g.maxStar}`, 26, Palette.gold, -220, 240);
        label(box, `突破 ${g.breakthrough}/${g.maxBreakthrough}`, 26, Palette.gold, 60, 240);
        label(box, `碎片 ${g.shardOwned}`, 22, Palette.text, 220, 240);
        label(box, g.locked ? '已锁定' : '未锁定', 20, Palette.dim, 220, 204);

        // 升星
        this.costButton(box, '升星', g.nextStarCost, g.star >= g.maxStar, -220, 150, () => growthApi.star(cardUid), '升星成功');
        // 突破
        this.costButton(box, '突破', g.nextBreakthroughCost, g.breakthrough >= g.maxBreakthrough, 0, 150,
            () => growthApi.breakthrough(cardUid), '突破成功');
        // 锁定（切换）
        const lockBtn = button(box, g.locked ? '解锁' : '锁定', 200, 64, 220, 150, async () => {
            await this.afterWrite(() => growthApi.lock(cardUid, !g.locked), g.locked ? '已解锁' : '已锁定');
        }, Palette.panelLight, 22);
        lockBtn.getComponent(UITransform)?.setContentSize(200, 64);

        // 合成（消耗碎片 → 整卡）
        const composeBtn = button(box, '碎片合成整卡', 300, 64, -160, 40, async () => {
            await this.afterWrite(() => growthApi.compose(g.roleId), '合成成功');
        }, Palette.panelLight, 22);
        composeBtn.getComponent(UITransform)?.setContentSize(300, 64);
        // 分解（卡 → 碎片/银两；锁定或上阵中由服务端拒绝）
        const decomposeBtn = button(box, '分解', 200, 64, 180, 40, async () => {
            await this.afterWrite(() => growthApi.decompose(cardUid), '分解成功');
        }, g.decomposeGain ? Palette.accent : Palette.panel, 22);
        decomposeBtn.getComponent(UITransform)?.setContentSize(200, 64);
        label(box, g.decomposeGain ? `分解可得 ${rewardLine(g.decomposeGain)}` : '分解：不可（锁定/上阵中）',
            18, Palette.dim, 0, -10);
        label(box, '成本与上限由服务端决定，界面不持有数值', 16, Palette.dim, 0, -60);
    }

    /** 带成本文案的动作按钮；封顶时禁用态。 */
    private costButton(parent: Node, name: string, cost: Reward[] | null, maxed: boolean,
                       x: number, y: number, act: () => Promise<unknown>, okMsg: string): void {
        const text = maxed ? `${name}（已满）` : `${name}${cost && cost.length > 0 ? ` ${rewardLine(cost)}` : ''}`;
        const b = button(parent, text, 200, 64, x, y, async () => {
            if (maxed) { return; }
            await this.afterWrite(act, okMsg);
        }, maxed ? Palette.panel : Palette.accent, 20);
        b.getComponent(UITransform)?.setContentSize(200, 64);
    }

    /** 写操作统一：执行 → 拉新卡数据 → toast → 重渲染；失败 toast 服务端原因。 */
    private async afterWrite(act: () => Promise<unknown>, okMsg: string): Promise<void> {
        try {
            await act();
            const all = await GameApi.cards();
            const fresh = all.find((x) => x.card_uid === this.card.card_uid) ?? this.card;
            this.card = fresh;
            this.toast(`${okMsg}${fresh.level !== this.card.level ? ` → Lv${fresh.level}` : ''}`);
            if (this.root.isValid) { this.render(); }
        } catch (e) {
            this.toast((e as Error).message, true);
        }
    }

    private toast(msg: string, warn = false): void {
        const n = make('toast', this.root, 520, 80, 0, -560);
        rect(n, 520, 80, Palette.panel);
        label(n, msg, 20, warn ? Palette.accent : Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}

function rewardLine(rs: Reward[]): string {
    return rs.map((r) => `${r.key}×${r.count}`).join(' ');
}
