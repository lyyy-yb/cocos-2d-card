import { Color, EventTouch, Graphics, Label, Node, UITransform } from 'cc';
import { configService } from '../config/ConfigService';
import { CardRow, GachaResult, GameApi, GuideState } from '../net/GameApi';
import { wave2Api } from '../net/Wave2Api';
import { EquipmentView } from './EquipmentView';
import { ReplayScreen } from './ReplayScreen';
import { UIBase } from './framework/UIBase';
import { findByName, findByPrefix } from './framework/PrefabSupport';
import { uiManager } from './framework/UIManager';
import { skinBackground, skinNode } from './framework/UISkin';
import { DungeonView } from './DungeonView';
import { TowerView, WorldBossView } from './TowerBossView';
import { ArenaView } from './ArenaView';
import { wrap } from './PlotScreen';
import { assetRepo, attachSprite } from '../core/AssetRepo';
import { button, CampColor, clear, fillRect, label, make, Palette, rect } from './Ui';

const TABS: [string, string][] = [
    ['hero', '武将'], ['formation', '阵容'], ['bag', '背包'], ['stage', '关卡'], ['shop', '商店'],
];

/**
 * 占位大厅：五个 Tab（M0 验收：五 Tab 可点）。
 *
 * <p>这里展示的数值全部来自服务端接口或配置表，不在客户端推算任何属性（铁律 1、4）。
 */
export class LobbyView extends UIBase {
    private header!: Node;
    private body!: Node;
    private teamPower = 0;
    private stamina = 0;
    private nav: { onChallenge: (stageId: number, cleared: boolean) => void } =
        { onChallenge: () => undefined };

    /**
     * UIManager.build 调用：prefab（静态骨架）已实例化挂到 viewRoot。
     * 纯色底由代码补（prefab 只承载结构；阶段 3 换肤时美术在编辑器里替换为 Sprite）。
     */
    bindSkeleton(): void {
        skinBackground(this.root, 'bg-field', 750, 1334);

        this.header = findByName(this.root, 'header')!;
        this.body = findByName(this.root, 'body')!;
        skinNode(this.header, 'hud-bar');            // header 顶栏素材（§2.6 框架层）
        const tabbar = findByName(this.root, 'tabbar') ?? make('tabbar', this.root, 750, 140, 0, -607);
        skinNode(tabbar, 'tabbar');

        for (const n of findByPrefix(this.root, 'tab:')) {
            const code = n.name.slice(4);
            // prefab 的页签文字在节点自身 Label 上：换图标前摘下来，文字下移为子节点（图标在上文字在下）
            const selfLabel = n.getComponent(Label);
            const text = selfLabel ? selfLabel.string : code;
            if (selfLabel) { selfLabel.destroy(); }
            skinNode(n, `tabicon-${code}`);
            label(n, text, 24, Palette.text, 0, -76);
            n.on(Node.EventType.TOUCH_END, () => this.show(code));
        }
        findByName(this.root, 'btn:report')!.on(Node.EventType.TOUCH_END, () => {
            new ReplayScreen(this.root, () => {}).show();
        });
        findByName(this.root, 'btn:task')!.on(Node.EventType.TOUCH_END, () => {
            uiManager.open('task', { onExit: () => uiManager.close('task') });
        });
        findByName(this.root, 'btn:rank')!.on(Node.EventType.TOUCH_END, () => {
            uiManager.open('rank', {}).catch((e) => uiManager.toast((e as Error).message));
        });
        findByName(this.root, 'btn:mail')!.on(Node.EventType.TOUCH_END, () => {
            uiManager.open('mail', {}).catch((e) => uiManager.toast((e as Error).message));
        });
        // 活动入口（波 3c）：活动列表为空（模板 enabled=0）时整颗按钮隐藏——
        // 没有活动就不给一个点了必空的入口。列表拉取失败时也隐藏（不给假入口）。
        const actBtn = findByName(this.root, 'btn:activity');
        if (actBtn) {
            actBtn.on(Node.EventType.TOUCH_END, () => {
                uiManager.open('activity', {}).catch((e) => uiManager.toast((e as Error).message));
            });
            wave2Api.activityList().then((r) => {
                if (actBtn.isValid && (r.items ?? []).length === 0) {
                    actBtn.active = false;
                }
            }).catch(() => {
                if (actBtn.isValid) { actBtn.active = false; }
            });
        }
        // 波 5：聊天/好友入口（社）
        const socialBtn = findByName(this.root, 'btn:social');
        if (socialBtn) {
            socialBtn.on(Node.EventType.TOUCH_END, () => {
                uiManager.open('social', {}).catch((e) => uiManager.toast((e as Error).message));
            });
        }
    }

