import { Color, Node } from 'cc';
import { SgPage, renderResources, PAGE_TOP } from './page';
import { AptitudeColor, label, labelLeft, make, outline, Palette, rect, button } from '../../ui/Ui';
import type { CandidatePreview, RecruitCandidateResult } from '../domain';

/**
 * 酒馆页（M1）：仅三个独立候选，点卡看摘要，招募按钮独立不入卡面；
 * 每日首次手动免费、之后耗精髓，跨天 0 点自动刷新；重复候选转精髓不建第二实例。
 */
export class TavernView extends SgPage {
    /** 当前展开摘要的候选 id；底部半屏，不遮挡整页导航。 */
    private previewId: string | null = null;
    /** 招募结果提示（新武将 / 转化所得），留在本页不跳走。 */
    private lastResult: string | null = null;

    protected render(): void {
        const { session } = this.params;
        const content = this.beginRender('酒馆');
        renderResources(content, PAGE_TOP + 56, session, 22, 116, -300);
        label(content, `精髓 ${session.state.essence}   今日已刷新 ${session.state.tavern.manualRefreshCount} 次`,
            22, Palette.gold, 0, PAGE_TOP + 16);

        let y = PAGE_TOP - 40;
        const candidates = session.state.tavern.candidates;
        if (candidates.length === 0) {
            label(content, '酒馆暂无候选，明日 0 点自动刷新。', 24, Palette.dim, 0, y);
            return;
        }
        for (const cand of candidates) {
            const preview = session.getCandidatePreview(cand.candidateId);
            if (!preview) continue;
            const row = rect(content, 690, 132, Palette.panel, 0, y);
            this.skinNode(row, 'panel-main');
            // 资质只由描边颜色表达：三流灰→封神金，卡面不再堆资质文字。
            outline(content, 694, 136, AptitudeColor[preview.aptitudeTier - 1] ?? AptitudeColor[0], 5, 0, y, `tier:${preview.aptitudeTier}`);
            // 卡面只保留武将名字 + 招募费用（点卡看详情，文字介绍全部移到详情弹窗）。
            // 文字区宽度算到按钮左缘之前，按钮右缘收在卡片内，避免真机上越界。
            labelLeft(content, preview.name, 280, 42, Palette.gold, -330, y + 30);
            labelLeft(content, `资质 · ${preview.aptitudeName}`, 280, 20, AptitudeColor[preview.aptitudeTier - 1] ?? Palette.dim, -330, y + 2);
            const costText = cand.duplicate
                ? `重复 · 转化精髓 +${cand.essenceGain}`
                : `招募：银两 ${cand.silverCost}${cand.essenceCost ? ` + 精髓 ${cand.essenceCost}` : ''}`;
            labelLeft(content, costText, 280, 22, cand.duplicate ? Palette.gold : Palette.text, -330, y - 24);

            const infoBtn = button(content, '详情', 116, 48, 150, y + 12, () => {
                this.previewId = cand.candidateId;
                this.render();
            }, Palette.panelLight, 22);
            this.skinNode(infoBtn, 'btn-normal');
            const recruitBtn = button(content, cand.duplicate ? '转化' : '招募', 116, 48, 266, y + 12, () => {
                this.doRecruit(cand.candidateId);
            }, Palette.accent, 22);
            this.skinNode(recruitBtn, 'btn-primary');
            y -= 144;
        }

        // 刷新按钮直接显示本次费用与余额缺口。
        const free = session.state.tavern.manualRefreshCount === 0;
        const cost = free ? 0 : 8;
        const enough = session.state.essence >= cost;
        const refreshLabel = free ? '换一批（今日首次免费）' : `换一批（精髓 ${cost}，余额 ${session.state.essence}）`;
        const refreshBtn = button(content, refreshLabel, 640, 56, 0, y - 10, () => {
            const r = session.refreshTavern('manual');
            if (!r.ok) { this.failToast(r, '刷新'); return; }
            this.previewId = null;
            this.lastResult = null;
            this.render();
        }, enough ? Palette.panelLight : Palette.dim, 22);
        this.skinNode(refreshBtn, 'btn-normal');
        y -= 76;

        if (this.lastResult) {
            label(content, this.lastResult, 22, Palette.heal, 0, y - 10);
            y -= 42;
        }
        label(content, '点「详情」看资质、属性与技能；边框颜色代表资质。每日 00:00 自动免费刷新。',
            20, Palette.dim, 0, y - 20);

        if (this.previewId) this.renderPreview(content, this.previewId);
    }

