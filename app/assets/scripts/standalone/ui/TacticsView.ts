import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, FontSize, label, labelLeft, make, Palette, rect } from '../../ui/Ui';
import type { SkillTactic, TacticsRules } from '../domain';
import { professionSkillIds } from '../domain/profession';

/**
 * 战前战术面板（full 层）：写入当前查看的编队方案，三套方案互不串扰。
 *
 * <p>规则经 setSquadTactics 落档，开战时由战前装配读取：
 * 「始终」让规则接管的手动技按条件自动释放；「关闭」禁用普攻/手动技；
 * 治疗技给阈值与「只治疗」，普攻给目标偏好。战斗中临时战术在战斗页暂停面板里改。
 */
export class TacticsView extends SgPage {
    private selected: string | null = null;
    private notice = '';

    protected renderContent(): void {
        const content = this.beginInkRender('战术', 'bg-formation-tent');
        const { session, config } = this.params;
        const state = session.state;
        const squad = state.squads.find((s) => s.id === state.activeSquadId)!;
        const formed = squad.slots.filter((uid): uid is string => !!uid && !!state.heroes[uid]);
        if (this.selected && !formed.includes(this.selected)) this.selected = null;
        if (!this.selected) this.selected = formed[0] ?? null;

        labelLeft(content, `当前编队「${squad.name}」：三套方案战术独立保存，下次出征生效`, 690, FontSize.S,
            Palette.dim, -345, PAGE_TOP - 50);
        // 支持最多 6 人编队：每行最多 3 人，避免第 5、6 人越出 750 设计宽。
        const cols = 3;
        const tabW = 216;
        const tabGapX = 18;
        const tabGapY = 62;
        formed.forEach((uid, idx) => {
            const hero = state.heroes[uid];
            const name = config.heroes.find((h) => h.id === hero.heroId)?.name ?? uid;
            const col = idx % cols;
            const rowIdx = Math.floor(idx / cols);
            const tx = (col - 1) * (tabW + tabGapX);
            const ty = PAGE_TOP - 114 - rowIdx * tabGapY;
            const tab = button(content, name, tabW, 50, tx, ty, () => {
                this.selected = uid;
                this.notice = '';
                this.render();
            }, uid === this.selected ? Palette.accent : Palette.panelLight, FontSize.H3);
            this.skinNode(tab, uid === this.selected ? 'btn-primary' : 'btn-normal');
        });

        const heroRows = Math.max(1, Math.ceil(formed.length / cols));
        const headerY = PAGE_TOP - 114 - heroRows * tabGapY - 18;

        if (!this.selected) {
            label(content, '当前编队还没有上阵武将，先去编队页。', FontSize.H3, Palette.text, 0, headerY);
            return;
        }
        const hero = state.heroes[this.selected];
        const row = config.heroes.find((h) => h.id === hero.heroId)!;
        const rules = squad.tactics[this.selected] ?? hero.tactics ?? {};
        labelLeft(content, `${row.name} · ${squad.name} 的方案规则`, 640, FontSize.H2, Palette.gold, -320, headerY);
        if (this.notice) labelLeft(content, this.notice, 640, FontSize.S, Palette.hpEnemy, -320, headerY - 36);

        let y = headerY - 120;
        const skills = [
            { id: row.basicSkillId as string | null, name: row.basicName ? '普攻：' + row.basicName : this.skillName(row.basicSkillId, '普攻'), basic: true, heal: false },
            { id: row.manualSkillId as string | null, name: this.skillName(row.manualSkillId, '手动技'), basic: false, heal: this.isHeal(row.manualSkillId) },
            ...professionSkillIds(config, hero).map((id) => ({
                id: id as string | null, name: this.skillName(id, '职业技能'), basic: false, heal: this.isHeal(id),
            })),
        ].filter((skill) => !!skill.id);
        for (const skill of skills) {
            const rule = rules[skill.id!] ?? {};
            const h = skill.heal ? 240 : 186;
            const card = make(`tactic:${skill.id}`, content, 660, h, 0, y);
            rect(card, 660, h, Palette.panel);
            this.skinNode(card, 'panel-main');
            labelLeft(card, skill.name, 420, FontSize.H3, Palette.gold, -308, skill.heal ? 92 : 64);
            const activeMode = rule.mode ? (rule.mode === 'always' ? '始终' : '关闭') : '默认';
            labelLeft(card, `模式：${activeMode}`, 180, FontSize.S, Palette.dim, 130, skill.heal ? 92 : 64);

            const always = rule.mode === 'always';
            const off = rule.mode === 'off';
            const modes: Array<[string, boolean, SkillTactic]> = [
                ['始终', always, { ...rule, mode: always ? undefined : 'always' }],
                ['关闭', off, { ...rule, mode: off ? undefined : 'off' }],
                ['默认', !always && !off, { ...rule, mode: undefined }],
            ];
            modes.forEach(([text, active, next], i) => {
                const btn = button(card, text, 176, 44, -206 + i * 206,
                    skill.heal ? 36 : 12, () => this.setRule(skill.id!, next),
                    active ? Palette.accent : Palette.panelLight, FontSize.H3);
                this.skinNode(btn, active ? 'btn-primary' : 'btn-normal');
            });

            if (skill.basic) {
                const targets: Array<[string, string]> = [
                    ['lowestHp', '打血最低'], ['currentTarget', '集火目标'], ['backEnemy', '打后排'],
                ];
                targets.forEach(([value, text], i) => {
                    const active = rule.target === value;
                    const btn = button(card, text, 196, 46, -210 + i * 210, -44, () => {
                        this.setRule(skill.id!, { ...rule, target: active ? undefined : value as SkillTactic['target'] });
                    }, active ? Palette.accent : Palette.panelLight, FontSize.S);
                    this.skinNode(btn, active ? 'btn-primary' : 'btn-normal');
                });
                labelLeft(card, '默认自动应对蓄力。集火跟随当前目标，打后排可压制弓手。', 616, FontSize.S, Palette.dim, -308, -78);
            } else if (skill.heal) {
                const thresholds: Array<[number, string]> = [[0, '不按阈值'], [500, '半血'], [800, '八成'], [1000, '随时']];
                thresholds.forEach(([value, text], i) => {
                    const active = rule.healThresholdPermille === value;
                    const btn = button(card, text, 146, 46, -234 + i * 156, -28, () => {
                        this.setRule(skill.id!, {
                            ...rule,
                            healThresholdPermille: value === 0 ? undefined : value,
                        });
                    }, active ? Palette.accent : Palette.panelLight, FontSize.S);
                    this.skinNode(btn, active ? 'btn-primary' : 'btn-normal');
                });
                const healOnly = rule.healOnly === true;
                const only = button(card, healOnly ? '只治疗：开' : '只治疗：关', 240, 46, -186, -86, () => {
                    this.setRule(skill.id!, { ...rule, healOnly: healOnly ? undefined : true });
                }, healOnly ? Palette.heal : Palette.panelLight, FontSize.S);
                this.skinNode(only, healOnly ? 'btn-primary' : 'btn-normal');
            } else {
                labelLeft(card, '「始终」= 满足能量与冷却时自动释放；「关闭」= 永不使用。', 616, FontSize.S, Palette.dim, -308, -48);
            }
            y -= h + 20;
        }

        labelLeft(content, '这里只写编队方案；战斗中的临时修改在战斗页暂停面板里选「仅本场」。',
            690, FontSize.S, Palette.dim, -345, y - 10);
        const reset = button(content, '清空该英雄在本方案的规则', 420, 60, 0, y - 70, () => {
            const r = this.params.session.setSquadTactics(squad.id, this.selected!, {}, 'preset');
            this.notice = r.ok ? '已恢复本方案默认' : r.message;
            this.render();
        }, Palette.panelLight, FontSize.H3);
        this.skinNode(reset, 'btn-normal');
    }

