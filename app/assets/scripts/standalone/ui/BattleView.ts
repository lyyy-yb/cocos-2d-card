import { links, styles, tacticReport, troopName } from '../domain/fieldTactics';
import { guardArt } from './guardArt';
import { interruptBlock } from './actionHints';
import { earlyIntel, fireShips } from '../domain/battle-adapter';
import { formationHealth } from '../domain/session';
import { spotlight } from '../domain/battle/contribution';
import { showGearTrial } from './gearTrial';
import type { GameState } from '../domain';
import { offerRewardReturn, resourceName } from './components';
import { BlockInputEvents, Color, Component, EventTouch, Graphics, Label, Mask, Node, UITransform, UIOpacity, Vec3, tween } from 'cc';
import type { BattleDamageEventData, BattleCommand, BattleInit, BattleSession, BattleSkillSpec, BattleSummary, BattleUnitView, CommandRejection, CommandResult, TimedCommand } from '../contract/battle';
import { battleEngine, battleReview, rehearse } from '../domain/battle';
import type { BattleAttackPreference } from '../contract/battle';
import type { PageParams } from './page';
import type { BattlePageParams } from '../contract/routes';
import { button, clear, fillRect, FontSize, label, labelLeft, make, outline, Palette, Radius, rect, roundRect } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import { UIBase } from '../../ui/framework/UIBase';
import { uiManager } from '../../ui/framework/UIManager';
import { computePageLayout, pageInsets, pageSize } from './kit';
import { ENEMY_STAGE_Y, stageEnemies } from './layout';
import { Skin } from './skin';
import { AssetRepo, assetRepo, attachSprite } from '../../core/AssetRepo';
import { samplePerf } from '../../core/PerfSampler';
import { hasSpine, preloadSpineBundle, spineDataOf, SPINE_ACTIONS } from '../../core/SpineRepo';
import { sp } from 'cc';

/** 伤害/治疗飘字颜色。 */
const FLOAT_ENEMY_DAMAGE = new Color(255, 224, 130, 255); // 打敌人：金黄
const FLOAT_ALLY_DAMAGE = new Color(255, 118, 100, 255);  // 我方挨打：红
const FLOAT_HEAL = new Color(110, 230, 120, 255);
const COOLDOWN_DIM = new Color(24, 26, 33, 175);
/** 蓄力窗口外按下打断技时的状态说明。 */
const NON_CHARGE_STATUS = '非蓄力窗口';
const lastAttempts = new WeakMap<object, Map<string, {downs: number; damage: number}>>();
/**
 * 战斗全身立绘在场景里的高度（设计单位）。
 *
 * <p>人物脚底对齐地面线（脚下阴影在 -82），头才够得到「站在雪地里」的位置；
 * 太高会压到顶栏与蓄力读条，太小又退回报表里的那种小图。
 */
const STAND_HEIGHT = 300;
/** 立绘的脚底线（单位节点内）：影子压在这条线上，人物才算站在地上。 */
const STAND_GROUND_Y = -20;
/** 铭牌（名字 + 血条 + 能量条）在单位节点内的默认位置：贴卡片下沿。 */
const PLATE_Y = -60;
/**
 * 敌群脚下那条地面线：离页面中心往下多少（占页面高度的比例）。
 *
 * <p>地面层整页拉伸，这条线必须按比例跟着屏高走，否则换屏型人就会浮在雪路上方。
 */
const GROUND_LINE_RATIO = 0.045;

/**
 * 战斗页（full 层）：按帧推进真实 BattleSession，手动技按钮转发指令。
 *
 * <p>表现层只读：生命、伤害、胜负全部来自引擎事件与 view()，页面不做任何数值计算。
 * 逻辑固定 30 tick/秒，页面用真实时间累积，加速倍率只改累积速率，不改结果。
 */
export class BattleView extends UIBase {
    private session: BattleSession | null = null;
    private initData: BattleInit | null = null;
    private timeline: TimedCommand[] = [];
    private settlementKey = '';
    private encounterKey = '';
    private battleKind: 'battle' | 'elite' | 'boss' = 'battle';
    private battleSource: 'expedition' | 'tower' = 'expedition';
    private audio: PageParams['audio'] | null = null;
    private nav: PageParams['nav'] | null = null;
    private sessionFacade: PageParams['session'] | null = null;
    private speed = 1;
    private accum = 0;
    private ticker: BattleTicker | null = null;
    private unitBoxes = new Map<string, UnitBox>();
    /** 战场事件的类型只做展示：攻击/治疗/蓄力切换单位动画与状态。 */
    private eventTypes = new Map<string, string>();
    private lastEnemyThreat = '';
    private skillButtons: Array<{ uid: string; skillId: string; skill: BattleSkillSpec; status: Label; node: Node; cooldownTicks: number }> = [];
    private manualCost = new Map<string, number>();
    /** key = `${uid}:${skillId}`，值 = 该手动技就绪的 tick。冷却遮罩按它倒计时（客户端自行计时，不依赖引擎状态）。 */
    private cooldownReadyAt = new Map<string, number>();
    private overNode: Node | null = null;
    /** 场上活跃飘字数：上限 24，战斗密集时丢掉多余飘字保帧率。 */
    private activeFloats = 0;
    /** 换肤助手。战斗页不是 SgPage（没有 full 层骨架），所以自己持有一个。 */
    private readonly skin = new Skin(new AssetRepo());
    /** 当前选中的我方武将（底部技能区跟随它）。 */
    private selectedUid = '';
    /** P4-2：非空表示已进入「先选技能、再点目标」状态。 */
    private pendingTarget: { uid: string; skillId: string; skillName: string } | null = null;
    private autoLabels = new Map<string, Label>();
    /** 状态栏里「自动/手动」按钮：只对选中武将生效（头像点击与模式切换各有命中空间）。 */
    private autoButton: Node | null = null;
    private noManualSkill: Node | null = null;
    /** 我方头像格、选中环与「技能属于谁」的指向箭头。 */
    private allySlots = new Map<string, {
        x: number; index: number; name: string; maxHp: number; barW: number; hp: Node; energy: Node; status: Label;
        lastHp: number; lastEnergy: number;
    }>();
    private slotRings = new Map<string, Node>();
    private slotCarets = new Map<string, Node>();
    /** 底部合并状态栏中心 y：钉在安全区底沿上方。 */
    private bottomBarY = 0;
    /** 震屏复位定时器与页面根的基准位。 */
    /** U-21 时间戳：进战斗、首次可点击、结算（毫秒）。 */
    private openedAt = 0;
    private firstInputAt = 0;
    private settledAt = 0;
    /** 状态栏下排（自动手动 + 技能）中心 y。 */
    private opsRowY = 0;
    private targetHint: Label | null = null;
    private focusLabel: Label | null = null;
    private focusHpBar: Node | null = null;
    private focusHpText: Label | null = null;
    /** 集火提示的暂停原因：目标名与原因分色，别再挤成一行被裁掉。 */
    private focusReason: Label | null = null;
    /** 技能行归属：明确写出当前给哪位武将下技能。 */
    private skillOwnerLabel: Label | null = null;
    private chargeNode: Node | null = null;
    /** 本场的敌方站位（页面坐标），蓄力读条要按它贴首领头顶。 */
    private enemyStage: Array<{ x: number; y: number; scale: number }> = [];
    private chargeLabel: Label | null = null;
    private chargeBar: Node | null = null;
    private chargeKey = '';
    private chargeDuration = 1;
    /** 本轮蓄力的结局：'interrupted' 打断成功；窗口自然关闭即招式已释放。 */
    private chargeOutcome = '';
    /** 华雄点名/追魂斩每场只提示一次，避免自动战斗刷屏。 */
    private markHinted = false;
    private marked: { until: number; text: Label; tag: Node } | null = null;
    private before!: Readonly<GameState>;
    private breakText = '';
    private delayHinted = false;
    /** 上一帧是否处在蓄力窗口里：窗口关闭时只提示一次。 */
    private chargeWasActive = false;
    private speedLabel: Label | null = null;
    private pauseLabel: Label | null = null;
    private pausePanel: Node | null = null;
    private manualPaused = false;
    private autoTargetPaused = false;
    private battleHint: Node | null = null;
    /** M1-2：我方核心技能/破招/追击时的轻量化战斗立绘切入层（不参与结算）。 */
    private cutInNode: Node | null = null;
    /** P7：是否已经提示过「点敌人集火」；引导状态本身落档，这里只管本次战斗。 */
    private focusTaught = false;
    /** 当前集火目标：敌人框描边、技能按钮默认目标共用这份 UI 状态。 */

    init(params: unknown): void {
        const p = params as PageParams & BattlePageParams;
        this.audio = p.audio;
        this.nav = p.nav;
        this.sessionFacade = p.session;
        this.settlementKey = p.settlementKey;
        const exp = p.session.state.expedition;
        this.encounterKey = p.source === 'tower' ? p.session.state.tower.floorRun?.pendingCell ?? ''
            : exp ? [exp.mapId, exp.pendingGridCell, exp.pendingNodeId].join('/') : '';
        this.battleSource = p.source ?? 'expedition';
        this.battleKind = p.kind ?? 'battle';
        this.timeline = [];
        this.eventTypes.clear();
        this.lastEnemyThreat = '';
        this.markHinted = false;
        this.delayHinted = false;
        this.speed = p.session.state.settings.defaultBattleSpeed;
        this.accum = 0;
        this.pendingTarget = null;
        this.manualPaused = false;
        this.autoTargetPaused = false;
        if (this.pausePanel?.isValid) this.pausePanel.destroy();
        this.pausePanel = null;
        this.before = p.session.state;
        this.marked = null;
        this.breakText = '';
        this.battleHint = null;
        this.focusTaught = false;
        this.manualCost.clear();
        this.cooldownReadyAt.clear();
        this.autoLabels.clear();

        const init = p.session.nodeBattle();
        if (!init) {
            // 理论上不会走到：探索页只在有待结算战斗时打开本页
            uiManager.toast('没有待进行的战斗');
            p.nav.back();
            return;
        }
        this.session = battleEngine.createSession(init);
        this.initData = init;
        this.selectedUid = init.allies[0]?.uid ?? '';
        this.build(p, init);
        p.audio.bgm(this.battleKind === 'battle' ? 'explore' : 'boss');
    }

