import { BlockInputEvents, Color, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { uiManager } from '../../ui/framework/UIManager';
import { label, labelLeft, rect } from '../../ui/Ui';
import {
    INK_SECTION_CLEARANCE,
    INK_SECTION_TITLE_H,
    inkNextTitleY,
    inkSectionContentY,
    wrapText,
} from './layout';
import { assetRepo } from '../../core/AssetRepo';
import type { HeroDetailPageParams } from '../contract/routes';
import type { HeroDetailView as HeroDetailModel } from '../domain';
import type { DomainHero } from '../domain/config';
import {
    aptitudeColor,
    campName,
    classNameOf,
    equipmentQualityColor,
    equipmentQualityName,
    heroCardModel,
    slotName,
} from './components';
import {
    Ink,
    inkButton,
    inkCenterText,
    inkFigure,
    inkPanel,
    inkPlaque,
    inkSectionTitle,
    inkStatStrip,
} from './inkstyle';
import { inkEmptyState, inkEquipmentCard, inkSetRow, inkSkillCard } from './inkcomponents';

/**
 * 武将详情页（M0-4）。
 *
 * <p>与旧版叠在编队内容容器上的详情不同：本页是整页路由，始终有固定返回，
 * 信息按「身份 → 属性 → 职业树 → 技能 → 装备 → 战术 → 编队占用」分区，可独立滚动。
 *
 * <p>2026-12-12 视觉对齐主城首页：暖墨描金框 + 厚涂国风底图 + 武将立绘。
 */
export class HeroDetailView extends SgPage {
    private heroUid = '';
    /** 专属剧情弹层节点（挂在页面根上，关闭时销毁）。 */
    private storyNode: Node | null = null;

    init(params: unknown): void {
        this.heroUid = (params as HeroDetailPageParams).heroUid ?? '';
        super.init(params);
    }

    /**
     * 专属剧情弹层：读完点「完成」才写进度；退出或失败维持原进度。
     *
     * <p>完成后由领域层记录 signatureUnlockId，对应彩色蓝图随即点亮（总表 §6.1）。
     */
    private openStory(storyId: string, storyName: string): void {
        this.closeStory();
        const screenH = this.pageLayout?.height ?? 1334;
        const mask = rect(this.root, 750, screenH, new Color(12, 10, 8, 225), 0, 0, 'story-mask');
        mask.addComponent(BlockInputEvents);
        this.storyNode = mask;
        const sheet = inkPanel(mask, 620, 430, 0, -20, 'ink-story-sheet');
        label(sheet, `《${storyName}》`, 28, Ink.gold, 0, 158);
        const text = STORY_TEXTS[storyId] ?? `专属剧情《${storyName}》：内容完成后在此记录进度。`;
        let y = 100;
        for (const line of wrapText(text, 22)) {
            labelLeft(sheet, line, 540, 20, Ink.paper, -270, y);
            y -= 30;
        }
        const isGuanYuStory = storyId === 'story:千里走单骑';
        inkButton(sheet, isGuanYuStory ? '前往出征' : '完成剧情', 220, 52, 60, -150, () => {
            if (isGuanYuStory) {
                this.closeStory();
                this.params.nav.openExpedition();
                return;
            }
            const r = this.params.session.unlockSignature(storyId);
            if (!r.ok) {
                uiManager.toast(`剧情未完成：${r.message}`);
                return;
            }
            this.closeStory();
            uiManager.toast(`《${storyName}》已完成，专属蓝图已点亮`);
            this.render();
        }, 'primary', 20);
        inkButton(sheet, '关闭', 160, 52, -190, -150, () => this.closeStory(), 'normal', 20);
    }

    /** 关掉剧情弹层（不写任何进度）。 */
    private closeStory(): void {
        if (this.storyNode?.isValid) {
            this.storyNode.destroy();
        }
        this.storyNode = null;
    }

    destroy(): void {
        this.closeStory();
        super.destroy();
    }

    /**
     * 整页内容。
     *
     * <p>纵向排版按「标题 → 净空 → 内容」走：每个分区标题都从上一个内容块的下沿
     * 往下量（inkNextTitleY），标题与它下面的卡片之间也留够净空
     * （inkSectionContentY）。之前是按固定步长往下减，卡片上沿直接压住标题，
     * 「职业与转职」那行字只剩上半截（2026-12-12 实测压掉 44%）。
     */
    protected renderContent(): void {
        const content = this.beginInkRender('武将详情', 'bg-war-room');
        const detail = this.params.session.getHeroDetail(this.heroUid);
        if (!detail) {
            label(content, '未找到该武将', 28, Ink.dim, 0, PAGE_TOP);
            return;
        }
        const { config } = this.params;
        const heroRow = config.heroes.find((h) => h.id === detail.heroId);
        let y = PAGE_TOP;
        /** 已经画完的内容的下沿：下一条标题从它下面量。 */
        let bottom = 0;

        // 身份：立绘 + 竖排名牌 + 等级资质与战力，一屏说清是谁。
        bottom = this.renderIdentity(content, detail, heroRow, y);

        // 属性：完整四项战斗读数。
        y = inkNextTitleY(bottom);
        inkSectionTitle(content, '基础属性（含装备与进阶）', -320, y);
        const statY = inkSectionContentY(y, 78);
        inkStatStrip(content, ['生命', '攻击', '防御', '速度'],
            [detail.stats.hp, detail.stats.atk, detail.stats.def, detail.stats.spd].map(String), statY);
        bottom = statY - 39;

        // 成长与资质：固定成长系数来自配置；不显示伪造星级。
        if (heroRow) {
            y = inkNextTitleY(bottom);
            inkSectionTitle(content, '成长倾向', -320, y);
            const growthY = inkSectionContentY(y, 78);
            inkStatStrip(content, ['生命', '攻击', '防御', '速度'],
                [heroRow.growth.hp, heroRow.growth.atk, heroRow.growth.def, heroRow.growth.spd]
                    .map((value) => `+${value}`), growthY);
            bottom = growthY - 39;
        }

        // 职业树：30/60/90 双分支，未达级也可预览，不要求查外部攻略。
        y = inkNextTitleY(bottom);
        inkSectionTitle(content, '职业与转职（30 / 60 / 90 级）', -320, y);
        const rankY = inkSectionContentY(y, 96);
        const rankBox = inkPanel(content, 690, 96, 0, rankY, 'ink-profession');
        const rankText = ['初始职业', '一转', '二转', '三转'][detail.professionRank] ?? '初始职业';
        labelLeft(rankBox, `${classNameOf(detail.professionId)} · ${rankText}`, 632, 24, Ink.paper, -316, 20);
        labelLeft(rankBox, '30 级选职业分支，60 / 90 级沿该分支进阶。',
            632, 20, Ink.dim, -316, -20);
        bottom = rankY - 48;

        // 专属装备（彩色）：只有绝世/封神有；一流及以下不显示这一段（总表 §6.1）。
        const colorGears = config.equipment.filter((e) => e.quality >= 6 && e.ownerHeroId === detail.heroId);
        if (colorGears.length > 0) {
            const state = this.params.session.state;
            const cond = colorGears[0].unlockCondition ?? {};
            const storyId = cond.signatureUnlockId;
            const storyDone = !storyId || state.signatureUnlocks.indexOf(storyId) >= 0;
            const storyName = storyId?.replace(/^story:/, '') ?? '';
            const needWorkshop = cond.workshopLevel ?? 1;
            const needRank = cond.professionRank ?? 1;
            y = inkNextTitleY(bottom);
            inkSectionTitle(content, '专属装备（彩色，只能打造）', -320, y);
            // 专属剧情入口只做一个：剧情没完成时，从武将详情直接进对应内容。
            if (!storyDone && storyId) {
                inkButton(content, '专属剧情', 130, 48, 265, y, () => {
                    this.openStory(storyId, storyName);
                });
            }
            let gearTop = y - INK_SECTION_TITLE_H - INK_SECTION_CLEARANCE;
            for (const gear of colorGears) {
                const owned = state.ownedUniqueEquipment.indexOf(gear.equipmentId ?? gear.id) >= 0;
                const workshopOk = state.buildings.workshop >= needWorkshop;
                const rankOk = detail.professionRank >= needRank;
                const gearY = gearTop - 56;
                const box = inkPanel(content, 690, 112, 0, gearY, 'ink-signature-gear');
                labelLeft(box, `${gear.name}（${slotName(gear.slot)} · ${equipmentQualityName(gear.quality)}）`,
                    420, 24, equipmentQualityColor(gear.quality), -320, 32);
                const status = owned
                    ? '已拥有：同款彩色专属不可重复打造'
                    : (!storyDone
                        ? `专属剧情《${storyName}》未完成：点右侧进入`
                        : (!workshopOk
                            ? `还差：工坊 ${needWorkshop} 级（当前 ${state.buildings.workshop} 级）`
                            : (!rankOk
                                ? `还差：完成 ${needRank} 阶转职（当前 ${detail.professionRank} 阶）`
                                : '条件齐备，去工坊打造')));
                // 文案最长 24 个汉字：给 500 宽（右侧 220 处是「前往打造」按钮，不能压过去）。
                labelLeft(box, status, 500, 20, owned ? Ink.dim : (workshopOk && rankOk ? Ink.jade : Ink.vermilion),
                    -320, -6);
                if (gear.description) {
                    labelLeft(box, gear.description, 500, 19, Ink.dim, -320, -34);
                }
                inkButton(content, owned ? '已拥有' : '前往打造', 120, 48, 280, gearY + 10, () => {
                    this.params.nav.openWorkshop();
                }, owned ? 'normal' : 'primary', 20);
                gearTop = gearY - 56 - 14;
            }
            bottom = gearTop + 14;
        }

        // 技能：一流及以上有个人专属技，三流/二流明确写出「无个人专属技」。
        y = inkNextTitleY(bottom);
        inkSectionTitle(content, '技能', -320, y);
        const basicName = config.skills.find((s) => s.id === heroRow?.basicSkillId)?.name ?? heroRow?.basicSkillId ?? '基础攻击';
        const basicSkill = config.skills.find((s) => s.id === heroRow?.basicSkillId);
        let skillTop = y - INK_SECTION_TITLE_H - INK_SECTION_CLEARANCE;
        inkSkillCard(content, {
            id: basicSkill?.id ?? 'basic',
            name: `基础：${basicName}`,
            manual: false,
            target: basicSkill?.target ?? 'currentTarget',
            energyCost: basicSkill?.energyCost ?? 0,
            cooldownTicks: basicSkill?.cooldownTicks ?? 0,
        }, { y: skillTop - 38 });
        skillTop = skillTop - 76 - 12;
        const manualName = config.skills.find((s) => s.id === heroRow?.manualSkillId)?.name ?? heroRow?.manualSkillId ?? '—';
        const manualSkill = config.skills.find((s) => s.id === heroRow?.manualSkillId);
        const hasManual = detail.aptitudeTier >= 3 && !!manualSkill;
        const skillNote = hasManual ? `专属：${manualName}` : '无个人专属技（30 级获得首个职业主动技）';
        if (hasManual) {
            inkSkillCard(content, {
                id: manualSkill!.id,
                name: skillNote,
                manual: manualSkill!.manual,
                target: manualSkill!.target,
                energyCost: manualSkill!.energyCost,
                cooldownTicks: manualSkill!.cooldownTicks,
            }, { y: skillTop - 38 });
        } else {
            const noteBox = inkPanel(content, 690, 68, 0, skillTop - 34, 'ink-skill-empty');
            labelLeft(noteBox, skillNote, 630, 23, Ink.dim, -320, 0);
        }
        bottom = skillTop - (hasManual ? 76 : 68);

        // 装备：七槽来自 HeroState.equipment；未穿戴写空。
        const equipped = Object.entries(detail.equipment).filter(([, uid]) => !!uid);
        if (equipped.length > 0) {
            y = inkNextTitleY(bottom);
            inkSectionTitle(content, '装备', -320, y);
            let equipTop = y - INK_SECTION_TITLE_H - INK_SECTION_CLEARANCE;
            for (const [slot, itemUid] of equipped) {
                const item = this.params.session.state.items[itemUid];
                const bp = item && config.equipment.find((e) => e.id === item.blueprintId);
                const cardY = equipTop - 65;
                // 卸下走领域命令；七槽通用，失败原因直接提示。
                inkButton(content, '卸下', 100, 48, 280, cardY, () => {
                    const r = this.params.session.unequipItem(this.heroUid, slot as import('../domain/config').EquipmentSlot);

                    uiManager.toast(r.ok ? `已卸下 ${slotName(slot)}` : `卸下失败：${r.message}`);
                    this.render();
                });
                // 装备卡走暖墨组件：品质、词条、套装进度一个口径（§3.5.6）。
                inkEquipmentCard(content, {
                    itemUid,
                    name: bp?.name ?? item?.blueprintId ?? itemUid,
                    slot,
                    slotName: slotName(slot),
                    quality: bp?.quality ?? 1,
                    qualityName: equipmentQualityName(bp?.quality ?? 1),
                    enhanceLevel: item?.enhanceLevel ?? 0,
                    affixes: (item?.affixes ?? []).map((a) => ({ stat: a.stat, value: a.value })),
                    setId: bp?.setId,
                    wearer: detail.name,
                }, { y: cardY, width: 690 });
                equipTop = cardY - 65 - 12;
            }
            bottom = equipTop + 12;
        } else {
            // 一件装备都没有时不留空标题：空标题下面紧跟着状态卡，看着就是被压住了。
            // 直接给空态框，把「还没装备」这件事说清楚。
            y = inkNextTitleY(bottom);
            const emptyY = y - INK_SECTION_CLEARANCE - 60;
            inkEmptyState(content, '尚未穿戴装备：去工坊打造，或在仓库点「详情」查看来源。', { y: emptyY });
            bottom = emptyY - 60;
        }

        // 套装：2/4 件进度与是否激活，全用文字写清楚。
        const setBonuses = this.params.session.getSetBonus(detail.uid);
        if (setBonuses.length > 0) {
            y = inkNextTitleY(bottom);
            inkSectionTitle(content, '套装', -320, y);
            let rowTop = y - INK_SECTION_TITLE_H - INK_SECTION_CLEARANCE;
            for (const bonus of setBonuses) {
                inkSetRow(content, bonus.name, bonus.pieces, { y: rowTop - 14 });
                rowTop -= 34;
            }
            bottom = rowTop + 6;
        }

        // 战术与状态：这一区原先没有标题，状态卡直接贴在「装备」下面，看着像装备的内容。
        // 补上标题，两块各归各的。
        y = inkNextTitleY(bottom);
        inkSectionTitle(content, '战术与状态', -320, y);
        const statusY = inkSectionContentY(y, 70);
        const statusBox = inkPanel(content, 690, 70, 0, statusY, 'ink-status');
        labelLeft(statusBox, `重伤 ${detail.injured} 层 · 战术 ${Object.keys(detail.tactics).length} 条`,
            360, 22, Ink.paper, -320, 0);
        inkButton(content, detail.autoMode ? '默认自动' : '默认手动', 170, 46, 160, statusY, () => {
            const r = this.params.session.setHeroAutoMode(this.heroUid, !detail.autoMode);
            uiManager.toast(r.ok ? `当前编队默认改为${r.value ? '自动' : '手动'}` : `切换失败：${r.message}`);
            this.render();
        });
        bottom = statusY - 35;

        // 编队占用：说明该武将在哪几套方案中，避免“切换后找不到人”。
        y = inkNextTitleY(bottom);
        inkSectionTitle(content, '所在编队', -320, y);
        const usage = detail.squadUsage.map((u) => {
            const squad = this.params.session.state.squads.find((s) => s.id === u.squadId);
            return `${squad?.name ?? u.squadId}·${u.slotIndex < 3 ? '前' : '后'}${u.slotIndex % 3 + 1}`;
        }).join('  ');
        const useY = inkSectionContentY(y, 60);
        const useBox = inkPanel(content, 690, 60, 0, useY, 'ink-usage');
        labelLeft(useBox, usage || '未编入任何队伍', 630, 22, usage ? Ink.paper : Ink.dim, -320, 0);
        bottom = useY - 30;

        // 底部操作：转职入口与返回。
        const actionY = bottom - 40;
        inkButton(content, '转职', 220, 56, -130, actionY, () => {
            this.params.nav.openProfession({ heroUid: this.heroUid });
        }, 'normal', 24);
        inkButton(content, '返回', 220, 56, 130, actionY, () => this.params.nav.back(), 'normal', 24);
    }

    /**
     * 身份区：立绘大图 + 竖排名牌 + 等级资质战力。返回本区块下沿 y。
     */
    private renderIdentity(
        parent: Node,
        detail: HeroDetailModel,
        heroRow: DomainHero | undefined,
        y: number,
    ): number {
        const panelH = 360;
        const centerY = y - panelH / 2;
        const card = heroCardModel(this.params.config, {
            uid: detail!.uid, heroId: detail!.heroId, level: detail!.level, exp: detail!.exp, promotion: 0,
            equipment: {}, aptitudeTier: detail!.aptitudeTier, injured: detail!.injured,
        }, { onField: detail!.squadUsage.length > 0 });
        const box = inkPanel(parent, 690, panelH, 0, centerY, 'ink-identity');

        // 立绘：完整显示、比例不变形；缺素材时留「姓」字占位。
        const artW = 200;
        const artH = 300;
        const artX = -185;
        const artFrame = inkPanel(parent, artW + 16, artH + 16, artX, centerY, 'ink-figure-frame');
        const seal = label(artFrame, detail!.name.slice(0, 1), 64, Ink.goldDim, 0, 0);
        const artId = heroRow?.artId;
        if (heroRow && artId) {
            void assetRepo.roleFigureFrame(artId, heroRow.id).then((frame) => {
                if (!frame || !artFrame.isValid) return;
                inkFigure(artFrame, frame, artW, artH, 0, 0, 'hero-figure');
                seal.node.active = false;
            });
        }
        // 竖排名牌：像主城的建筑牌，贴在立绘左缘。
        inkPlaque(parent, detail!.name, 44, 150, -316, centerY, 'ink-hero-plaque');

        // 右侧信息：坐标相对面板中心（面板内子元素不跟内容帧混用坐标）。
        inkCenterText(box, detail!.name, 400, 34, Ink.gold, 130, 118);
        inkCenterText(box, `${classNameOf(detail!.classId)} · ${campName(heroRow?.camp ?? '')}`, 400, 21,
            Ink.paper, 130, 66);
        inkCenterText(box, `等级 ${detail!.level} · 资质 ${detail!.aptitudeName}`, 400, 21,
            aptitudeColor(detail!.aptitudeTier), 130, 22);
        inkCenterText(box, `战力 ${card.power}`, 400, 28, Ink.gold, 130, -26);
        inkCenterText(box, `经验 ${detail!.exp}`, 400, 19, Ink.dim, 130, -66);
        inkButton(box, '转职', 200, 52, 130, -124, () => {
            this.params.nav.openProfession({ heroUid: this.heroUid });
        }, 'primary', 22);
        return centerY - panelH / 2;
    }
}

/**
 * 专属剧情文本。
 *
 * <p>首条实做样例是关羽《千里走单骑》：完成后点亮青龙偃月刀与青龙追风两款蓝图。
 * 其余专属剧情先用通用文案占位，后续按同口径把正文补进配置。
 */
const STORY_TEXTS: Record<string, string> = {
    'story:千里走单骑':
        '挂印封金，一程一关。带关羽到虎牢古道重演过关：可取令从正门进，也可沿侧路直取守将。'
        + '击败华雄后，青龙偃月刀与青龙追风的剧情条件达成。',
};
