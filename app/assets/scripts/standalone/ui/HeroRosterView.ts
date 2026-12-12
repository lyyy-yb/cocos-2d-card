import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { assetRepo } from '../../core/AssetRepo';
import { aptitudeColor, campName, classNameOf, heroPower } from './components';
import { INK_SECTION_CLEARANCE, INK_SECTION_TITLE_H } from './layout';
import {
    Ink,
    inkButton,
    inkCenterText,
    inkDivider,
    inkFigure,
    inkPanel,
    inkPlaque,
    inkSectionTitle,
} from './inkstyle';
import { label, labelLeft } from '../../ui/Ui';
import type { HeroState } from '../domain';

/**
 * 武将页（2026-12-12 新增）：已拥有武将一览。
 *
 * <p>为什么单独开一页：工程里原本没有「武将」页，玩家要看自己的武将只有两条路——
 * 酒馆看的是还没招募到的候选，编队页看的是已经在阵上的那几个。
 * 这一页补上「我的武将」这个入口：上方大图看当前选中的人，下方网格点选换人，
 * 点「查看详情」进武将详情页。
 *
 * <p>观感与主城首页同一套：暖墨描金框 + 厚涂国风底图 + 立绘。
 */
export class HeroRosterView extends SgPage {
    /** 当前选中的武将 uid。 */
    private selectedUid = '';

    protected renderContent(): void {
        const content = this.beginInkRender('武将', 'bg-hero-hall');
        const state = this.params.session.state;
        const heroes = Object.values(state.heroes).sort(
            (a, b) => heroPower(this.params.config, b) - heroPower(this.params.config, a));
        if (heroes.length === 0) {
            label(content, '还没有招募到武将：去酒馆看看候选。', 24, Ink.dim, 0, PAGE_TOP);
            return;
        }
        if (!heroes.some((h) => h.uid === this.selectedUid)) {
            this.selectedUid = heroes[0].uid;
        }
        const selected = heroes.find((h) => h.uid === this.selectedUid) ?? heroes[0];

        let y = PAGE_TOP;
        y = this.renderFeature(content, selected, y);
        y -= 26;
        inkDivider(content, 690, 0, y);
        y -= 46;
        inkSectionTitle(content, `我的武将（${heroes.length}）`, -320, y);
        // 标题块（含下方那道金线）到网格之间也要留净空，不然金线紧贴卡片上沿。
        y -= INK_SECTION_TITLE_H + INK_SECTION_CLEARANCE;
        this.renderGrid(content, heroes, y);
    }

    /**
     * 选中武将的大图区：左立绘 + 竖排名牌，右信息板与详情入口。返回本区块下沿 y。
     */
    private renderFeature(parent: Node, hero: HeroState, y: number): number {
        const config = this.params.config;
        const row = config.heroes.find((h) => h.id === hero.heroId);
        const detail = this.params.session.getHeroDetail(hero.uid);
        const power = heroPower(config, hero);
        const artW = 200;
        const artH = 300;
        const artX = -190;
        const artY = y - artH / 2;

        // 立绘框：暖墨底 + 金描边，缺图时留「姓」字占位，不画通用剪影。
        const frame = inkPanel(parent, artW + 16, artH + 16, artX, artY, 'ink-figure-frame');
        const seal = label(frame, (row?.name ?? '?').slice(0, 1), 64, Ink.goldDim, 0, 0);
        if (row) {
            void assetRepo.roleFigureFrame(row.artId, row.id).then((sf) => {
                if (!sf || !frame.isValid) return;
                inkFigure(frame, sf, artW, artH, 0, 0, 'hero-figure');
                seal.node.active = false;
            });
        }
        // 竖排名牌贴在立绘左缘，像主城的建筑牌。
        inkPlaque(parent, row?.name ?? '', 46, 156, artX - artW / 2 - 28, artY, 'ink-hero-plaque');

        // 右侧信息板。
        const info = inkPanel(parent, 400, 300, 130, artY, 'ink-hero-info');
        inkCenterText(info, row?.name ?? '', 360, 34, Ink.gold, 0, 108);
        inkCenterText(info, `${classNameOf(row?.classId ?? '')} · ${campName(row?.camp ?? '')}`, 360, 21,
            Ink.paper, 0, 64);
        const tier = detail?.aptitudeTier ?? 1;
        inkCenterText(info, `等级 ${hero.level} · 资质 ${detail?.aptitudeName ?? '三流'}`, 360, 21,
            aptitudeColor(tier), 0, 26);
        inkCenterText(info, `战力 ${power}`, 360, 28, Ink.gold, 0, -22);
        inkButton(info, '查看详情', 220, 56, 0, -96, () => {
            this.params.nav.openHeroDetail({ heroUid: hero.uid });
        }, 'primary', 24);
        return artY - artH / 2;
    }

    /**
     * 已拥有武将网格：两列，每格带完整立绘与姓名战力。
     */
    private renderGrid(parent: Node, heroes: HeroState[], topY: number): void {
        const cellW = 330;
        const cellH = 164;
        const step = 172;
        const colX = [-172, 172];
        heroes.forEach((hero, i) => {
            const cx = colX[i % 2];
            const cy = topY - cellH / 2 - Math.floor(i / 2) * step;
            this.renderCell(parent, hero, cx, cy, cellW, cellH);
        });
    }

    /** 单格：左侧完整立绘，右侧姓名、职业与战力。 */
    private renderCell(parent: Node, hero: HeroState, cx: number, cy: number, w: number, h: number): void {
        const config = this.params.config;
        const row = config.heroes.find((x) => x.id === hero.heroId);
        const active = hero.uid === this.selectedUid;
        const cell = inkPanel(parent, w, h, cx, cy, 'ink-roster-cell');
        const seal = label(cell, (row?.name ?? '?').slice(0, 1), 32, Ink.goldDim, -102, 2);
        if (row) {
            // 网格里是「头像位」：只露脸。全身立绘留给上方大图与详情页，
            // 缩到 108 见方只剩几个像素的脸，既看不清人也不像头像。
            void assetRepo.roleIconFrame(row.artId, row.id).then((sf) => {
                if (!sf || !cell.isValid) return;
                inkFigure(cell, sf, 108, 108, -102, 2, 'hero-avatar');
                seal.node.active = false;
            });
        }
        labelLeft(cell, row?.name ?? '', 170, 24, active ? Ink.gold : Ink.paper, -40, 46);
        labelLeft(cell, classNameOf(row?.classId ?? ''), 170, 19, Ink.dim, -40, 8);
        labelLeft(cell, `战力 ${heroPower(config, hero)}`, 170, 19, Ink.goldDim, -40, -30);
        if (active) {
            label(cell, '当前', 19, Ink.gold, 108, -58);
        }
        cell.on(Node.EventType.TOUCH_END, () => {
            this.selectedUid = hero.uid;
            this.render();
        });
    }
}