    /** 一次性搭建战场布局；后续每帧只改数值。 */
    private build(p: PageParams & BattlePageParams, init: BattleInit): void {
        // 战场底铺满根节点（根节点已按可见高度建，长屏不再露出画布底色）。
        const rootSize = pageSize(this.root);
        const bg = rect(this.root, rootSize.w, rootSize.h, Palette.bg);
        // 战场底按当前远征章节自动切换四套主题（寒雪 / 火城 / 水寨 / 毒林星台）。
        const bgName = battleBgForMap(this.battleSource === 'tower' ? undefined : p.session.state.expedition?.mapId);
        this.skin.onto(bg, bgName);
        rect(bg, rootSize.w, rootSize.h, new Color(12, 14, 17, 50));
        // 顶栏与其它页同一套位置规则：贴安全区下缘，避开状态栏与微信胶囊。
        const insets = pageInsets();
        const topY = computePageLayout(rootSize.h, insets).titleY;
        // 底部不再按旧屏高补偿：直接钉在安全区底沿上方（长屏不再在底部留空档）。
        // 底栏增高 20、中心上移 10：底边仍贴安全区，上沿腾出「技能归属」与指向箭头。
        this.bottomBarY = computePageLayout(rootSize.h, insets).regionBottom + 122;
        this.opsRowY = this.bottomBarY - 62;

        // 精简顶栏：无边线磨砂浮板，明暗自适应。
        const focusBanner = roundRect(this.root, 356, 66, Radius.card, ThemeColors.hudSurface, -46, topY, 'focus-chip');
        this.focusLabel = labelLeft(focusBanner, p.nodeLabel, 210, 21, Palette.gold, -162, 16);
        this.focusReason = labelLeft(focusBanner, '', 140, FontSize.XS, Palette.dim, 34, 16);
        roundRect(focusBanner, 324, 12, Radius.chip, Palette.bg, 0, -6);
        this.focusHpBar = rect(focusBanner, 320, 8, Palette.hpEnemy, 0, -6, 'focus-hp');
        this.focusHpText = label(focusBanner, '', FontSize.XS, Palette.text, 0, -23);
        const prep = this.before.expedition;
        if (prep && this.battleKind === 'boss' && this.battleSource !== 'tower') {
            const info = earlyIntel(prep.mapId, prep.flags);
            if (info.length) {
                const chip = roundRect(this.root, 590, 41, Radius.chip, ThemeColors.hudSurface, 0, topY - 64, 'battle-intel');
                const ships = fireShips(prep.flags);
                label(chip, prep.mapId === 'map-03' ? info[0] + ' · ' + (!ships.left ? '焚舟已解除' : ships.weakened ? '焚舟减弱' : '留意焚舟') : info[0],
                    20, Palette.text, 0, 0);
                this.delay(4200, () => { if (chip.isValid) chip.destroy(); });
            }
        }
        const speedNode = button(this.root, `×${this.speed}`, 94, 54, 198, topY, () => {
            this.cycleSpeed();
        }, Palette.panelLight, 23);
        this.speedLabel = speedNode.getChildByName('label')!.getComponent(Label)!;
        this.skin.onto(speedNode, 'btn-normal');
        const skipNode = button(this.root, '跳过', 94, 54, 306, topY, () => {
            this.skipBattle();
        }, Palette.panelLight, 21);
        this.skin.onto(skipNode, 'btn-normal');
        const pauseNode = button(this.root, '暂停', 94, 54, -304, topY, () => {
            this.manualPaused = !this.manualPaused;
            if (this.pauseLabel) this.pauseLabel.string = this.manualPaused ? '继续' : '暂停';
            if (this.manualPaused) this.openPausePanel();
            else if (this.pausePanel?.isValid) { this.pausePanel.destroy(); this.pausePanel = null; }
            uiManager.toast(this.manualPaused ? '已暂停 · 可调整战术' : '继续战斗');
        }, Palette.panelLight, 19);
        this.pauseLabel = pauseNode.getChildByName('label')!.getComponent(Label)!;
        this.skin.onto(pauseNode, 'btn-normal');
        // Boss 蓄力条：仅展示倒计时，不接管玩家操作。
        const charge = roundRect(this.root, 560, 74, Radius.card, new Color(188, 52, 42, 244), 0, 350, 'boss-charge');
        charge.active = false;
        this.chargeNode = charge;
        const chargeTag = roundRect(charge, 96, 30, Radius.chip, new Color(128, 26, 22, 245), 218, 12, 'charge-tag');
        label(chargeTag, '蓄力中', FontSize.XS, new Color(255, 244, 214, 255), 0, 0);
        this.chargeLabel = labelLeft(charge, '', 410, FontSize.S, new Color(255, 255, 255, 255), -260, 12);
        roundRect(charge, 520, 12, Radius.chip, new Color(64, 18, 16, 220), 0, -20);
        this.chargeBar = rect(charge, 516, 8, Palette.crit, 0, -20);

        // 敌方（上）与我方（下）单位框
        // 站位用**队伍内下标**，不要从 uid 里抠序号：英雄 uid 是 `hero:h10001` 这种，
        // 抠不出结尾数字时全返回 0，四个我方单位会叠在同一个点上（看起来只剩一个人）。
        const assets = new AssetRepo();
        // 敌群站位：舞台坐标映射到页面坐标。
        // 地面层是整页拉伸的，敌人脚下的那条地面线必须跟着画面高度走：
        // 写死坐标在 360×800 / 412×915 上会让人浮在雪路上方或陷进地里。
        const k = rootSize.h / 1334;
        const groundLine = -rootSize.h * GROUND_LINE_RATIO;
        const rawStage = stageEnemies(init.enemies, this.battleKind);
        // 六人分两排。用安全区之间的净高分配身高，铭牌保持原字号，前排靠近我方。
        const full = init.enemies.length === 6;
        const lower = this.bottomBarY + 130;
        const reserve = this.battleKind === 'battle' ? 52 : 134;
        const pitch = Math.floor((topY - reserve - lower) / 2);
        const figureHeight = Math.max(88, Math.min(STAND_HEIGHT, pitch - 114));
        const enemyStage = rawStage.map((place, idx) => {
            if (full) return { x:(idx % 3 - 1) * 234, y:lower + 126 + (idx < 3 ? 0 : pitch), scale:1 };
            // 普通多人战加前后错落纵深：中路近战略大靠前，两侧弓手略小靠后。
            let depthScale = place.scale;
            let depthDy = 0;
            if (this.battleKind === 'battle' && rawStage.length >= 2) {
                const isCenter = rawStage.length === 3 ? idx === 1 : idx === 0;
                depthScale = isCenter ? 1.06 : 0.90;
                depthDy = isCenter ? -16 : 24;
            }
            return {
                x: place.x,
                scale: depthScale,
                y: groundLine - STAND_GROUND_Y * depthScale + (place.y - ENEMY_STAGE_Y + depthDy) * k,
            };
        });
        this.enemyStage = enemyStage;
        init.enemies.forEach((spec, i) => {
            const place = enemyStage[i];
            const box = new UnitBox(this.root, spec.uid, spec.troop ? troopName[spec.troop] + '·' + spec.name : spec.name, spec.stats.hp, place,
                () => this.layoutChargeBar(), full ? figureHeight : undefined);
            box.node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.onUnitTap(spec.uid, true);
            });
            this.unitBoxes.set(spec.uid, box);
        });
        this.layoutChargeBar();
        void preloadSpineBundle().then(() => {
            for (const spec of init.enemies) {
                // art 允许缺省（没有立绘素材的单位保留色块）。
                if (spec.art !== undefined) {
                    this.unitBoxes.get(spec.uid)?.mountArt(this.battleSource === 'tower' ? guardArt(spec.art) : spec.art, assets);
                }
            }
        });

        // 底部合并状态栏：上排 5~6 席连续旧铜细框武将肖像（放大头像、清晰血能条与姓名），
        // 下排是选中武将的自动手动与手动技。
        const barH = 224;
        const bar = roundRect(this.root, 728, barH, Radius.card, ThemeColors.hudSurface, 0, this.bottomBarY, 'ally-bar');
        const slotW = init.allies.length >= 6 ? 116 : 132;
        const cardW = slotW - 10;
        const config = this.sessionFacade!.config;
        const classOrder = (uid: string): number => {
            const heroId = this.sessionFacade!.state.heroes[uid]?.heroId;
            const classId = config.heroes.find((row) => row.id === heroId)?.classId;
            const index = config.classes.findIndex((row) => row.id === classId);
            return index < 0 ? config.classes.length : index;
        };
        const displayedAllies = [...init.allies].sort((a, b) => classOrder(a.uid) - classOrder(b.uid));
        displayedAllies.forEach((ally, i) => {
            const x = -((init.allies.length - 1) * slotW) / 2 + i * slotW;
            const detail = this.sessionFacade?.getHeroDetail(ally.uid);
            const artId = detail ? configArtId(this.sessionFacade!.config, detail.heroId) : undefined;
            const slot = roundRect(bar, cardW, 112, Radius.avatar, ThemeColors.hudChipBg, x, 46, `avatar:${ally.uid}`);
            const portW = cardW - 10;
            const portH = 64;
            if (artId !== undefined && detail) void assetRepo.rolePortraitFrame(artId, detail.heroId).then((frame) => {
                if (!slot.isValid || !frame) return;
                // 大幅放大居中肖像，一眼认出出战武将（对齐第四轮张角战底栏原型）。
                const crop = make('avatar-window', slot, portW, portH, 0, 18);
                crop.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
                const size = frame.originalSize;
                const k = Math.max(portW / Math.max(1, size.width), portH / Math.max(1, size.height));
                const w = size.width * k;
                const height = size.height * k;
                attachSprite(crop, frame, w, height, 'avatar-icon', 0, (portH - height) * 0.25);
                crop.setSiblingIndex(1);
            });
            // 头像下沿色块承托带
            rect(slot, cardW - 4, 42, ThemeColors.hudSurface, 0, -33);
            label(slot, ally.name, FontSize.S, Palette.text, 0, -21);
            const barInnerW = cardW - 18;
            rect(slot, barInnerW, 7, ThemeColors.recessBg, 0, -37);
            rect(slot, barInnerW, 5, ThemeColors.recessBg, 0, -47);
            const hp = rect(slot, barInnerW, 7, Palette.hp, 0, -37, 'ally-hp');
            const energy = rect(slot, barInnerW, 5, new Color(214, 152, 42, 255), 0, -47, 'ally-energy');
            const autoPill = roundRect(slot, 44, 22, Radius.chip, ThemeColors.hudSurface, -cardW / 2 + 24, 42);
            const autoLbl = label(autoPill, detail?.autoMode ? '自动' : '手动', FontSize.XS, Palette.jade, 0, 0);
            const statusPill = roundRect(slot, 28, 22, Radius.chip, new Color(201, 74, 61, 235), cardW / 2 - 18, 42);
            const status = label(statusPill, '', FontSize.XS, new Color(255, 255, 255, 255), 0, 0);
            statusPill.active = false;
            this.autoLabels.set(ally.uid, autoLbl);
            this.allySlots.set(ally.uid, {
                x, index: i, name: ally.name, maxHp: Math.max(1, ally.stats.hp), barW: barInnerW,
                hp, energy, status, lastHp: -1, lastEnergy: -1,
            });
            const ring = outline(bar, cardW + 4, 116, Palette.gold, 3, x, 46, `ring:${ally.uid}`);
            ring.active = false;
            this.slotRings.set(ally.uid, ring);
            // 选中箭头：从头像下沿指向技能行，「这套技能属于谁」不再靠猜。
            const caret = make(`caret:${ally.uid}`, bar, 18, 14, x, -16);
            const cg = caret.addComponent(Graphics);
            cg.fillColor = Palette.gold;
            cg.moveTo(-9, 7); cg.lineTo(9, 7); cg.lineTo(0, -7); cg.close(); cg.fill();
            caret.active = false;
            this.slotCarets.set(ally.uid, caret);
            slot.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.selectAlly(ally.uid);
            });
        });

        // 头像行与技能行之间给一条分隔线与归属标题，主次一眼可见。
        rect(this.root, 660, 2, new Color(116, 96, 58, 150), 0, this.bottomBarY - 16, 'bar-divider');
        this.skillOwnerLabel = labelLeft(this.root, '技能', 170, 19, Palette.gold,
            -354, this.opsRowY + 25);

        // 自动/手动归到选中武将区：头像点击（选人）与模式切换各有命中空间。
        const autoBtn = button(this.root, '自动/手动', 162, 46, -272, this.opsRowY - 16, () => {
            this.toggleAuto(this.selectedUid);
        }, Palette.panelLight, 20);
        this.autoButton = autoBtn;
        // 选目标提示挪到顶栏下方，集火大血条已整合进顶栏正中。
        this.targetHint = label(this.root, '', 19, Palette.gold, 0, topY - 58);
        this.rebuildSkillButtons(init);
        this.refreshAllAutoLabels();
        this.highlightSelected();
        this.refreshBars();

        // 点空白退出选目标状态。根节点是全屏背景，事件会先被单位/按钮吞掉。
        bg.on(Node.EventType.TOUCH_END, () => this.cancelTargeting());

        this.ticker = BattleTicker.attach(this.root, (dt) => this.step(dt));

        // U-21：进战斗即采一次（FPS / P95 / drawCalls / JS 堆）。
        // 结果打一行 JSON 日志，真机用 logcat 抓；采集器本身不参与任何战斗逻辑。
        this.openedAt = Date.now();
        void samplePerf('battle', p.nodeLabel, this.battleKind, 15).then((r) => {
            console.log('[perf] battle-sample', JSON.stringify({
                ...r,
                openedAt: this.openedAt,
                firstInputMs: this.firstInputAt > 0 ? this.firstInputAt - this.openedAt : null,
                settledMs: this.settledAt > 0 ? this.settledAt - this.openedAt : null,
            }));
        });
    }

    /** 选中武将后重建技能区；技能卡仍是按钮，只是集中在底部一格。 */
    private rebuildSkillButtons(init: BattleInit): void {
        this.noManualSkill?.destroy();
        this.noManualSkill = null;
        for (const btn of this.skillButtons) {
            if (btn.node.isValid) btn.node.destroy();
        }
        this.skillButtons = [];
        const ally = init.allies.find((a) => a.uid === this.selectedUid) ?? init.allies[0];
        if (!ally) return;
        if (this.skillOwnerLabel) this.skillOwnerLabel.string = `技能 · ${ally.name}`;
        const skills = ally.skills.filter((s) => s.manual);
        if (skills.length === 0) {
            this.noManualSkill = labelLeft(this.root, '本场暂无可手动释放的技能', 470, FontSize.S,
                Palette.dim, -158, this.opsRowY).node;
            return;
        }
        // 技能区在状态栏下排的右半边：左边是「自动/手动」，不抢它的位置。
        // 技能多时按可用宽度收窄按钮，保证最后一个不越过设计右沿（750/2）。
        const left = -170;
        const right = 352;
        const gap = 10;
        const count = Math.max(1, skills.length);
        const btnW = Math.max(96, Math.min(190,
            Math.floor((right - left - gap * (count - 1)) / count)));
        const step = btnW + gap;
        const mid = (left + right) / 2;
        skills.forEach((skill, i) => {
            const x = mid + (i - (count - 1) / 2) * step;
            const node = rect(this.root, btnW, 82, Palette.panelLight, x, this.opsRowY, `skill:${ally.uid}:${skill.id}`);
            this.skin.onto(node, 'btn-normal');
            labelLeft(node, skill.name, btnW - 8, 21, Palette.text, -btnW / 2 + 4, 25).horizontalAlign = Label.HorizontalAlign.CENTER;
            const status = label(node, '', FontSize.XS, Palette.dim, 0, 0);
            label(node, needsTargetSelection(skill) ? '选目标' : '点按排队', FontSize.XS, Palette.dim, 0, -24);
            if (skill.energyCost !== undefined) this.manualCost.set(skill.id, skill.energyCost);
            node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.onSkillTap(ally.uid, skill);
            });
            this.skillButtons.push({ uid: ally.uid, skillId: skill.id, skill, status, node, cooldownTicks: skill.cooldownTicks ?? 0 });
        });
    }

    /** 切换单个武将本场技能控制；不写存档，不影响其他编队。 */
    private toggleAuto(uid: string): void {
        const session = this.session;
        if (!session || session.over) return;
        const unit = session.view().units.find((u) => u.uid === uid);
        if (!unit) return;
        const next = unit.manualOverride === true;
        const result = session.command({ uid, skillId: '', auto: next });
        if (!result.ok) {
            uiManager.toast(next ? '无法切到自动' : '无法切到手动');
            return;
        }
        this.audio?.sfx('click');
        this.refreshAllAutoLabels();
    }

    private refreshAllAutoLabels(): void {
        if (!this.session) return;
        const view = this.session.view();
        for (const [uid, lbl] of this.autoLabels) {
            const unit = view.units.find((u) => u.uid === uid);
            const auto = unit?.manualOverride !== true;
            lbl.string = auto ? '自动' : '手动';
            lbl.color = auto ? Palette.gold : Palette.heal;
        }
        // 状态栏里的「自动/手动」按钮只反映当前选中武将：
        // 在循环里填色会取到 Map 最后一名武将的状态（错人）。
        const selected = view.units.find((u) => u.uid === this.selectedUid);
        const selectedAuto = selected?.manualOverride !== true;
        if (this.autoButton) fillRect(this.autoButton, selectedAuto ? Palette.panel : Palette.panelLight);
    }

    private selectAlly(uid: string): void {
        if (this.firstInputAt === 0) {
            this.firstInputAt = Date.now();
        }
        if (this.selectedUid === uid && !this.pendingTarget) return;
        this.cancelTargeting();
        this.selectedUid = uid;
        const init = this.initData;
        if (init) this.rebuildSkillButtons(init);
        this.highlightSelected();
        this.refreshAllAutoLabels();
        this.audio?.sfx('click');
    }

    /** 选中态：头像外圈描金 + 指向技能行的箭头，技能归属不再靠猜。 */
    private highlightSelected(): void {
        for (const [uid, ring] of this.slotRings) {
            if (ring.isValid) ring.active = uid === this.selectedUid;
        }
        for (const [uid, caret] of this.slotCarets) {
            if (caret.isValid) caret.active = uid === this.selectedUid;
        }
    }

    /**
     * 蓄力读条的位置：贴在首领头顶上方。
     *
     * <p>敌群下移到雪路后，读条不能再按敌群位置算——那会压在人物或名牌上。
     * 立绘是异步挂上的，挂好后要重排一次。
     */
    private layoutChargeBar(): void {
        if (!this.chargeNode || !this.initData || this.enemyStage.length === 0) return;
        const specs = this.initData.enemies;
        let bossIdx = 0;
        specs.forEach((spec, i) => {
            if (spec.stats.hp > specs[bossIdx].stats.hp) bossIdx = i;
        });
        const place = this.enemyStage[bossIdx];
        const box = this.unitBoxes.get(specs[bossIdx].uid);
        const head = (box ? box.headY() : 88) * place.scale;
        if (this.enemyStage.length === 6) {
            const y = computePageLayout(pageSize(this.root).h, pageInsets()).titleY;
            this.chargeNode.setPosition(0, y - 85);
            return;
        }
        this.chargeNode.setPosition(0, place.y + head + 84);
    }

    private onSkillTap(uid: string, skill: BattleSkillSpec): void {
        if (this.session && hasInterrupt(skill)) {
            const unit = this.session.view().units.find(u => u.uid === uid);
            const reason = interruptBlock(unit, skill, (this.cooldownReadyAt.get(`${uid}:${skill.id}`) ?? 0) - this.session.tick);
            if (reason) { uiManager.toast(reason); return; }
        }
        if (needsTargetSelection(skill)) {
            this.pendingTarget = { uid, skillId: skill.id, skillName: skill.name };
            this.autoTargetPaused = this.sessionFacade?.state.settings.pauseOnTarget !== false;
            if (this.targetHint) this.targetHint.string = `选择「${skill.name}」的目标 · 点空白取消`;
            this.audio?.sfx('click');
            return;
        }
        this.cast(uid, skill.id);
    }

    private onUnitTap(uid: string, enemy: boolean): void {
        if (!enemy) return;
        if (this.pendingTarget) {
            const { uid: caster, skillId } = this.pendingTarget;
            this.clearTargeting();
            this.cast(caster, skillId, [uid]);
            return;
        }
        // F-02：普通点击敌方下发真实集火指令，写入本场指令时间线并更新 HUD 读数。
        const result = this.session?.command({ kind: 'focus', uid: this.selectedUid, targetUid: uid });
        if (result && !result.ok) {
            uiManager.toast(result.reason === 'dead' ? '当前武将无法下达集火' : '集火目标无效');
            return;
        }
        this.timeline.push({ kind: 'focus', uid: this.selectedUid, targetUid: uid, tick: this.session!.tick });
        if (!this.focusTaught) {
            this.focusTaught = true;
            this.sessionFacade?.ackGuide('battleFocus');
            uiManager.toast('已集火；技能要先选技能再选目标');
        }
        this.audio?.sfx('click');
    }

    private cancelTargeting(): void {
        if (!this.pendingTarget) return;
        this.clearTargeting();
        if (this.targetHint) this.targetHint.string = '';
        uiManager.toast('已取消选目标');
    }

    private clearTargeting(): void {
        this.pendingTarget = null;
        this.autoTargetPaused = false;
    }


    /**
     * 暂停面板：战中战术即时修改（仅本场）与同步编队（下一场生效）。
     *
     * <p>所有写操作都走领域接口：本场指令进入 timeline 与校验和；编队写入按方案保存。
     */
    private openPausePanel(): void {
        if (this.pausePanel?.isValid) {
            this.pausePanel.destroy();
            this.pausePanel = null;
            return;
        }
        const size = pageSize(this.root);
        const mask = rect(this.root, size.w, Math.max(size.h, 2400), ThemeColors.modalMask, 0, 0, 'pause-panel-mask');
        mask.addComponent(BlockInputEvents);
        this.pausePanel = mask;
        const panel = roundRect(mask, 700, 620, Radius.sheet, Palette.panel, 0, 20, 'pause-panel');
        panel.addComponent(BlockInputEvents);
        const squadId = this.sessionFacade?.state.activeSquadId ?? '';
        const squad = this.sessionFacade?.state.squads.find((s) => s.id === squadId);
        const heroUid = this.selectedUid || (squad?.slots.find((uid): uid is string => !!uid) ?? '');
        const hero = heroUid ? this.sessionFacade?.state.heroes[heroUid] : undefined;
        const heroRow = hero ? this.sessionFacade?.config.heroes.find((h) => h.id === hero.heroId) : undefined;
        label(panel, '暂停面板 · 战术即时修改', 26, Palette.gold, 0, 280);
        label(panel, `当前武将：${heroRow?.name ?? (heroUid || '无')} · 修改只在该武将身上生效`,
            19, Palette.dim, 0, 242);

        const status = label(panel, '', 19, Palette.heal, 0, 206);
        const skills: Array<{ id: string; name: string; heal: boolean }> = heroRow ? [
            { id: heroRow.basicSkillId, name: heroRow.basicName ? '普攻：' + heroRow.basicName : this.skillNameOf(heroRow.basicSkillId, '普攻'), heal: false },
            ...(heroRow.manualSkillId ? [{ id: heroRow.manualSkillId, name: this.skillNameOf(heroRow.manualSkillId, '手动技'), heal: this.skillHeals(heroRow.manualSkillId) }] : []),
        ] : [];
        if (skills.length === 0) label(panel, '没有可编辑的战术技能。', 20, Palette.dim, 0, 140);
        skills.slice(0, 3).forEach((skill, i) => {
            const y = 140 - i * 76;
            label(panel, `${skill.name}：始终自动释放`, 19, Palette.text, -220, y);
            this.skin.onto(button(panel, '仅本场开启', 190, 48, 40, y, () => {
                this.applyBattleTactics(heroUid, skill.id, 'always', status, false);
            }, Palette.accent, 20), 'btn-primary');
            this.skin.onto(button(panel, '同步编队', 190, 48, 250, y, () => {
                this.applyBattleTactics(heroUid, skill.id, 'always', status, true);
            }, Palette.panelLight, 20), 'btn-normal');
        });
        label(panel, '同步编队写入当前方案，下一场生效；仅本场不写存档。',
            18, Palette.dim, 0, -120);
        const close = button(panel, '关闭面板', 260, 52, 0, -180, () => {
            this.pausePanel?.destroy();
            this.pausePanel = null;
        }, Palette.panelLight, 22);
        this.skin.onto(close, 'btn-normal');
    }

    private skillNameOf(skillId: string, fallback: string): string {
        const skill = this.initData?.allies.find((u) => u.uid === this.selectedUid)?.skills.find((s) => s.id === skillId);
        return skill ? `${fallback}：${skill.name}` : fallback;
    }

    private skillHeals(skillId: string): boolean {
        const skill = this.initData?.allies.find((u) => u.uid === this.selectedUid)?.skills.find((s) => s.id === skillId);
        return !!skill?.effects.some((e) => e.type === 'heal');
    }

    private applyBattleTactics(
        heroUid: string, skillId: string, mode: 'always' | 'off', status: Label, syncSquad: boolean,
    ): void {
        if (!heroUid || !this.session || this.session.over) {
            status.string = '当前战斗不可修改战术';
            return;
        }
        const rules = { [skillId]: { mode } };
        const r = this.session.command({ kind: 'tactics', uid: heroUid, tactics: { skills: rules } });
        if (!r.ok) {
            status.string = `仅本场修改失败：${r.reason}`;
            return;
        }
        this.timeline.push({ kind: 'tactics', uid: heroUid, tactics: { skills: rules }, tick: this.session.tick });
        if (syncSquad && this.sessionFacade) {
            const squadId = this.sessionFacade.state.activeSquadId;
            const current = this.sessionFacade.state.squads.find((s) => s.id === squadId)?.tactics[heroUid] ?? {};
            const persisted = this.sessionFacade.setSquadTactics(squadId, heroUid, { ...current, ...rules }, 'preset');
            status.string = persisted.ok ? '已同步到当前编队（下一场生效），本场也立即生效。' : `同步失败：${persisted.message}`;
        } else {
            status.string = '已仅在本场生效，返回后不写入编队。';
        }
        this.refreshBars();
    }

    private isPaused(): boolean {
        return this.manualPaused || this.autoTargetPaused;
    }

    private pauseReason(): string {
        if (this.autoTargetPaused) return '等待选择技能目标';
        if (this.manualPaused) return '手动暂停';
        return '';
    }

    private cycleSpeed(): void {
        this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1;
        if (this.speedLabel) this.speedLabel.string = `×${this.speed}`;
        this.sessionFacade?.setNumericSetting('defaultBattleSpeed', this.speed);
    }

    private skipBattle(): void {
        const session = this.session;
        if (!session || session.over) return;
        this.cancelTargeting();
        // 当前会话已经接收过玩家指令，跳过时不重复发出本刻指令。
        const summary = session.skip();
        this.finish(summary);
    }

    /** 每渲染帧推进。真实时间 × 倍率，攒够一个逻辑 tick 推进一帧。 */
    private step(dt: number): void {
        const session = this.session;
        if (!session || session.over) {
            return;
        }
        if (this.isPaused()) {
            this.refreshBars();
            return;
        }
        this.accum += dt * this.speed;
        const tickInterval = 1 / 30;
        while (this.accum >= tickInterval && !session.over) {
            this.accum -= tickInterval;
            for (const e of session.advance(1)) {
                const data = e.data as { actor?: string; caster?: string; target?: string; amount?: number; skillId?: string; kind?: string } | undefined;
                if (data?.caster) this.eventTypes.set(data.caster, e.type);
                if (data?.target) this.eventTypes.set(data.target, e.type);
                if (e.type === 'skill' && data?.skillId === 'skill-e0290-mark' && data.target) {
                    const foe = this.initData?.enemies.find(u => u.uid === data.actor);
                    const effect = foe?.skills.find(s => s.id === data.skillId)?.effects.find(f => f.type === 'delayDamage');
                    const slot = this.allySlots.get(data.target)?.hp.parent;
                    if (slot && effect?.type === 'delayDamage') {
                        this.marked?.tag.destroy();
                        const tag = roundRect(slot, 104, 32, Radius.chip, Palette.accent, 0, 19, 'pursuit-mark');
                        const text = label(tag, '点名', 19, ThemeColors.white, 0, 0);
                        this.marked = { until: e.tick + effect.delayTicks, text, tag };
                        if (!this.markHinted) this.showBattleHint('华雄点名' + (this.allySlots.get(data.target)?.name ?? '队友') + '，留意追魂斩');
                        this.markHinted = true;
                    }
                }
                if (e.type === 'damage' && data?.kind === 'delay' && data.skillId === 'skill-e0290-mark' && !this.delayHinted) {
                    this.delayHinted = true;
                    this.showBattleHint('追魂斩已落下，可在战报查看受击');
                }
                if (e.type === 'chargeInterrupt' && data?.actor) {
                    this.chargeOutcome = 'interrupted';
                    const name = this.initData?.allies.find(u => u.uid === data.actor)?.name;
                    const skill = this.initData?.enemies.find(u => u.uid === data.target)?.skills.find(s => s.id === data.skillId);
                    this.breakText = (name || '我方') + '打断' + (skill?.name || '蓄力');
                    this.showAllyCutIn(data.actor, '破招打断 · ' + (skill?.name || '蓄力'));
                    if (this.before.expedition?.mapId === 'map-01') this.sessionFacade?.ackGuide('battleCharge');
                }
                if (e.type === 'damage' && data?.skillId === 'role-pursue') {
                    const source = (e.data as BattleDamageEventData).source;
                    const who = this.initData?.allies.find(a => a.uid === source);
                    if (who) {
                        this.breakText += ' · ' + who.name + '追击';
                        this.showAllyCutIn(who.uid, '趁势追击');
                    }
                }
                if (e.type === 'chargeRelease' && data?.actor) {
                    const enemy = this.initData?.enemies.find((unit) => unit.uid === data.actor);
                    if (enemy) this.lastEnemyThreat = `第 ${Math.ceil(e.tick / 30)} 秒，${enemy.name}释放蓄力技，可调整站位或增加治疗`;
                } else if (e.type === 'damage' && data?.kind === 'delay' && data.skillId === 'skill-e0290-mark' && this.markHinted) {
                    const ally = this.initData?.allies.find((unit) => unit.uid === data.target);
                    if (ally) this.lastEnemyThreat = `${ally.name}吃到追魂斩，下次可提前治疗或加盾`;
                }
                if (e.type === 'enrage' && data?.actor) {
                    // 南中双首领联动（契约 §21）：谁倒下，谁的同伙怒火中烧。
                    // 玩家必须能从界面上读出这层因果，否则强化毫无解释。
                    const mate = this.initData?.enemies.find((unit) => unit.uid === data.actor)
                        ?? this.initData?.allies.find((unit) => unit.uid === data.actor);
                    if (mate) uiManager.toast(`${mate.name}怒火中烧：攻击提升`);
                }
                if (e.type === 'phase' && data?.target) {
                    // 多阶段演出（契约 §22）：阶段表带 label 时播「名字 · label」，
                    // 玩家才能读出 Boss 进入的是哪一段（司马懿星坠/天变、董卓烈焰焚城…）。
                    const unit = this.initData?.enemies.find((u) => u.uid === data.target)
                        ?? this.initData?.allies.find((u) => u.uid === data.target);
                    if (unit) {
                        const to = (e.data as { to?: number }).to ?? 0;
                        const label = unit.skills.find((skill) => skill.phaseTable)?.phaseTable
                            ?.find((entry) => entry.index === to)?.label;
                        uiManager.toast(label ? `${unit.name} · ${label}` : `${unit.name}进入新阶段`);
                    }
                }
                if (e.type === 'attack') this.audio?.sfx('hit');
                else if (e.type === 'skill') {
                    this.audio?.sfx('skill');
                    if (data?.actor) {
                        const ally = this.initData?.allies.find(a => a.uid === data.actor);
                        const sk = ally?.skills.find(s => s.id === data.skillId);
                        if (ally && sk && sk.manual) this.showAllyCutIn(ally.uid, `施放「${sk.name}」`);
                    }
                }
                else if (e.type === 'shield') this.audio?.sfx('shield');
                // 飘字与音效分开处理：原先飘字挂在音效的 else-if 链尾，
                // 'heal' 已被前面的分支吃掉，治疗飘字永远不出现。
                if (e.type === 'heal') this.audio?.sfx('heal');
                const settings = this.sessionFacade?.state.settings;
                if (e.type === 'damage' || e.type === 'heal') {
                    // 飘字：打敌人金黄、我方挨打红、治疗绿。事件 data 的结构见契约 §8
                    const d = e.data as { target: string; amount: number };
                    if (this.unitBoxes.has(d.target) || this.allySlots.has(d.target)) {
                        const allyHit = e.type === 'damage' && this.allySlots.has(d.target);
                        const hit = e.type === 'damage' ? e.data as BattleDamageEventData : null;
                        const blocked = !!hit && hit.shieldAbsorbed > 0 && !hit.amount;
                        const text = !hit ? `+${d.amount}` : hit.dodged ? '闪避' : blocked ? '格挡'
                            : hit.kind === 'reflect' ? `反伤 ${hit.amount}` : `-${hit.amount}`;
                        const color = e.type === 'heal' ? FLOAT_HEAL : allyHit ? FLOAT_ALLY_DAMAGE : FLOAT_ENEMY_DAMAGE;
                        if (!settings?.reduceMotion && !hit?.dodged) {
                            this.impact(d.target, hit, blocked);
                        }
                        if (settings?.damageNumbers !== false) {
                            const tag = hit?.cooperation ? links[hit.cooperation].name : hit?.counter ? '克' : '';
                            this.floatText(d.target, tag + text, blocked ? Palette.gold : color);
                        }
                    }
                }
            }
            if (session.over) {
                this.finish();
                return;
            }
        }
        this.refreshBars();
        this.refreshSkillButtons();
        this.refreshCharge();
    }

    /** 机制提示只属于这一场战斗，结算、打断或出现下一条提示时立即收起。 */
    private showBattleHint(text: string): void {
        this.hideBattleHint();
        const chip = roundRect(this.root, 576, 56, Radius.card, ThemeColors.hudSurface, 0, -115, 'battle-hint');
        this.battleHint = chip;
        label(chip, text, 23, Palette.text, 0, 0);
        this.delay(2200, () => { if (this.battleHint === chip) this.hideBattleHint(); });
    }

    private hideBattleHint(): void {
        if (this.battleHint?.isValid) this.battleHint.destroy();
        this.battleHint = null;
    }

    /** M1-2：展示我方释放主动技/破招/追击时的战斗立绘轻切入，纯表现不介入结算。 */
    private showAllyCutIn(actorUid: string, caption: string): void {
        if (!this.root?.isValid || !this.sessionFacade) return;
        const detail = this.sessionFacade.getHeroDetail(actorUid);
        if (!detail) return;
        const artId = configArtId(this.sessionFacade.config, detail.heroId);
        if (artId === undefined) return;
        if (this.cutInNode?.isValid) this.cutInNode.destroy();
        const card = roundRect(this.root, 540, 112, Radius.card, ThemeColors.hudSurface, 0, -96, 'ally-cutin');
        this.cutInNode = card;
        const frameBox = roundRect(card, 92, 92, Radius.avatar, ThemeColors.recessBg, -210, 0, 'cutin-art');
        label(frameBox, detail.name[0], 34, Palette.gold, 0, 0);
        void assetRepo.roleBattleFrame(artId, detail.heroId).then((frame) => {
            if (!frameBox.isValid || !frame) return;
            const size = frame.originalSize;
            const k = Math.min(92 / Math.max(1, size.width), 92 / Math.max(1, size.height));
            attachSprite(frameBox, frame, size.width * k, size.height * k, 'cutin-sprite', 0, 0);
        });
        labelLeft(card, detail.name, 380, 24, Palette.gold, -146, 20);
        labelLeft(card, caption, 380, 21, Palette.text, -146, -18);
        const op = card.addComponent(UIOpacity);
        op.opacity = 255;
        if (!this.sessionFacade.state.settings.reduceMotion) {
            card.setPosition(-44, -96, 0);
            tween(card).to(0.14, { position: new Vec3(0, -96, 0) }).start();
        }
        this.delay(1150, () => {
            if (this.cutInNode !== card || !card.isValid) return;
            if (this.sessionFacade?.state.settings.reduceMotion) {
                card.destroy();
                this.cutInNode = null;
                return;
            }
            tween(op).to(0.22, { opacity: 0 }).call(() => {
                if (card.isValid) card.destroy();
                if (this.cutInNode === card) this.cutInNode = null;
            }).start();
        });
    }

    private refreshCharge(): void {
        if (!this.session || !this.chargeNode || !this.chargeLabel || !this.chargeBar) return;
        const charging = this.session.view().units.find((u) => u.charge);
        if (!charging || !charging.charge) {
            this.chargeNode.active = false;
            if (this.chargeWasActive) {
                // 窗口只关一次：打断了说「已打断」，错过了说「招式已释放」。
                this.chargeWasActive = false;
                this.chargeKey = '';
                const interrupted = this.chargeOutcome === 'interrupted';
                this.chargeOutcome = '';
                if (interrupted) {
                    this.hideBattleHint();
                    this.audio?.sfx('skill');
                    this.spawnInterruptFx();
                }
                if (!interrupted && !this.breakText) this.showBattleHint('招式已释放');
                this.breakText = '';
            }
            return;
        }
        this.chargeWasActive = true;
        this.chargeNode.active = true;
        const charge = charging.charge;
        const key = `${charging.uid}:${charge.releaseTick}`;
        if (key !== this.chargeKey) {
            this.chargeKey = key;
            this.chargeDuration = Math.max(1, charge.remainingTicks);
            this.chargeOutcome = '';
        }
        const ratio = Math.max(0, Math.min(1, charge.remainingTicks / this.chargeDuration));
        fillRect(this.chargeBar, Palette.crit, 516 * ratio);
        this.chargeLabel.string = `${this.unitBoxes.get(charging.uid)?.unitName ?? '敌将'} · ${charge.skillName} · ${Math.ceil(charge.remainingTicks / 30)} 秒`;
        this.chargeLabel.color = Color.WHITE;
    }

    private cast(uid: string, skillId: string, targetUids?: string[]): void {
        const session = this.session;
        if (!session || session.over) {
            return;
        }
        const skill = this.skillButtons.find((b) => b.uid === uid && b.skillId === skillId)?.skill;
        const targets = targetUids && targetUids.length > 0 ? targetUids : undefined;
        const cmd: BattleCommand = { uid, skillId, ...(targets ? { targetUids: targets } : {}) };
        const inChargeWindow = targets
            ? session.view().units.some((u) => targets.includes(u.uid) && u.charge)
            : session.view().units.some((u) => u.charge);
        const immediate = Boolean(skill && hasInterrupt(skill) && inChargeWindow && targets);
        const issued = immediate ? { ...cmd, immediate: true } : cmd;
        const result: CommandResult = session.command(issued);
        if (result.ok) {
            if (immediate && !session.view().units.some((u) => targets?.includes(u.uid) && u.charge)) {
                // 真的打断了 Boss 蓄力，「蓄力可打断」这一步才算学会。
                this.sessionFacade?.ackGuide('battleCharge');
                this.chargeOutcome = 'interrupted';
            }
            this.audio?.sfx('click');
            this.timeline.push({ ...issued, tick: session.tick });
            // 客户端自行倒计时：手动技释放后按冷却 tick 数记就绪时间点（不依赖引擎状态）
            const btn = this.skillButtons.find((b) => b.uid === uid && b.skillId === skillId);
            if (btn && btn.cooldownTicks > 0) {
                this.cooldownReadyAt.set(`${uid}:${skillId}`, session.tick + btn.cooldownTicks);
            }
        } else {
            uiManager.toast(rejectionText(result.reason));
        }
    }

    private refreshBars(): void {
        if (this.marked) {
            const left = this.marked.until - this.session!.tick;
            if (left <= 0) { this.marked.tag.destroy(); this.marked = null; }
            else this.marked.text.string = '斩 · ' + (Math.ceil(left / 3) / 10).toFixed(1) + '秒';
        }
        this.refreshCharge();
        const view = this.session!.view();
        for (const unit of view.units) {
            this.unitBoxes.get(unit.uid)?.refresh(unit, this.eventTypes.get(unit.uid), view.focusUid === unit.uid);
            const slot = this.allySlots.get(unit.uid);
            if (!slot) continue;
            const health = Math.max(0, Math.min(1, unit.hp / slot.maxHp));
            const energy = Math.max(0, Math.min(1, unit.energy / 1000));
            if (slot.lastHp !== health) {
                fillRect(slot.hp, health <= 0.25 ? Palette.crit : Palette.hp, slot.barW * health);
                slot.lastHp = health;
            }
            if (slot.lastEnergy !== energy) {
                fillRect(slot.energy, Palette.gold, slot.barW * energy);
                slot.lastEnergy = energy;
            }
            const status = unit.downed ? '伤' : !unit.alive ? '倒' : '';
            if (slot.status.string !== status) slot.status.string = status;
            if (slot.status.node.parent) slot.status.node.parent.active = status.length > 0;
        }
        // 顶中集火大血条实时同步当前集火目标（若未手选则自动取血量最高的存活敌人）。
        const focusTarget = (view.focusUid ? view.units.find((u) => u.uid === view.focusUid && u.alive && this.unitBoxes.has(u.uid)) : null)
            ?? view.units.filter((u) => this.unitBoxes.has(u.uid) && u.alive).sort((a, b) => b.hp - a.hp)[0]
            ?? null;
        if (this.focusLabel) {
            const box = focusTarget ? this.unitBoxes.get(focusTarget.uid) : null;
            this.focusLabel.string = box ? `◎ ${box.unitName}` : '战场清剿中';
        }
        if (this.focusHpBar && this.focusHpText) {
            if (focusTarget) {
                const maxHp = Math.max(1, this.initData?.enemies.find((e) => e.uid === focusTarget.uid)?.stats.hp ?? focusTarget.hp);
                const ratio = Math.max(0, Math.min(1, focusTarget.hp / maxHp));
                fillRect(this.focusHpBar, Palette.hpEnemy, 320 * ratio);
                this.focusHpText.string = `${focusTarget.hp} / ${maxHp}`;
            } else {
                fillRect(this.focusHpBar, Palette.hpEnemy, 0);
                this.focusHpText.string = '0 / 0';
            }
        }
        if (this.focusReason) {
            this.focusReason.string = this.pauseReason();
            this.focusReason.color = this.focusReason.string ? Palette.gold : Palette.dim;
        }
    }

    private refreshSkillButtons(): void {
        const view = this.session!.view();
        const tick = this.session!.tick;
        const chargeOpen = view.units.some((u) => u.charge);
        for (const btn of this.skillButtons) {
            const unit = view.units.find((u) => u.uid === btn.uid);
            if (!unit || !unit.alive) {
                btn.status.string = '已阵亡';
                fillRect(btn.node, Palette.bg);
                continue;
            }
            // 冷却以引擎数据为权威（打断等情况引擎会调整）；view 未带 cooldowns 时退回客户端自计时
            let remaining: number;
            if (unit.cooldowns && unit.cooldowns[btn.skillId] !== undefined) {
                remaining = Math.max(0, unit.cooldowns[btn.skillId]);
            } else {
                const readyAt = this.cooldownReadyAt.get(`${btn.uid}:${btn.skillId}`);
                remaining = readyAt !== undefined ? Math.max(0, readyAt - tick) : 0;
            }
            if (remaining > 0) {
                // 冷却中：压暗按钮并显示剩余秒数（30 tick = 1 秒）
                fillRect(btn.node, COOLDOWN_DIM);
                btn.status.string = `冷却 ${Math.ceil(remaining / 30)}s`;
                continue;
            }
            fillRect(btn.node, Palette.panel);
            const cost = this.manualCost.get(btn.skillId) ?? 0;
            if (unit.energy >= cost) {
                btn.status.string = '可释放';
                btn.status.color = Palette.heal;
            } else {
                btn.status.string = `能量 ${unit.energy}`;
                btn.status.color = Palette.dim;
            }
            // 蓄力窗口外：打断技只当普通伤害用，状态写清楚，别让玩家以为按了没用。
            if (!chargeOpen && hasInterrupt(btn.skill)) {
                btn.status.string = NON_CHARGE_STATUS;
                btn.status.color = Palette.dim;
            }
        }
    }

    /**
     * 在归属单位旁边飘一条战斗数字（伤害 / 治疗）。场上最多 24 条，多了丢弃保帧率。
     *
     * <p>敌人数字贴人物、我方数字贴底栏头像，并带一个指向归属的小箭头：
     * 先前只按 x 对齐，又和选目标提示挤在同一条 y 上，密集战斗里分不清是谁挨打。
     */
    private floatText(unitUid: string, text: string, color: Color): void {
        if (this.activeFloats >= 24) {
            return;
        }
        const box = this.unitBoxes.get(unitUid);
        const slot = this.allySlots.get(unitUid);
        if (!box && !slot) return;
        // 我方两路交错：锚定在对应武将头像上方，一眼看清谁掉血；用高对比描边字替代灰底胶囊。
        const lane = slot ? (slot.index % 2) * 24 : 0;
        const floatW = box ? 136 : 116;
        const node = make(`float:${unitUid}`, this.root, floatW, 42,
            box?.x ?? slot!.x,
            box ? box.y + 56 : this.bottomBarY + 114 + lane);
        const previous = this.root.children.filter((child) => child.name === node.name && child !== node);
        for (const child of previous) child.active = false;
        const opacity = node.addComponent(UIOpacity);
        const l = label(node, text, 28, color, 0, 2);
        l.enableOutline = true;
        l.outlineColor = new Color(18, 14, 10, 240);
        l.outlineWidth = 3;
        this.activeFloats += 1;
        // 位移走节点补间；淡出走 UIOpacity 自己的补间，两条并行，结束后统一销毁
        if (!this.sessionFacade?.state.settings.reduceMotion) {
            tween(node).by(0.65, { position: new Vec3(0, 56, 0) }).start();
        }
        tween(opacity)
            // Cocos 3.x 的补间没有 to(..., { delay }) 这个选项，延迟要用 delay() 单独排。
            .delay(0.47)
            .to(0.18, { opacity: 0 })
            .call(() => {
                this.activeFloats -= 1;
                node.destroy();
            })
            .start();
    }

    // 同一目标多段伤害只播一次局部演出。数字开关与减少动态效果分别生效。
    private impact(uid: string, hit: BattleDamageEventData | null, blocked: boolean): void {
        const box = this.unitBoxes.get(uid);
        const slot = this.allySlots.get(uid);
        if (!box && !slot) return;
        const key = 'impact:' + uid;
        if (this.root.getChildByName(key)) return;
        const x = box?.x ?? slot!.x;
        const y = box ? box.y + 18 : this.bottomBarY + 52;
        if (!hit) {
            if (slot) this.spawnHealFx(x, y);
            return;
        }
        if (!blocked && box && hit.kind === 'attack') {
            this.spawnSlashFx(x, y);
            return;
        }
        const fx = make(key, this.root, 108, 108, x, y);
        const g = fx.addComponent(Graphics);
        g.strokeColor = blocked ? new Color(120, 219, 255, 245)
            : hit.kind === 'dot' ? new Color(195, 142, 245, 235)
            : slot ? new Color(250, 96, 64, 240) : Palette.gold;
        g.lineWidth = 4;
        if (blocked) {
            g.moveTo(0, 42); g.lineTo(35, 29); g.lineTo(29, -16);
            g.lineTo(0, -41); g.lineTo(-29, -16); g.lineTo(-35, 29); g.close();
        } else {
            g.circle(0, 0, 29);
            for (let i = 0; i < 8; i++) {
                const a = i * Math.PI / 4;
                g.moveTo(34 * Math.cos(a), 34 * Math.sin(a));
                g.lineTo(46 * Math.cos(a), 46 * Math.sin(a));
            }
        }
        g.stroke();
        const opacity = fx.addComponent(UIOpacity);
        const end = box ? 1.48 : 1;
        fx.setScale(0.6, 0.6, 1);
        tween(fx).to(0.22, { scale: new Vec3(end, end, 1) }).start();
        tween(opacity).delay(0.08).to(0.18, { opacity: 0 })
            .call(() => { if (fx.isValid) fx.destroy(); }).start();
    }

    /** 命中斩击弧光 + 火星：纯 Graphics 零贴图，仅作用于受击敌人位置，不震屏。 */
    private spawnSlashFx(x: number, y: number): void {
        if (!this.root || !this.root.isValid) return;
        const fx = make('fx-slash', this.root, 150, 150, x, y);
        const g = fx.addComponent(Graphics);
        const flip = (Math.floor(Date.now() / 120) % 2 === 0) ? 1 : -1;
        // 外层暖金弧光
        g.lineWidth = 7;
        g.strokeColor = new Color(245, 202, 108, 220);
        g.moveTo(-54 * flip, -38);
        g.quadraticCurveTo(6 * flip, 12, 58 * flip, 44);
        g.stroke();
        // 内层象牙白刃心
        g.lineWidth = 3;
        g.strokeColor = new Color(255, 248, 224, 245);
        g.moveTo(-46 * flip, -32);
        g.quadraticCurveTo(4 * flip, 10, 50 * flip, 38);
        g.stroke();
        // 受击火星短射线
        g.lineWidth = 2.5;
        g.strokeColor = new Color(255, 218, 128, 225);
        const sparks: Array<[number, number, number, number]> = [
            [-14, 18, -32, 34],
            [18, -12, 38, -26],
            [8, 22, 16, 42],
            [-22, -10, -40, -18],
        ];
        for (const [x1, y1, x2, y2] of sparks) {
            g.moveTo(x1 * flip, y1);
            g.lineTo(x2 * flip, y2);
        }
        g.stroke();

        fx.setScale(0.72, 0.72, 1);
        const op = fx.addComponent(UIOpacity);
        op.opacity = 240;
        tween(fx).to(0.22, { scale: new Vec3(1.16, 1.16, 1) }).start();
        tween(op)
            .delay(0.06)
            .to(0.18, { opacity: 0 })
            .call(() => { if (fx.isValid) fx.destroy(); })
            .start();
    }

    /** 治疗翠绿光柱 + 升腾环纹：贴在受治疗武将头像槽上方，0.45s 柔和淡出。 */
    private spawnHealFx(x: number, y: number): void {
        if (!this.root || !this.root.isValid) return;
        const fx = make('fx-heal', this.root, 96, 110, x, y);
        const g = fx.addComponent(Graphics);
        g.fillColor = new Color(110, 230, 145, 58);
        g.roundRect(-24, -36, 48, 72, 12);
        g.fill();
        g.lineWidth = 2.5;
        g.strokeColor = new Color(152, 248, 178, 215);
        g.circle(0, -4, 22);
        g.stroke();
        g.lineWidth = 3;
        g.strokeColor = new Color(210, 255, 220, 235);
        g.moveTo(-8, -4); g.lineTo(8, -4);
        g.moveTo(0, -12); g.lineTo(0, 4);
        g.stroke();

        const op = fx.addComponent(UIOpacity);
        op.opacity = 225;
        tween(fx).by(0.45, { position: new Vec3(0, 26, 0) }).start();
        tween(op)
            .delay(0.14)
            .to(0.31, { opacity: 0 })
            .call(() => { if (fx.isValid) fx.destroy(); })
            .start();
    }

    /** 打断 Boss 蓄力时的金色破招环 + 居中大字提示（不震屏，遵循 reduceMotion）。 */
    private spawnInterruptFx(): void {
        if (!this.root || !this.root.isValid) return;
        const fx = make('fx-interrupt', this.root, 360, 120, 0, 210);
        const g = fx.addComponent(Graphics);
        g.lineWidth = 4;
        g.strokeColor = new Color(246, 206, 112, 235);
        g.circle(0, 0, 56);
        g.stroke();
        g.lineWidth = 2;
        g.strokeColor = new Color(255, 240, 186, 180);
        g.circle(0, 0, 74);
        g.stroke();
        const banner = roundRect(fx, 530, 52, Radius.card, ThemeColors.hudSurface, 0, 0);
        label(banner, this.breakText || '破招 · 打断成功', 24, Palette.jade, 0, 0);

        const op = fx.addComponent(UIOpacity);
        op.opacity = 255;
        if (!this.sessionFacade?.state.settings.reduceMotion) {
            fx.setScale(0.76, 0.76, 1);
            tween(fx)
                .to(0.16, { scale: new Vec3(1.08, 1.08, 1) })
                .to(0.12, { scale: new Vec3(1.0, 1.0, 1) })
                .start();
        }
        tween(op)
            .delay(1.45)
            .to(0.28, { opacity: 0 })
            .call(() => { if (fx.isValid) fx.destroy(); })
            .start();
    }

    /** 战斗结束：结算 + 结果面板。settle 幂等，重复结算不会重复发奖。 */
    private finish(result?: BattleSummary): void {
        this.hideBattleHint();
        this.settledAt = Date.now();
        const summary = result ?? this.session!.summary!;
        this.ticker?.stop();
        this.audio?.sfx(summary.outcome === 'win' ? 'victory' : 'defeat');
        const previousStories = this.sessionFacade!.state.signatureUnlocks;
        const settled = this.battleSource === 'tower'
            ? { ok: true as const, value: { duplicate: false, score: undefined } }
            : this.sessionFacade!.settleBattle(this.settlementKey, summary, this.timeline);
        const settledTower = this.battleSource === 'tower'
            ? this.sessionFacade!.settleTowerBattle(this.settlementKey, summary, this.timeline)
            : null;
        const win = summary.outcome === 'win';
        const completed = this.sessionFacade!.state.signatureUnlocks.find(id => !previousStories.includes(id));
        if (completed) uiManager.toast('《' + completed.replace(/^story:/, '') + '》完成 · 专属装备剧情条件已达成');
        const mainObjectiveDone = win && settled.ok && settled.value.objectiveDone === true;
        const returnedToCity = this.battleSource !== 'tower' && !this.sessionFacade!.state.expedition;
        const leave = () => {
            this.teardown();
            this.nav!.back();
            if (returnedToCity) this.nav!.back();
        };
        const score = settled.ok ? settled.value.score : undefined;
        if (settledTower && !settledTower.ok) {
            uiManager.toast(`塔战结算失败：${settledTower.message}`);
        }

        if (this.marked) { this.marked.tag.destroy(); this.marked = null; }
        if (this.chargeNode) this.chargeNode.active = false;
        const replay = this.initData && settled.ok && (!settledTower || settledTower.ok)
            ? rehearse(this.initData, this.timeline) : null;
        const verified = replay?.summary.checksum === summary.checksum ? replay : null;
        const highlight = this.initData && verified ? spotlight(this.initData, verified, this.before.expedition?.mapId) : undefined;
        const panelHeight = mainObjectiveDone ? 620 : win ? 534 : highlight ? 896 : 760;
        const size = pageSize(this.root);
        const backdrop = rect(this.root, size.w, Math.max(size.h, 2400), ThemeColors.modalMask, 0, 0, 'battle-result-mask');
        backdrop.addComponent(BlockInputEvents);
        const node = make('over', backdrop, 700, panelHeight, 0, 0);
        this.overNode = node;
        roundRect(node, 700, panelHeight, Radius.sheet, Palette.panel);
        const towerClear = settledTower?.ok && settledTower.value.unlockedNext !== null;
        label(node, towerClear ? '第 ' + this.before.tower.floorRun?.floor + ' 层通关' : win ? '胜 利' : summary.outcome === 'timeout' ? '超 时' : '战 败', 52, win ? Palette.gold : Palette.hpEnemy, 0, 100);
        const downAtEnd = this.initData?.allies.filter(u => summary.downedAtEnd?.includes(u.uid)).length ?? 0;
        label(node, `剩余生命 ${Math.round(summary.allyHpPermille / 10)}% · 在场 ${summary.allyAlive - downAtEnd} 人 · ${Math.round(summary.ticks / 30)} 秒`, 24, Palette.text, 0, 20);
        if (!mainObjectiveDone && score !== undefined) {
            label(node, `Boss 挑战分 ${score}`, 26, Palette.gold, 0, -30);
        }
        const stats = summary.unitStats ?? [];
        const mine = stats.filter((s) => s.side === 'ally');
        const damage = mine.reduce((sum, s) => sum + s.damageDealt, 0);
        const healing = mine.reduce((sum, s) => sum + s.healingDone, 0);
        const downs = mine.reduce((sum,u)=>sum+u.downedCount,0);
        const fallen = (this.initData?.enemies ?? []).filter(u=>summary.downedAtEnd?.includes(u.uid)).length;
        if (!mainObjectiveDone) label(node, `输出 ${damage} · 治疗 ${healing} · 我方倒地 ${downs} 次 · 击倒敌军 ${fallen} 人`, 20, Palette.text, 0, -58);
        let inspecting = false;
        if (highlight) {
            const y = mainObjectiveDone ? -40 : win ? 191 : 403;
            button(node, highlight.text + '  ›', 608, 54, 0, y, () => {
                inspecting = true;
                this.nav!.openHeroDetail({ heroUid: highlight.uid });
            }, Palette.panelLight, 22);
        }
        if (this.initData && mine.length && !(mainObjectiveDone && highlight)) {
            const allies = this.initData.allies;
            const top = mine.slice().sort((a,b) => b.damageDealt - a.damageDealt).slice(0,2);
            const names = top.map(s => (allies.find(a => a.uid === s.uid)?.name ?? '武将') + ' ' + s.damageDealt);
            label(node, names.join('  ·  '), 19, Palette.dim, 0, mainObjectiveDone ? -40 : 57);
        }
        if (verified && this.initData) {
            const usage = tacticReport(this.initData, verified.events);
            const effects = Array.from(usage.activity, ([key,n]) => links[key].name + n).join('  ');
            const name = styles[this.initData.allies[0]?.arrayStyle ?? 'plain'].name;
            label(node, `${name}  ·  克敌 ${usage.dealt}  受克 ${usage.taken}${effects ? '  ·  ' + effects : ''}`,
                20, Palette.jade, 0, mainObjectiveDone ? 247 : -91);
        }
        if (mainObjectiveDone && this.initData) {
            const preview = this.sessionFacade!.previewRewardReturn();
            if (preview.ok) {
                const loot = Object.entries(preview.value.gained).map(([k,n]) => resourceName(k) + n);
                const overflow = Object.keys(preview.value.overflow).length > 0;
                label(node, overflow ? '仓库将满 · 回城前请确认溢出明细' : '回城可入仓 · ' + (loot.join('  ') || '暂无新增物资'),
                    19, overflow ? Palette.hpEnemy : Palette.text, 0, 192);
            }
        }
        if (!win) {
            const init = this.initData;
            if (init && settled.ok && (!settledTower || settledTower.ok)) {
                if (verified) {
                    const report = battleReview(init, verified);
                    const history = lastAttempts.get(this.sessionFacade!) ?? new Map();
                    const key = this.encounterKey + '/' + init.enemies.map(u=>u.uid).join(',');
                    const previous = history.get(key);
                    history.set(key, {downs: report.downs, damage: report.damage});
                    lastAttempts.set(this.sessionFacade!, history);
                    label(node, report.first ? `最先倒地 · ${report.first}  ${report.firstHit ? '最后受击 ' + report.firstHit : ''}` : '全员坚持到战斗结束',
                        24, Palette.gold, 0, 280);
                    label(node, report.biggest ? `最大受击 · ${report.victim} 受到${report.threat} ${report.biggest} 伤害`
                        : '未受到直接伤害', 20, Palette.text, 0, 234);
                    const health = formationHealth(this.sessionFacade!);
                    const current = this.sessionFacade!.state;
                    const subs = Object.values(current.heroes).filter(h => !h.injured && !current.formation.includes(h.uid)).length;
                    const camp = this.sessionFacade!.gridView();
                    const next = camp && camp.camps < camp.maxCamps ? '回地图可扎营' : subs ? '健康替补 ' + subs + ' 人'
                        : !health.ready && health.missing ? '到医帐查看救助' : '可去医帐疗伤';
                    if (health.wounded) label(node, `还缺草药 ${health.missing} 份 · 自然恢复全队约 ${Math.ceil(health.seconds / 60)} 分 · ${next}`,
                        19, Palette.dim, 0, 338);
                    const action = button(node, '战报与免费演练', 280, 54, 0, 176,
                        () => this.openRehearsal(init, report, previous), Palette.panelLight, 22);
                    this.skin.onto(action, 'btn-normal');
                } else label(node, '本场回放不一致，无法演练', 20, Palette.dim, 0, 220);
            } else label(node, '没有可用的战前记录', 20, Palette.dim, 0, 220);
            // 诊断基于战斗摘要，不是战力差：至少给出一条可执行的下一步。
            const tip = this.before.expedition?.mapId === 'map-02' && this.battleKind === 'boss'
                ? '可试换防具，或调整前排保护被点名的队友' : this.lastEnemyThreat || defeatDiagnosis(summary, this.battleKind);
            label(node, tip, 20, Palette.gold, 0, -124);
        }
        if (towerClear) {
            const gained = Object.entries(this.sessionFacade!.state.resources).map(([id, n]) => {
                const delta = n - this.before.resources[id as keyof typeof this.before.resources];
                return delta > 0 ? resourceName(id) + '+' + delta : '';
            }).filter(Boolean);
            label(node, gained.join('  ') || '本层已通关', 20, Palette.jade, 0, -22);
        }
        if (win && !settledTower && this.battleKind === 'battle') {
            // 普通战：简短奖励条 + 自动返回，不把统计面板拦在玩家面前。
            this.delay(1800, () => {
                if (!inspecting && this.overNode === node && node.isValid) {
                    leave();
                }
            });
        }
        if (mainObjectiveDone) {
            const mapId = this.before.expedition?.mapId;
            const jade = mapId && !this.before.maps[mapId]?.firstCleared && this.sessionFacade!.state.maps[mapId]?.firstCleared
                ? this.sessionFacade!.config.maps.find(m => m.id === mapId)?.weaponJade : undefined;
            label(node, jade ? '首通获得' + jade.name + ' · 回城后在「武将 → 装备 → 武器镶玉」使用'
                : '主目标已达成，离开地图时奖励与剩余粮草入仓。', 19, Palette.heal, 0, -118);
            this.skin.onto(button(node, '继续探索', 250, 58, -135, -174, () => {
                this.teardown();
                this.nav!.back();
            }, Palette.panelLight, 24), 'btn-normal');
            const returnWithLoot = (tower: boolean) => {
                // 玩家可自行去工坊比较，带奖回城不强制转页。
                offerRewardReturn(this.root, this.sessionFacade!, () => {
                    const nav = this.nav!;
                    this.teardown();
                    nav.back();
                    nav.back();
                    if (tower) nav.openTower();
                });
            };
            this.skin.onto(button(node, '带奖励回城', 250, 58, 135, -174,
                () => returnWithLoot(false), Palette.accent, 24), 'btn-primary');
            if (this.sessionFacade!.getTowerView().unlocked) {
                this.skin.onto(button(node, '带奖励去试炼塔', 352, 50, 0, -245,
                    () => returnWithLoot(true), Palette.panelLight, 22), 'btn-normal');
            }
        } else {
            const next = button(node, returnedToCity ? '返回城池' : towerClear ? '返回试炼塔' : win ? '继续' : this.battleSource === 'tower' ? '返回塔页整备' : '返回地图再战',
                360, 60, 0, win ? -156 : -180, leave, Palette.accent, 26);
            this.skin.onto(next, 'btn-primary');
        }
        if (!win && this.battleSource === 'tower') {
            const entries: Array<[string, () => void]> = [
                ['调整编队并续打', () => this.nav!.openFormation()],
                ['调整战术', () => this.nav!.openTactics()],
                ['调整装备', () => this.nav!.openWarehouse()],
                ['查看机制', () => uiManager.toast(this.bossMechanicText())],
            ];
            const gap = 168;
            entries.forEach(([text, action], i) => {
                const x = -((entries.length - 1) * gap) / 2 + i * gap;
                const btn = button(node, text, 158, 54, x, -251, action, Palette.panelLight, 19);
                this.skin.onto(btn, 'btn-normal');
            });
        } else if (mainObjectiveDone) {
            // 主目标战后已有探索、回城与爬塔分流。
        } else if (!win && this.battleKind === 'boss') {
            const state = this.sessionFacade?.state;
            const wounded = state ? Object.values(state.heroes).filter((h) => (h.injured || 0) > 0).length : 0;
            if (returnedToCity && this.sessionFacade!.getTowerView().unlocked) {
                this.skin.onto(button(node, '先去试炼塔整备', 320, 50, 0, -318, () => {
                    const nav = this.nav!;
                    leave();
                    nav.openTower();
                }, Palette.panelLight, 21), 'btn-normal');
            }
            const entries: Array<[string, () => void]> = [
                ['换编队', () => this.nav!.openFormation()],
                ['调整当前队', () => this.nav!.openTactics()],
                ['查看 Boss 机制', () => uiManager.toast(this.bossMechanicText())],
                [`回城恢复（${wounded}人）`, () => this.nav!.openRecover()],
            ];
            const gap = 168;
            entries.forEach(([text, action], i) => {
                const x = -((entries.length - 1) * gap) / 2 + i * gap;
                const btn = button(node, text, 158, 54, x, -251, action, Palette.panelLight, 19);
                this.skin.onto(btn, 'btn-normal');
            });
        } else {
            const state = this.sessionFacade?.state;
            const wounded = state ? Object.values(state.heroes).filter((h) => (h.injured || 0) > 0).length : 0;
            if (wounded === 0) return;
            const detail = button(node, `恢复 · 重伤 ${wounded} 人`, 280, 52, 0, win ? -222 : -251, () => {
                uiManager.toast(this.woundedBrief());
                this.nav!.openRecover();
            }, Palette.panelLight, 20);
            this.skin.onto(detail, 'btn-normal');
        }
    }

    private openRehearsal(init: BattleInit, report: ReturnType<typeof battleReview>,
        previous?: {downs: number; damage: number}): void {
        const game = this.sessionFacade!;
        const size = pageSize(this.root);
        const panel = rect(this.root, size.w, Math.max(size.h, 2400), ThemeColors.modalMask, 0, 0, 'rehearsal');
        panel.addComponent(BlockInputEvents);
        roundRect(panel, 700, 810, Radius.sheet, Palette.panel);
        label(panel, '战报与免费演练', 30, Palette.gold, -102, 348);
        button(panel, '试换一件装备', 200, 54, 218, 348, () => {
            showGearTrial(this.root, game, this.before, init, this.timeline, (itemUid, previewHeroUid) => {
                panel.destroy();
                this.nav!.openEquipmentDetail({ itemUid, previewHeroUid, from: 'workshop' });
            });
        }, Palette.jade, 21);
        label(panel, `开盾 ${report.shields} 次 · 吸收 ${report.absorbed} · 有效治疗 ${report.healing}`, 22, Palette.text, 0, 284);
        const wounds = init.allies.reduce((n,u) => n + (game.state.heroes[u.uid]?.injured ?? 0), 0);
        label(panel, `追击 ${report.follow} 次 · 打断 ${report.interrupts} 次 · 敌方蓄力释放 ${report.missed} 次 · 伤 ${wounds} 层`,
            20, Palette.text, 0, 243);
        label(panel, `本次输出 ${report.damage} · 倒地 ${report.downs} 次`
            + (previous ? `　上次战败输出 ${previous.damage} · 倒地 ${previous.downs} 次` : ''), 20, Palette.dim, 0, 202);
        label(panel, '保留原指令与敌情，只调整一人的普攻目标', 21, Palette.gold, 0, 137);
        const choices = init.allies.filter(u => u.skills.some(s => s.auto === 'basicAttack'));
        let index = 0;
        let target: BattleAttackPreference | undefined;
        const who = label(panel, '', 25, Palette.text, 0, 77);
        const result = label(panel, '', 22, Palette.heal, 0, -70);
        const detail = label(panel, '', 20, Palette.text, 0, -112);
        const reset = () => {
            target = undefined;
            who.string = choices[index]?.name ?? '没有可调整的武将';
            result.string = '原方案 · 选择下方目标开始演练';
            detail.string = '演练不消耗粮草、草药，不改变伤势';
        };
        reset();
        const close = () => panel.destroy();
        button(panel, '关闭', 160, 56, 206, -325, close, Palette.panelLight, 22);
        if (!choices.length) return;
        button(panel, '换人', 120, 50, 216, 77, () => { index = (index + 1) % choices.length; reset(); }, Palette.panelLight, 21);
        const options = [['跟随集火','currentTarget'], ['优先后排','backEnemy'], ['优先残血','lowestHp']] as const;
        options.forEach(([name, preference], i) => {
            button(panel, name, 180, 54, (i - 1) * 205, 4, () => {
                target = preference;
                const trial = rehearse(init, this.timeline, {uid: choices[index].uid, target});
                const test = battleReview(init, trial);
                const outcome = trial.summary.outcome === 'win' ? '胜利' : trial.summary.outcome === 'lose' ? '战败' : '超时';
                result.string = `${name} · ${outcome} · 输出 ${test.damage} · 倒地 ${test.downs} 次`;
                const missed = test.rejected + this.timeline.filter(cmd => cmd.tick >= trial.summary.ticks).length;
                detail.string = `治疗 ${test.healing} · 打断 ${test.interrupts} 次 · 吸收 ${test.absorbed} · 未执行 ${missed} 条`;
            }, Palette.panelLight, 21);
        });
        const squads = game.state.squads;
        let squadIndex = Math.max(0, squads.findIndex(s => s.id === game.state.activeSquadId));
        const dest = label(panel, squads[squadIndex].name, 22, Palette.text, -95, -207);
        button(panel, '选择编队', 164, 50, 175, -207, () => {
            squadIndex = (squadIndex + 1) % squads.length;
            dest.string = squads[squadIndex].name;
        }, Palette.panelLight, 20);
        button(panel, '恢复原方案', 178, 56, -206, -325, reset, Palette.panelLight, 21);
        button(panel, '保存到编队', 184, 56, 0, -325, () => {
            if (!target) return uiManager.toast('请先试一个战术');
            const unit = choices[index];
            const basic = unit.skills.find(s => s.auto === 'basicAttack')!;
            const squad = game.state.squads.find(s => s.id === squads[squadIndex].id);
            if (!squad?.slots.includes(unit.uid)) return uiManager.toast('该武将不在所选编队');
            const rules = squad.tactics[unit.uid] ?? game.state.heroes[unit.uid].tactics ?? {};
            const saved = game.setSquadTactics(squad.id, unit.uid,
                {...rules, [basic.id]: {...rules[basic.id], target}}, 'preset');
            uiManager.toast(saved.ok ? `已保存到${squad.name}，下次出战生效` : saved.message);
        }, Palette.accent, 21);
    }

    private bossMechanicText(): string {
        const charge = this.initData?.enemies.find((spec) => spec.skills.some((s) => s.charge));
        return charge ? `${charge.name} 会蓄力，武将自动行动时会尝试破招。` : '优先保证前排防护和后排治疗。';
    }

    /** 战败面板只给可执行信息：谁重伤、差几份草药、从哪里继续。 */
    private woundedBrief(): string {
        const state = this.sessionFacade?.state;
        if (!state) return '';
        const wounded = Object.values(state.heroes).filter((h) => (h.injured || 0) > 0);
        const need = wounded.reduce((sum, h) => sum + (h.injured || 0), 0);
        return `重伤 ${wounded.length} 人 · 需草药 ${need} 份 · 现有 ${state.resources.herb || 0} 份`;
    }

    private teardown(): void {
        this.ticker?.stop();
        this.ticker = null;
        this.session = null;
        this.initData = null;
        if (this.cutInNode?.isValid) this.cutInNode.destroy();
        this.cutInNode = null;
        this.unitBoxes.clear();
        this.eventTypes.clear();
        this.markHinted = false;
        this.delayHinted = false;
        this.skillButtons = [];
        this.autoLabels.clear();
        this.autoButton = null;
        this.allySlots.clear();
        this.slotRings.clear();
        this.slotCarets.clear();
        this.cooldownReadyAt.clear();
        this.manualCost.clear();
        this.pendingTarget = null;
        this.manualPaused = false;
        this.autoTargetPaused = false;
        this.activeFloats = 0;
        this.chargeNode = null;
        this.chargeLabel = null;
        this.chargeBar = null;
        this.targetHint = null;
        this.focusReason = null;
        this.focusHpBar = null;
        this.focusHpText = null;
        this.skillOwnerLabel = null;
        this.speedLabel = null;
        this.pauseLabel = null;
        this.pausePanel = null;
        if (this.overNode && this.overNode.isValid) {
            this.overNode.destroy();
        }
        this.overNode = null;
        this.audio?.bgm('explore');
    }

    destroy(): void {
        this.teardown();
        this.skin.dispose();
        super.destroy();
    }
}

