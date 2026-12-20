import { SgPage, PAGE_TOP } from './page';
import { labelLeft, Palette } from '../../ui/Ui';
import { Ink, inkButton, inkPanel, inkSectionTitle } from './inkstyle';

/** E4 出征记：八图通关后的只读回顾页；不写档、不发奖、可跳过。 */
export class ChronicleView extends SgPage {
    protected renderContent(): void {
        const content = this.beginInkRender('出征记', 'bg-city-round4');
        const view = this.params.session.getCampaignChronicleView();
        const { nav } = this.params;
        let y = PAGE_TOP - 24;
        labelLeft(content, view.complete ? '八图已走完。以下是能核实的事。' : '还没走完八图。以下是目前能核实的事。',
            640, 26, Ink.gold, -320, y);
        y -= 56;
        inkPanel(content, 690, 86, 0, y);
        labelLeft(content, `首通地图 ${view.clearedCount}/${view.totalMaps}　·　${view.towerNote}`, 650, 22, Palette.text, -325, y);
        y -= 108;

        inkSectionTitle(content, '出战阵容', -345, y, 22);
        y -= 38;
        inkPanel(content, 690, 92, 0, y);
        labelLeft(content, view.squad.length ? view.squad.join(' · ') : view.squadNote, 650, 20, Palette.text, -325, y + 14);
        labelLeft(content, view.squadNote, 650, 17, Palette.dim, -325, y - 18);
        y -= 116;

        inkSectionTitle(content, '战术', -345, y, 22);
        y -= 38;
        inkPanel(content, 690, view.tactics.length ? Math.min(180, 40 + view.tactics.length * 26) : 68, 0, y);
        if (!view.tactics.length) {
            labelLeft(content, view.tacticsNote, 650, 20, Palette.dim, -325, y);
            y -= 90;
        } else {
            view.tactics.slice(0, 5).forEach((row, i) => {
                labelLeft(content, `${row.hero} · ${row.skill}：${row.mode}`, 650, 18, Palette.text, -325, y + 30 - i * 26);
            });
            y -= Math.min(180, 40 + view.tactics.length * 26) + 24;
        }

        inkSectionTitle(content, '走过的地图', -345, y, 22);
        y -= 38;
        view.maps.forEach((map) => {
            inkPanel(content, 690, 58, 0, y);
            labelLeft(content, `${map.name}　${map.note}`, 650, 19, map.cleared ? Palette.heal : Palette.dim, -325, y);
            y -= 66;
        });
        y -= 12;

        inkSectionTitle(content, '能核实的记录', -345, y, 22);
        y -= 38;
        if (!view.decisions.length) {
            inkPanel(content, 690, 60, 0, y);
            labelLeft(content, view.decisionsNote, 650, 19, Palette.dim, -325, y);
            y -= 78;
        } else {
            view.decisions.forEach((row) => {
                inkPanel(content, 690, 46, 0, y);
                labelLeft(content, `${row.seq}. ${row.text}`, 650, 17, Palette.text, -325, y);
                y -= 52;
            });
        }

        y -= 16;
        inkButton(content, '回主城', 180, 56, -240, y, () => nav.openCity(), 'primary', 22);
        inkButton(content, '重游旧图', 180, 56, 0, y, () => nav.openExpedition(), 'normal', 21);
        inkButton(content, '试炼塔', 180, 56, 240, y, () => nav.openTower(), 'normal', 21);
    }
}
