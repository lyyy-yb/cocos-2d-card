import { openProfessionTrial } from './lineupTrial';
import { SgPage, PAGE_TOP } from './page';
import { label, labelLeft } from '../../ui/Ui';
import { Ink, inkButton, inkPanel, inkTab } from './inkstyle';
import { cardLines } from './layout';
import { confirmOverlay, effectDurationText, squadUsageText } from './components';
import { RESOURCE_NAMES } from '../domain/resource-sources';
import type { ProfessionPageParams } from '../contract/routes';

function changeText(d: {hp: number; atk: number; def: number; spd: number}): string {
    const signed = (v: number) => v > 0 ? '+' + v : String(v);
    return `较当前   生命 ${signed(d.hp)}   攻击 ${signed(d.atk)}   防御 ${signed(d.def)}   速度 ${signed(d.spd)}`;
}

/** 切换分支只切预览。进阶与重修分别使用领域层给出的费用、条件和属性差值。 */
export class ProfessionView extends SgPage {
    private heroUid = '';
    private focused = '';
    private notice = '';

    init(params: unknown): void {
        this.heroUid = (params as ProfessionPageParams).heroUid ?? '';
        this.focused = this.notice = '';
        super.init(params);
    }

    protected renderContent(): void {
        const content = this.beginInkRender('转职', 'bg-formation-tent');
        const { session, nav } = this.params;
        const p = session.previewProfession(this.heroUid);
        if (!p?.branches.length) {
            label(content, '暂无转职路线', 28, Ink.dim, 0, PAGE_TOP);
            return;
        }
        const detail = session.getHeroDetail(this.heroUid);
        const current = p.branches.find(b => b.id === p.currentBranchId);
        const branch = p.branches.find(b => b.id === this.focused) ?? current ?? p.branches[0];
        const switching = !!current && branch !== current;
        const rank = ['未转职', '一阶', '二阶', '三阶'][p.currentRank];
        let y = PAGE_TOP + 72;
        const card = (height: number) => {
            const panel = inkPanel(content, 690, height, 0, y - height / 2);
            y -= height + 16;
            return panel;
        };
        const usage = detail && squadUsageText(session.state.squads, detail.squadUsage);
        const head = card(136);
        labelLeft(head, `${detail?.name ?? this.heroUid}   Lv.${p.level}`, 340, 30, Ink.paper, -318, 37);
        label(head, current ? `${current.name} · ${rank}` : rank, 25, Ink.gold, 198, 37);
        labelLeft(head, `${p.professionName}  ·  资质 ${detail?.aptitudeName ?? '—'}` + (usage ? '  ·  ' + usage : ''), 636, 21, Ink.dim, -318, -2);
        const { silver, iron } = session.state.resources;
        labelLeft(head, `持有    银两 ${silver}     精铁 ${iron}     精髓 ${session.state.essence}`, 636, 22, Ink.gold, -318, -38);
        p.branches.forEach((b, i) => {
            const text = b.name + '  ·  ' + (b.slot === 'front' ? '前排' : '后排') + (b === current ? '  当前' : '');
            inkTab(content, text, branch === b, 336, 64, i ? 177 : -177, y - 32, () => {
                this.focused = b.id;
                this.notice = '';
                this.render();
                this.scrollToTop();
            }, 24);
        });
        y -= 82;
        labelLeft(content, '沿用最近一战，提前试用两路一阶技能', 437, 21, Ink.dim, -320, y - 30);
        inkButton(content, '两路试演', 196, 60, 224, y - 30,
            () => openProfessionTrial(this.root, session, this.heroUid), 'primary');
        y -= 78;
        const other = p.branches.find(b => b !== branch);
        const trade = switching && current
            ? '重修会失去' + current.name + '的' + current.stages.filter(s => s.rank <= p.currentRank).map(s => s.skillName).join('、') + '，从一阶开始。'
            : other && !current ? '暂不学习' + other.name + '的「' + other.stages[0].skillName + '」。' : '';
        const gain = '一阶获得「' + branch.stages[0].skillName + '」';
        for (const line of cardLines([this.notice, branch.guide, trade && gain + '，' + trade].filter(Boolean).join('\n'))) {
            labelLeft(content, line, 636, 22, Ink.paper, -318, y - 14);
            y -= 32;
        }
        y -= 14;
        const sources: Record<string, string> = {};
        for (const stage of branch.stages) {
            const done = branch === current && stage.rank <= p.currentRank;
            const reset = switching && stage.rank === 1;
            const cost = reset ? p.respec.cost : stage.cost;
            const price = `银两 ${cost.silver ?? 0}` + (!reset ? '    精铁 ' + (stage.cost.iron ?? 0) : '')
                + (cost.essence ? '    精髓 ' + cost.essence : '');
            const missing = Object.entries(stage.missing);
            const ready = reset ? p.respec.available : !done && !switching && stage.reachable && !missing.length;
            const action = reset ? '重修为' + branch.name : stage.rank === 1 ? '转为' + branch.name : '进阶至' + ['','一','二','三'][stage.rank] + '阶';
            const status = done ? '已习得' : switching && !reset ? '重修后进阶' : reset ? '暂不可重修'
                : p.level < stage.level ? stage.level + ' 级解锁' : stage.reachable ? '缺少材料' : '需先升阶';
            const lines = cardLines(effectDurationText(stage.desc)).map(text => ({ text, color: Ink.paper }));
            const delta = reset ? p.respec.delta : stage.statDelta;
            if (!done && delta) lines.push({ text: changeText(delta), color: Ink.gold });
            if (!done) {
                lines.push({ text: (reset ? '重修至一阶    ' : '消耗    ') + price, color: Ink.dim });
                if (reset && p.respec.reason) lines.push({ text: p.respec.reason, color: Ink.loss });
                if (!reset && missing.length) {
                    Object.assign(sources, stage.missingSources);
                    lines.push({ text: '还缺    ' + missing.map(([k, n]) => (RESOURCE_NAMES[k] ?? k) + ' ' + n).join('    '), color: Ink.loss });
                }
            }
            const h = 88 + 32 * lines.length;
            const box = card(h);
            const top = h / 2;
            labelLeft(box, `${stage.level} 级  ·  ${stage.rank === 2 ? '被动' : '主动'}`, 163, 21, Ink.gold, -318, top - 38);
            labelLeft(box, stage.skillName, 268, 27, done ? Ink.jade : Ink.paper, -147, top - 38);
            lines.forEach(({ text, color }, i) => labelLeft(box, text, 636, 22, color, -318, top - 86 - i * 32));
            if (!ready) {
                label(box, status, 22, done ? Ink.jade : Ink.dim, 225, top - 38);
                continue;
            }
            inkButton(box, action, 190, 56, 224, top - 38, () => {
                const apply = () => {
                    const result = reset ? session.respecProfession(this.heroUid, branch.id)
                        : stage.rank === 1 ? session.changeProfession(this.heroUid, branch.id)
                            : session.advanceProfession(this.heroUid);
                    this.notice = result.ok ? '已习得「' + stage.skillName + '」' : result.message;
                    this.render();
                };
                if (!reset) return apply();
                confirmOverlay(this.root, {
                    title: '确认重修为' + branch.name,
                    message: price + '，重修后回到一阶。',
                    detail: ['保留等级、装备和强化。', '原分支技能与对应战术将移除，进阶费用不返还。'],
                    confirmText: '确认重修',
                    onConfirm: apply,
                });
            }, 'primary', 23);
        }

        const tips = ['主动技可手动释放，也可在战术页设置自动释放。'];
        if (current && !switching) tips.push('切换到另一条路线可预览重修费用和属性变化。');
        for (const [k, hint] of Object.entries(sources)) tips.push((RESOURCE_NAMES[k] ?? k) + ' · ' + hint);
        for (const line of cardLines(tips.join('\n'))) {
            labelLeft(content, line, 636, 22, Ink.dim, -318, y - 16);
            y -= 34;
        }
        const gap = Object.keys(sources).length > 0;
        if (gap) inkButton(content, '去庄园', 292, 60, -159, y - 48, () => nav.openManor());
        inkButton(content, '返回', 292, 60, gap ? 159 : 0, y - 48, () => nav.back());
    }
}