/**
 * 单位框：立绘按缩放锁在卡内，名字/血条/能量分三层。每帧 refresh 只改宽度。
 *
 * <p>旧版把 Spine 节点按骨架原始尺寸渲染(contentSize 控制不了)，立绘巨大倾斜盖住整屏；
 * 这里给骨架节点固定缩放，并把诊断读数收进一行小字，不再与名字/血条挤在一起。
 */
class UnitBox {
    readonly x: number;
    readonly y: number;
    readonly uid: string;
    readonly unitName: string;
    readonly node: Node;
    private hpBar: Node;
    private hpLabel: Label;
    private energyBar: Node;
    private nameLabel: Label;
    private focusRing: Node;
    private portrait: Node;
    /** 卡底（全身立绘接管后隐藏）。 */
    private card: Node;
    /** 脚下阴影（只有全身立绘才有）。 */
    private ground: Node;
    /** 铭牌：名字 + 血条 + 能量条。 */
    private plate: Node;
    private maxHp: number;
    private hpRatio = 1;
    private energyRatio = 1;
    private artNode: Node | null = null;
    /** 立绘基准缩放：Spine 用 0.42，静态图用 1。状态变化在这个基准上叠加。 */
    private baseScale = 1;
    /** 全身立绘的实际高度（有立绘时有效）。 */
    private standHeight = 0;
    private skeleton: sp.Skeleton | null = null;
    private currentAction = '';
    private lastEvent = '';
    private lastEventTick = 0;

