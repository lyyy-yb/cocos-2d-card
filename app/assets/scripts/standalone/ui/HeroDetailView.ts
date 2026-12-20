import { heroTroop, troopName } from '../domain/fieldTactics';
import { tacticNames, techniqueName } from '../contract/heroJobs';
import { showQuickEquip } from './quickEquip';
import { equipProblem, gearRole, weaponDisplay } from '../domain/weaponRules';
import { DIAOCHAN_STORY, GUAN_YU_STORY, RESCUE_STORY, ZHOUYU_STORY, isLiveStory, transitionClaimOf } from '../domain';
import type { GapSourceTarget } from '../domain';
import { reserveCap } from '../domain/state';
import { DEF_MAX } from '../domain/battle/constants';
import { heroBiographies } from './heroBiographies';
import { portraitLight } from './portraitLight';
import type { HeroDetailView as Detail } from '../domain/types';
import type { DomainHero, EquipmentSlot } from '../domain/config';
import { showPortraitGallery } from './portraitGallery';
import { GALLERY_ART_IDS } from '../../core/RoleAssetPlan';
import { BlockInputEvents, Color, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { uiManager } from '../../ui/framework/UIManager';
import { ThemeColors } from '../../ui/framework/Theme';
import { button, label, labelLeft, make, Palette, panel, Radius, rect, roundRect } from '../../ui/Ui';
import { inkButton, inkPanel, inkSectionTitle, inkTab, Ink } from './inkstyle';
import { inkSkillCard } from './inkcomponents';
import { cardLines, inkNextTitleY, inkSectionContentY, wrapText } from './layout';
import { campName, classNameOf } from './components';
import { assetRepo, attachSprite } from '../../core/AssetRepo';
import type { HeroDetailPageParams, HeroDetailRosterContext } from '../contract/routes';
import { syncRosterPageToUid } from './heroRoster';
import {
    statName, confirmOverlay,
    aptitudeColor,
    emptyState,
    equipmentCard,
    equipmentIconName,
    equipmentQualityColor,
    equipmentQualityName,
    heroCardModel,
    resourceName,
    setRow,
    slotName,
    SLOT_NAMES,
} from './components';

/**
 * 专属剧情文本。
 *
 * <p>首条实做样例是关羽《千里走单骑》：完成后点亮青龙偃月刀与青龙追风两款蓝图。
 * 其余专属剧情先用通用文案占位，后续按同口径把正文补进配置。
 */
const STORY_TEXTS: Record<string, string> = {
    [RESCUE_STORY]:
        '长坂烟尘中，子龙勒马回望。桥边婴儿啼哭，流民已断粮道，浑身是胆方能杀出重围。'
        + '酒馆达到 5 级后，可于列传页开启此篇并点亮「照夜玉狮子」与「龙胆亮银枪」两件专属蓝图。',
    [GUAN_YU_STORY]:
        '挂印封金，一程一关。千里单骑过五关斩六将，只为不负桃园旧约。'
        + '酒馆达到 1 级后，可于列传页开启此篇并点亮「青龙追风」与「青龙偃月刀」两件专属蓝图。',
    [ZHOUYU_STORY]:
        '江风入帐，赤壁火起。带周瑜到赤壁水寨，先读火攻图定计，再借东风、焚火船。'
        + '敌阵中那位据水守寨的周瑜正是我方的镜像敌手，亲手破之，方坐实火烧赤壁之名，赤焰火羽扇与赤壁赤骥的条件达成。',
    [DIAOCHAN_STORY]:
        '闭月之姿，离间之计。带貂蝉到洛阳，在斥候处散布连环情报；离间既成，董卓军心涣散、焚城令不再及于我军。'
        + '再于阵前击败董卓，闭月流云扇与闭月胭脂的条件达成。',
};

const tabs = ['立绘·列传', '装备', '属性'] as const;

export class HeroDetailView extends SgPage {
    private tab: typeof tabs[number] = '立绘·列传';
    private selectedSlot: EquipmentSlot | null = null;
    private tabBar: Node | null = null;
    private rosterNav: Node | null = null;
    private heroUid = '';
    /** 从名册进入时携带的同一筛选结果上下文；其他来源为空。 */
    private rosterContext: HeroDetailRosterContext | null = null;
    /** 专属剧情弹层节点（挂在页面根上，关闭时销毁）。 */
    private storyNode: Node | null = null;
    private swipeBound = false;

    init(params: unknown): void {
        const pageParams = params as HeroDetailPageParams;
        this.heroUid = pageParams.heroUid ?? '';
        this.rosterContext = pageParams.rosterContext ?? null;
        super.init(params);
    }

    /** 在同一筛选结果内切换武将：保留页签，清空上一位的装备试穿状态。 */
    private showNeighbour(delta: number): void {
        const ctx = this.rosterContext;
        if (!ctx) return;
        const next = ctx.index + delta;
        if (next < 0 || next >= ctx.uids.length) {
            uiManager.toast(delta < 0 ? '已是第一位武将' : '已是最后一位武将');
            return;
        }
        const uid = ctx.uids[next];
        if (!this.params.session.state.heroes[uid]) {
            uiManager.toast('该武将已不在名册');
            return;
        }
        ctx.index = next;
        this.heroUid = uid;
        this.selectedSlot = null;
        this.closeStory();
        syncRosterPageToUid(this.params.session, uid, ctx.uids);
        this.scrollToTop();
        this.render();
    }

    /**
     * 专属剧情弹层。实战篇只指引出征，胜利结算时记录进度。
     *
     * <p>完成后由领域层记录 signatureUnlockId，对应彩色蓝图随即点亮（总表 §6.1）。
     */
    private openStory(storyId: string, storyName: string): void {
        this.closeStory();
        const screenH = Math.max(this.pageLayout?.height ?? 1334, 2400);
        const mask = rect(this.root, 750, screenH, ThemeColors.modalMask, 0, 0, 'story-mask');
        mask.addComponent(BlockInputEvents);
        this.storyNode = mask;
        const sheet = inkPanel(mask, 620, 440, 0, -20, 'story-sheet');
        sheet.addComponent(BlockInputEvents);
        label(sheet, `《${storyName}》`, 28, Ink.gold, 0, 166);
        const live = isLiveStory(storyId);
        const claim = transitionClaimOf(storyId);
        const text = STORY_TEXTS[storyId] ?? (claim
            ? `专属剧情《${storyName}》：酒馆达到 ${claim.tavernLevel} 级后，可于列传页开启并点亮两件专属蓝图。`
            : `专属剧情《${storyName}》：内容完成后在此记录进度。`);
        let y = 108;
        for (const line of wrapText(text, 22)) {
            labelLeft(sheet, line, 540, 20, Ink.paper, -270, y);
            y -= 30;
        }
        if (claim) labelLeft(sheet, '过渡领取，剧情实装后转为剧情条件', 540, 18, Ink.dim, -270, y - 16);
        button(sheet, '关闭', 190, 52, -120, -156, () => this.closeStory(), Palette.panelLight, 20);
        button(sheet, live ? '前往出征' : (claim ? '过渡领取' : '完成剧情'), 220, 52, 115, -156, () => {
            if (live) {
                this.closeStory();
                this.params.nav.openExpedition();
                return;
            }
            if (claim) {
                const r = this.params.session.claimTransitionStory(storyId);
                if (!r.ok) {
                    uiManager.toast(`过渡领取未达成：${r.message}`);
                    return;
                }
                this.closeStory();
                uiManager.toast(`《${storyName}》过渡领取成功：两件专属蓝图已点亮`);
                this.render();
                return;
            }
            uiManager.toast('该剧情暂未开放');
        }, Palette.vermilion, 20);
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
        this.rosterNav?.destroy();
        this.rosterNav = null;
        super.destroy();
    }

    protected renderContent(): void {
        const { config, session } = this.params;
        const detail = session.getHeroDetail(this.heroUid);
        const content = this.beginInkRender(detail?.name ?? '武将详情', 'bg-war-room', this.rosterContext && this.rosterContext.uids.length > 1 ? 156 : 90);
        this.setTitle(detail?.name ?? '武将详情');
        const hero = config.heroes.find(h => h.id === detail?.heroId);
        if (!detail || !hero) {
            label(content, '未找到该武将', 28, Palette.dim, 0, PAGE_TOP);
            return;
        }
        this.tabBar?.destroy();
        this.tabBar = roundRect(this.root, 690, 74, Radius.card, Ink.panel, 0, this.pageLayout!.regionTop - 44, 'hero-tabs');
        this.rosterNav?.destroy();
        this.rosterNav = null;
        const ctx = this.rosterContext;
        if (!this.swipeBound) {
            this.swipeBound = true;
            let sx = 0;
            let sy = 0;
            this.root.on('touch-start', (e: { getUILocation?: () => { x: number; y: number } }) => {
                const pt = e.getUILocation?.();
                if (!pt) return;
                sx = pt.x;
                sy = pt.y;
            });
            this.root.on('touch-end', (e: { getUILocation?: () => { x: number; y: number } }) => {
                if (!this.rosterContext || this.rosterContext.uids.length <= 1) return;
                const pt = e.getUILocation?.();
                if (!pt) return;
                const dx = pt.x - sx;
                const dy = pt.y - sy;
                if (Math.abs(dx) < 80 || Math.abs(dx) <= Math.abs(dy) * 1.4) return;
                this.showNeighbour(dx < 0 ? 1 : -1);
            });
        }
        if (ctx && ctx.uids.length > 1) {
            this.rosterNav = make('hero-roster-nav', this.root, 690, 56, 0,
                this.pageLayout!.regionTop - 116);
            const prev = button(this.rosterNav, '‹ 上一位', 156, 48, -264, 0,
                () => this.showNeighbour(-1), Palette.panel, 21);
            this.skinNode(prev, 'btn-normal');
            label(this.rosterNav, `${ctx.index + 1} / ${ctx.uids.length} · 左右滑切换`, 20, Palette.text, 0, 0);
            const next = button(this.rosterNav, '下一位 ›', 156, 48, 264, 0,
                () => this.showNeighbour(1), Palette.panel, 21);
            this.skinNode(next, 'btn-normal');
        }
        tabs.forEach((name, i) => {
            const selected = this.tab === name;
            inkTab(this.tabBar!, name, selected, 214, 54, (i - 1) * 224, 0, () => {
                if (this.tab === name) return;
                this.tab = name;
                this.scrollToTop();
                this.render();
            }, 25);
        });
        if (this.tab === '立绘·列传') this.drawPortrait(content, hero, detail);
        else if (this.tab === '装备') this.drawEquipment(content, detail);
        else this.drawStats(content, hero, detail);
    }

    private drawPortrait(content: Node, hero: DomainHero, detail: Detail): void {
        const { config, session } = this.params;
        const heroState = session.state.heroes[detail.uid];
        const card = heroCardModel(config, heroState, session.state);
        const tall = GALLERY_ART_IDS.includes(String(hero.artId));
        const height = tall ? 516 : 436;
        const top = PAGE_TOP + 68;
        const boxH = height + 244;
        const artCenterY = 58;
        const identity = panel(content, 696, boxH, 0, top - boxH / 2, 'hero-identity');
        const aptColor = aptitudeColor(detail.aptitudeTier);
        roundRect(identity, 412, height + 16, Radius.avatar, new Color(aptColor.r, aptColor.g, aptColor.b, 38), 0, artCenterY, 'hero-apt-halo');
        const art = roundRect(identity, 400, height, Radius.avatar, ThemeColors.recessBg, 0, artCenterY, 'hero-art');
        const fallback = label(art, hero.name[0], 72, Palette.gold);
        const reduced = session.state.settings.reduceMotion;
        assetRepo.roleDetailPortraitFrame(hero.artId, hero.id, frame => {
            if (!art.isValid || !frame) return;
            const { width: w, height: h } = frame.originalSize;
            const scale = Math.min(400 / w, height / h);
            art.getChildByName('hero-card-art')?.destroy();
            const picture = attachSprite(art, frame, w * scale, h * scale, 'hero-card-art');
            fallback.node.active = false;
            portraitLight(picture, w * scale, h * scale, reduced);
        });
        const topBarY = artCenterY + height / 2 + 28;
        const campPill = roundRect(identity, 50, 32, Radius.avatar, Palette.jade, -298, topBarY, 'hero-camp-pill');
        label(campPill, campName(hero.camp ?? '') || '群', 19, ThemeColors.white);
        label(identity, `${classNameOf(hero.jobId)} · ${troopName[heroTroop(hero)]}军  Lv.${detail.level}  ${detail.aptitudeName}  ·  战力 ${card.power}`,
            22, Palette.text, 24, topBarY);
        const role = gearRole(hero);
        const weaponLevel = heroState.slotLevels?.weapon;
        const slots = Object.keys(SLOT_NAMES) as EquipmentSlot[];
        const slotH = Math.floor(height / 4) - 8;
        slots.forEach((slot, i) => {
            const x = i < 4 ? -274 : 274;
            const y = artCenterY + (1.5 - i % 4) * (height / 4);
            const item = session.state.items[detail.equipment[slot] ?? ''];
            const bp = item && config.equipment.find(e => e.id === item.blueprintId);
            const slotLv = heroState.slotLevels?.[slot] ?? 0;
            const qColor = bp ? equipmentQualityColor(bp.quality) : Palette.dim;
            const btn = button(identity, '', 130, slotH, x, y, () => {
                this.tab = '装备';
                this.selectedSlot = slot;
                this.scrollToTop();
                this.render();
            }, Palette.panelLight, 20);
            if (bp) {
                roundRect(btn, 118, 5, 2, qColor, 0, slotH / 2 - 3, 'slot-top-bar');
                const icon = roundRect(btn, 58, 58, Radius.avatar, Ink.deep, 0, 12);
                this.skinNode(icon, equipmentIconName(slot, weaponDisplay(hero, bp, weaponLevel)));
                if (slotLv > 0) {
                    const lvChip = roundRect(btn, 44, 24, Radius.avatar, Palette.accent, 38, slotH / 2 - 18, 'slot-lv-chip');
                    label(lvChip, `+${slotLv}`, 17, ThemeColors.white);
                }
            } else {
                label(btn, '＋', 30, Palette.dim, 0, 12);
            }
            const labelTxt = bp ? weaponDisplay(hero, bp, weaponLevel) : (slot === 'weapon' ? role.name : slot === 'armor' ? role.armor === 'iron' ? '铁甲' : '布衣' : slotName(slot));
            label(btn, labelTxt.length > 5 ? labelTxt.slice(0, 5) : labelTxt, 17, bp ? qColor : Palette.dim, 0, -32);
        });
        if (tall) inkButton(identity, '赏鉴立绘', 130, slotH, 274, artCenterY - height * 3 / 8,
            () => showPortraitGallery(this.root, config, hero.id, reduced), 'normal', 20);

        const waistY = artCenterY - height / 2 - 40;
        inkButton(identity, '一键装备', 316, 56, -164, waistY,
            () => showQuickEquip(this.root, session, () => this.render(), detail.uid), 'primary', 23);
        inkButton(identity, '全部属性·技能', 316, 56, 164, waistY,
            () => { this.tab = '属性'; this.scrollToTop(); this.render(); }, 'normal', 22);

        const quickStatY = waistY - 68;
        const quickStats: Array<[string, number]> = [
            ['生命', detail.stats.hp], ['攻击', detail.stats.atk], ['防御', detail.stats.def], ['速度', detail.stats.spd],
        ];
        quickStats.forEach(([k, v], i) => {
            const tile = roundRect(identity, 158, 58, Radius.avatar, ThemeColors.insetBg, (i - 1.5) * 166, quickStatY, `quick-stat:${k}`);
            label(tile, String(v), 22, Palette.gold, 0, 10);
            label(tile, k, 17, Palette.dim, 0, -14);
        });

        let textTop = top - boxH - 18;
        if (detail.professionRank === 0) {
            // M1-4：未转职武将在默认首屏直接露出「转职试演」轻量入口，避免深埋在属性页滚屏之下。
            const trialBar = panel(content, 696, 66, 0, textTop - 33, 'hero-trial-entry');
            labelLeft(trialBar, '30 级双分支转职 · 可免费试演两路技能', 450, 21, Palette.text, -318, 0);
            inkButton(trialBar, '转职试演', 168, 48, 232, 0,
                () => this.params.nav.openProfession({ heroUid: this.heroUid }), 'normal', 21);
            textTop -= 82;
        }
        const text = heroBiographies[hero.id] ?? '此将事迹尚待寻访。';
        const lines = cardLines(text, 622, 24);
        const bioH = 96 + lines.length * 38;
        const book = panel(content, 696, bioH, 0, textTop - bioH / 2, 'biography');
        roundRect(book, 6, 24, 3, Palette.jade, -308, bioH / 2 - 40, 'bio-pill');
        labelLeft(book, '名将列传', 180, 25, Palette.jade, -292, bioH / 2 - 40);
        lines.forEach((line, i) => labelLeft(book, line, 622, 24, Palette.text, -308, bioH / 2 - 90 - 38 * i));
    }

    private drawStats(content: Node, heroRow: DomainHero, detail: Detail): void {
        const { config } = this.params;
        let y = PAGE_TOP + 42;
        labelLeft(content, `经验 ${detail.exp}`, 280, 19, Palette.dim, -320, y);
        const session = this.params.session;
        const training = session.state.traineeUid === detail.uid;
        if (training || !session.state.formation.includes(detail.uid)) {
            const old = session.state.traineeUid && session.state.heroes[session.state.traineeUid];
            const name = old && config.heroes.find(h => h.id === old.heroId)?.name;
            const title = training ? '取消见习' : name ? `替换${name}见习` : '安排见习';
            button(content, title, 262, 48, 176, y, () => {
                const saved = session.setTrainee(training ? null : detail.uid);
                if (!saved.ok) this.failToast(saved,'见习');
                this.render();
            }, Palette.panelLight, 20);
            y -= 48;
            const cap = reserveCap(session.state, config);
            const gap = Math.max(0, cap - detail.level);
            const tip = session.state.formation.includes(detail.uid) ? '在阵时暂停见习'
                : gap ? '还可升 ' + gap + ' 级' : '已达本队上限';
            labelLeft(content, `见习可获半数经验 · 按健康首发估至 ${cap} 级 · ${tip}`, 660, 19, Palette.dim, -320, y);
            y -= 32;
            labelLeft(content, '实际以参战者等级中位数减一级为上限。', 660, 18, Palette.dim, -320, y);
        }
        y -= 40;

        // 属性：完整四项战斗读数。
        inkSectionTitle(content, '基础属性（含装备与进阶）', -320, y);
        y = inkSectionContentY(y, 76);
        this.statStrip(content, [detail.stats.hp, detail.stats.atk, detail.stats.def, detail.stats.spd].map(String), y);
        if (detail.stats.def > DEF_MAX) {
            labelLeft(content, `战斗防御上限 ${DEF_MAX}，超出的 ${detail.stats.def - DEF_MAX} 点可抵消减防。`, 640, 21, Ink.dim, -320, y - 64);
            y -= 38;
        }
        y = inkNextTitleY(y - 38);

        // 成长与资质：固定成长系数来自配置；不显示伪造星级。
        inkSectionTitle(content, '成长倾向', -320, y);
        y = inkSectionContentY(y, 76);
        this.statStrip(content, [heroRow.growth.hp, heroRow.growth.atk, heroRow.growth.def, heroRow.growth.spd]
            .map((value) => `+${value}`), y);
        y = inkNextTitleY(y - 38);

        button(content, '转职试演', 158, 50, 243, y,
            () => this.params.nav.openProfession({ heroUid: this.heroUid }), Palette.accent, 22);
        // 职业树：30/60/90 双分支，未达级也可预览，不要求查外部攻略。
        inkSectionTitle(content, '职业与转职（30 / 60 / 90 级）', -320, y);
        y = inkSectionContentY(y, 96);
        panel(content, 690, 96, 0, y);
        const rankText = ['初始职业', '一转', '二转', '三转'][detail.professionRank] ?? '初始职业';
        const paths = config.professions.filter(p=>p.classId===detail.professionId);
        const chosen = paths.find(p=>p.id===detail.branchId);
        const route = chosen ? chosen.name+' · '+rankText : '30 级可选 '+paths.map(p=>p.name).join(' / ');
        labelLeft(content, `${classNameOf(heroRow.jobId)} · ${tacticNames[heroRow.classId]} · ${route}`, 632, 24, Palette.text, -316, y + 20);
        labelLeft(content, chosen ? '60 级获得普攻被动，90 级解锁第二个分支主动技。' : '10、20 级进阶。点「转职试演」提前试用两路技能。',
            632, 20, Palette.dim, -316, y - 20);
        y = inkNextTitleY(y - 48);

        // 技能：一流及以上有个人专属技，三流/二流明确写出「无个人专属技」。
        inkSectionTitle(content, '技能', -320, y);
        y = inkSectionContentY(y, 76);
        const basicSkill = config.skills.find((s) => s.id === heroRow.basicSkillId);
        inkSkillCard(content, {
            id: basicSkill?.id ?? 'basic',
            name: `基础：${heroRow.basicName ?? basicSkill?.name ?? '基础攻击'}`,
            manual: false,
            target: basicSkill?.target ?? 'currentTarget',
            energyCost: basicSkill?.energyCost ?? 0,
            cooldownTicks: basicSkill?.cooldownTicks ?? 0,
        }, { y, tickRate:config.balance.tickRate });
        y -= 90;
        const roles: Record<string,string> = {
            H001:'援护 · 首次为队友分担一半追魂斩伤害',
            H008:'追击 · 队友打断蓄力后，追加一次攻击',
            H014:'压制 · 普攻优先远程敌人，战术指定优先',
            H140:'急救 · 友军低于55%生命时治疗，冷却9秒',
            H004:'坚守 · 自身低于一半生命时开盾，冷却12秒',
            h10093:'收割 · 普攻优先生命比例最低的敌人',
            H035:'抚军 · 友军低于75%生命时治疗全队，冷却12秒',
        };
        if (roles[heroRow.id]) {
            labelLeft(content, roles[heroRow.id], 650, 21, Palette.heal, -320, y);
            y -= 64;
        }
        const manualSkill = config.skills.find((s) => s.id === heroRow.manualSkillId);
        const skillNote = detail.aptitudeTier >= 3 ? `专属：${manualSkill?.name ?? '—'}` : chosen ? '无个人专属技' : '无个人专属技（30 级获得首个职业主动技）';
        if (detail.aptitudeTier >= 3 && manualSkill) {
            const tags: string[] = [];
            if (manualSkill.effects.some((e) => e.type === 'interruptCharge')) tags.push('自动破招');
            if (manualSkill.effects.some((e) => e.type === 'heal' || e.type === 'hot')) tags.push('治疗');
            if (manualSkill.effects.some((e) => e.type === 'shield')) tags.push('护盾');
            if (manualSkill.target === 'allEnemies' || manualSkill.target === 'allAllies' || manualSkill.effects.some((e) => e.type === 'aoeDamage')) tags.push('群体');
            inkSkillCard(content, {
                id: manualSkill.id,
                name: skillNote,
                manual: manualSkill.manual,
                target: manualSkill.target,
                energyCost: manualSkill.energyCost,
                cooldownTicks: manualSkill.cooldownTicks,
                tags,
            }, { y, tickRate:config.balance.tickRate });
        } else {
            panel(content, 690, 68, 0, y);
            labelLeft(content, skillNote, 630, 23, Palette.dim, -320, y);
        }
        y -= 110;

        for (const stage of chosen?.stages ?? []) {
            if (stage.rank > detail.professionRank) continue;
            const skill = config.skills.find(s=>s.id===stage.skillId);
            if (!skill) continue;
            if (skill.passive) {
                labelLeft(content, `普攻被动 · ${stage.name}`, 640, 23, Palette.heal, -320, y+18);
                labelLeft(content, stage.desc, 640, 20, Palette.dim, -320, y-18);
            } else {
                inkSkillCard(content, {...skill, name:techniqueName(heroRow.jobId, stage.skillId, stage.name), branch:true}, {y,tickRate:config.balance.tickRate});
            }
            y -= 96;
        }
        // 战术与状态。
        panel(content, 690, 70, 0, y);
        labelLeft(content, `重伤 ${detail.injured} 层 · 战术 ${Object.keys(detail.tactics).length} 条`,
            360, 22, Palette.text, -320, y);
        button(content, detail.autoMode ? '默认自动' : '默认手动', 170, 46, 160, y, () => {
            const r = this.params.session.setHeroAutoMode(this.heroUid, !detail.autoMode);
            uiManager.toast(r.ok ? `当前编队默认改为${r.value ? '自动' : '手动'}` : `切换失败：${r.message}`);
            this.render();
        }, Palette.panelLight, 20);
        y = inkNextTitleY(y - 35);

        // 编队占用：说明该武将在哪几套方案中，避免“切换后找不到人”。
        inkSectionTitle(content, '所在编队', -320, y);
        y = inkSectionContentY(y, 60);
        const usage = detail.squadUsage.map((u) => {
            const squad = this.params.session.state.squads.find((s) => s.id === u.squadId);
            return `${squad?.name ?? u.squadId}·${u.slotIndex < 3 ? '前' : '后'}${u.slotIndex % 3 + 1}`;
        }).join('  ');
        panel(content, 690, 60, 0, y);
        labelLeft(content, usage || '未编入任何队伍', 630, 22, usage ? Palette.text : Palette.dim, -320, y);
    }

    /**
     * P1-2 装备缺口的「看出处」：按读模型给的 target 落到现有四个入口，不新增路由。
     * 打开工坊/庄园/探索/塔都是 full 层压栈，详情不关闭；返回时 heroUid 与 tab 原样保留。
     */
    private openGapSource(target: GapSourceTarget): void {
        const nav = this.params.nav;
        if (target.kind === 'workshop') nav.openWorkshop();
        else if (target.kind === 'manor') nav.openManor();
        else if (target.kind === 'expedition') nav.openExpedition();
        else if (target.kind === 'tower') nav.openTower();
        else if (target.kind === 'story') this.openStory(target.storyId, target.storyName);
        else nav.openProfession({ heroUid: target.heroUid });
    }
    private openJades(detail: Detail): void {
        if (this.root.getChildByName('jade-mask')) return;
        const { session, config } = this.params;
        const state = session.state;
        const hero = state.heroes[detail.uid];
        const maps = config.maps.filter(m => !!m.weaponJade);
        const previous = maps.find(m => m.id === hero.weaponJadeMapId)?.weaponJade;
        const mask = rect(this.root, 750, 2400, ThemeColors.modalMask, 0, 0, 'jade-mask');
        mask.addComponent(BlockInputEvents);
        const height = 300 + maps.length * 144;
        const panel = inkPanel(mask, 690, height, 0, 0, 'jade-sheet');
        label(panel, detail.name + ' · 武器镶玉', 32, Ink.paper, 0, height / 2 - 54);
        label(panel, '每枚全军唯一，每将一枚。换装保留，空手暂停生效。', 21, Ink.dim, 0, height / 2 - 110);
        maps.forEach((map, i) => {
            const jade = map.weaponJade!;
            const holder = Object.values(state.heroes).find(h => h.weaponJadeMapId === map.id);
            const holderName = holder && config.heroes.find(h => h.id === holder.heroId)?.name;
            const active = holder?.uid === detail.uid;
            const unlocked = state.maps[map.id]?.firstCleared;
            const gain = statName(jade.stat) + ' +' + jade.value;
            const row = inkPanel(panel, 638, 126, 0, height / 2 - 212 - i * 144);
            labelLeft(row, jade.name + '    ' + gain, 404, 26, unlocked ? Ink.gold : Ink.dim, -294, 22);
            const status = !unlocked ? '首通' + map.name + '获得' : holder
                ? holderName + (holder.equipment.weapon ? ' · 已镶嵌' : ' · 空手未生效') : map.name + ' · 可用';
            labelLeft(row, status, 402, 22, Ink.dim, -294, -23);
            if (!unlocked || (!active && !hero.equipment.weapon)) {
                label(row, unlocked ? '请先穿武器' : '未获得', 22, Ink.dim, 202, 0);
                return;
            }
            const action = active ? '取下' : holder ? '调拨' : previous ? '替换' : '镶嵌';
            inkButton(row, action, 164, 62, 204, 0, () => {
                const changes = [];
                if (holder) changes.push(holderName + (holder.equipment.weapon ? '  ' + statName(jade.stat) + ' −' + jade.value : '  解除占用'));
                if (!active && previous) changes.push(detail.name + '  ' + statName(previous.stat) + ' −' + previous.value + '，' + previous.name + '归还');
                if (!active) changes.push(detail.name + '  ' + gain);
                confirmOverlay(this.root, {
                    title: action + ' · ' + jade.name,
                    message: '免费调拨，取下后可交给其他武将。',
                    detail: changes, confirmText: '确认' + action,
                    onConfirm: () => {
                        const result = session.setWeaponJade(detail.uid, active ? null : map.id);
                        if (!result.ok) { this.failToast(result, action); return; }
                        mask.destroy();
                        this.render();
                        uiManager.toast(detail.name + '已' + (active ? '取下' : '镶嵌') + jade.name);
                    },
                });
            }, active ? 'normal' : 'primary');
        });
        inkButton(panel, '返回装备', 310, 66, 0, -height / 2 + 74, () => mask.destroy());
    }

    private drawEquipment(content: Node, detail: Detail): void {
        const { config } = this.params;
        let y = PAGE_TOP + 34;
        const slots = Object.keys(SLOT_NAMES) as EquipmentSlot[];
        const worn = Object.values(detail.equipment).filter(Boolean).length;
        const heroRow = config.heroes.find(h => h.id === detail.heroId)!;
        const role = gearRole(heroRow);
        const weaponLevel = this.params.session.state.heroes[detail.uid].slotLevels?.weapon ?? 0;
        labelLeft(content, role.name + ' · ' + (role.armor === 'iron' ? '铁甲' : '布衣') + '  ' + worn + '/' + slots.length, 312, 23, Ink.gold, -333, y);
        inkButton(content, '一键装备', 168, 56, 68, y,
            () => showQuickEquip(this.root, this.params.session, () => this.render(), detail.uid), 'primary');
        inkButton(content, '打造武器', 170, 56, 252, y, () => this.params.nav.openWorkshop(undefined, undefined, detail.uid));
        y -= 80;
        slots.forEach((slot, i) => {
            const x = (i - (slots.length - 1) / 2) * 99;
            const selected = slot === this.selectedSlot;
            inkTab(content, slotName(slot), selected, 92, 60, x, y, () => {
                this.selectedSlot = selected ? null : slot;
                this.render();
                this.scrollToTop();
            }, 21);
            const uid = detail.equipment[slot];
            const item = uid && this.params.session.state.items[uid];
            const bp = item && config.equipment.find(e => e.id === item.blueprintId);
            label(content, bp ? equipmentQualityName(bp.quality) : '空', 20, bp ? equipmentQualityColor(bp.quality) : Ink.dim, x, y - 55);
        });
        y -= 108;
        if (heroRow.weaponTitle && (!this.selectedSlot || this.selectedSlot === 'weapon')) {
            const panel = inkPanel(content, 690, 98, 0, y - 36);
            const wornWeapon = !!detail.equipment.weapon;
            const hint = weaponLevel ? (wornWeapon ? '已题名，换装后保留。装备详情可查原型。' : '已题名，穿上' + role.name + '即可显示。')
                : (wornWeapon ? '武器部位强化至 +1 即可题名，换装保留。' : '先穿上' + role.name + '，再把武器部位强化至 +1。');
            labelLeft(panel, '兵器题名 · ' + heroRow.weaponTitle, 450, 25, Ink.gold, -317, 20);
            labelLeft(panel, hint, 467, 20, Ink.dim, -317, -20);
            if (wornWeapon && !weaponLevel) inkButton(panel, '去强化', 154, 56, 236, 0,
                () => this.params.nav.openWorkshop(undefined, 'enhance', detail.uid), 'primary');
            y -= 124;
        }
        if (!this.selectedSlot || this.selectedSlot === 'weapon') {
            const state = this.params.session.state;
            const jade = config.maps.find(m => m.id === state.heroes[detail.uid].weaponJadeMapId)?.weaponJade;
            const count = config.maps.filter(m => m.weaponJade && state.maps[m.id]?.firstCleared).length;
            const hint = jade ? jade.name + ' · ' + (detail.equipment.weapon ? statName(jade.stat) + ' +' + jade.value : '空手未生效')
                : count ? '兵玉 · 已获得 ' + count + ' 枚，可免费调拨' : '兵玉 · 首通涿郡近郊获得桃园玉';
            labelLeft(content, hint, 468, 22, jade ? Ink.jade : Ink.dim, -319, y - 6);
            inkButton(content, '武器镶玉', 166, 58, 239, y - 6, () => this.openJades(detail));
            y -= 74;
        }
        // 套装：2/4 件进度与是否激活，全用文字写清楚。
        const setBonuses = this.params.session.getSetBonus(detail.uid);
        if (setBonuses.length > 0) {
            for (const bonus of setBonuses) {
                setRow(content, bonus.name, bonus.pieces, { y });
                y -= 34;
            }
            y -= 12;
        }

        if (!this.selectedSlot) {
            labelLeft(content, '点选部位，查看可试穿的装备', 610, 22, Ink.dim, -320, y);
            y -= 42;
        }
        y -= 58;
        for (const [slot, itemUid] of Object.entries(detail.equipment)) {
            if (!itemUid || (this.selectedSlot && slot !== this.selectedSlot)) continue;
            const item = this.params.session.state.items[itemUid];
            const bp = item && config.equipment.find((e) => e.id === item.blueprintId);
            // 装备卡走共享组件：品质、词条、套装进度一个口径（§3.5.6）。
            equipmentCard(content, {
                itemUid,
                name: bp ? weaponDisplay(heroRow, bp, weaponLevel) : '未知装备',
                slot,
                slotName: slotName(slot),
                quality: bp?.quality ?? 1,
                qualityName: equipmentQualityName(bp?.quality ?? 1),
                enhanceLevel: bp?.quality ? this.params.session.state.heroes[detail.uid].slotLevels?.[bp.slot] ?? 0 : 0,
                affixes: (item?.affixes ?? []).map((a) => ({ stat: a.stat, value: a.value })),
                wearer: detail.name,
            }, { y, width: 690, skin: (n, name) => this.skinNode(n, name) });
            inkButton(content, '详情', 116, 48, 270, y + 28, () => this.params.nav.openEquipmentDetail({
                itemUid, from: 'heroDetail',
            }), 'normal', 21);
            inkButton(content, '卸下', 116, 48, 270, y - 28, () => {
                const r = this.params.session.unequipItem(this.heroUid, slot as EquipmentSlot);
                uiManager.toast(r.ok ? `已卸下 ${slotName(slot)}` : `卸下失败：${r.message}`);
                this.render();
            }, 'normal', 21);
            y -= 136;
        }
        y += 34;
        if (!worn && !this.selectedSlot) {
            emptyState(content, '尚未穿戴装备，可到工坊打造或在仓库查看装备。', { y: y - 40 });
            y -= 154;
        }

        y -= 24;
        if (this.selectedSlot) {
            const slot = this.selectedSlot;
            const state = this.params.session.state;
            const plans = new Map(config.equipment.filter(e => e.slot === slot).map(e => [e.id, e]));
            const items = Object.values(state.items).filter(item =>
                plans.has(item.blueprintId) && item.uid !== detail.equipment[slot] &&
                !equipProblem(config, detail.heroId, plans.get(item.blueprintId)!, item));
            const owners = new Map(Object.values(state.heroes).map(hero => [hero.equipment[slot], hero.heroId]));
            const heroNames = new Map(config.heroes.map(hero => [hero.id, hero.name]));
            inkSectionTitle(content, slotName(slot) + ' · 可试穿 ' + items.length + ' 件', -320, y);
            y = inkSectionContentY(y, 76);
            if (!items.length) y += 44;
            for (const item of items) {
                const bp = plans.get(item.blueprintId)!;
                const row = inkPanel(content, 690, 76, 0, y);
                const level = bp.quality ? state.heroes[detail.uid].slotLevels?.[bp.slot] ?? 0 : 0;
                const owner = owners.get(item.uid);
                labelLeft(row, weaponDisplay(heroRow, bp, weaponLevel) + (level ? '  +' + level : ''), 302, 23, equipmentQualityColor(bp.quality), -316, 0);
                labelLeft(row, owner ? heroNames.get(owner) + '穿戴' : '未穿戴', 176, 21, owner ? Ink.dim : Ink.jade, -6, 0);
                inkButton(row, '试穿', 138, 52, 250, 0, () => this.params.nav.openEquipmentDetail({
                    itemUid: item.uid, previewHeroUid: detail.uid, from: 'heroDetail',
                }), 'primary', 22);
                y -= 90;
            }
            if (items.length) y += 16;
        }
        // P1-2 装备缺口直达：空槽（或所选槽）的可打造蓝图直接给出蓝图定位与材料出处。
        // 打开这些页面都是压栈，返回由 UIManager 回到本页，heroUid/tab/selectedSlot 原样保留。
        const gapSlots: EquipmentSlot[] = this.selectedSlot
            ? [this.selectedSlot]
            : (Object.keys(SLOT_NAMES) as EquipmentSlot[]).filter((s) => !detail.equipment[s]);
        const gaps = this.params.session.getEquipmentGapView(this.heroUid).entries
            .filter((e) => gapSlots.indexOf(e.slot) >= 0)
            .slice(0, 3);
        if (gaps.length > 0) {
            inkSectionTitle(content, '装备缺口 · 直达蓝图 / 材料出处', -320, y);
            y = inkSectionContentY(y, 0);
            for (const gap of gaps) {
                const hints = Object.entries(gap.materialSources).map(([k, v]) => resourceName(k) + ' ' + v).join('；');
                const lines = cardLines(gap.sourceText + ' · ' + gap.hintText + '\n' + (hints || '打造需 ' + gap.costText));
                const height = 146 + 32 * lines.length;
                const card = inkPanel(content, 690, height, 0, y - height / 2);
                const top = height / 2;
                labelLeft(card, gap.name + '  ·  ' + slotName(gap.slot) + '  ·  ' + equipmentQualityName(gap.quality),
                    636, 25, equipmentQualityColor(gap.quality), -318, top - 30);
                lines.forEach((line, i) => labelLeft(card, line, 636, 22, Ink.dim, -318, top - 70 - 32 * i));
                const tracked = this.params.session.state.trackedGoal?.blueprintId === gap.blueprintId;
                inkButton(card, tracked ? '取消追踪' : '追踪目标', 198, 54, -218, -top + 46, () => {
                    const r = tracked
                        ? this.params.session.clearTrackedGoal()
                        : this.params.session.trackGoal(gap.blueprintId);
                    uiManager.toast(r.ok
                        ? (tracked ? '已取消追踪目标' : '已挂到城门，回城可看还差什么')
                        : `追踪失败：${r.message}`);
                    if (r.ok) this.render();
                });
                inkButton(card, '直达蓝图', 198, 54, 0, -top + 46, () => {
                    this.params.nav.openWorkshop(gap.workshopTarget.blueprintId);
                }, 'primary');
                inkButton(card, gap.sourceActionText, 198, 54, 218, -top + 46, () => this.openGapSource(gap.sourceTarget));
                y -= height + 16;
            }
            y -= 18;
        }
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
            // 专属剧情入口只做一个：剧情没完成时，从武将详情直接进对应内容。
            if (!storyDone && storyId) {
                const entryLabel = transitionClaimOf(storyId) ? '过渡领取' : '专属剧情';
                button(content, entryLabel, 130, 48, 265, y, () => {
                    this.openStory(storyId, storyName);
                }, Palette.panelLight, 19);
            }
            inkSectionTitle(content, '专属装备 · 工坊打造', -320, y);
            y = inkSectionContentY(y, 118);
            for (const gear of colorGears) {
                const owned = state.ownedUniqueEquipment.indexOf(gear.equipmentId ?? gear.id) >= 0;
                const workshopOk = state.buildings.workshop >= needWorkshop;
                const rankOk = detail.professionRank >= needRank;
                panel(content, 690, 118, 0, y);
                const iconBox = roundRect(content, 78, 78, Radius.avatar, ThemeColors.recessBg, -294, y, `hero-sig:${gear.id}`);
                this.skinNode(iconBox, equipmentIconName(gear.slot, gear.name));
                labelLeft(content, `${gear.name}（${slotName(gear.slot)} · ${equipmentQualityName(gear.quality)}）`,
                    410, 23, equipmentQualityColor(gear.quality), -244, y + 32);
                const status = owned
                    ? '已拥有：同款彩色专属不可重复打造'
                    : (!storyDone
                        ? `待完成《${storyName}》`
                        : (!workshopOk
                        ? `还差：工坊 ${needWorkshop} 级（当前 ${state.buildings.workshop} 级）`
                        : (!rankOk
                            ? `还差：完成 ${needRank} 阶转职（当前 ${detail.professionRank} 阶）`
                            : '条件齐备，去工坊打造')));
                labelLeft(content, status, 410, 19, owned ? Palette.dim : (workshopOk && rankOk ? Palette.heal : Palette.crit), -244, y - 6);
                if (gear.description) labelLeft(content, gear.description, 410, 19, Palette.dim, -244, y - 34);
                button(content, owned ? '已拥有' : '前往打造', 120, 48, 280, y + 10, () => {
                    this.params.nav.openWorkshop(gear.id, undefined, detail.uid);
                }, owned ? Palette.panelLight : Palette.accent, 20);
                y -= 126;
            }
            y -= 20;
        }

    }

    private statStrip(parent: Node, values: string[], y: number): void {
        const row = panel(parent, 690, 82, 0, y);
        const gap = 8;
        const cellW = (666 - gap * 3) / 4;
        ['生命', '攻击', '防御', '速度'].forEach((name, i) => {
            const cx = -666 / 2 + cellW / 2 + i * (cellW + gap);
            const cell = roundRect(row, cellW, 66, Radius.chip, ThemeColors.insetBg, cx, 0, `hero-stat:${i}`);
            label(cell, name, 18, Palette.dim, 0, 16);
            label(cell, values[i], 23, Palette.text, 0, -13);
        });
    }
}