    /** 招募结果留在酒馆：新武将给“编队/详情”引导，重复只显示精髓所得。 */
    private doRecruit(candidateId: string): void {
        const r = this.params.session.recruitCandidate(candidateId);
        if (!r.ok) { this.failToast(r, '招募'); return; }
        this.params.audio.sfx('victory');
        const result = r.value as RecruitCandidateResult;
        if (result.kind === 'newHero') {
            this.lastResult = `招募成功：${result.hero.heroId}。可前往编队或查看详情。`;
        } else {
            this.lastResult = `已拥有该武将，转化为精髓 +${result.gained}（余额 ${result.balance}），未创建新武将。`;
        }
        this.previewId = null;
        this.render();
    }

    /** 候选摘要：底部半屏，身份/属性/成长/技能/费用/对比/专属装备一次看清。 */
    private renderPreview(parent: Node, candidateId: string): void {
        const preview = this.params.session.getCandidatePreview(candidateId);
        if (!preview) return;
        // 半屏详情背后压一层遮罩：点空白关闭，避免误触后面的招募/刷新按钮。
        const mask = rect(parent, 750, 1334, new Color(4, 6, 10, 190), 0, -100, 'candidate-mask');
        mask.on(Node.EventType.TOUCH_END, (e) => {
            e.propagationStopped = true;
            this.previewId = null;
            this.render();
        });
        const sheet = make('candidate-sheet', parent, 690, 600, 0, -70);
        const bg = rect(sheet, 690, 600, Palette.panelLight, 0, 0);
        this.skinNode(bg, 'panel-dialog');
        const p: CandidatePreview = preview;
        let y = 260;
        outline(sheet, 650, 78, AptitudeColor[p.aptitudeTier - 1] ?? AptitudeColor[0], 4, 0, y - 8, 'tier-detail');
        labelLeft(sheet, `${p.name} · 资质·${p.aptitudeName}`, 620, 30, Palette.gold, -310, y + 8);
        labelLeft(sheet, `${p.classId} · ${p.camp || '群'} · ${p.owned ? '已拥有' : '未拥有'}`, 620, 22, Palette.text, -310, y - 24);
        y -= 100;

        labelLeft(sheet, `初始  生命 ${p.base.hp}  攻击 ${p.base.atk}  防御 ${p.base.def}  速度 ${p.base.spd}`,
            620, 21, Palette.text, -310, y);
        y -= 44;
        labelLeft(sheet, `成长  生命 +${p.growth.hp}  攻击 +${p.growth.atk}  防御 +${p.growth.def}  速度 +${p.growth.spd}`,
            620, 21, Palette.text, -310, y);
        y -= 60;

        labelLeft(sheet, `技能：${p.skillName}`, 620, 22, p.hasSignature ? Palette.gold : Palette.dim, -310, y);
        y -= 44;
        labelLeft(sheet, p.aptitudeTier >= 4
            ? '专属装备：彩色武器 + 战马（固定条件解锁，唯一）'
            : '彩色资格：无（一流及以下不可打造彩色）',
            620, 20, p.aptitudeTier >= 4 ? Palette.gold : Palette.dim, -310, y);
        y -= 54;

        if (p.comparable) {
            labelLeft(sheet, `同职业对比：${p.comparable.name} 战力 ${p.comparable.power}`, 620, 20, Palette.dim, -310, y);
            y -= 44;
        }
        if (p.owned) {
            labelLeft(sheet, `已有该武将；招募只转化精髓 +${p.essenceGain}，不改原武将培养。`,
                620, 20, Palette.gold, -310, y);
            y -= 44;
        } else {
            labelLeft(sheet, `招募费用：银两 ${p.silverCost}${p.essenceCost ? ` + 精髓 ${p.essenceCost}` : ''}`,
                620, 22, Palette.text, -310, y);
            y -= 54;
        }

        const close = button(sheet, '关闭', 220, 50, -120, y - 10, () => {
            this.previewId = null;
            this.render();
        }, Palette.panelLight, 22);
        this.skinNode(close, 'btn-normal');
        const recruit = button(sheet, p.owned ? '转化' : '招募', 220, 50, 120, y - 10, () => {
            this.doRecruit(candidateId);
        }, Palette.accent, 22);
        this.skinNode(recruit, 'btn-primary');
    }
}

export function campName(camp: string): string {
    return ({ 蜀: '蜀', 魏: '魏', 吴: '吴' } as Record<string, string>)[camp] ?? camp;
}
