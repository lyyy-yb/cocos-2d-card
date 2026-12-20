import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { bottomScrimBand, button, cardFrame, label, Palette, Radius, roundRect } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import type { HeroState } from '../domain';
import { quickJumpBar } from './components';

/**
 * 伤兵恢复页（full 层）：3 列武将肖像宫格展示伤势与草药需求，支持快速单点治愈与应急救助。
 */
export class RecoverView extends SgPage {
    private countdownUpdates: Array<() => void> = [];

    init(params: unknown): void {
        super.init(params);
        const clock = setInterval(() => {
            if (!this.content?.activeInHierarchy || !this.countdownUpdates.length) return;
            const result = this.params.session.refreshInjuries();
            if (result.ok && result.value > 0) this.render();
            else for (const update of this.countdownUpdates) update();
        }, 1000);
        this.onCleanup(() => clearInterval(clock));
    }

    protected renderContent(): void {
        this.countdownUpdates = [];
        this.params.session.refreshInjuries();
        const content = this.beginInkRender('医帐 · 伤兵恢复', 'bg-medical-tent');
        const { session, config, nav } = this.params;
        const state = session.state;
        const heroes = Object.values(state.heroes);
        const herb = state.resources.herb || 0;
        const wounded = heroes.filter((h) => (h.injured || 0) > 0);
        const need = wounded.reduce((sum, h) => sum + (h.injured || 0), 0);

        quickJumpBar(content, [
            { label: '名册', onTap: () => nav.openHeroRoster() },
            { label: '编队', onTap: () => nav.openFormation() },
            { label: '酒馆', onTap: () => nav.openTavern() },
            { label: '医帐', active: true, onTap: () => undefined },
        ], { y: PAGE_TOP + 42 });

        // 医帐顶部场景预留适度留白，统计卡 + 3列肖像网布局更紧凑直观。
        const summaryY = PAGE_TOP - 138;
        const summaryCard = cardFrame(content, 694, 108, 0, summaryY, {
            accent: wounded.length === 0 ? Palette.heal : (herb >= need ? Palette.gold : Palette.accent),
            topRibbon: true,
            name: 'recover-summary',
        });
        label(summaryCard, `草药 ${herb} 份  ·  重伤 ${wounded.length} 人  ·  共需 ${need} 份`, 24,
            wounded.length === 0 ? Palette.heal : (herb >= need ? Palette.gold : Palette.accent), 0, 20);
        label(summaryCard,
            need > herb ? `草药缺口 ${need - herb} 份 · 优先恢复出战核心` : (wounded.length === 0 ? '全队健康 · 可直接点此前往编队或出征' : '每层重伤消耗 1 份草药 · 也可随时间自然缓解'),
            19, need > herb ? Palette.accent : Palette.dim, 0, -22);

        if (wounded.length === 0) {
            const squadUids = state.formation.filter((u): u is string => !!u && !!state.heroes[u]);
            const cardW = 222;
            const cardH = 210;
            const startY = summaryY - 178;
            squadUids.forEach((uid, i) => {
                const hero = state.heroes[uid];
                const model = config.heroes.find((h) => h.id === hero.heroId);
                const cx = ((i % 3) - 1) * 234;
                const cy = startY - Math.floor(i / 3) * (cardH + 14);
                const card = cardFrame(content, cardW, cardH, cx, cy, {
                    accent: Palette.heal,
                    topRibbon: true,
                    name: `healthy:${uid}`,
                    onClick: () => nav.openHeroDetail({ heroUid: uid }),
                });
                const face = roundRect(card, 198, 128, Radius.avatar, ThemeColors.recessBg, 0, 26, 'healthy-face');
                if (model?.artId) void assetRepo.roleIconFrame(model.artId, hero.heroId).then((frame) => {
                    if (frame && face.isValid) attachSprite(face, frame, 124, 124);
                });
                bottomScrimBand(card, 198, 38, 0, -18, Radius.chip, 'healthy-scrim');
                label(card, model?.name ?? '武将', 20, ThemeColors.white, 0, -18);
                label(card, `Lv.${hero.level} · 状态健康`, 18, Palette.heal, 0, -68);
            });
            const footerY = startY - Math.max(1, Math.ceil(squadUids.length / 3)) * (cardH + 14) - 10;
            this.renderFooter(content, 0, herb, false, footerY);
            return;
        }

        // 先上阵的排前面：玩家要处理的是「这四六个人能不能打」，不是全部家底
        const onField = state.formation.filter((u): u is string => u !== null);
        const ordered = [
            ...onField.map((uid) => state.heroes[uid]).filter((h): h is HeroState => !!h),
            ...heroes.filter((h) => onField.indexOf(h.uid) < 0),
        ];
        const injuredList = ordered.filter((h) => (h.injured ?? 0) > 0);
        const cardW = 222;
        const cardH = 246;
        const gridStartY = summaryY - 196;
        injuredList.forEach((hero, i) => {
            const name = config.heroes.find((h) => h.id === hero.heroId)?.name ?? hero.heroId;
            const cx = ((i % 3) - 1) * 234;
            const cy = gridStartY - Math.floor(i / 3) * (cardH + 14);
            this.renderHeroTile(content, hero, name, herb, cx, cy, cardW, cardH);
        });
        const rows = Math.max(1, Math.ceil(injuredList.length / 3));
        const footerY = gridStartY - rows * (cardH + 14) - 6;
        this.renderFooter(content, need, herb, wounded.length === heroes.length, footerY);
    }