    /** 每次打开（UIManager 生命周期）：套参数并渲染当前页签。 */
    public init(params: unknown): void {
        const p = (params ?? {}) as { tab?: string };
        this.show(p.tab ?? 'stage');
    }

    /** 建号流程/外部设置回调（App 经 uiManager.getOpened 取本页后调用）。 */
    setNav(nav: { onChallenge: (stageId: number, cleared: boolean) => void }): void {
        this.nav = nav;
    }

    /** 功能开放状态；取不到（旧服务端 / 网络抖动）时为 null，按全部开放处理——最终由服务端拦。 */
    private guide: GuideState | null = null;
    private currentTab = 'stage';

    async show(tab: string): Promise<void> {
        this.currentTab = tab;
        await this.renderHeader();
        try {
            this.guide = await GameApi.guide();
        } catch (e) {
            this.guide = null;
        }
        clear(this.body);
        this.popGuide();
        label(this.body, TABS.find(([c]) => c === tab)?.[1] ?? tab, 40, Palette.gold, 0, 440);
        switch (tab) {
            case 'stage':
                this.renderCampaign();
                break;
            case 'hero':
                this.renderCards();
                break;
            case 'formation':
                this.renderFormation();
                break;
            case 'shop':
                // 招募保留；商城（充值/礼包/月卡/VIP）改走 full 层 ShopView（波 3 商业化）
                if (this.locked('GACHA')) {
                    this.renderLocked('GACHA');
                } else {
                    this.renderGacha();
                    const shopEntry = button(this.body, '商城 · 充值 / 月卡 / VIP', 480, 76, 0, -380,
                        () => { uiManager.open('shop', {}).catch((e) => this.toast((e as Error).message)); },
                        Palette.gold, 24);
                    shopEntry.getComponent(UITransform)?.setContentSize(480, 76);
                }
                break;
            case 'bag':
                // 波 4：背包 = 装备页（V25 后装备不再堆 player_item，一律走 /api/equip/*）
                await new EquipmentView(this.body).render();
                break;
            default:
                label(this.body, '暂未开放', 32, Palette.dim, 0, 0);
        }
    }

    private async renderHeader(): Promise<void> {
        try {
            const p = await GameApi.profile();
            this.renderWallet(p.power ?? 0, p.wallet ?? {});
        } catch (e) {
            this.setLabel('header/power', '读取资产失败');
        }
    }

    /** 10010 推送直接刷新钱包；不重拉 profile，也不重绘当前页签。 */
    applyBalances(balances: Record<string, number>): void {
        this.renderWallet(this.teamPower, { ...balances });
    }

    private renderWallet(power: number, wallet: Record<string, number>): void {
        this.teamPower = Number(power ?? 0);
        this.stamina = Number(wallet.stamina ?? 0);
        this.setLabel('header/power', `战力 ${this.teamPower}`);
        this.setLabel('header/wallet',
            `元宝 ${wallet.coin ?? 0}    银两 ${wallet.silver ?? 0}    体力 ${this.stamina}`);
    }

    /** 按"路径名"更新 prefab 骨架上的静态 Label（样板绑定约定，路径用 getChildByPath）。 */
    private setLabel(path: string, s2: string): void {
        const n = this.root.getChildByPath(path);
        const l = n?.getComponent(Label);
        if (l) {
            l.string = s2;
        }
    }

    /** 当前查看的章节；未指定时停在"最新解锁的那一章"。 */
    private chapterView = 0;

    /** 征战子页签（波 1：主线全功能；副本/塔/Boss 等服务端契约冻结后接数据）。 */
    private stageSub: 'main' | 'dungeon' | 'tower' | 'boss' | 'arena' = 'main';