    constructor(parent: Node, uid: string, name: string, maxHp: number, place: { x: number; y: number; scale: number },
                   private readonly onStand?: () => void, private readonly fittedHeight?: number) {
        this.uid = uid;
        this.unitName = name;
        this.maxHp = Math.max(1, maxHp);
        this.x = place.x;
        this.y = place.y;
        this.node = make(`unit:${uid}`, parent, 186, 176, place.x, place.y);
        if (place.scale !== 1) {
            this.node.setScale(place.scale, place.scale, 1);
        }
        // 无卡片底，敌人直接站进雪地场景：椭圆脚底阴影 + 透视椭圆集火光环。
        this.card = roundRect(this.node, 186, 176, Radius.card, new Color(20, 23, 28, 72));
        this.ground = make('ground-shadow', this.node, 180, 42, 0, STAND_GROUND_Y);
        const gg = this.ground.addComponent(Graphics);
        gg.fillColor = new Color(8, 10, 14, 145);
        gg.ellipse(0, 0, 82, 16);
        gg.fill();
        this.ground.active = true;
        this.portrait = make('portrait-window', this.node, 196, 196, 0, 20);
        // 铭牌紧贴脚底阴影下方，保持敌人上半身和兵器完整融入背景；底框包住血量数字与重伤状态。
        this.plate = make('unit-plate', this.node, 186, 80, 0, PLATE_Y - 50);
        roundRect(this.plate, 174, 76, Radius.chip, ThemeColors.hudSurface, 0, 0);
        this.nameLabel = label(this.plate, name, FontSize.S, Palette.text, 0, 22);
        rect(this.plate, 146, 8, ThemeColors.recessBg, 0, 3);
        rect(this.plate, 146, 4, ThemeColors.recessBg, 0, -7);
        this.hpBar = rect(this.plate, 146, 8, Palette.hpEnemy, 0, 3);
        this.energyBar = rect(this.plate, 146, 4, new Color(214, 152, 42, 255), 0, -7);
        this.hpLabel = label(this.plate, `${maxHp}`, FontSize.XS, Palette.dim, 0, -24);
        // 透视椭圆集火光环（落在脚底地面线，告别丑陋方框）。
        this.focusRing = make('focus-ring', this.node, 196, 52, 0, STAND_GROUND_Y);
        const fg = this.focusRing.addComponent(Graphics);
        fg.lineWidth = 3;
        fg.strokeColor = Palette.gold;
        fg.ellipse(0, 0, 88, 20);
        fg.stroke();
        fg.lineWidth = 1.5;
        fg.strokeColor = new Color(238, 140, 88, 190);
        fg.ellipse(0, 0, 74, 15);
        fg.stroke();
        this.focusRing.active = false;
    }

