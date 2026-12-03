import { EventTouch, Label, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { computePageLayout, pageInsets, pageSize } from './kit';
import type { PageLayout } from './layout';
import { button, clear, iconGlyph, label, labelLeft, labelRight, make, Palette, rect } from '../../ui/Ui';
import { entryTile, heroPower, heroChip, statGrid, resourceBar } from './components';
import { CONTENT_FRAME_HALF } from './layout';
import { ScrollArea } from './scroll';

/**
 * 城池主页（main 层）。
 *
 * <p>基线 §4.1：接受文字驱动，但**不接受文字堆积**。所以主页只放四块：
 * 唯一主行动、当前队伍卡、功能入口网格、领取产出。
 * 建筑的生产率、容量、升级成本一律进各自页面（庄园/工坊/仓库/酒馆），
 * 主页只留「名称 + 等级 + 状态红点」。
 *
 * <p>内容装在带遮罩的滚动视窗里：一屏放不下时能拖到底（§3.5.3）。
 */
export class CityView extends SgPage {
    private result: Label | null = null;
    /** 城池页自己搭骨架（main 层没有标题栏/返回），与基类的 full 层骨架是两套，所以标志位分开命名。 */
    private cityChrome = false;
    /** 主层没有 full 页的滚动区，城池自己建一个。 */
    private scroll: ScrollArea | null = null;
    private viewport: Node | null = null;

    protected renderContent(): void {
        const { w, h } = pageSize(this.root);
        // 主界面同样按真实可见高度排版：长屏上标题与资源条贴着安全区，
        // 内容区铺到「领取产出」操作条，不再上下各空一条（真机「上面空这么多」）。
        const layout = computePageLayout(h, pageInsets());
        if (!this.cityChrome) {
            this.buildChrome(w, layout);
            this.cityChrome = true;
        }
        this.renderResources(layout);
        const content = this.contentArea(w, layout);
        clear(content);
        this.result = label(content, '', 24, Palette.heal, 0, PAGE_TOP + 75);
        this.renderMainAction(content);
        this.renderSquadCard(content);
        this.renderEntries(content, this.entrySpacing(layout));
        this.renderCollect(layout);
        this.scroll?.refresh();
    }

    /**
     * 入口网格行距：按内容区剩余空间摊开，长屏上不至于在网格与操作条之间留一截空档。
     *
     * <p>口径：内容区下沿往上留 60 给末行网格，5 行均分，夹在 100～150 之间。
     */
    private entrySpacing(layout: PageLayout): number {
        const top = this.contentTop(layout);
        const bottom = this.contentBottom(layout);
        const frameBottom = bottom - CONTENT_FRAME_HALF;
        const firstRow = PAGE_TOP - 430;
        const lastRow = frameBottom + 60;
        const spacing = (firstRow - lastRow) / 4;
        return Math.max(100, Math.min(150, Math.round(spacing)));
    }

    /** 内容区上沿：资源条底沿。 */
    private contentTop(layout: PageLayout): number {
        return layout.titleY - 92;
    }

    /** 内容区下沿：「领取产出」操作条上沿。 */
    private contentBottom(layout: PageLayout): number {
        return layout.regionBottom + 72;
    }

    /** 内容容器：包在带遮罩的滚动视窗里，超出一屏能拖。 */
    private contentArea(w: number, layout: PageLayout): Node {
        if (!this.viewport) {
            const top = this.contentTop(layout);
            const bottom = this.contentBottom(layout);
            const height = Math.max(240, top - bottom);
            const centre = (top + bottom) / 2;
            this.viewport = make('city-viewport', this.root, w, height);
            this.viewport.setPosition(0, centre);
            // 内容帧仍是中心锚点：首行恒在内容区上沿下方 97（与其它页同一口径）。
            const content = make('content', this.viewport, w, height, 0, (top - CONTENT_FRAME_HALF) - centre);
            this.scroll = new ScrollArea(this.viewport, content);
            this.content = content;
        }
        return this.content!;
    }

    /** 骨架：底色、背景图、标题、资源栏、固定操作条。只建一次。 */
    private buildChrome(w: number, layout: PageLayout): void {
        // main 层没有 UIManager 托管的垫底（那是 full 层的），自己铺底；背景图叠在底色上
        const bg = rect(this.root, w, layout.height, Palette.bg, 0, 0, 'bg');
        // 求存期用暗色的野地/关隘底，城池主界面用城池全景
        this.skin.onto(bg, 'bg-city');

        // 标题条与其它页同一套位置规则（避开状态栏与微信胶囊），不再写死 605。
        const title = make('title', this.root, 690, 64, 0, layout.titleY);
        rect(title, 690, 64, Palette.panel);
        this.skin.onto(title, 'title-bar');
        label(title, '模拟城池大冒险', 38, Palette.gold, 0, 0);

        // 「领取城池产出」是固定操作条：钉在内容区下沿上方，不随内容滚动，
        // 也不会遮住列表末项（内容视窗到它上沿为止）。
        const collect = button(this.root, '领取城池产出', 690, 64, 0, layout.regionBottom + 36, () => {
            const r = this.params.session.collectProduction();
            this.params.audio.sfx(r.ok ? 'material' : 'click');
            if (r.ok && this.result) {
                this.result.string = r.value.elapsedSeconds > 0
                    ? `领取了 ${r.value.elapsedSeconds} 秒的产出`
                    : '暂无新产出，稍后再来';
            } else if (!r.ok) {
                this.failToast(r, '领取');
            }
            this.render();
        }, Palette.accent);
        this.skin.onto(collect, 'btn-primary');
    }

    /**
     * 首屏主任务（§4.1.1）：只给一个主行动，并且能直接点。
     *
     * <p>顺序按「先能打、再变强、最后挑战」：有伤兵先治，主线没通就出征，
     * 主线通了指塔，塔通了继续推进。
     */
    private renderMainAction(parent: Node): void {
        const { session } = this.params;
        const state = session.state;
        const firstMap = this.params.config.maps.slice().sort((a, b) => a.order - b.order)[0];
        const tower = session.getTowerView();
        const wounded = this.woundedCount();
        let text = '继续推图或扫荡试炼塔，打造更强阵容';
        let action: () => void = () => this.params.nav.openExpedition();
        if (wounded > 0) {
            text = `有 ${wounded} 名伤兵：先去恢复页用草药治疗`;
            action = () => this.params.nav.openRecover();
        } else if (!state.maps[firstMap?.id ?? '']?.firstCleared) {
            text = `主线未通：编好队伍后出征「${firstMap?.name ?? '第一张图'}」`;
            action = () => this.params.nav.openExpedition();
        } else if (tower.unlocked && tower.maxCleared === 0) {
            text = '主线已通：进入试炼塔挑战第 1 层';
            action = () => this.params.nav.openTower();
        } else if (!tower.unlocked) {
            text = '主线已通：前往任务页领取目标奖励';
            action = () => this.params.nav.openQuests();
        }
        const row = rect(parent, 690, 92, Palette.vermilion, 0, 470, 'main-action');
        iconGlyph(row, 'explore', -300, 0, 40, Palette.text);
        labelLeft(row, text, 580, 24, Palette.text, -265, 12);
        labelLeft(row, '点击前往', 580, 17, Palette.gold, -265, -18);
        row.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.params.audio.sfx('click');
            action();
        });
    }

    /**
     * 当前队伍卡（§4.1.3）：编队名、六人头像、总战力、套装激活、重伤人数，
     * 外加「切换编队」和「出征」两个动作。
     */
    private renderSquadCard(parent: Node): void {
        const { session, config } = this.params;
        const state = session.state;
        const squad = state.squads.find((s) => s.id === state.activeSquadId) ?? state.squads[0];
        const card = rect(parent, 690, 250, Palette.panel, 0, 250, 'squad-card');
        this.skin.onto(card, 'panel-main');
        const deployed = squad.slots.filter((uid): uid is string => !!uid);
        labelLeft(card, `当前队伍 · ${squad.name}`, 360, 24, Palette.gold, -320, 102);
        const switchBtn = button(card, '切换编队', 150, 48, 250, 102, () => {
            this.params.audio.sfx('click');
            this.params.nav.openFormation();
        }, Palette.silkLight, 20);
        this.skinNode(switchBtn, 'btn-normal');

        // 六位置：前排 3 + 后排 3，用 heroChip 画头像格与角标。
        const frontCount = Math.min(3, Math.ceil(squad.slots.length / 2));
        squad.slots.forEach((uid, index) => {
            const isFront = index < frontCount;
            const column = isFront ? index : index - frontCount;
            const x = -218 + column * 218;
            const y = isFront ? 28 : -40;
            const hero = uid ? state.heroes[uid] : null;
            const heroName = hero ? config.heroes.find((h) => h.id === hero.heroId)?.name ?? hero.heroId : '空位';
            const row = config.heroes.find((h) => h.id === hero?.heroId);
            heroChip(card, {
                name: heroName, level: hero?.level, camp: row?.camp, role: isFront ? '前' : '后',
                index: column + 1, x, y, width: 206, height: 60, injured: hero?.injured,
            });
        });

        // 总战力、套装激活、重伤人数：statGrid 大数字 + 小说明。
        const power = deployed.reduce((sum, uid) => sum + heroPower(config, state.heroes[uid]), 0);
        const activeSets = deployed.reduce(
            (sum, uid) => sum + session.getSetBonus(uid).filter((b) => b.active >= 2).length, 0);
        const injured = deployed.filter((uid) => (state.heroes[uid].injured ?? 0) > 0).length;
        statGrid(card, [
            { value: power, label: '总战力', color: Palette.gold },
            { value: activeSets, label: '激活套装', color: Palette.jade },
            { value: injured, label: '重伤人数', color: injured > 0 ? Palette.hpEnemy : Palette.dim },
            { value: `${deployed.length}/${squad.slots.length}`, label: '上阵' },
        ], { y: -100, width: 400, columns: 4, cellHeight: 40 });

        const marchBtn = button(card, '出征', 132, 48, 262, -100, () => {
            this.params.audio.sfx('click');
            this.params.nav.openExpedition();
        }, Palette.vermilion, 22);
        this.skinNode(marchBtn, 'btn-primary');
    }

    /**
     * 功能入口网格（§4.1.2 / §4.1.4）。
     *
     * <p>入口按「可执行且有收益」亮红点：可招募、有重伤、可锻造、可升级、塔已开放。
     * 红点旁边一定有文字状态，不靠颜色单独承载信息。
     */
    private renderEntries(parent: Node, spacing: number): void {
        const { session, nav } = this.params;
        const state = session.state;
        const tower = session.getTowerView();
        const entries: Array<{
            name: string; tip: string; icon: string; status?: string; dot?: boolean; open: () => void;
        }> = [
            { name: '探索', tip: '出兵征战', icon: 'explore', open: () => nav.openExpedition() },
            { name: '试炼塔', tip: tower.unlocked ? '翻格挑战' : '通关主线解锁', icon: 'tower',
                dot: tower.unlocked && tower.maxCleared < tower.maxUnlocked,
                status: tower.unlocked ? '已开放' : '未解锁', open: () => nav.openTower() },
            { name: '仓库', tip: '资源与蓝图', icon: 'warehouse', dot: this.overflowCount() > 0,
                status: this.overflowCount() > 0 ? '可收' : undefined, open: () => nav.openWarehouse() },
            { name: '庄园', tip: `Lv ${state.buildings.manor ?? 1}`, icon: 'manor',
                dot: this.canUpgrade('manor'), status: this.canUpgrade('manor') ? '可升级' : undefined,
                open: () => nav.openManor() },
            { name: '酒馆', tip: '招募武将', icon: 'tavern', dot: state.tavern.candidates.length > 0,
                status: state.tavern.candidates.length > 0 ? '可招募' : undefined, open: () => nav.openTavern() },
            { name: '编队', tip: '上阵与装备', icon: 'formation', open: () => nav.openFormation() },
            { name: '工坊', tip: '锻造强化', icon: 'workshop', dot: state.knownBlueprintIds.length > 0,
                status: state.knownBlueprintIds.length > 0 ? '可锻造' : undefined, open: () => nav.openWorkshop() },
            { name: '任务', tip: '目标与图鉴', icon: 'quest', open: () => nav.openQuests() },
            { name: '恢复', tip: '伤兵与草药', icon: 'recover', dot: this.woundedCount() > 0,
                status: this.woundedCount() > 0 ? '有伤兵' : undefined, open: () => nav.openRecover() },
            { name: '设置', tip: '音频与存档', icon: 'settings', open: () => nav.openSettings() },
        ];
        const startY = PAGE_TOP - 430;
        entries.forEach((entry, i) => {
            const row = Math.floor(i / 2);
            const column = i % 2;
            const x = -170 + column * 340;
            const y = startY - row * spacing;
            entryTile(parent, {
                name: entry.name, tip: entry.tip, icon: entry.icon,
                status: entry.status, dot: entry.dot, x, y,
                onTap: () => {
                    this.params.audio.sfx('click');
                    entry.open();
                },
            });
        });
    }

    /** 领取产出按钮建在骨架里（固定操作条），这里只做占位。 */
    private renderCollect(_layout: PageLayout): void {
        // 固定操作条在 buildChrome 里建好，这里不再往内容流里塞。
    }

    /** 资源栏：五种资源横排，位置跟标题条走。 */
    private renderResources(layout: PageLayout): void {
        let bar = this.root.getChildByName('res-bar');
        if (!bar) {
            bar = make('res-bar', this.root, 690, 56, 0, layout.titleY - 64);
            this.skin.onto(bar, 'hud-bar');
        }
        clear(bar);
        resourceBar(bar, this.params.session, { y: 0, width: 690 });
    }

    /** 重伤人数：入口红点用。 */
    private woundedCount(): number {
        return Object.values(this.params.session.state.heroes).filter((h) => (h.injured || 0) > 0).length;
    }

    /** 建筑是否还有下一级可升。 */
    private canUpgrade(buildingId: string): boolean {
        const building = this.params.config.buildings.find((b) => b.id === buildingId);
        if (!building) {
            return false;
        }
        const level = this.params.session.state.buildings[buildingId] ?? 1;
        return !!building.levels[level];
    }

    /** 超仓资源数量（可收取的提示）。 */
    private overflowCount(): number {
        return this.params.session.getWarehouseView().filter((r) => r.overflow > 0).length;
    }
}