    private async renderCampaign(): Promise<void> {
        this.renderHeader();
        clear(this.body);
        const subs: [string, string, string][] = [
            ['main', '主线', ''], ['dungeon', '副本', '限时挑战，产出经验/金币/装备'],
            ['tower', '试炼塔', '逐层爬塔，越爬越难'], ['boss', '世界Boss', '全服共战，按伤害结算'],
            ['arena', '擂台', '异步 PVP，赢积分升排名'],
        ];
        // 子页签 chips
        for (let i = 0; i < subs.length; i++) {
            const [code, name] = subs[i];
            const x = -240 + i * 160;
            const chip = rect(this.body, 140, 64, this.stageSub === code ? Palette.gold : Palette.panelLight, x, 420, `chip:${code}`);
            label(chip, name, 26, this.stageSub === code ? Palette.bg : Palette.text);
            chip.on(Node.EventType.TOUCH_END, () => {
                console.log('[LobbyView] chip click', code, '→', this.stageSub);
                this.stageSub = code as typeof this.stageSub; this.show('stage');
            });
        }
        if (this.stageSub !== 'main') {
            // 波 1 玩法页：真实接口（REST），挑战统一走 BattleView
            const box = make(`stage:${this.stageSub}`, this.body, 750, 900, 0, -60);
            const onChallenge = (r: ChallengeResult) => {
                uiManager.open('battle', {
                    result: r,
                    onExit: () => { uiManager.close('battle'); this.show('stage'); },
                }).then((v) => (v as BattleView).play());
            };
            if (this.stageSub === 'dungeon') { await new DungeonView(box, onChallenge).render(); }
            else if (this.stageSub === 'tower') { await new TowerView(box, onChallenge).render(); }
            else if (this.stageSub === 'arena') { await new ArenaView(box, onChallenge).render(); }
            else { await new WorldBossView(box, onChallenge).render(); }
            return;
        }
        await this.renderStages();
        this.renderMainTask();
        this.renderIdle();
    }

    private async renderStages(): Promise<void> {
        const { stages } = await GameApi.stages();
        // 按章分页：四章十二关一屏放不下，翻页比滚动列表更不容易误触挑战
        const chapters = Array.from(new Set(stages.map((s) => s.chapterId)));
        const latest = stages.filter((s) => s.unlocked).map((s) => s.chapterId).pop() ?? chapters[0];
        if (chapters.indexOf(this.chapterView) < 0) {
            this.chapterView = latest;
        }
        const idx = chapters.indexOf(this.chapterView);
        label(this.body, configService.chapterName(this.chapterView), 30, Palette.text, 0, 360);
        if (idx > 0) {
            button(this.body, '◀', 90, 70, -280, 360, () => { this.chapterView = chapters[idx - 1]; this.show('stage'); });
        }
        if (idx < chapters.length - 1) {
            button(this.body, '▶', 90, 70, 280, 360, () => { this.chapterView = chapters[idx + 1]; this.show('stage'); });
        }
        let y = 250;
        for (const s of stages.filter((x) => x.chapterId === this.chapterView)) {
            const status = s.cleared ? `已通关 ×${s.clearCount}` : (s.unlocked ? '可挑战' : '未解锁');
            const row = rect(this.body, 660, 110, s.unlocked ? Palette.panelLight : Palette.panel, 0, y);
            label(row, configService.stageName(s.stageId), 32, Palette.text, -150, 14);
            // 推荐战力高于我方时标红：卡关时玩家第一眼就知道差的是不是战力
            const short = s.recommendPower > this.teamPower && !s.cleared;
            label(row, `体力 ${s.stamina}   推荐战力 ${s.recommendPower}`, 22,
                short ? Palette.accent : Palette.dim, -110, -26);
            label(row, status, 24, s.cleared ? Palette.hp : Palette.gold, s.cleared ? 120 : 200, 0);
            if (s.cleared && !this.locked('SWEEP')) {
                // 扫荡：按当前体力能扫几次就扫几次，最多 10 次（次数上限、体力校验以服务端为准）
                button(row, '扫荡', 110, 70, 265, 0, async () => {
                    const times = Math.max(1, Math.min(10, Math.floor(this.stamina / Math.max(1, s.stamina))));
                    try {
                        const r = await GameApi.sweep(s.stageId, times);
                        this.toast(`扫荡 ×${times}：${rewardText(r.rewards)}`);
                        this.show('stage');
                    } catch (e) {
                        this.toast(String((e as Error).message));
                    }
                }, Palette.accent, 24);
            }
            if (s.unlocked) {
                row.on(Node.EventType.TOUCH_END, () => {
                    // 体力不够就别先播一段对白再告诉玩家打不了；最终仍以服务端校验为准
                    if (this.stamina < s.stamina) {
                        this.toast(`体力不足：本关需要 ${s.stamina}`);
                        return;
                    }
                    this.nav.onChallenge(s.stageId, s.cleared);
                });
            }
            y -= 130;
        }
        this.renderMainTask();
        this.renderIdle();
    }