    /** 肖像宫格卡：头像 + 重伤标签 + 倒计时 + 单点恢复。 */
    private renderHeroTile(parent: Node, hero: HeroState, name: string, herb: number, cx: number, cy: number, w: number, h: number): void {
        const injured = hero.injured || 0;
        const affordable = herb >= injured;
        const card = cardFrame(parent, w, h, cx, cy, {
            accent: Palette.accent,
            topRibbon: true,
            name: `hero:${hero.uid}`,
        });
        const model = this.params.config.heroes.find((h) => h.id === hero.heroId);
        const face = roundRect(card, w - 24, 122, Radius.avatar, ThemeColors.recessBg, 0, 46, 'recover-face');
        if (model?.artId) void assetRepo.roleIconFrame(model.artId, hero.heroId).then((frame) => {
            if (frame && face.isValid) attachSprite(face, frame, 118, 118);
        });
        const tag = roundRect(card, 72, 26, Radius.chip, Palette.accent, 64, 92, 'wound-tag');
        label(tag, `重伤 ${injured} 层`, 17, ThemeColors.white);
        if (this.params.session.state.formation.includes(hero.uid)) {
            const onFieldTag = roundRect(card, 52, 26, Radius.chip, ThemeColors.tabActiveBg, -72, 92, 'field-tag');
            label(onFieldTag, '出战', 17, ThemeColors.white);
        }
        bottomScrimBand(card, w - 24, 36, 0, 4, Radius.chip, 'recover-scrim');
        label(card, `${name} · Lv.${hero.level}`, 19, ThemeColors.white, 0, 4);

        const timer = label(card, '', 17, affordable ? Palette.dim : Palette.accent, 0, -34);
        const update = () => {
            const left = this.params.session.recoverySeconds(hero.uid);
            timer.string = `${injured}药 · ${Math.floor(left / 60)}分${left % 60}秒`;
        };
        this.countdownUpdates.push(update);
        update();

        button(card, affordable ? '立即恢复' : '草药不足', w - 26, 46, 0, -86, () => {
            const r = this.params.session.recoverHero(hero.uid);
            if (r.ok) {
                this.params.session.ackGuide('recover');
            }
            this.params.audio.sfx(r.ok ? 'heal' : 'click');
            if (!r.ok) { this.failToast(r, '恢复'); }
            this.render();
        }, affordable ? Palette.accent : Palette.panelLight, 20);
    }

    /** 底部：应急救助与草药来源说明。只有「全员重伤且草药不够」时按钮才有效。 */
    private renderFooter(content: Node, need: number, herb: number, allWounded: boolean, y = -300): void {
        const { session } = this.params;
        const short = allWounded ? Math.min(...Object.values(session.state.heroes).map((h) => h.injured || 0)) - herb : need - herb;
        const canRelief = allWounded && short > 0;
        button(content,
            canRelief ? `应急救助（补 ${short} 份草药）` : '应急救助（全队重伤且草药不足时可用）',
            660, 56, 0, y, () => {
                const r = session.emergencyRelief();
                this.params.audio.sfx(r.ok ? 'material' : 'click');
                if (!r.ok) { this.failToast(r, '应急救助'); }
                this.render();
            }, canRelief ? Palette.accent : Palette.panelLight, 22);

        const grid = session.gridView();
        const canRest = grid && grid.camps < grid.maxCamps && !session.state.expedition?.pendingSettlementKey
            && !session.state.expedition?.pendingEventId && session.state.formation.some((u) => u && session.state.heroes[u]?.injured);
        label(content, canRest ? '回地图点队伍火炬扎营，上阵伤员可各恢复一层。' : '可探索采药、挑战补给塔层，也可等伤势自然恢复。',
            19, Palette.dim, 0, y - 48);
        if (need > 0 && !allWounded) {
            const available = Object.values(session.state.heroes).filter((h) => !h.injured && !session.state.formation.includes(h.uid));
            if (available.length) button(content, `调遣健康替补 · 可选 ${available.length} 人`, 420, 50, 0, y - 134,
                () => this.params.nav.openFormation(), ThemeColors.tabActiveBg, 21);
        }
        label(content, canRelief ? '应急救助补足一人用药，领取后点恢复。' : '战败回城会失去尚未入仓的行囊物资。', 19, Palette.dim, 0, y - 78);
    }
}
