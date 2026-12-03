import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { uiManager } from '../../ui/framework/UIManager';
import { button, label, Palette, rect } from '../../ui/Ui';
import { campName, classNameOf } from './components';
import type { HeroDetailPageParams } from '../contract/routes';
import {
    aptitudeColor,
    emptyState,
    equipmentCard,
    equipmentQualityName,
    heroCardModel,
    setRow,
    skillCard,
    slotName,
    statName,
} from './components';

/**
 * 独立武将详情页（M0-4）。
 *
 * 与旧版叠在编队内容容器上的详情不同：本页是整页路由，始终有固定返回，
 * 信息按「身份 → 属性 → 职业树 → 技能 → 装备 → 战术 → 编队占用」分区，可独立滚动。
 */
export class HeroDetailView extends SgPage {
    private heroUid = '';

    init(params: unknown): void {
        this.heroUid = (params as HeroDetailPageParams).heroUid ?? '';
        super.init(params);
    }

    protected renderContent(): void {
        const content = this.beginRender('武将详情');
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
        rect(content, 690, 150, Palette.panelLight, 0, y);
        label(content, `${detail.name}`, 36, Palette.gold, -280, y + 40);
        label(content, `Lv.${detail.level} · 资质·${detail.aptitudeName}`, 26,
            aptitudeColor(detail.aptitudeTier), -280, y - 4);
        label(content, `${classNameOf(detail.classId)} · 经验 ${detail.exp} · 战力 ${card.power}`, 22, Palette.dim, -280, y - 44);
        y -= 190;

        // 属性：完整四项战斗读数。
        label(content, '基础属性（含装备与进阶）', 26, Palette.gold, -280, y);
        y -= 54;
        rect(content, 690, 76, Palette.panel, 0, y);
        label(content, `生命 ${detail.stats.hp}   攻击 ${detail.stats.atk}   防御 ${detail.stats.def}   速度 ${detail.stats.spd}`,
            24, Palette.text, -320, y);
        y -= 110;

        // 成长与资质：固定成长系数来自配置；不显示伪造星级。
        if (heroRow) {
            label(content, '成长倾向', 26, Palette.gold, -280, y);
            y -= 50;
            rect(content, 690, 70, Palette.panel, 0, y);
            label(content, `生命 +${heroRow.growth.hp}  攻击 +${heroRow.growth.atk}  防御 +${heroRow.growth.def}  速度 +${heroRow.growth.spd}`,
                22, Palette.text, -320, y);
            y -= 100;
        }

        // 职业树：30/60/90 双分支，未达级也可预览，不要求查外部攻略。
        label(content, '职业与转职（30 / 60 / 90 级）', 26, Palette.gold, -280, y);
        y -= 52;
        rect(content, 690, 96, Palette.panel, 0, y);
        const rankText = ['初始职业', '一转', '二转', '三转'][detail.professionRank] ?? '初始职业';
        label(content, `${classNameOf(detail.professionId)} · ${rankText}${detail.branchId ? ` · ${detail.branchId}` : ''}`,
            24, Palette.text, -320, y + 20);
        label(content, '30 级选双分支，60/90 级沿该分支进阶；选前可在转职页比较两分支技能。',
            20, Palette.dim, -320, y - 20);
        y -= 130;

        // 技能：一流及以上有个人专属技，三流/二流明确写出「无个人专属技」。
        label(content, '技能', 26, Palette.gold, -280, y);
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
            label(content, skillNote, 23, Palette.dim, -320, y);
        }
        y -= 110;

        // 装备：七槽来自 HeroState.equipment；未穿戴写空。
        label(content, '装备', 26, Palette.gold, -280, y);
        y -= 50;
        for (const [slot, itemUid] of Object.entries(detail.equipment)) {
            if (!itemUid) continue;
            const item = this.params.session.state.items[itemUid];
            const bp = item && config.equipment.find((e) => e.id === item.blueprintId);
            // 卸下走领域命令；七槽通用，失败原因直接提示。
            const unequip = button(content, '卸下', 100, 42, 280, y, () => {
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
            label(content, '套装', 26, Palette.gold, -280, y);
            y -= 46;
            for (const bonus of setBonuses) {
                setRow(content, bonus.name, bonus.pieces, { y });
                y -= 34;
            }
            y -= 20;
        }

        // 战术与状态。
        rect(content, 690, 70, Palette.panel, 0, y);
        label(content, `重伤 ${detail.injured} 层 · 战术 ${Object.keys(detail.tactics).length} 条`,
            22, Palette.text, -320, y);
        const autoBtn = button(content, detail.autoMode ? '默认自动' : '默认手动', 170, 46, 160, y, () => {
            const r = this.params.session.setHeroAutoMode(this.heroUid, !detail.autoMode);
            uiManager.toast(r.ok ? `当前编队默认改为${r.value ? '自动' : '手动'}` : `切换失败：${r.message}`);
            this.render();
        }, Palette.panelLight, 20);
        this.skinNode(autoBtn, 'btn-normal');
        y -= 100;

        // 编队占用：说明该武将在哪几套方案中，避免“切换后找不到人”。
        label(content, '所在编队', 26, Palette.gold, -280, y);
        y -= 48;
        const usage = detail.squadUsage.map((u) => {
            const squad = this.params.session.state.squads.find((s) => s.id === u.squadId);
            return `${squad?.name ?? u.squadId}·${u.slotIndex < 3 ? '前' : '后'}${u.slotIndex % 3 + 1}`;
        }).join('  ');
        rect(content, 690, 60, Palette.panel, 0, y);
        label(content, usage || '未编入任何队伍', 22, usage ? Palette.text : Palette.dim, -320, y);
        y -= 90;

        // 底部操作：转职入口与返回。
        const professionBtn = button(content, '转职', 220, 56, -130, y, () => {
            this.params.nav.openProfession({ heroUid: this.heroUid });
        }, Palette.accent, 24);
        this.skinNode(professionBtn, 'btn-normal');
        const btn = button(content, '返回', 220, 56, 130, y, () => this.params.nav.back(), Palette.panelLight, 24);
        this.skinNode(btn, 'btn-normal');
    }
}
