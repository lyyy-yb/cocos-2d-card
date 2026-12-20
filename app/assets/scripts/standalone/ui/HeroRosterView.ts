import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { showQuickEquip } from './quickEquip';
import { accentBar, button, label, Palette, Radius, roundRect } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import { aptitudeColor, aptitudeName, campName, classNameOf, heroCardModel, textField } from './components';
import {
    clampRosterPage, emptyRosterFilter, filterRosterHeroes, resetRosterUi, rosterCampOptions, rosterClassOptions, rosterMatch,
    ROSTER_PAGE_SIZE, rosterUiState,
} from './heroRoster';
import { inkButton, inkSectionTitle } from './inkstyle';
import { inkSectionContentY } from './layout';
import { PAGE_TOP, SgPage } from './page';
import { showPortraitGallery } from './portraitGallery';

/** 只取本页头像，避免第一次进入就下载全部武将素材。 */
export class HeroRosterView extends SgPage {
    private gallery = false;
    private readonly catalogue = { nameDraft:'', pageIndex:0, filter:emptyRosterFilter() };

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

        const actions = [
            ['编辑队伍', () => nav.openFormation()],
            ['前往酒馆', () => nav.openTavern()],
            ['一键装备', () => showQuickEquip(this.root, session, () => this.render())],
            [this.gallery ? '返回名册' : '武将图鉴', () => {
                this.gallery = !this.gallery;
                this.scrollToTop();
                this.render();
            }],
        ] as const;
        actions.forEach(([name, run], i) => {
            inkButton(content, name, 164, 64, (i - 1.5) * 175, PAGE_TOP + 31, run,
                (this.gallery ? i === 3 : i === 2) ? 'primary' : 'normal', 22);
        });

        // 姓名先写草稿，点「查找」才应用：逐字重画会打断中文输入法。
        const searchY = PAGE_TOP - 52;
        textField(content, {
            name: 'roster-search', x: -115, y: searchY, width: 460, height: 62,
            placeholder: '姓名或兵器', value: ui.nameDraft, maxLength: 12,
            onChange: (value) => { ui.nameDraft = value; },
        });
        const search = button(content, '查找', 180, 62, 235, searchY, () => {
            filter.name = ui.nameDraft;
            ui.pageIndex = 0;
            this.scrollToTop();
            this.render();
        }, Palette.panelLight, 23);
        this.skinNode(search, 'btn-normal');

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
                text: '阵营：' + (filter.camp ? campName(filter.camp) : '全部'),
                apply: () => { filter.camp = cycle(campOptions, filter.camp); },
            },
            {
                text: '职业：' + (filter.classId ? classNameOf(filter.classId) : '全部'),
                apply: () => { filter.classId = cycle(classOptions, filter.classId); },
            },
            {
                text: '资质：' + (filter.aptitude ? aptitudeName(filter.aptitude) : '全部'),
                apply: () => { filter.aptitude = cycle(aptitudeOptions, filter.aptitude); },
            },
            {
                text: this.gallery ? (filter.onField === 'all' ? '收集：全部' : filter.onField === 'yes' ? '已拥有' : '未拥有') : '出战：' + (filter.onField === 'yes' ? '出战' : filter.onField === 'no' ? '待命' : '全部'),
                apply: () => { filter.onField = cycle(fieldOptions, filter.onField); },
            },
            {
                text: '重置筛选',
                apply: () => {
                    if (this.gallery) { ui.filter = emptyRosterFilter(); ui.nameDraft = ''; }
                    else resetRosterUi(session);
                },
            },
        ];
        filters.forEach((item, i) => {
            const btn = button(content, item.text, 118, 54, (i - 2) * 144, PAGE_TOP - 126, () => {
                item.apply();
                ui.pageIndex = 0;
                this.scrollToTop();
                this.render();
            }, Palette.panelLight, 18);
            this.skinNode(btn, 'btn-normal');
        });

        const count = Math.max(1, Math.ceil(entries.length / size));
        const row = PAGE_TOP - 196;
        inkSectionTitle(content, this.gallery ? '图鉴  ' + owned.size + '/' + config.heroes.length : '麾下武将  ·  ' + entries.length, -340, row);
        const firstRowY = inkSectionContentY(row, 254);
        if (count > 1) {
            label(content, (page + 1) + ' / ' + count, 21, Palette.text, 145, row);
            for (const delta of [-1, 1]) {
                button(content, delta < 0 ? '上一页' : '下一页', 128, 54, 145 + delta * 134, row, () => {
                    ui.pageIndex = (ui.pageIndex + delta + count) % count;
                    this.scrollToTop();
                    this.render();
                }, Palette.panelLight, 21);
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
            const cell = button(content, '', 164, 254, (i % 4 - 1.5) * 175, firstRowY - Math.floor(i / 4) * 268,
                () => {
                    if (this.gallery) showPortraitGallery(this.root, config, h.id, settings.reduceMotion, entries.map(e => e.heroId));
                    else nav.openHeroDetail({heroUid:entry.uid,rosterContext:{uids,index:from + i}});
                }, Palette.panel, 22);
            cell.name = 'btn:' + h.name;
            const tier = model?.aptitudeTier ?? h.aptitudeTier ?? 1;
            const aptColor = aptitudeColor(tier);
            accentBar(cell, 164, 254, aptColor);
            const avatar = roundRect(cell, 128, 128, Radius.avatar, Palette.ink, 0, 48, 'roster-avatar-bg');
            const seal = label(avatar, h.name[0], 42, aptColor);
            void assetRepo.roleIconFrame(h.artId, h.id).then(frame => {
                if (!frame || !avatar.isValid) return;
                seal.node.active = false;
                attachSprite(avatar, frame, 128, 128, 'roster-icon');
            });
            const badge = this.gallery ? hero ? '已得' : '' : hero?.injured ? '伤' : model?.onField ? '出战' : '';
            if (badge) {
                const bg = hero?.injured ? Palette.vermilion : model?.onField ? ThemeColors.tabActiveBg : Palette.panelLight;
                const fg = (hero?.injured || model?.onField) ? ThemeColors.white : Palette.jade;
                const tag = roundRect(cell, 55, 32, Radius.chip, bg, -45, 94);
                label(tag, badge, 18, fg);
            }
            label(cell, h.name, 24, Palette.text, 0, -34);
            label(cell, campName(h.camp ?? '') + ' · ' + classNameOf(h.jobId), 19, Palette.jade, 0, -66);
            const status = hero ? 'Lv.' + hero.level + '  ' + aptitudeName(tier) : '酒馆 ' + h.requiredTavernLevel + ' 级';
            label(cell, status, 19, aptColor, 0, -98);
        });
    }
}