    /** 主线任务条：放在关卡列表和挂机面板之间，玩家每次回到关卡页都能看到"下一步做什么"。 */
    private async renderMainTask(): Promise<void> {
        const t = await GameApi.mainTask();
        const bar = rect(this.body, 660, 90, Palette.panelLight, 0, -126);
        if (t.allDone || t.taskId === null) {
            label(bar, '主线任务已全部完成', 24, Palette.dim, 0, 0);
            return;
        }
        label(bar, `主线 ${t.order}/${t.total}：${configService.term(t.descTerm ?? 0)}`, 22, Palette.text, -90, 18);
        label(bar, `奖励：${rewardText(t.rewards ?? [])}`, 20, Palette.gold, -90, -18);
        if (t.completed) {
            button(bar, '领取', 120, 64, 260, 0, async () => {
                try {
                    const r = await GameApi.claimMainTask();
                    this.toast(`主线奖励：${rewardText(r.rewards)}`);
                    this.show('stage');
                } catch (e) {
                    this.toast(String((e as Error).message));
                }
            }, Palette.accent, 26);
        } else {
            const goal = t.goal ?? 1;
            label(bar, goal > 1 ? `${t.progress}/${goal}` : '未完成', 22, Palette.dim, 260, 0);
        }
    }

    /** 功能没开放时返回提示"通关「X」后开放"，开放了返回 null。 */
    private locked(feature: string): string | null {
        const f = this.guide?.features.find((x) => x.feature === feature);
        if (!f || f.open) {
            return null;
        }
        return `通关「${configService.stageName(f.stageId)}」后开放`;
    }

    /** 未开放功能的预告页：名字、说明、开放条件——让玩家知道"打到哪就有"。 */
    private renderLocked(feature: string): void {
        const f = this.guide?.features.find((x) => x.feature === feature);
        if (!f) {
            return;
        }
        label(this.body, configService.term(f.nameTerm), 40, Palette.dim, 0, 120);
        label(this.body, wrap(configService.term(f.descTerm), 18), 26, Palette.dim, 0, 20);
        label(this.body, this.locked(feature) ?? '', 30, Palette.gold, 0, -100);
    }

