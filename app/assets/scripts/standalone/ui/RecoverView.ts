import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, labelLeft, Palette, rect } from '../../ui/Ui';
import type { HeroState } from '../domain';

/**
 * 伤兵恢复页（full 层）：把「谁重伤、缺多少草药、治得起治不起」一次说清。
 *
 * <p>重伤口径（契约 sgcity-session §3）：`injured` 是 1~3 层，层数 = 本场被击倒次数，
 * 恢复到 0 层要花同样份数的草药。所以这一页不显示「生命值」，只显示层数与草药缺口——
 * 玩家要判断的是「这一场还能不能接着打」，不是「他掉了多少血」。
 *
 * <p>全队重伤且草药不够时给一条应急救助（领域层兜底，只补最轻伤员所需的量）：
 * 没有这个按钮，玩家会在「治不起 → 不能出征 → 打不到草药」上死循环。
 */
export class RecoverView extends SgPage {
    protected renderContent(): void {
        const content = this.beginRender('伤兵恢复', 'bg-medical-tent');
        const { session, config } = this.params;
        const state = session.state;
        const heroes = Object.values(state.heroes);
        const herb = state.resources.herb || 0;
        const wounded = heroes.filter((h) => (h.injured || 0) > 0);
        const need = wounded.reduce((sum, h) => sum + (h.injured || 0), 0);

        // 医帐底图上半屏是帐内场景，统计与名单整体下移给它留位。
        const top = PAGE_TOP - 240;
        label(content, `草药 ${herb} 份 · 重伤 ${wounded.length} 人 · 需要 ${need} 份`, 26,
            wounded.length === 0 ? Palette.heal : (herb >= need ? Palette.gold : Palette.accent), 0, top);
        label(content, '层数 = 本场被击倒次数（1~3 层）', 20, Palette.dim, 0, top - 34);
        label(content, '恢复到 0 层要花同样份数的草药', 20, Palette.dim, 0, top - 62);

        if (wounded.length === 0) {
            const panel = rect(content, 690, 160, Palette.panel, 0, top - 170, 'empty');
            this.skinNode(panel, 'panel-main');
            label(panel, '全队健康，可以直接出征。', 28, Palette.heal, 0, 20);
            label(panel, '重伤只会出现在战斗之后：被击倒的次数决定层数。', 20, Palette.dim, 0, -26);
            this.renderFooter(content, 0, herb, false);
            return;
        }

        let y = top - 96;
        // 先上阵的排前面：玩家要处理的是「这四个人能不能打」，不是全部家底
        const onField = state.formation.filter((u): u is string => u !== null);
        const ordered = [
            ...onField.map((uid) => state.heroes[uid]).filter((h): h is HeroState => !!h),
            ...heroes.filter((h) => onField.indexOf(h.uid) < 0),
        ];
        for (const hero of ordered) {
            this.renderRow(content, hero, config.heroes.find((h) => h.id === hero.heroId)?.name ?? hero.heroId, herb, y);
            y -= 96;
        }

        this.renderFooter(content, need, herb, wounded.length === heroes.length);
    }

    /** 一行：名字与等级、重伤层数、所需草药、恢复按钮。 */
    private renderRow(parent: Node, hero: HeroState, name: string, herb: number, y: number): void {
        const injured = hero.injured || 0;
        const row = rect(parent, 690, 86, injured > 0 ? Palette.panel : Palette.bg, 0, y, `hero:${hero.uid}`);
        this.skinNode(row, 'panel-main');
        labelLeft(row, name, 245, 28, injured > 0 ? Palette.gold : Palette.dim, -320, 14);
        labelLeft(row, `Lv ${hero.level}`, 245, 22, Palette.dim, -320, -20);
        if (injured <= 0) {
            label(row, '健康', 26, Palette.heal, 120, 0);
            return;
        }
        label(row, `重伤 ${injured} 层`, 26, Palette.accent, 20, 14);
        label(row, `需草药 ${injured} 份`, 22, herb >= injured ? Palette.text : Palette.accent, 20, -20);
        const affordable = herb >= injured;
        const heal = button(row, affordable ? '恢复' : '草药不足', 150, 50, 250, 0, () => {
            const r = this.params.session.recoverHero(hero.uid);
            if (r.ok) {
                // 新手引导「回城先治伤」：真的治好了才算学会。
                this.params.session.ackGuide('recover');
            }
            this.params.audio.sfx(r.ok ? 'heal' : 'click');
            if (!r.ok) { this.failToast(r, '恢复'); }
            this.render();
        }, affordable ? Palette.accent : Palette.panelLight, 24);
        this.skinNode(heal, affordable ? 'btn-primary' : 'btn-disabled');
    }

    /** 底部：应急救助与草药来源说明。只有「全员重伤且草药不够」时按钮才有效。 */
    private renderFooter(content: Node, need: number, herb: number, allWounded: boolean): void {
        const { session } = this.params;
        const short = need - herb;
        const canRelief = allWounded && short > 0;
        const relief = button(content,
            canRelief ? `应急救助（补 ${short} 份草药）` : '应急救助（全队重伤且草药不足时可用）',
            640, 60, 0, -300, () => {
                const r = session.emergencyRelief();
                this.params.audio.sfx(r.ok ? 'material' : 'click');
                if (!r.ok) { this.failToast(r, '应急救助'); }
                this.render();
            }, canRelief ? Palette.accent : Palette.panelLight, 24);
        this.skinNode(relief, canRelief ? 'btn-primary' : 'btn-disabled');

        label(content, '草药来自地图上的草药节点与回城的产出。', 20, Palette.dim, 0, -348);
        label(content, '全队重伤回城时，未入仓的收获会丢。', 20, Palette.dim, 0, -376);
    }
}
