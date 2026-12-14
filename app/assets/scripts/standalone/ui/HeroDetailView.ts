import { BlockInputEvents, Color, Mask, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { uiManager } from '../../ui/framework/UIManager';
import { button, label, labelLeft, outline, Palette, panel, Radius, rect, roundRect } from '../../ui/Ui';
import { wrapText } from './layout';
import { campName, classNameOf } from './components';
import { assetRepo, attachSprite } from '../../core/AssetRepo';
import type { HeroDetailPageParams } from '../contract/routes';
import {
    aptitudeColor,
    emptyState,
    equipmentCard,
    equipmentIconName,
    equipmentQualityColor,
    equipmentQualityName,
    heroCardModel,
    setRow,
    skillCard,
    slotName,
    statName,
} from './components';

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

/**
 * 独立武将详情页（M0-4）。
 *
 * 与旧版叠在编队内容容器上的详情不同：本页是整页路由，始终有固定返回，
 * 信息按「身份 → 属性 → 职业树 → 技能 → 装备 → 战术 → 编队占用」分区，可独立滚动。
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
        const mask = rect(this.root, 750, screenH, new Color(4, 6, 10, 210), 0, 0, 'story-mask');
        mask.addComponent(BlockInputEvents);
        this.storyNode = mask;
        const sheet = panel(mask, 620, 430, 0, -20);
        label(sheet, `《${storyName}》`, 28, Palette.gold, 0, 158);
        const text = STORY_TEXTS[storyId] ?? `专属剧情《${storyName}》：内容完成后在此记录进度。`;
        let y = 100;
        for (const line of wrapText(text, 22)) {
            labelLeft(sheet, line, 540, 20, Palette.text, -270, y);
            y -= 30;
        }
        const isGuanYuStory = storyId === 'story:千里走单骑';
        const finish = button(sheet, isGuanYuStory ? '前往出征' : '完成剧情', 220, 52, 60, -150, () => {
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
        }, Palette.accent, 20);
        this.skinNode(finish, 'btn-primary');
        const close = button(sheet, '关闭', 160, 52, -190, -150, () => this.closeStory(), Palette.panelLight, 20);
        this.skinNode(close, 'btn-normal');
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

    protected renderContent(): void {
        const content = this.beginRender('武将详情', 'bg-formation-tent');
        const detail = this.params.session.getHeroDetail(this.heroUid);
        if (!detail) {
            label(content, '未找到该武将', 28, Palette.dim, 0, PAGE_TOP);
            return;
        }
        const { config } = this.params;
        const heroRow = config.heroes.find((h) => h.id === detail.heroId);
        let y = PAGE_TOP;

        // 身份：等级与资质同时写文字，不只靠颜色（§3.5.7）。
        const card = heroCardModel(config, {
            uid: detail.uid, heroId: detail.heroId, level: detail.level, exp: detail.exp, promotion: 0,
            equipment: {}, aptitudeTier: detail.aptitudeTier, injured: detail.injured,
        }, { onField: detail.squadUsage.length > 0 });
        const identity = panel(content, 690, 336, 0, y - 72, 'hero-identity');
        const heroCard = rect(identity, 690, 336, Palette.bg, 0, 0, 'hero-art');
        heroCard.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
        const fallback = label(identity, detail.name.slice(0, 1), 72, Palette.gold, 0, 46);
        const artId = heroRow?.artId;
        if (heroRow && artId) {
            void assetRepo.roleDetailPortraitFrame(artId, heroRow.id).then((frame) => {
                if (!heroCard.isValid || !frame) return;
                const size = frame.originalSize;
                const scale = Math.min(690 / Math.max(1, size.width), 450 / Math.max(1, size.height));
                const height = size.height * scale;
                attachSprite(heroCard, frame, size.width * scale, height, 'hero-card-art', 0, (336 - height) / 2);
                fallback.node.active = false;
            });
        }
        const identityBand = rect(identity, 690, 96, new Color(14, 19, 22, 226), 0, -120);
        label(identityBand, detail.name, 34, Palette.gold, -164, 20);
        label(identityBand, `Lv.${detail.level} · ${detail.aptitudeName}`, 24, aptitudeColor(detail.aptitudeTier), 170, 20);
        label(identityBand, `${classNameOf(detail.classId)} · ${campName(heroRow?.camp ?? '')} · 战力 ${card.power}`,
            22, Palette.text, 0, -20);
        y -= 268;
        labelLeft(content, `经验 ${detail.exp}`, 280, 19, Palette.dim, -320, y);
        y -= 40;

        // 属性：完整四项战斗读数。
        labelLeft(content, '基础属性（含装备与进阶）', 420, 26, Palette.gold, -320, y);
        y -= 54;
        this.statStrip(content, [detail.stats.hp, detail.stats.atk, detail.stats.def, detail.stats.spd].map(String), y);
        y -= 110;

        // 成长与资质：固定成长系数来自配置；不显示伪造星级。
        if (heroRow) {
            labelLeft(content, '成长倾向', 420, 26, Palette.gold, -320, y);
            y -= 50;
            this.statStrip(content, [heroRow.growth.hp, heroRow.growth.atk, heroRow.growth.def, heroRow.growth.spd]
                .map((value) => `+${value}`), y);
            y -= 100;
        }

        // 职业树：30/60/90 双分支，未达级也可预览，不要求查外部攻略。
        labelLeft(content, '职业与转职（30 / 60 / 90 级）', 420, 26, Palette.gold, -320, y);
        y -= 68;
        rect(content, 690, 96, Palette.panel, 0, y);
        const rankText = ['初始职业', '一转', '二转', '三转'][detail.professionRank] ?? '初始职业';
        labelLeft(content, `${classNameOf(detail.professionId)} · ${rankText}`, 632, 24, Palette.text, -316, y + 20);
        labelLeft(content, '30 级选职业分支，60 / 90 级沿该分支进阶。',
            632, 20, Palette.dim, -316, y - 20);
        y -= 130;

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
            labelLeft(content, '专属装备（彩色，只能打造）', 420, 26, Palette.gold, -320, y);
            // 专属剧情入口只做一个：剧情没完成时，从武将详情直接进对应内容。
            if (!storyDone && storyId) {
                const storyBtn = button(content, '专属剧情', 130, 48, 265, y, () => {
                    this.openStory(storyId, storyName);
                }, Palette.panelLight, 19);
                this.skinNode(storyBtn, 'btn-normal');
            }
            y -= 88;
            for (const gear of colorGears) {
                const owned = state.ownedUniqueEquipment.indexOf(gear.equipmentId ?? gear.id) >= 0;
                const workshopOk = state.buildings.workshop >= needWorkshop;
                const rankOk = detail.professionRank >= needRank;
                const card = rect(content, 690, 118, Palette.panel, 0, y);
                this.skinNode(card, 'panel-main');
                const iconBox = roundRect(content, 78, 78, Radius.avatar, Palette.ink, -294, y, `hero-sig:${gear.id}`);
                outline(iconBox, 78, 78, equipmentQualityColor(gear.quality), 2);
                this.skinNode(iconBox, equipmentIconName(gear.slot, gear.name));
                labelLeft(content, `${gear.name}（${slotName(gear.slot)} · ${equipmentQualityName(gear.quality)}）`,
                    410, 23, equipmentQualityColor(gear.quality), -244, y + 32);
                const status = owned
                    ? '已拥有：同款彩色专属不可重复打造'
                    : (!storyDone
                        ? `专属剧情《${storyName}》未完成：点上方「专属剧情」`
                        : (!workshopOk
                        ? `还差：工坊 ${needWorkshop} 级（当前 ${state.buildings.workshop} 级）`
                        : (!rankOk
                            ? `还差：完成 ${needRank} 阶转职（当前 ${detail.professionRank} 阶）`
                            : '条件齐备，去工坊打造')));
                labelLeft(content, status, 410, 19, owned ? Palette.dim : (workshopOk && rankOk ? Palette.heal : Palette.crit), -244, y - 6);
                if (gear.description) labelLeft(content, gear.description, 410, 19, Palette.dim, -244, y - 34);
                const go = button(content, owned ? '已拥有' : '前往打造', 120, 48, 280, y + 10, () => {
                    this.params.nav.openWorkshop();
                }, owned ? Palette.panelLight : Palette.accent, 20);
                this.skinNode(go, owned ? 'btn-normal' : 'btn-primary');
                y -= 126;
            }
            y -= 20;
        }

        // 技能：一流及以上有个人专属技，三流/二流明确写出「无个人专属技」。
        labelLeft(content, '技能', 420, 26, Palette.gold, -320, y);
        y -= 50;
        const basicName = config.skills.find((s) => s.id === heroRow?.basicSkillId)?.name ?? heroRow?.basicSkillId ?? '基础攻击';
        const basicSkill = config.skills.find((s) => s.id === heroRow?.basicSkillId);
        skillCard(content, {
            id: basicSkill?.id ?? 'basic',
            name: `基础：${basicName}`,
            manual: false,
            target: basicSkill?.target ?? 'currentTarget',
            energyCost: basicSkill?.energyCost ?? 0,
            cooldownTicks: basicSkill?.cooldownTicks ?? 0,
        }, { y, skin: (n, name) => this.skinNode(n, name) });
        y -= 82;
        const manualName = config.skills.find((s) => s.id === heroRow?.manualSkillId)?.name ?? heroRow?.manualSkillId ?? '—';
        const skillNote = detail.aptitudeTier >= 3 ? `专属：${manualName}` : '无个人专属技（30 级获得首个职业主动技）';
        const manualSkill = config.skills.find((s) => s.id === heroRow?.manualSkillId);
        if (detail.aptitudeTier >= 3 && manualSkill) {
            skillCard(content, {
                id: manualSkill.id,
                name: skillNote,
                manual: manualSkill.manual,
                target: manualSkill.target,
                energyCost: manualSkill.energyCost,
                cooldownTicks: manualSkill.cooldownTicks,
            }, { y, skin: (n, name) => this.skinNode(n, name) });
        } else {
            rect(content, 690, 68, Palette.panel, 0, y);
            labelLeft(content, skillNote, 630, 23, Palette.dim, -320, y);
        }
        y -= 110;

        // 装备：七槽来自 HeroState.equipment；未穿戴写空。
        labelLeft(content, '装备', 420, 26, Palette.gold, -320, y);
        y -= 50;
        for (const [slot, itemUid] of Object.entries(detail.equipment)) {
            if (!itemUid) continue;
            const item = this.params.session.state.items[itemUid];
            const bp = item && config.equipment.find((e) => e.id === item.blueprintId);
            // 卸下走领域命令；七槽通用，失败原因直接提示。
            const unequip = button(content, '卸下', 100, 48, 280, y, () => {
                const r = this.params.session.unequipItem(this.heroUid, slot as import('../domain/config').EquipmentSlot);
                uiManager.toast(r.ok ? `已卸下 ${slotName(slot)}` : `卸下失败：${r.message}`);
                this.render();
            }, Palette.panelLight, 20);
            this.skinNode(unequip, 'btn-normal');
            // 装备卡走共享组件：品质、词条、套装进度一个口径（§3.5.6）。
            equipmentCard(content, {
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
            }, { y, width: 690, skin: (n, name) => this.skinNode(n, name) });
            y -= 128;
        }
        if (y > PAGE_TOP - 900) {
            emptyState(content, '尚未穿戴装备：去工坊打造，或在仓库点「详情」查看来源。', { y });
            y -= 100;
        }

        // 套装：2/4 件进度与是否激活，全用文字写清楚。
        const setBonuses = this.params.session.getSetBonus(detail.uid);
        if (setBonuses.length > 0) {
            labelLeft(content, '套装', 420, 26, Palette.gold, -320, y);
            y -= 46;
            for (const bonus of setBonuses) {
                setRow(content, bonus.name, bonus.pieces, { y });
                y -= 34;
            }
            y -= 20;
        }

        // 战术与状态。
        rect(content, 690, 70, Palette.panel, 0, y);
        labelLeft(content, `重伤 ${detail.injured} 层 · 战术 ${Object.keys(detail.tactics).length} 条`,
            360, 22, Palette.text, -320, y);
        const autoBtn = button(content, detail.autoMode ? '默认自动' : '默认手动', 170, 46, 160, y, () => {
            const r = this.params.session.setHeroAutoMode(this.heroUid, !detail.autoMode);
            uiManager.toast(r.ok ? `当前编队默认改为${r.value ? '自动' : '手动'}` : `切换失败：${r.message}`);
            this.render();
        }, Palette.panelLight, 20);
        this.skinNode(autoBtn, 'btn-normal');
        y -= 100;

        // 编队占用：说明该武将在哪几套方案中，避免“切换后找不到人”。
        labelLeft(content, '所在编队', 420, 26, Palette.gold, -320, y);
        y -= 48;
        const usage = detail.squadUsage.map((u) => {
            const squad = this.params.session.state.squads.find((s) => s.id === u.squadId);
            return `${squad?.name ?? u.squadId}·${u.slotIndex < 3 ? '前' : '后'}${u.slotIndex % 3 + 1}`;
        }).join('  ');
        rect(content, 690, 60, Palette.panel, 0, y);
        labelLeft(content, usage || '未编入任何队伍', 630, 22, usage ? Palette.text : Palette.dim, -320, y);
        y -= 90;

        // 底部操作：转职入口与返回。
        const professionBtn = button(content, '转职', 220, 56, -130, y, () => {
            this.params.nav.openProfession({ heroUid: this.heroUid });
        }, Palette.accent, 24);
        this.skinNode(professionBtn, 'btn-normal');
        const btn = button(content, '返回', 220, 56, 130, y, () => this.params.nav.back(), Palette.panelLight, 24);
        this.skinNode(btn, 'btn-normal');
    }

    private statStrip(parent: Node, values: string[], y: number): void {
        const row = panel(parent, 690, 76, 0, y);
        ['生命', '攻击', '防御', '速度'].forEach((name, i) => {
            const x = (i - 1.5) * 166;
            label(row, name, 19, Palette.dim, x, 17);
            labelLeft(row, values[i], 105, 24, Palette.text, x - 40, -14);
            if (i > 0) rect(row, 1, 38, Palette.silkLight, x - 83, 0);
        });
    }
}