    /** 单位头顶在节点坐标系里的 y：有全身立绘按立绘算，否则按卡片顶算。 */
    headY(): number {
        return this.standHeight > 0 ? STAND_GROUND_Y + this.standHeight : 88;
    }

    /**
     * 异步挂立绘：先全身立绘（站在场景里），再 Spine，最后退静态 battle.png。
     *
     * <p>全身立绘优先是阶段 2 的要求：敌人要像站在雪地里，而不是装在卡片里。
     * 立绘没有就照旧走骨架，不影响其他地图。
     */
    mountArt(artId: string | number, assets: AssetRepo): void {
        if (!this.node.isValid) return;
        void assets.roleStandFrame(artId).then((stand) => {
            if (!this.node.isValid) return;
            if (stand) {
                const size = stand.originalSize;
                const scale = (this.fittedHeight ?? STAND_HEIGHT) / Math.max(1, size.height);
                const h = size.height * scale;
                // 脚底对齐地面线（影子就在这条线上），人物才像站在地上。
                this.artNode = attachSprite(this.node, stand, size.width * scale, h, 'art-stand',
                    0, STAND_GROUND_Y + h / 2);
                this.artNode.setSiblingIndex(1);
                this.baseScale = 1;
                // 立绘接管：卡片退场，保留脚底阴影与透视椭圆集火环。
                this.card.active = false;
                this.portrait.active = false;
                this.ground.active = true;
                this.plate.setPosition(0, this.fittedHeight ? -78 : PLATE_Y - 56);
                this.standHeight = h;
                this.onStand?.();
                return;
            }
            this.mountSpineOrFallback(artId, assets);
        });
    }

