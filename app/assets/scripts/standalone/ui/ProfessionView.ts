import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, labelLeft, Palette, rect } from '../../ui/Ui';
import { squadUsageText } from './components';
import { RESOURCE_NAMES } from '../domain/resource-sources';
import type { ProfessionPageParams } from '../contract/routes';

/**
 * 转职页（M1-4）。
 *
 * 两条分支并排写清楚：每一阶的技能名、说明、费用和当前能不能走。
 * 玩家在这里做决定，界面不自己算概率与费用——数据全部来自领域层的 previewProfession。
 */
export class ProfessionView extends SgPage {
    private heroUid = '';
    /** 上一次的结果提示：命令失败时说明原因与缺口，不只播错误音。 */
    private notice = '';

    init(params: unknown): void {
        this.heroUid = (params as ProfessionPageParams).heroUid ?? '';
        super.init(params);
    }

    protected renderContent(): void {
        const content = this.beginRender('转职', 'bg-formation-tent');
        const session = this.params.session;
        const preview = session.previewProfession(this.heroUid);
        if (!preview) {
            label(content, '未找到该武将', 28, Palette.dim, 0, PAGE_TOP);
            return;
        }
        const detail = session.getHeroDetail(this.heroUid);
        let y = PAGE_TOP;

        // 身份：等级、资质、当前职业阶段都写出来。
        rect(content, 690, 150, Palette.panelLight, 0, y);
        labelLeft(content, detail?.name ?? this.heroUid, 640, 34, Palette.gold, -320, y + 38);
        labelLeft(content, `Lv.${preview.level} · 资质·${detail?.aptitudeName ?? '—'} · ${preview.professionName}`, 640, 25, Palette.text, -320, y - 6);
        const rankText = ['初始职业', '一转（30 级）', '二转（60 级）', '三转（90 级）'][preview.currentRank];
        const branchName = preview.branches.find((b) => b.id === preview.currentBranchId)?.name ?? '未选分支';
        labelLeft(content, `当前：${rankText} · ${branchName}`, 640, 23, Palette.dim, -320, y - 44);
        const detailUsage = detail ? squadUsageText(session.state.squads, detail.squadUsage) : '';
        if (detailUsage) labelLeft(content, `编队占用：${detailUsage}`, 640, 21, Palette.dim, -320, y - 68);
        y -= 190;

        if (this.notice) {
            labelLeft(content, this.notice, 640, 23, Palette.heal, -320, y);
            y -= 56;
        }

        // 两条分支：每条三阶，按顺序写清楚技能与费用。
        for (const branch of preview.branches) {
            const isCurrent = branch.id === preview.currentBranchId;
            labelLeft(content, `${branch.name} 分支${isCurrent ? '（当前）' : ''}`, 490, 27, isCurrent ? Palette.gold : Palette.text, -320, y);
            label(content, `推荐站位：${branch.slot === 'front' ? '前排' : '后排'}`, 21, Palette.dim, 250, y);
            y -= 46;
            for (const stage of branch.stages) {
                const done = stage.rank <= preview.currentRank && isCurrent;
                const next = isCurrent && stage.rank === preview.currentRank + 1;
                const state = done ? '已完成'
                    : stage.reachable ? (next ? '可转职' : '可达')
                        : '未解锁';
                const color = done ? Palette.dim : stage.reachable ? Palette.heal : Palette.text;
                // 契约 §11：进阶差值与缺料来源。已完成阶的差值是「退回此阶」的负值，
                // 界面不显示（领域层统一口径给出，UI 只画未完成阶的前瞻）。
                const showDelta = !done && !!stage.statDelta;
                const sources = Object.keys(stage.missingSources).length > 0
                    ? Object.entries(stage.missingSources).map(([k, v]) => `${k}：${v}`).join('；')
                    : '';
                // 行高按内容长：多一行差值/来源就多 22px，避免文字顶出面板。
                const extra = (showDelta ? 22 : 0) + (sources ? 22 : 0);
                const rowH = 118 + extra;
                rect(content, 690, rowH, Palette.panel, 0, y);
                labelLeft(content, `${stage.rank === 1 ? '30 级' : stage.rank === 2 ? '60 级' : '90 级'} ${stage.skillName}`, 490, 25, done ? Palette.text : Palette.gold, -320, y + 34 + extra / 2);
                labelLeft(content, stage.desc, 490, 20, Palette.dim, -320, y - 2 + extra / 2);
                const cost = `银两 ${stage.cost.silver ?? 0} · 精铁 ${stage.cost.iron ?? 0} · 精髓 ${stage.cost.essence ?? 0}`;
                const gap = Object.keys(stage.missing).length > 0
                    ? `　还缺 ${Object.keys(stage.missing).map((k) => `${RESOURCE_NAMES[k] ?? k} ${stage.missing[k]}`).join('、')}`
                    : '';
                labelLeft(content, `${cost}${gap}`, 490, 20, gap ? Palette.dim : Palette.text, -320, y - 30 + extra / 2);
                let below = -52 + extra / 2;
                if (showDelta) {
                    const d = stage.statDelta!;
                    const signed = (v: number) => v > 0 ? `+${v}` : String(v);
                    labelLeft(content, `若至此阶：生命 ${signed(d.hp)} · 攻击 ${signed(d.atk)} · 防御 ${signed(d.def)} · 速度 ${signed(d.spd)}`,
                        490, 19, Palette.heal, -320, y + below);
                    below -= 22;
                }
                if (sources) {
                    labelLeft(content, `来源：${sources}`, 490, 19, Palette.dim, -320, y + below);
                }
                label(content, state, 21, color, 250, y + 34 + extra / 2);

                // 行动按钮：只有「当前分支的下一阶」能点，避免玩家在别处误触。
                if (next) {
                    const btn = button(content, stage.rank === 1 ? '选定分支' : '进阶', 130, 46, 250, y - 24 + extra / 2, () => {
                        const result = stage.rank === 1
                            ? session.changeProfession(this.heroUid, branch.id)
                            : session.advanceProfession(this.heroUid);
                        this.notice = result.ok ? '已生效' : (result as { message?: string }).message ?? '条件不足';
                        this.render();
                    }, stage.reachable ? Palette.accent : Palette.panelLight, 22);
                    this.skinNode(btn, 'btn-normal');
                }
                y -= 132 + extra;
            }
            y -= 16;
        }

        // 职业重修：保留等级、经验、资质与装备，只换分支。
        const respec = preview.respec;
        labelLeft(content, '职业重修', 640, 26, Palette.gold, -320, y);
        y -= 46;
        rect(content, 690, 96, Palette.panel, 0, y);
        const respecCost = `银两 ${respec.cost.silver ?? 0}`;
        labelLeft(content, respec.available ? `${respecCost} · 可重修` : `${respecCost} · ${respec.reason ?? '不可重修'}`, 490, 22, respec.available ? Palette.text : Palette.dim, -320, y + 16);
        if (respec.delta && respec.targetBranchName) {
            const d = respec.delta;
            const signed = (v: number) => v > 0 ? `+${v}` : String(v);
            labelLeft(content, `改为${respec.targetBranchName}（回到一阶）：生命 ${signed(d.hp)} · 攻击 ${signed(d.atk)} · 防御 ${signed(d.def)} · 速度 ${signed(d.spd)}`,
                640, 19, Palette.dim, -320, y - 12);
        }
        if (respec.available) {
            const other = preview.branches.find((b) => b.id !== preview.currentBranchId);
            if (other) {
                const btn = button(content, `改为 ${other.name}`, 170, 46, 240, y, () => {
                    const result = session.respecProfession(this.heroUid, other.id);
                    this.notice = result.ok ? '已重修' : (result as { message?: string }).message ?? '条件不足';
                    this.render();
                }, Palette.accent, 22);
                this.skinNode(btn, 'btn-normal');
            }
        }
        y -= 110;

        // 契约 §11：缺料定位到产出。任一阶有缺口就给庄园入口,玩家自己决定去不去补。
        const hasGap = preview.branches.some((b) => b.stages.some((s) => Object.keys(s.missing).length > 0));
        if (hasGap) {
            const manorBtn = button(content, '去庄园', 180, 52, -150, y, () => this.params.nav.openManor(), Palette.panelLight, 22);
            this.skinNode(manorBtn, 'btn-normal');
            const back = button(content, '返回', 180, 52, 150, y, () => this.params.nav.back(), Palette.panelLight, 22);
            this.skinNode(back, 'btn-normal');
        } else {
            const back = button(content, '返回', 220, 56, 0, y, () => this.params.nav.back(), Palette.panelLight, 24);
            this.skinNode(back, 'btn-normal');
        }
    }
}
