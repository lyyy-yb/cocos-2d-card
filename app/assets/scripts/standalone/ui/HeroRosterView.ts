import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { accentBar, button, chip, label, labelLeft, Palette, Radius, roundRect } from '../../ui/Ui';
import { aptitudeColor, aptitudeName, campName, classNameOf, heroCardModel, textField } from './components';
import {
    clampRosterPage, filterRosterHeroes, resetRosterUi, rosterCampOptions, rosterClassOptions,
    ROSTER_PAGE_SIZE, rosterUiState,
} from './heroRoster';
import { inkButton, inkSectionTitle } from './inkstyle';
import { inkSectionContentY } from './layout';
import { PAGE_TOP, SgPage } from './page';
import { showPortraitGallery } from './portraitGallery';

/** 只取本页头像，避免第一次进入就下载全部武将素材。 */
export class HeroRosterView extends SgPage {
    protected renderContent(): void {
        const content = this.beginInkRender('武将', 'bg-hero-hall');
        const { session, config, nav } = this.params;
        const ui = rosterUiState(session);
        const filter = ui.filter;
        const entries = filterRosterHeroes(config, session.state, filter);
        const uids = entries.map((e) => e.uid);
        const page = clampRosterPage(ui, entries.length);
        const from = page * ROSTER_PAGE_SIZE;
        const { settings } = session.state;

        const actions = [
            ['编辑队伍', () => nav.openFormation()],
            ['前往酒馆', () => nav.openTavern()],
            ['武将画卷', () => showPortraitGallery(this.root, config, undefined, settings.reduceMotion)],
        ] as const;
        actions.forEach(([name, run], i) => {
            inkButton(content, name, 218, 68, (i - 1) * 235, PAGE_TOP + 31, run,
                i ? 'normal' : 'primary', 25);
        });

        // 姓名先写草稿，点「查找」才应用：逐字重画会打断中文输入法。
        const searchY = PAGE_TOP - 52;
        textField(content, {
            name: 'roster-search', x: -115, y: searchY, width: 460, height: 62,
            placeholder: '按姓名查找', value: ui.nameDraft, maxLength: 12,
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
                text: '出战：' + (filter.onField === 'yes' ? '出战' : filter.onField === 'no' ? '待命' : '全部'),
                apply: () => { filter.onField = cycle(fieldOptions, filter.onField); },
            },
            {
                text: '重置筛选',
                apply: () => resetRosterUi(session),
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

        const count = Math.max(1, Math.ceil(entries.length / ROSTER_PAGE_SIZE));
        const row = PAGE_TOP - 196;
        inkSectionTitle(content, '麾下武将  ·  ' + entries.length, -340, row);
        const firstRowY = inkSectionContentY(row, 190);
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
        entries.slice(from, from + ROSTER_PAGE_SIZE).forEach((entry, i) => {
            const h = config.heroes.find((v) => v.id === entry.heroId);
            if (!h) return;
            const hero = session.state.heroes[entry.uid];
            const model = heroCardModel(config, hero, session.state, { onField: entry.onField });
            const cell = button(content, '', 336, 190, i % 2 ? 177 : -177, firstRowY - Math.floor(i / 2) * 208,
                () => nav.openHeroDetail({
                    heroUid: entry.uid,
                    rosterContext: { uids, index: from + i },
                }), Palette.panel, 22);
            cell.name = 'btn:' + h.name;
            const aptColor = aptitudeColor(model.aptitudeTier);
            accentBar(cell, 336, 190, aptColor);
            const avatar = roundRect(cell, 114, 114, Radius.avatar, Palette.ink, -92, 20, 'roster-avatar-bg');
            const seal = label(avatar, h.name[0], 42, aptColor);
            void assetRepo.roleIconFrame(h.artId, h.id).then(frame => {
                if (!frame || !avatar.isValid) return;
                seal.node.active = false;
                attachSprite(avatar, frame, 110, 110, 'roster-icon');
            });
            labelLeft(cell, h.name, 168, 28, Palette.text, -14, 56);
            labelLeft(cell, campName(h.camp ?? '') + ' · ' + classNameOf(h.classId), 170, 20, Palette.gold, -14, 16);
            labelLeft(cell, 'Lv.' + hero.level + '  ' + model.aptitudeName, 174, 20, aptColor, -14, -22);
            chip(cell, model.onField ? '出战中' : '待命', -92, -62, {
                color: Palette.ink,
                textColor: model.onField ? Palette.heal : Palette.dim,
                size: 17,
                width: 96,
            });
            labelLeft(cell, '战力 ' + model.power, 170, 20, Palette.dim, -14, -62);
        });
    }
}