    /** 没有全身立绘时的老路径：Spine 优先，失败退静态 battle.png。 */
    private mountSpineOrFallback(artId: string | number, assets: AssetRepo): void {
        if (!this.node.isValid) return;
        void spineDataOf(artId).then((data) => {
            if (!this.node.isValid) return;
            if (data && hasSpine(artId)) {
                const n = new Node('art-spine');
                n.layer = this.node.layer;
                n.addComponent(UITransform).setContentSize(96, 96);
                // 去掉小方窗裁切，让 Spine 敌兵直接立于地面线之上（脚底与阴影对齐）。
                n.setScale(0.38, 0.38, 1);
                n.setPosition(0, STAND_GROUND_Y, 0);
                this.baseScale = 0.38;
                const sk = n.addComponent(sp.Skeleton);
                sk.premultipliedAlpha = false;
                sk.skeletonData = data;
                sk.setSkin('default');
                sk.setAnimation(0, SPINE_ACTIONS[0], true);
                this.node.addChild(n);
                n.setSiblingIndex(2);
                this.card.active = false;
                this.portrait.active = false;
                this.ground.active = true;
                this.skeleton = sk;
                this.artNode = n;
                this.standHeight = 200;
                this.onStand?.();
                return;
            }
            void assets.roleBattleFrame(artId).then((frame) => {
                if (!this.node.isValid || !frame) return;
                const size = frame.originalSize;
                const scale = Math.min(200 / Math.max(1, size.width), 220 / Math.max(1, size.height));
                const height = size.height * scale;
                this.artNode = attachSprite(this.node, frame, size.width * scale, height, 'art-portrait',
                    0, STAND_GROUND_Y + height / 2);
                this.artNode.setSiblingIndex(2);
                this.card.active = false;
                this.portrait.active = false;
                this.ground.active = true;
                this.standHeight = height;
                this.onStand?.();
            });
        });
    }

