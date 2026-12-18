import { assetRepo, attachSprite } from '../../core/AssetRepo';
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
        label(content, need > herb ? `还差 ${need - herb} 份草药 · 可先恢复出战武将` : '每层重伤消耗一份草药',
            21, need > herb ? Palette.accent : Palette.dim, 0, top - 39);

        if (wounded.length === 0) {
            const panel = rect(content, 690, 128, Palette.panel, 0, top - 148, 'empty');
            this.skinNode(panel, 'panel-main');
            label(panel, '全队健康，可以直接出征。', 26, Palette.heal, 0, 18);
            label(panel, '重伤只会出现在战斗之后：被击倒的次数决定层数。', 19, Palette.dim, 0, -24);
            // 展示当前出征队伍健康态，避免医帐无伤兵时画面过于空洞。
            const squadUids = state.formation.filter((u): u is string => !!u && !!state.heroes[u]);
            let sy = top - 266;
            for (const uid of squadUids) {
                const hero = state.heroes[uid];
                const model = config.heroes.find((h) => h.id === hero.heroId);
                const row = rect(content, 690, 68, Palette.panel, 0, sy, `healthy:${uid}`);
                const face = rect(row, 52, 52, Palette.goldDim, -304, 0);
                if (model?.artId) void assetRepo.roleIconFrame(model.artId, hero.heroId).then((frame) => {
                    if (frame && face.isValid) attachSprite(face, frame, 48, 48);
                });
                labelLeft(row, `${model?.name ?? '武将'} · Lv.${hero.level}`, 360, 22, Palette.text, -264, 0);
                label(row, '健康', 21, Palette.heal, 286, 0);
                sy -= 78;
            }
            this.renderFooter(content, 0, herb, false, sy - 16);
            return;
        }

        let y = top - 124;
        // 先上阵的排前面：玩家要处理的是「这四个人能不能打」，不是全部家底
        const onField = state.formation.filter((u): u is string => u !== null);
        const ordered = [
            ...onField.map((uid) => state.heroes[uid]).filter((h): h is HeroState => !!h),
            ...heroes.filter((h) => onField.indexOf(h.uid) < 0),
        ];
        for (const hero of ordered.filter(h => (h.injured ?? 0) > 0)) {
            this.renderRow(content, hero, config.heroes.find((h) => h.id === hero.heroId)?.name ?? hero.heroId, herb, y);
            y -= 96;
        }

        this.renderFooter(content, need, herb, wounded.length === heroes.length, y - 8);
    }

    /** 一行：名字与等级、重伤层数、所需草药、恢复按钮。 */
    private renderRow(parent: Node, hero: HeroState, name: string, herb: number, y: number): void {
        const injured = hero.injured || 0;
        const row = rect(parent, 690, 86, injured > 0 ? Palette.panel : Palette.bg, 0, y, `hero:${hero.uid}`);
        this.skinNode(row, 'panel-main');
        const model = this.params.config.heroes.find(h => h.id === hero.heroId);
        const face = rect(row, 72, 72, Palette.goldDim, -295, 0);
        if (model?.artId) void assetRepo.roleIconFrame(model.artId, hero.heroId).then(frame => {
            if (frame && face.isValid) attachSprite(face, frame, 68, 68);
        });
        labelLeft(row, name, 164, 25, Palette.gold, -246, 14);
        labelLeft(row, `Lv ${hero.level}${this.params.session.state.formation.includes(hero.uid) ? ' · 出战' : ''}`, 164, 20, Palette.dim, -246, -20);
        label(row, `重伤 ${injured} 层`, 26, Palette.accent, 20, 14);
        const timer = label(row, '', 19, herb >= injured ? Palette.text : Palette.accent, 20, -20);
        const update = () => {
            const left = this.params.session.recoverySeconds(hero.uid);
            timer.string = `${injured} 份草药 · ${Math.floor(left / 60)}分${left % 60}秒后减一层`;
        };
        this.countdownUpdates.push(update);
        update();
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
    private renderFooter(content: Node, need: number, herb: number, allWounded: boolean, y = -300): void {
        const { session } = this.params;
        const short = allWounded ? Math.min(...Object.values(session.state.heroes).map(h => h.injured || 0)) - herb : need - herb;
        const canRelief = allWounded && short > 0;
        const relief = button(content,
            canRelief ? `应急救助（补 ${short} 份草药）` : '应急救助（全队重伤且草药不足时可用）',
            640, 60, 0, y, () => {
                const r = session.emergencyRelief();
                this.params.audio.sfx(r.ok ? 'material' : 'click');
                if (!r.ok) { this.failToast(r, '应急救助'); }
                this.render();
            }, canRelief ? Palette.accent : Palette.panelLight, 24);
        this.skinNode(relief, canRelief ? 'btn-primary' : 'btn-disabled');

        const grid = session.gridView();
        const canRest = grid && grid.camps < grid.maxCamps && !session.state.expedition?.pendingSettlementKey
            && !session.state.expedition?.pendingEventId && session.state.formation.some(u => u && session.state.heroes[u]?.injured);
        label(content, canRest ? '回地图点队伍火炬扎营，上阵伤员可各恢复一层。' : '可探索采药、挑战补给塔层，也可等伤势自然恢复。',
            20, Palette.dim, 0, y - 50);
        if (need > 0 && !allWounded) {
            const available = Object.values(session.state.heroes).filter(h => !h.injured && !session.state.formation.includes(h.uid));
            if (available.length) button(content, `换上健康替补 · 可选 ${available.length} 人`, 420, 54, 0, y - 148,
                () => this.params.nav.openFormation(), Palette.panelLight, 22);
        }
        label(content, canRelief ? '应急救助补足一人用药，领取后点恢复。' : '战败回城会失去尚未入仓的行囊物资。', 20, Palette.dim, 0, y - 80);
    }
}