    private setRule(skillId: string, rule: SkillTactic): void {
        const squad = this.params.session.state.squads.find((s) => s.id === this.params.session.state.activeSquadId)!;
        const current = squad.tactics[this.selected!] ?? this.params.session.state.heroes[this.selected!].tactics ?? {};
        const next: TacticsRules = { ...current };
        const clean: SkillTactic = {};
        if (rule.mode !== undefined) clean.mode = rule.mode;
        if (rule.healThresholdPermille !== undefined) clean.healThresholdPermille = rule.healThresholdPermille;
        if (rule.healOnly !== undefined) clean.healOnly = rule.healOnly;
        if (rule.target !== undefined) clean.target = rule.target;
        if (Object.keys(clean).length > 0) next[skillId] = clean;
        else delete next[skillId];
        const r = this.params.session.setSquadTactics(squad.id, this.selected!, next, 'preset');
        this.notice = r.ok ? '' : r.message;
        this.render();
    }

    private skillName(skillId: string | null | undefined, fallback: string): string {
        if (!skillId) return fallback;
        const s = this.params.config.skills.find((row) => row.id === skillId);
        return s ? `${fallback}：${s.name}` : fallback;
    }

    private isHeal(skillId: string | null | undefined): boolean {
        if (!skillId) return false;
        return !!this.params.config.skills.find((s) => s.id === skillId)?.effects.some((e) => e.type === 'heal');
    }
}