    refresh(unit: BattleUnitView, eventType: string | undefined, focused: boolean): void {
        this.focusRing.active = focused && unit.alive;
        const ratio = Math.max(0, Math.min(1, unit.hp / this.maxHp));
        const energy = Math.max(0, Math.min(1, unit.energy / 1000));
        if (ratio !== this.hpRatio) {
            fillRect(this.hpBar, Palette.hpEnemy, 146 * ratio);
            this.hpRatio = ratio;
        }
        if (energy !== this.energyRatio) {
            fillRect(this.energyBar, Palette.gold, 146 * energy);
            this.energyRatio = energy;
        }
        if (eventType && eventType !== this.lastEvent) {
            this.lastEvent = eventType;
            this.lastEventTick = Date.now();
            if (eventType === 'attack' || eventType === 'skill') this.play('attack');
            else if (eventType === 'heal' || eventType === 'shield') this.play('skill');
            else if (eventType === 'damage') this.play('hit');
        }
        if (this.lastEvent && Date.now() - this.lastEventTick > 800) {
            this.lastEvent = '';
            this.play('idle');
        }
        if (unit.downed || !unit.alive) {
            this.hpLabel.string = unit.downed ? '重伤·无法行动' : '阵亡';
            this.hpLabel.color = unit.downed ? Palette.accent : Palette.dead;
            this.nameLabel.color = unit.downed ? Palette.accent : Palette.dead;
            // 保持原比例淡灰半透，不再把倒地敌人压扁成矮胖子。
            if (this.artNode) {
                this.artNode.setScale(this.baseScale, this.baseScale, 1);
                const op = this.artNode.getComponent(UIOpacity) ?? this.artNode.addComponent(UIOpacity);
                op.opacity = 96;
            }
        } else {
            this.hpLabel.string = `${unit.hp}/${this.maxHp}`;
            this.hpLabel.color = Palette.dim;
            this.nameLabel.color = Palette.gold;
            if (this.artNode) {
                this.artNode.setScale(this.baseScale, this.baseScale, 1);
                const op = this.artNode.getComponent(UIOpacity);
                if (op) op.opacity = 255;
            }
        }
    }

