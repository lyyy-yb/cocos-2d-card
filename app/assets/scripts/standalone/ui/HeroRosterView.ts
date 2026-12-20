import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { showQuickEquip } from './quickEquip';
import { bottomScrimBand, button, cardFrame, label, Palette, Radius, roundRect, swipeGesture } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import { aptitudeColor, aptitudeName, campName, classNameOf, heroCardModel, quickJumpBar, textField } from './components';
import {
    clampRosterPage, emptyRosterFilter, filterRosterHeroes, resetRosterUi, rosterCampOptions, rosterClassOptions, rosterMatch,
    ROSTER_PAGE_SIZE, rosterUiState,
} from './heroRoster';
import { inkSectionTitle } from './inkstyle';
import { inkSectionContentY } from './layout';
import { PAGE_TOP, SgPage } from './page';
import { showPortraitGallery } from './portraitGallery';

/** 只取本页头像，避免第一次进入就下载全部武将素材。 */
export class HeroRosterView extends SgPage {
    private gallery = false;
    private readonly catalogue = { nameDraft:'', pageIndex:0, filter:emptyRosterFilter() };
    private swipeBound = false;
    private onPageTurn: ((delta: number) => void) | null = null;

    protected renderContent(): void {
        const content = this.beginInkRender('武将', 'bg-hero-hall');
        const { session, config, nav } = this.params;
        const ui = this.gallery ? this.catalogue : rosterUiState(session);
        const filter = ui.filter;
        const owned = new Map(Object.values(session.state.heroes).map(h => [h.heroId,h]));
        const entries = this.gallery ? config.heroes.filter(h => {
            if (filter.name && !rosterMatch(h, filter.name, config)) return false;
            if (filter.camp && h.camp !== filter.camp) return false;
            if (filter.classId && h.jobId !== filter.classId) return false;
            if (filter.aptitude && h.aptitudeTier !== filter.aptitude) return false;
            return filter.onField === 'all' || owned.has(h.id) === (filter.onField === 'yes');
        }).map(h => ({uid:owned.get(h.id)?.uid ?? '', heroId:h.id, onField:false}))
            : filterRosterHeroes(config, session.state, filter);
        const uids = entries.map((e) => e.uid);
        const size = this.gallery ? 12 : ROSTER_PAGE_SIZE;
        const page = this.gallery ? ui.pageIndex : clampRosterPage(ui, entries.length);
        const from = page * size;
        const { settings } = session.state;

        quickJumpBar(content, [
            { label: '名册', active: true, onTap: () => undefined },
            { label: '编队', onTap: () => nav.openFormation() },
            { label: '酒馆', onTap: () => nav.openTavern() },
            { label: '医帐', onTap: () => nav.openRecover() },
        ], { y: PAGE_TOP + 42 });

        // 姓名先写草稿，点「查找」才应用：逐字重画会打断中文输入法。
        const searchY = PAGE_TOP - 16;
        textField(content, {
            name: 'roster-search', x: -178, y: searchY, width: 340, height: 52,
            placeholder: '姓名或兵器', value: ui.nameDraft, maxLength: 12,
            onChange: (value) => { ui.nameDraft = value; },
        });
        const search = button(content, '查找', 98, 52, 48, searchY, () => {
            filter.name = ui.nameDraft;
            ui.pageIndex = 0;
            this.scrollToTop();
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(search, 'btn-normal');
        const quickEq = button(content, '一键装备', 118, 52, 162, searchY, () => {
            showQuickEquip(this.root, session, () => this.render());
        }, Palette.accent, 20);
        this.skinNode(quickEq, 'btn-primary');
        const toggleGallery = button(content, this.gallery ? '名册' : '图鉴', 110, 52, 284, searchY, () => {
            this.gallery = !this.gallery;
            this.scrollToTop();
            this.render();
        }, this.gallery ? ThemeColors.tabActiveBg : Palette.panelLight, 21);
        if (!this.gallery) this.skinNode(toggleGallery, 'btn-normal');

        const campOptions = rosterCampOptions(config);
        const classOptions = rosterClassOptions(config);
        const aptitudeOptions = [0, 1, 2, 3, 4, 5];
        const fieldOptions = ['all', 'yes', 'no'] as const;
        const cycle = <T>(options: readonly T[], current: T): T => {
            const index = options.indexOf(current);
            return options[(index + 1) % options.length];
        };
        const filters = [
            {
                text: '阵营·' + (filter.camp ? campName(filter.camp) : '全部'),
                active: Boolean(filter.camp),
                apply: () => { filter.camp = cycle(campOptions, filter.camp); },
            },
            {
                text: '兵种·' + (filter.classId ? classNameOf(filter.classId) : '全部'),
                active: Boolean(filter.classId),
                apply: () => { filter.classId = cycle(classOptions, filter.classId); },
            },
            {
                text: '资质·' + (filter.aptitude ? aptitudeName(filter.aptitude) : '全部'),
                active: Boolean(filter.aptitude),
                apply: () => { filter.aptitude = cycle(aptitudeOptions, filter.aptitude); },
            },
            {
                text: this.gallery
                    ? (filter.onField === 'all' ? '收集·全部' : filter.onField === 'yes' ? '已得' : '未得')
                    : (filter.onField === 'yes' ? '出战·出战' : filter.onField === 'no' ? '出战·待命' : '出战·全部'),
                active: filter.onField !== 'all',
                apply: () => { filter.onField = cycle(fieldOptions, filter.onField); },
            },
            {
                text: '重置筛选',
                active: false,
                apply: () => {
                    if (this.gallery) { ui.filter = emptyRosterFilter(); ui.nameDraft = ''; }
                    else resetRosterUi(session);
                },
            },
        ];
        filters.forEach((item, i) => {
            const btn = button(content, item.text, 132, 46, (i - 2) * 140, PAGE_TOP - 78, () => {
                item.apply();
                ui.pageIndex = 0;
                this.scrollToTop();
                this.render();
            }, item.active ? ThemeColors.tabActiveBg : Palette.panelLight, 18);
            if (!item.active) this.skinNode(btn, 'btn-normal');
        });

        const count = Math.max(1, Math.ceil(entries.length / size));
        const row = PAGE_TOP - 144;
        inkSectionTitle(content, this.gallery ? '全录图鉴  ' + owned.size + '/' + config.heroes.length : '麾下名将  ·  ' + entries.length, -340, row);
        const firstRowY = inkSectionContentY(row, 254);
        this.onPageTurn = count > 1 ? (delta: number) => {
            ui.pageIndex = (ui.pageIndex + delta + count) % count;
            this.scrollToTop();
            this.render();
        } : null;
        if (!this.swipeBound) {
            this.swipeBound = true;
            swipeGesture(this.root, {
                onPrev: () => this.onPageTurn?.(-1),
                onNext: () => this.onPageTurn?.(1),
            });
        }
        if (count > 1) {
            label(content, `${page + 1}/${count}`, 20, Palette.text, 165, row);
            for (const delta of [-1, 1]) {
                button(content, delta < 0 ? '‹ 上页' : '下页 ›', 112, 46, 165 + delta * 116, row, () => {
                    this.onPageTurn?.(delta);
                }, Palette.panelLight, 19);
            }
        }
        if (!entries.length) {
            label(content, '没有符合条件的武将，可点「重置筛选」', 22, Palette.dim, 0, row - 110);
        }
        entries.slice(from, from + size).forEach((entry, i) => {
            const h = config.heroes.find((v) => v.id === entry.heroId);
            if (!h) return;
            const hero = owned.get(h.id);
            const model = hero && heroCardModel(config, hero, session.state, {onField:entry.onField});
            const tier = model?.aptitudeTier ?? h.aptitudeTier ?? 1;
            const aptColor = aptitudeColor(tier);
            const cell = cardFrame(content, 164, 254, (i % 4 - 1.5) * 175, firstRowY - Math.floor(i / 4) * 268, {
                accent: aptColor,
                topRibbon: tier >= 3 || Boolean(model?.onField),
                name: 'btn:' + h.name,
                onClick: () => {
                    if (this.gallery) showPortraitGallery(this.root, config, h.id, settings.reduceMotion, entries.map(e => e.heroId));
                    else nav.openHeroDetail({heroUid:entry.uid,rosterContext:{uids,index:from + i}});
                },
            });
            const avatar = roundRect(cell, 148, 160, Radius.avatar, Palette.ink, 0, 36, 'roster-avatar-bg');
            const seal = label(avatar, h.name[0], 46, aptColor);
            void assetRepo.roleIconFrame(h.artId, h.id).then(frame => {
                if (!frame || !avatar.isValid) return;
                seal.node.active = false;
                attachSprite(avatar, frame, 148, 160, 'roster-icon');
            });
            const badge = this.gallery ? hero ? '已得' : '' : hero?.injured ? '伤' : model?.onField ? '出战' : '';
            if (badge) {
                const bg = hero?.injured ? Palette.vermilion : model?.onField ? ThemeColors.tabActiveBg : Palette.jade;
                const tag = roundRect(cell, badge.length > 1 ? 54 : 36, 28, Radius.chip, bg, -48, 98);
                label(tag, badge, 17, ThemeColors.white);
            }
            const aptPill = roundRect(cell, 54, 28, Radius.chip, aptColor, 46, 98);
            label(aptPill, aptitudeName(tier), 17, ThemeColors.white);
            bottomScrimBand(cell, 148, 42, 0, -24, Radius.chip, 'roster-scrim');
            label(cell, h.name, 22, ThemeColors.white, 0, -24);
            label(cell, campName(h.camp ?? '') + ' · ' + classNameOf(h.jobId), 18, Palette.jade, 0, -68);
            const sub = hero ? `Lv.${hero.level}  战${model?.power ?? ''}` : '酒馆 ' + h.requiredTavernLevel + ' 级';
            label(cell, sub, 18, aptColor, 0, -98);
        });
    }
}