    /**
     * 开放引导弹窗：一次只弹一个（服务端给 pending）。
     * 「前往」跳到功能所在页签，「知道了」留在当前页；两者都标记已弹过，再刷新一次就会弹下一个。
     */
    private popGuide(): void {
        const g = this.guide;
        const f = g?.features.find((x) => x.guideId === g.pending);
        if (!f) {
            return;
        }
        // 半透明遮罩挡住下层所有点击：引导没处理完不能点到后面的按钮
        const mask = rect(this.root, 750, 1334, new Color(0, 0, 0, 170), 0, 0, 'guide');
        mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; });
        const box = rect(mask, 620, 440, Palette.panel, 0, 40);
        label(box, f.feature === 'INTRO' ? '主公，欢迎' : '新功能开放', 24, Palette.dim, 0, 170);
        label(box, configService.term(f.nameTerm), 44, Palette.gold, 0, 110);
        label(box, wrap(configService.term(f.descTerm), 18), 26, Palette.text, 0, 20);
        const done = async (tab: string) => {
            mask.destroy();
            try {
                await GameApi.guideStep(f.guideId);
            } catch (e) {
                // 标记失败只会导致下次再弹一次，不影响玩法
            }
            this.show(tab);
        };
        if (f.tab !== this.currentTab) {
            button(box, '知道了', 220, 80, -130, -140, () => done(this.currentTab), Palette.panelLight, 28);
            button(box, '前往', 220, 80, 130, -140, () => done(f.tab), Palette.accent, 28);
        } else {
            button(box, '知道了', 260, 80, 0, -140, () => done(this.currentTab), Palette.accent, 28);
        }
    }

    /** 挂机面板：离线收益（封顶 12 小时）、快速挂机、体力恢复倒计时。数值全部来自服务端。 */
    private async renderIdle(): Promise<void> {
        const info = await GameApi.idle();
        const panel = rect(this.body, 660, 250, Palette.panel, 0, -310);
        if (info.rateStageId === null) {
            label(panel, '通关第一关后开启挂机', 26, Palette.dim, 0, 40);
        } else {
            const h = Math.floor(info.elapsedSeconds / 3600);
            const m = Math.floor((info.elapsedSeconds % 3600) / 60);
            const full = info.elapsedSeconds >= info.capSeconds;
            label(panel, `挂机 ${h} 小时 ${m} 分${full ? '（已满 12 小时）' : ''}`, 26,
                full ? Palette.accent : Palette.text, -100, 80);
            label(panel, `待领取：${rewardText(info.pending)}`, 22, Palette.gold, -100, 40);
            label(panel, `每小时：${rewardText(info.perHour)}`, 20, Palette.dim, -100, 6);
            button(panel, '领取', 150, 70, 230, 60, async () => {
                try {
                    const r = await GameApi.idleClaim();
                    this.toast(`领取 ${rewardText(r.rewards)}`);
                    this.show('stage');
                } catch (e) {
                    this.toast(String((e as Error).message));
                }
            }, Palette.accent, 26);
            const quickLock = this.locked('QUICK_IDLE');
            const quickLabel = quickLock ? '快速挂机（未开放）' : info.quickFreeLeft > 0 ? `快速挂机（免费 ${info.quickFreeLeft}）`
                : `快速挂机（${info.quickCoinCost}元宝，剩 ${info.quickPaidLeft}）`;
            button(panel, quickLabel, 330, 64, -140, -70, async () => {
                if (quickLock) {
                    this.toast(quickLock);
                    return;
                }
                try {
                    const r = await GameApi.idleQuick();
                    this.toast(`快速挂机 ${info.quickHours} 小时：${rewardText(r.rewards)}`);
                    this.show('stage');
                } catch (e) {
                    this.toast(String((e as Error).message));
                }
            }, Palette.panelLight, 22);
        }
        const next = info.nextInSeconds > 0
            ? `，${Math.floor(info.nextInSeconds / 60)}:${('0' + (info.nextInSeconds % 60)).slice(-2)} 后 +1` : '（已满）';
        label(panel, `体力 ${info.stamina}/${info.maxStamina}${next}`, 20, Palette.dim, 175, -70);
    }

    /** 挂在 root 而不是 body：操作成功后会 show() 重绘 body，挂在 body 上的提示会被一起清掉。 */
    private toast(text: string): void {
        const bg = rect(this.root, 700, 60, Palette.panel, 0, -520);
        label(bg, text, 24, Palette.gold);
        setTimeout(() => bg.isValid && bg.destroy(), 2500);
    }

    private async renderCards(): Promise<void> {
        const all = await GameApi.cards();
        // 百龙霸业式卡包：4 列网格卡片（card-r* 稀有度框 + 头像 + 名字 + 星级/等级角标），点卡片开详情
        const cards = all.slice().sort((a, b) => rarityOf(b.role_id) - rarityOf(a.role_id) || b.level - a.level);
        label(this.body, `共 ${all.length} 张`, 22, Palette.dim, 0, 400);
        const cols = 4;
        const cardW = 150;
        const cardH = 210;
        const gapX = 16;
        const gapY = 24;
        const startX = -((cols - 1) * (cardW + gapX)) / 2;
        cards.slice(0, 12).forEach((c, i) => {
            const col = i % cols;
            const rowN = Math.floor(i / cols);
            const x = startX + col * (cardW + gapX);
            const y = 300 - rowN * (cardH + gapY);
            const rarity = rarityOf(c.role_id);
            const frame = this.cardFrame(rarity);
            const card = rect(this.body, cardW, cardH, CampColor[configService.role(c.role_id)?.camp ?? ''] ?? Palette.panelLight, x, y, `card:${c.card_uid}`);
            card.getComponent(UITransform)?.setContentSize(cardW, cardH);
            if (frame) { skinNode(card, frame); }
            // 头像
            assetRepo.roleIconFrame(c.role_id).then((f) => {
                if (card.isValid && f) { attachSprite(card, f, cardW - 16, cardW - 16, 'icon', 0, 24); }
            });
            // 名字 + 星级（卡片下部）
            label(card, configService.roleName(c.role_id), 22, Palette.text, 0, -66);
            label(card, '★'.repeat(Math.min(5, rarity)), 18, rarity >= 6 ? Palette.crit : Palette.gold, 0, -92);
            // 等级角标（右上）
            const badge = rect(card, 54, 26, Palette.panel, cardW / 2 - 27, cardH / 2 - 13, 'lv');
            label(badge, `Lv${c.level}`, 16, Palette.gold);
            // 点击 → 升级（详情页属后续；先把升级从行按钮迁到卡片点击）
            card.on(Node.EventType.TOUCH_END, () => this.openCardDetail(c));
        });
        if (cards.length > 12) {
            label(this.body, `仅显示前 12 张（共 ${cards.length}）`, 18, Palette.dim, 0, -400);
        }
    }

    /** 稀有度 → 卡框素材名（r0 灰 / r4 青 / r5 金 / r6 紫金；中间档向下取）。 */
    private cardFrame(rarity: number): string {
        if (rarity >= 6) { return 'card-r6'; }
        if (rarity >= 5) { return 'card-r5'; }
        if (rarity >= 4) { return 'card-r4'; }
        return 'card-r0';
    }

    /** 卡片详情（升级）：full 层弹窗，走任务页同款面板。 */
    private openCardDetail(c: CardRow): Promise<void> {
        return uiManager.open('card-detail', { card: c, onExit: () => uiManager.close('card-detail') });
    }

    /** 招募：卡池、保底进度、公示概率；抽完在本页展示结果。 */
    private async renderGacha(lastResult?: GachaResult): Promise<void> {
        const pools = await GameApi.gachaPools();
        if (pools.length === 0) {
            label(this.body, '暂无卡池', 30, Palette.dim, 0, 0);
            return;
        }
        const p = pools[0];
        label(this.body, configService.term(p.nameTerm), 34, Palette.text, 0, 370);
        label(this.body, `${p.pityRemaining} 抽内必出 ★${p.pityRarity}   十连必出 ★${p.tenRarity} 及以上`,
            22, Palette.dim, 0, 325);
        const draw = async (count: 1 | 10) => {
            try {
                const r = await GameApi.gachaDraw(p.poolId, count);
                await this.renderHeader();
                clear(this.body);
                label(this.body, '商店', 40, Palette.gold, 0, 440);
                this.renderGacha(r);
            } catch (e) {
                label(this.body, String((e as Error).message), 24, Palette.accent, 0, -480);
            }
        };
        button(this.body, `单抽 ${p.costSingle}元宝`, 300, 90, -165, 240, () => draw(1));
        button(this.body, `十连 ${p.costTen}元宝`, 300, 90, 165, 240, () => draw(10), Palette.accent);

        if (lastResult) {
            // 抽卡结果：两行各 5 张，★ 数与阵营色一眼可见
            lastResult.results.forEach((r, i) => {
                const role = configService.role(r.roleId);
                const box = rect(this.body, 130, 110, CampColor[role?.camp ?? ''] ?? Palette.panelLight,
                    -280 + (i % 5) * 140, 120 - Math.floor(i / 5) * 125);
                // 抽卡结果上图标（1b-4）
                assetRepo.roleIconFrame(r.roleId).then((f) => {
                    if (box.isValid && f) {
                        attachSprite(box, f, 44, 44, 'icon', 0, 30);
                    }
                });
                label(box, configService.roleName(r.roleId), 22, Palette.text, 0, 2);
                label(box, '★'.repeat(r.rarity), 20, r.rarity >= 6 ? Palette.crit : Palette.gold, 0, -32);
            });
        }

        // 概率公示（合规要求，00 §5.1）：直接用服务端给的百分比，不在客户端换算
        label(this.body, '概率公示', 26, Palette.dim, 0, -150);
        p.items.slice().sort((a, b) => b.rarity - a.rarity).forEach((it, i) => {
            label(this.body, `${configService.roleName(it.roleId)} ★${it.rarity}  ${it.percent}`, 20, Palette.text,
                i % 2 === 0 ? -170 : 170, -190 - Math.floor(i / 2) * 30);
        });
    }

    private async renderFormation(): Promise<void> {
        const [{ slots }, cards] = await Promise.all([GameApi.formation(), GameApi.cards()]);
        const roleOf = new Map<number, CardRow>(cards.map((c) => [c.card_uid, c]));
        label(this.body, '前排在上，左中右 = 上中下路', 22, Palette.dim, 0, 380);
        for (let slot = 0; slot < 9; slot++) {
            const row = Math.floor(slot / 3);
            const lane = slot % 3;
            const cell = slots[slot];
            const x = (lane - 1) * 200;
            const y = 220 - row * 200;
            const box = rect(this.body, 180, 180, cell == null ? Palette.panel : Palette.panelLight, x, y);
            if (cell === 'LORD') {
                label(box, '君主', 30, Palette.gold);
            } else if (cell != null) {
                const card = roleOf.get(Number(cell));
                label(box, card ? configService.roleName(card.role_id) : `#${cell}`, 28, Palette.text, 0, -30);
                if (card) {
                    // 阵容格上图标（1b-4）
                    assetRepo.roleIconFrame(card.role_id).then((f) => {
                        if (box.isValid && f) {
                            attachSprite(box, f, 96, 96, 'icon', 0, 32);
                        }
                    });
                }
            }
        }
        // 一键布阵：君主中排中路，其余卡按稀有度、等级挑，从前排依次排开。完整拖拽布阵属于 M2。
        // 同一人物只上一张（服务端硬约束：蜀赵云 + 神赵云不能同阵；抽到的重复卡也是同一人物）
        button(this.body, '一键布阵', 320, 90, 0, -420, async () => {
            const auto: (number | string | null)[] = [null, null, null, null, 'LORD', null, null, null, null];
            const persons = new Set<number>();
            const picked = cards.slice()
                .sort((a, b) => rarityOf(b.role_id) - rarityOf(a.role_id) || b.level - a.level)
                .filter((c) => {
                    const pid = configService.role(c.role_id)?.personId ?? -c.role_id;
                    if (persons.has(pid)) {
                        return false;
                    }
                    persons.add(pid);
                    return true;
                })
                .slice(0, 5);
            // 站位按职业：护卫 / 武将扛前排，谋士 / 辅助放后排（"前排没死后排安全"，00 §2.2）。
            // 前排满了再往中排放，后排满了同理；只是默认站位，玩家之后可以自己调
            const front = [1, 0, 2, 3, 5];
            const back = [7, 6, 8, 3, 5];
            const isFront = (c: CardRow) => {
                const prof = configService.role(c.role_id)?.profession;
                return prof === 'GUARD' || prof === 'WARRIOR';
            };
            const used = new Set<number>([4]);
            const place = (c: CardRow, prefer: number[], fallback: number[]) => {
                const slot = [...prefer, ...fallback].find((x) => !used.has(x));
                if (slot !== undefined) {
                    used.add(slot);
                    auto[slot] = c.card_uid;
                }
            };
            picked.filter(isFront).forEach((c) => place(c, front, back));
            picked.filter((c) => !isFront(c)).forEach((c) => place(c, back, front));
            try {
                await GameApi.saveFormation(auto);
            } catch (e) {
                label(this.body, String((e as Error).message), 24, Palette.accent, 0, -500);
                return;
            }
            this.show('formation');
        }, Palette.accent);
    }
}

function rarityOf(roleId: number): number {
    return configService.role(roleId)?.rarity ?? 0;
}

const REWARD_NAME: Record<string, string> = { coin: '元宝', silver: '银两', stamina: '体力', diamond: '钻石' };

export function rewardText(items: { key: string; count: number }[]): string {
    const parts = items.filter((i) => i.count > 0).map((i) => `${REWARD_NAME[i.key] ?? i.key} ${i.count}`);
    return parts.length > 0 ? parts.join('  ') : '无';
}
