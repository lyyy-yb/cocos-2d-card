import { Label, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, make, Palette, rect } from '../../ui/Ui';
import type { SkillTactic, TacticsRules } from '../domain';
import { professionSkillIds } from '../domain/profession';

/**
 * 战前战术面板（full 层）：逐技能设置自动释放规则。
 *
 * <p>规则经 setTactics 落档，开战时由 battle-adapter 原样传给战斗引擎：
 * - 「始终」让规则接管的手动技按条件自动释放；「关闭」禁用普攻/手动技；
 * - 治疗技（配置里 effects 含 heal）额外给阈值与「只治疗不攻击」；
 * - 目标偏好挂在普攻上，引擎据此更新集火指针。
 */
export class TacticsView extends SgPage {
    private selected: string | null = null;
    private notice = '';

    protected renderContent(): void {
        const content = this.beginRender('战术', 'bg-field');
        const { session, config } = this.params;
        const formed = session.state.formation.filter((uid): uid is string => !!uid);
        if (this.selected && !formed.includes(this.selected)) this.selected = null;
        if (!this.selected) this.selected = formed[0] ?? null;

        label(content, '战前规则：选一名上阵英雄，设置技能的自动行为', 25, Palette.dim, 0, PAGE_TOP - 90);
        let x = -260;
        for (const uid of formed) {
            const hero = session.state.heroes[uid];
            const name = config.heroes.find((h) => h.id === hero.heroId)?.name ?? uid;
            const tab = button(content, name, 150, 52, x, PAGE_TOP - 160, () => {
                this.selected = uid;
                this.notice = '';
                this.render();
            }, uid === this.selected ? Palette.accent : Palette.panelLight, 24);
            this.skinNode(tab, uid === this.selected ? 'btn-primary' : 'btn-normal');
            x += 170;
        }

        if (!this.selected) {
            label(content, '还没有上阵英雄，先去编队页。', 26, Palette.text, 0, PAGE_TOP - 220);
            return;
        }
        const hero = session.state.heroes[this.selected];
        const row = config.heroes.find((h) => h.id === hero.heroId)!;
        const rules = hero.tactics ?? {};
        label(content, `${row.name} · 技能规则`, 30, Palette.gold, -280, PAGE_TOP - 240);
        if (this.notice) label(content, this.notice, 20, Palette.hpEnemy, -280, PAGE_TOP - 276);

        let y = PAGE_TOP - 320;
        const skills = [
            { id: row.basicSkillId, name: this.skillName(row.basicSkillId, '普攻'), basic: true, heal: false },
            { id: row.manualSkillId, name: this.skillName(row.manualSkillId, '手动技'), basic: false, heal: this.isHeal(row.manualSkillId) },
            // 职业分支主动技：写「始终」后由引擎按条件释放，这就是战术面板的核心价值。
            ...professionSkillIds(config, hero).map((id) => ({
                id,
                name: this.skillName(id, '职业技能'),
                basic: false,
                heal: this.isHeal(id),
            })),
        ];
        for (const skill of skills) {
            const rule = rules[skill.id] ?? {};
            const card = make(`tactic:${skill.id}`, content, 640, skill.heal ? 236 : 176, 0, y);
            rect(card, 640, skill.heal ? 236 : 176, Palette.panel);
            this.skinNode(card, 'panel-main');
            label(card, skill.name, 25, Palette.gold, -280, skill.heal ? 90 : 60);
            label(card, '模式：默认按技能自身配置', 19, Palette.dim, -280, skill.heal ? 58 : 28);

            const always = rules[skill.id]?.mode === 'always';
            const off = rules[skill.id]?.mode === 'off';
            const modeAlways = button(card, '始终', 130, 44, -165, skill.heal ? 14 : -16, () => {
                this.setRule(skill.id, { ...rule, mode: always ? undefined : 'always' });
            }, always ? Palette.accent : Palette.panelLight, 22);
            const modeOff = button(card, '关闭', 130, 44, -15, skill.heal ? 14 : -16, () => {
                this.setRule(skill.id, { ...rule, mode: off ? undefined : 'off' });
            }, off ? Palette.accent : Palette.panelLight, 22);
            const modeDefault = button(card, '默认', 130, 44, 135, skill.heal ? 14 : -16, () => {
                this.setRule(skill.id, { ...rule, mode: undefined });
            }, !always && !off ? Palette.accent : Palette.panelLight, 22);
            this.skinNode(modeAlways, 'btn-normal');
            this.skinNode(modeOff, 'btn-normal');
            this.skinNode(modeDefault, 'btn-normal');

            if (skill.basic) {
                const targets: Array<[string, string]> = [
                    ['lowestHp', '打血最低'], ['currentTarget', '集火打断'], ['backEnemy', '打后排'],
                ];
                let tx = -270;
                for (const [value, text] of targets) {
                    const active = rule.target === value;
                    const btn = button(card, text, 170, 42, tx, -50, () => {
                        this.setRule(skill.id, { ...rule, target: active ? undefined : value as SkillTactic['target'] });
                    }, active ? Palette.accent : Palette.panelLight, 20);
                    this.skinNode(btn, 'btn-normal');
                    tx += 180;
                }
                label(card, '打断 Boss 蓄力请选「集火打断」；打后排适合切输出。', 17, Palette.dim, -280, -82);
            } else if (skill.heal) {
                const thresholds: Array<[number, string]> = [[0, '不按阈值'], [500, '半血'], [800, '八成'], [1000, '随时']];
                let tx = -270;
                for (const [value, text] of thresholds) {
                    const active = rule.healThresholdPermille === value;
                    const btn = button(card, text, 145, 42, tx, -36, () => {
                        this.setRule(skill.id, {
                            ...rule,
                            healThresholdPermille: value === 0 ? undefined : value,
                        });
                    }, active ? Palette.accent : Palette.panelLight, 20);
                    this.skinNode(btn, 'btn-normal');
                    tx += 155;
                }
                const healOnly = rule.healOnly === true;
                const only = button(card, healOnly ? '只治疗：开' : '只治疗：关', 240, 42, -130, -92, () => {
                    this.setRule(skill.id, { ...rule, healOnly: healOnly ? undefined : true });
                }, healOnly ? Palette.heal : Palette.panelLight, 20);
                this.skinNode(only, 'btn-normal');
            } else {
                label(card, '「始终」= 满足能量与冷却时自动释放；「关闭」= 永不使用。', 18, Palette.dim, -280, -56);
            }
            y -= skill.heal ? 252 : 192;
        }

        label(content, '规则写完立即存档；下次出征的开战配置随之生效。', 20, Palette.dim, 0, y - 10);
        const reset = button(content, '清空该英雄战术', 420, 60, 0, y - 70, () => {
            const r = this.params.session.setTactics(this.selected!, {});
            this.notice = r.ok ? '已恢复默认' : r.message;
            this.render();
        }, Palette.panelLight, 24);
        this.skinNode(reset, 'btn-normal');
    }

    private setRule(skillId: string, rule: SkillTactic): void {
        const current = this.params.session.state.heroes[this.selected!].tactics ?? {};
        const next: TacticsRules = { ...current };
        const clean: SkillTactic = {};
        if (rule.mode !== undefined) clean.mode = rule.mode;
        if (rule.healThresholdPermille !== undefined) clean.healThresholdPermille = rule.healThresholdPermille;
        if (rule.healOnly !== undefined) clean.healOnly = rule.healOnly;
        if (rule.target !== undefined) clean.target = rule.target;
        if (Object.keys(clean).length > 0) next[skillId] = clean;
        else delete next[skillId];
        const r = this.params.session.setTactics(this.selected!, next);
        this.notice = r.ok ? '' : r.message;
        this.render();
    }

    private skillName(skillId: string, fallback: string): string {
        const s = this.params.config.skills.find((row) => row.id === skillId);
        return s ? `${fallback}：${s.name}` : fallback;
    }

    private isHeal(skillId: string): boolean {
        const s = this.params.config.skills.find((row) => row.id === skillId);
        return !!s && s.effects.some((effect) => effect.type === 'heal' || effect.type === 'hot');
    }
}
