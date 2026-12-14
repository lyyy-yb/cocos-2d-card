import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { button, label, labelLeft, Palette, rect } from '../../ui/Ui';
import { aptitudeColor, campName, classNameOf, heroCardModel } from './components';
import { PAGE_TOP, SgPage } from './page';
import { showPortraitGallery } from './portraitGallery';

const PAGE_SIZE = 8;

/** 只取本页头像，避免第一次进入就下载全部武将素材。 */
export class HeroRosterView extends SgPage {
    private pageIndex = 0;

    protected renderContent(): void {
        const content = this.beginRender('武将', 'bg-formation-tent');
        const { session, config, nav } = this.params;
        const { heroes, formation, settings } = session.state;
        const owned = Object.values(heroes).sort((a, b) => {
            const first = formation.indexOf(a.uid);
            const second = formation.indexOf(b.uid);
            return (first < 0 ? Infinity : first) - (second < 0 ? Infinity : second) || b.level - a.level;
        });
        const actions = [
            ['编辑队伍', () => nav.openFormation()],
            ['前往酒馆', () => nav.openTavern()],
            ['武将画卷', () => showPortraitGallery(this.root, config, undefined, settings.reduceMotion)],
        ] as const;
        actions.forEach(([name, run], i) => {
            const btn = button(content, name, 218, 68, (i - 1) * 235, PAGE_TOP + 31, run,
                i ? Palette.panelLight : Palette.accent, 25);
            this.skinNode(btn, i ? 'btn-normal' : 'btn-primary');
        });
        const count = Math.max(1, Math.ceil(owned.length / PAGE_SIZE));
        this.pageIndex = Math.min(this.pageIndex, count - 1);
        const from = this.pageIndex * PAGE_SIZE;
        const row = PAGE_TOP - 69;
        labelLeft(content, '麾下武将  ·  ' + owned.length, 318, 26, Palette.gold, -340, row);
        if (count > 1) {
            label(content, (this.pageIndex + 1) + ' / ' + count, 21, Palette.text, 145, row);
            for (const delta of [-1, 1]) {
                button(content, delta < 0 ? '上一页' : '下一页', 128, 54, 145 + delta * 134, row, () => {
                    this.pageIndex = (this.pageIndex + delta + count) % count;
                    this.scrollToTop();
                    this.render();
                }, Palette.panelLight, 21);
            }
        }
        if (!owned.length) label(content, '前往酒馆，招募第一位武将', 24, Palette.text, 0, row - 124);
        owned.slice(from, from + PAGE_SIZE).forEach((hero, i) => {
            const h = config.heroes.find(v => v.id === hero.heroId);
            if (!h) return;
            const model = heroCardModel(config, hero, { onField: formation.includes(hero.uid) });
            const cell = button(content, '', 336, 190, i % 2 ? 177 : -177, row - 154 - Math.floor(i / 2) * 208,
                () => nav.openHeroDetail({ heroUid: hero.uid }), Palette.panel, 22);
            cell.name = 'btn:' + h.name;
            const avatar = rect(cell, 116, 116, Palette.ink, -92, 16);
            const seal = label(avatar, h.name[0], 42, Palette.goldDim);
            void assetRepo.roleIconFrame(h.artId, h.id).then(frame => {
                if (!frame || !avatar.isValid) return;
                seal.node.active = false;
                attachSprite(avatar, frame, 116, 116, 'roster-icon');
            });
            labelLeft(cell, h.name, 168, 30, Palette.gold, -14, 54);
            labelLeft(cell, campName(h.camp ?? '') + ' · ' + classNameOf(h.classId), 170, 22, Palette.text, -14, 9);
            labelLeft(cell, 'Lv.' + hero.level + '  ' + model.aptitudeName, 174, 21,
                aptitudeColor(model.aptitudeTier), -14, -30);
            label(cell, model.onField ? '出战中' : '待命', 20, model.onField ? Palette.heal : Palette.dim, -92, -65);
            labelLeft(cell, '战力 ' + model.power, 170, 20, Palette.dim, -14, -66);
        });
    }
}
