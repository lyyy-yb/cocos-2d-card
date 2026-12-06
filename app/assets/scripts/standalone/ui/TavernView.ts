import { campName, classNameOf } from './components';
import { Color, EventTouch, Node } from 'cc';
import { SgPage, renderResources, PAGE_TOP } from './page';
import { AptitudeColor, accentBar, chip, iconGlyph, label, labelLeft, make, outline, Palette, panel, rect, button, roundRect, Radius } from '../../ui/Ui';
import type { CandidatePreview, RecruitCandidateResult } from '../domain';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { assetRepo, attachSprite } from '../../core/AssetRepo';

/**
 * 酒馆页（M1）：仅三个独立候选，点卡看摘要，招募按钮独立不入卡面；
 * 每日首次手动免费、之后耗精髓，跨天 0 点自动刷新；重复候选转精髓不建第二实例。
 */
export class TavernView extends SgPage {
    /** 当前展开摘要的候选 id；底部半屏，不遮挡整页导航。 */
    private previewId: string | null = null;
    /** 招募结果提示（新武将 / 转化所得），留在本页不跳走。 */
    private lastResult: string | null = null;
    /** 当前预览弹层节点（挂在页面根节点，遮罩 100% 覆盖含标题栏）。 */
    private previewNode: Node | null = null;