    private play(action: string): void {
        if (!this.skeleton || !this.node.isValid || this.currentAction === action) return;
        this.currentAction = action;
        this.skeleton.setAnimation(0, action, action === 'idle');
    }
}

/** 技能是否要求玩家手动选目标：敌向单体技能走「先技能、再目标」。 */
function needsTargetSelection(skill: BattleSkillSpec): boolean {
    if (!skill.manual) return false;
    if (skill.target && skill.target !== 'currentTarget') return false;
    return skill.effects.some((effect) => ['damage', 'defDown', 'dot', 'ailment', 'delayDamage'].includes(effect.type));
}

/** 技能是否带打断标签（蓄力窗口内可插队）。 */
function hasInterrupt(skill: BattleSkillSpec): boolean {
    return skill.effects.some((effect) => effect.type === 'interruptCharge');
}

/** 把引擎拒绝原因翻成玩家能操作的提示，不再静默忽略。 */
function rejectionText(reason: CommandRejection): string {
    const map: Record<CommandRejection, string> = {
        over: '战斗已结束',
        'unknown-unit': '武将不在场',
        'enemy-unit': '不能操作敌方单位',
        'unknown-skill': '技能不存在',
        'not-manual': '该技能不能手动释放',
        dead: '武将已阵亡或重伤',
        energy: '能量不足',
        cooldown: '冷却中',
        target: '目标不合法',
        'no-charge': '非蓄力窗口 / 技能无打断效果',
        queued: '已有技能排队，等待下次行动',
    };
    return map[reason] ?? '技能暂不可用';
}

/** P4-5：基于摘要的战败诊断，至少给出一条可执行的下一步。 */
function defeatDiagnosis(summary: BattleSummary, kind: 'battle' | 'elite' | 'boss'): string {
    const stats = (summary.unitStats ?? []).filter((s) => s.side === 'ally');
    const damage = stats.reduce((sum, s) => sum + s.damageDealt, 0);
    const healing = stats.reduce((sum, s) => sum + s.healingDone, 0);
    const downs = stats.reduce((sum,u)=>sum+u.downedCount,0);
    const seconds = Math.round(summary.ticks / 30);
    if (summary.outcome === 'timeout' || damage < seconds * 8) return '输出不足：考虑换高输出武将或提升装备';
    if (healing < damage / 8 || downs > 0) return '治疗不足：增加治疗/护盾或回城恢复伤兵';
    if (kind === 'boss') return '可用一键布阵调整前排和协同';
    return '速度不适配：调整出手顺序与目标偏好';
}

/** 配置表里按英雄 id 查立绘键，头像条与单位卡共用。 */
function configArtId(config: import('../domain').DomainConfig, heroId: string): string | undefined {
    return config.heroes.find((h) => h.id === heroId)?.artId;
}

/** 按章节地貌切换四套战斗背景：寒雪(1-2)/水寨(3,6)/火城(4-5)/毒林星台(7-8)。 */
function battleBgForMap(mapId?: string): string {
    if (mapId === 'map-03' || mapId === 'map-06') return 'bg-battle-water';
    if (mapId === 'map-04' || mapId === 'map-05') return 'bg-battle-fire';
    if (mapId === 'map-07' || mapId === 'map-08') return 'bg-battle-jungle';
    return 'bg-battle-ground';
}

/** 每帧回调的挂具：UIBase 不是组件，借一个挂在 root 上的空组件拿 update。 */
class BattleTicker extends Component {
    private cb: ((dt: number) => void) | null = null;

    static attach(node: Node, cb: (dt: number) => void): BattleTicker {
        const t = node.addComponent(BattleTicker);
        t.cb = cb;
        return t;
    }

    update(dt: number): void {
        if (this.cb) this.cb(dt);
    }

    stop(): void {
        this.cb = null;
    }
}