    protected renderContent(): void {
        const { session } = this.params;
        this.clearPreview();
        const content = this.beginRender('酒馆', 'bg-tavern-interior');
        // 升级入口进建筑页（§4.1.2）。
        buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, session.state.buildings, 'tavern'), {
            y: PAGE_TOP - 70,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = session.upgradeBuilding('tavern');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        renderResources(content, PAGE_TOP + 56, session, 22, 116, -345);
        label(content, `精髓 ${session.state.essence}   今日已刷新 ${session.state.tavern.manualRefreshCount} 次`,
            22, Palette.gold, 0, PAGE_TOP + 16);

        // 上半屏留给柜台场景（灯下柜台、木梁、酒坛），候选名单压到下半屏。
        let y = PAGE_TOP - 620;
        const candidates = session.state.tavern.candidates;
        if (candidates.length === 0) {
            label(content, '酒馆暂无候选，明日 0 点自动刷新。', 24, Palette.dim, 0, y);
            return;
        }
        for (const cand of candidates) {
            const preview = session.getCandidatePreview(cand.candidateId);
            if (!preview) continue;
            // 卡片：左侧 6px 资质色条（替代整圈霓虹描边），资质用文字胶囊双编码。
            const row = panel(content, 690, 128, 0, y, `candidate:${cand.candidateId}`);
            accentBar(row, 690, 128, AptitudeColor[preview.aptitudeTier - 1] ?? AptitudeColor[0]);
            // 候选头像：用该武将本人的头像素材（缺素材才退阵营色首字）。
            // 之前这里画的是一个统一的「酒馆」图标，列表里三个人长得一模一样。
            const heroRow = this.params.config.heroes.find((h) => h.id === preview.heroId);
            const artId = heroRow?.artId;
            const artBox = roundRect(row, 76, 96, Radius.avatar, Palette.silkLight, -300, 20,
                `cand-art:${cand.candidateId}`);
            const initial = label(artBox, preview.name.slice(0, 1), 30, Palette.text);
            if (artId && heroRow) {
                void assetRepo.roleRecruitPortraitFrame(artId, heroRow.id).then((frame) => {
                    if (!artBox.isValid || !frame) return;
                    attachSprite(artBox, frame, 68, 68, 'cand-icon');
                    initial.node.active = false;
                });
            }
            labelLeft(row, preview.name, 300, 28, Palette.gold, -252, 28);
            chip(row, `资质 · ${preview.aptitudeName}`, -216, -8, {
                color: Palette.silkLight, textColor: AptitudeColor[preview.aptitudeTier - 1] ?? Palette.dim, size: 17, width: 120,
            });
            const costText = cand.duplicate
                ? `重复 · 转化精髓 +${cand.essenceGain}`
                : `招募：银两 ${cand.silverCost}${cand.essenceCost ? ` + 精髓 ${cand.essenceCost}` : ''}`;
            labelLeft(row, costText, 460, 20, cand.duplicate ? Palette.gold : Palette.text, -252, -38);

            // 右侧竖排两个小按钮：详情 / 招募，不再横排挤占文字区。
            const infoBtn = button(row, '详情', 122, 44, 246, 24, () => {
                this.previewId = cand.candidateId;
                this.render();
            }, Palette.silkLight, 20);
            this.skinNode(infoBtn, 'btn-normal');
            const recruitBtn = button(row, cand.duplicate ? '转化' : '招募', 122, 44, 246, -28, () => {
                this.doRecruit(cand.candidateId);
            }, Palette.vermilion, 20);
            this.skinNode(recruitBtn, 'btn-primary');
            y -= 148;
        }

        // 刷新按钮直接显示本次费用与余额缺口。
        const free = session.state.tavern.manualRefreshCount === 0;
        const cost = free ? 0 : 8;
        const enough = session.state.essence >= cost;
        const refreshLabel = free ? '换一批（今日首次免费）' : `换一批（精髓 ${cost}，余额 ${session.state.essence}）`;
        const refreshBtn = button(content, refreshLabel, 640, 56, 0, y - 10, () => {
            const r = session.refreshTavern('manual');
            if (!r.ok) { this.failToast(r, '刷新'); return; }
            // 新手引导「先看再招」：玩家已经看过候选并主动刷新，这一步算学会。
            session.ackGuide('tavern');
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

    /** 关掉弹层：render 前先摘掉上一次的整屏节点（挂在根节点，不在 content 里）。 */
    private clearPreview(): void {
        if (this.previewNode?.isValid) {
            this.previewNode.destroy();
        }
        this.previewNode = null;
    }

    destroy(): void {
        this.clearPreview();
        super.destroy();
    }

    /** 招募结果留在酒馆：新武将给“编队/详情”引导，重复只显示精髓所得。 */
    private doRecruit(candidateId: string): void {
        const r = this.params.session.recruitCandidate(candidateId);
        if (!r.ok) { this.failToast(r, '招募'); return; }
        // 招募成功即视为完成「先看再招」。
        this.params.session.ackGuide('tavern');
        this.params.audio.sfx('victory');
        const result = r.value as RecruitCandidateResult;
        if (result.kind === 'newHero') {
            // 提示里给武将名，不给内部 id（U-09 / F-13）。
            const heroName = this.params.config.heroes.find((h) => h.id === result.hero.heroId)?.name ?? '该武将';
            this.lastResult = `招募成功：${heroName}。可前往编队或查看详情。`;
        } else {
            this.lastResult = `已拥有该武将，转化为精髓 +${result.gained}（余额 ${result.balance}），未创建新武将。`;
        }
        this.previewId = null;
        this.render();
    }

    /** 候选摘要：底部半屏，身份/属性/成长/技能/费用/对比/专属装备一次看清。 */
    private renderPreview(parent: Node, candidateId: string): void {
        this.clearPreview();
        const preview = this.params.session.getCandidatePreview(candidateId);
        if (!preview) return;
        // 遮罩挂页面根节点（不是 content），100% 覆盖含标题栏；点击空白关闭。
        const modal = make('candidate-modal', this.root, 750, 1334, 0, 0);
        this.previewNode = modal;
        const mask = rect(modal, 750, 1334, new Color(4, 6, 10, 210), 0, 0, 'candidate-mask');
        mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.previewId = null;
            this.render();
        });
        const p: CandidatePreview = preview;
        // 内容高度按实际行数算，不再写死 600；底部留按钮行与内边距。
        const lines = 5 + (p.comparable ? 1 : 0) + (p.owned ? 1 : 1);
        const sheetH = 160 + lines * 52;
        const sheet = make('candidate-sheet', modal, 690, sheetH, 0, -100);
        panel(sheet, 690, sheetH, 0, 0);
        roundRect(sheet, 80, 6, 3, Palette.goldDim, 0, sheetH / 2 - 16, 'sheet-handle');
        const header = panel(sheet, 650, 92, 0, sheetH / 2 - 72, 'candidate-header');
        accentBar(header, 650, 92, AptitudeColor[p.aptitudeTier - 1] ?? AptitudeColor[0]);
        // 候选详情首屏要有本人的图像位：优先卡面，其次头像，最后退阵营剪影。
        const pHeroRow = this.params.config.heroes.find((h) => h.id === p.heroId);
        const pArtId = pHeroRow?.artId;
        const pArt = roundRect(header, 68, 72, Radius.avatar, Palette.silk, -288, 0, 'cand-detail-art');
        const initial = label(pArt, p.name.slice(0, 1), 28, Palette.text);
        if (pArtId && pHeroRow) {
            void assetRepo.roleRecruitPortraitFrame(pArtId, pHeroRow.id).then((frame) => {
                if (!pArt.isValid || !frame) return;
                attachSprite(pArt, frame, 62, 62, 'cand-detail-icon');
                initial.node.active = false;
            });
        }
        labelLeft(header, `${p.name} · 资质·${p.aptitudeName}`, 540, 28, Palette.gold, -240, 22);
        labelLeft(header, `${classNameOf(p.classId)} · ${campName(p.camp || '群')} · ${p.owned ? '已拥有' : '未拥有'}`, 540, 20, Palette.text, -240, -12);
        let y = sheetH / 2 - 132;

        labelLeft(sheet, `初始  生命 ${p.base.hp}  攻击 ${p.base.atk}  防御 ${p.base.def}  速度 ${p.base.spd}`,
            620, 21, Palette.text, -310, y);
        y -= 46;
        labelLeft(sheet, `成长  生命 +${p.growth.hp}  攻击 +${p.growth.atk}  防御 +${p.growth.def}  速度 +${p.growth.spd}`,
            620, 21, Palette.text, -310, y);
        y -= 58;

        labelLeft(sheet, `技能：${p.skillName}`, 620, 22, p.hasSignature ? Palette.gold : Palette.dim, -310, y);
        y -= 46;
        labelLeft(sheet, p.aptitudeTier >= 4
            ? '专属装备：彩色武器 + 战马（固定条件解锁，唯一）'
            : '彩色资格：无（一流及以下不可打造彩色）',
            620, 20, p.aptitudeTier >= 4 ? Palette.gold : Palette.dim, -310, y);
        y -= 52;

        if (p.comparable) {
            labelLeft(sheet, `同职业对比：${p.comparable.name} 战力 ${p.comparable.power}`, 620, 20, Palette.dim, -310, y);
            y -= 46;
        }
        if (p.owned) {
            labelLeft(sheet, `已有该武将；招募只转化精髓 +${p.essenceGain}，不改原武将培养。`,
                620, 20, Palette.gold, -310, y);
            y -= 46;
        } else {
            labelLeft(sheet, `招募费用：银两 ${p.silverCost}${p.essenceCost ? ` + 精髓 ${p.essenceCost}` : ''}`,
                620, 22, Palette.text, -310, y);
            y -= 52;
        }

        const close = button(sheet, '关闭', 220, 50, -120, -sheetH / 2 + 44, () => {
            this.previewId = null;
            this.render();
        }, Palette.silkLight, 22);
        this.skinNode(close, 'btn-normal');
        const recruit = button(sheet, p.owned ? '转化' : '招募', 220, 50, 120, -sheetH / 2 + 44, () => {
            this.doRecruit(candidateId);
        }, Palette.vermilion, 22);
        this.skinNode(recruit, 'btn-primary');
    }
}


