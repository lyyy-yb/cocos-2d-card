import { Color, Component, EventTouch, Label, Node, UITransform, UIOpacity, Vec3, tween } from 'cc';
import type { BattleCommand, BattleInit, BattleSession, BattleSkillSpec, BattleSummary, BattleUnitView, CommandRejection, CommandResult, TimedCommand } from '../contract/battle';
import { battleEngine } from '../domain/battle';
import type { PageParams } from './page';
import type { BattlePageParams } from '../contract/routes';
import { button, clear, fillRect, label, make, Palette, rect } from '../../ui/Ui';
import { UIBase } from '../../ui/framework/UIBase';
import { uiManager } from '../../ui/framework/UIManager';
import { Skin } from './skin';
import { AssetRepo, attachSprite } from '../../core/AssetRepo';
import { hasSpine, preloadSpineBundle, spineDataOf, SPINE_ACTIONS } from '../../core/SpineRepo';
import { sp } from 'cc';

/** 伤害/治疗飘字颜色。 */
const FLOAT_ENEMY_DAMAGE = new Color(255, 224, 130, 255); // 打敌人：金黄
const FLOAT_ALLY_DAMAGE = new Color(255, 118, 100, 255);  // 我方挨打：红
const FLOAT_HEAL = new Color(110, 230, 120, 255);
const COOLDOWN_DIM = new Color(24, 26, 33, 175);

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
    private autoNodes = new Map<string, Node>();
    private targetHint: Label | null = null;
    private chargeNode: Node | null = null;
    private chargeLabel: Label | null = null;
    private chargeBar: Node | null = null;
    private speedLabel: Label | null = null;
    private pauseLabel: Label | null = null;
    private paused = false;
    private manualPaused = false;
    private autoTaught = false;
    private firstChargeSeen = false;
    /** P7：是否已经提示过「点敌人集火」；引导状态本身落档，这里只管本次战斗。 */
    private focusTaught = false;
    /** 当前集火目标：敌人框描边、技能按钮默认目标共用这份 UI 状态。 */

    init(params: unknown): void {
        const p = params as PageParams & BattlePageParams;
        this.audio = p.audio;
        this.nav = p.nav;
        this.sessionFacade = p.session;
        this.settlementKey = p.settlementKey;
        this.battleSource = p.source ?? 'expedition';
        this.battleKind = p.kind ?? 'battle';
        this.timeline = [];
        this.eventTypes.clear();
        this.speed = p.session.state.settings.defaultBattleSpeed;
        this.accum = 0;
        this.pendingTarget = null;
        this.paused = false;
        this.manualPaused = false;
        this.autoTaught = false;
        this.firstChargeSeen = false;
        this.focusTaught = false;
        this.manualCost.clear();
        this.cooldownReadyAt.clear();
        this.autoLabels.clear();
        this.autoNodes.clear();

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
        const bg = rect(this.root, 750, 1334, Palette.bg);
        // 战场底用野地图，暗色不抢单位框与飘字
        this.skin.onto(bg, 'bg-field');
        this.applySafeArea(96, 16);

        label(this.root, p.nodeLabel, 30, Palette.gold, 0, 620);
        const speedNode = button(this.root, `×${this.speed}`, 90, 44, 300, 620, () => {
            this.cycleSpeed();
        }, Palette.panelLight, 24);
        this.speedLabel = speedNode.getChildByName('label')!.getComponent(Label)!;
        this.skin.onto(speedNode, 'btn-normal');
        const skipNode = button(this.root, '跳过', 90, 44, 400, 620, () => {
            this.skipBattle();
        }, Palette.panelLight, 22);
        this.skin.onto(skipNode, 'btn-normal');
        const pauseNode = button(this.root, '暂停', 90, 44, -300, 620, () => {
            this.manualPaused = !this.manualPaused;
            if (this.pauseLabel) this.pauseLabel.string = this.manualPaused ? '继续' : '暂停';
            uiManager.toast(this.manualPaused ? '已暂停 · 可调整战术' : '继续战斗');
        }, Palette.panelLight, 22);
        this.pauseLabel = pauseNode.getChildByName('label')!.getComponent(Label)!;
        this.skin.onto(pauseNode, 'btn-normal');

        // Boss 蓄力条：常驻显示技能名、剩余秒数与可打断状态。
        const charge = rect(this.root, 520, 76, Palette.panel, 0, 350, 'boss-charge');
        charge.active = false;
        this.chargeNode = charge;
        label(charge, '蓄力', 16, Palette.dim, 0, 24);
        this.chargeLabel = label(charge, '', 20, Palette.gold, 0, 0);
        this.chargeBar = rect(charge, 480, 8, Palette.accent, 0, -26);

        // 敌方（上）与我方（下）单位框
        const paint = (node: Node, name: string): void => this.skin.onto(node, name);
        // 站位用**队伍内下标**，不要从 uid 里抠序号：英雄 uid 是 `hero:h10001` 这种，
        // 抠不出结尾数字时全返回 0，四个我方单位会叠在同一个点上（看起来只剩一个人）。
        const assets = new AssetRepo();
        init.enemies.forEach((spec, i) => {
            const box = new UnitBox(this.root, spec.uid, true, spec.name, spec.stats.hp, i, paint);
            box.node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.onUnitTap(spec.uid, true);
            });
            this.unitBoxes.set(spec.uid, box);
        });
        init.allies.forEach((spec, i) => {
            const box = new UnitBox(this.root, spec.uid, false, spec.name, spec.stats.hp, i, paint);
            box.node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.selectAlly(spec.uid);
            });
            this.unitBoxes.set(spec.uid, box);
        });
        void preloadSpineBundle().then(() => {
            for (const spec of [...init.enemies, ...init.allies]) {
                // art 允许缺省（没有立绘素材的单位保留色块）。
                if (spec.art !== undefined) {
                    this.unitBoxes.get(spec.uid)?.mountArt(spec.art, assets);
                }
            }
        });

        // 底部：六人头像条 + 当前选中武将技能区（不把六张技能卡挤在一行）。
        const bar = rect(this.root, 720, 112, Palette.panel, 0, -465, 'ally-bar');
        this.skin.onto(bar, 'panel-dialog');
        const slotW = 112;
        init.allies.forEach((ally, i) => {
            const x = -((init.allies.length - 1) * slotW) / 2 + i * slotW;
            const detail = this.sessionFacade?.getHeroDetail(ally.uid);
            const artId = detail ? configArtId(this.sessionFacade!.config, detail.heroId) : undefined;
            const avatar = rect(bar, 100, 96, Palette.panelLight, x, 0, `avatar:${ally.uid}`);
            this.skin.onto(avatar, 'panel-main');
            void new AssetRepo().roleIconFrame(artId ?? 'h10001').then((frame) => {
                if (avatar.isValid && frame) attachSprite(avatar, frame, 76, 76, 'avatar-icon', 0, 12);
            });
            label(avatar, ally.name, 14, Palette.text, 0, -34);
            const autoLbl = label(avatar, detail?.autoMode ? '自动' : '手动', 13, Palette.gold, 0, -48);
            this.autoLabels.set(ally.uid, autoLbl);
            const autoBtn = button(avatar, 'A/M', 72, 20, 0, 28, () => {
                this.toggleAuto(ally.uid);
            }, Palette.panel, 12);
            this.autoNodes.set(ally.uid, autoBtn);
            avatar.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                // A/M 按钮自己会吞事件；只有点在头像其它区域才算选人。
                if (e.target === autoBtn) return;
                e.propagationStopped = true;
                this.selectAlly(ally.uid);
            });
        });

        this.targetHint = label(this.root, '', 17, Palette.gold, 0, -556);
        const skillArea = rect(this.root, 720, 118, Palette.panel, 0, -628, 'skill-area');
        this.skin.onto(skillArea, 'panel-dialog');
        this.rebuildSkillButtons(init);
        this.refreshAllAutoLabels();

        // 点空白退出选目标状态。根节点是全屏背景，事件会先被单位/按钮吞掉。
        bg.on(Node.EventType.TOUCH_END, () => this.cancelTargeting());

        this.ticker = BattleTicker.attach(this.root, (dt) => this.step(dt));
    }

    /** 选中武将后重建技能区；技能卡仍是按钮，只是集中在底部一格。 */
    private rebuildSkillButtons(init: BattleInit): void {
        for (const btn of this.skillButtons) {
            if (btn.node.isValid) btn.node.destroy();
        }
        this.skillButtons = [];
        const ally = init.allies.find((a) => a.uid === this.selectedUid) ?? init.allies[0];
        if (!ally) return;
        const skills = ally.skills.filter((s) => s.manual);
        const gap = Math.min(225, 660 / Math.max(1, skills.length));
        skills.forEach((skill, i) => {
            const x = -((skills.length - 1) * gap) / 2 + i * gap;
            const node = rect(this.root, 200, 88, Palette.panelLight, x, -628, `skill:${ally.uid}:${skill.id}`);
            this.skin.onto(node, 'btn-normal');
            label(node, skill.name, 19, Palette.text, 0, 24);
            const status = label(node, '', 15, Palette.dim, 0, 0);
            label(node, needsTargetSelection(skill) ? '点技能→选目标' : '点击排队', 13, Palette.dim, 0, -28);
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
        const next = !(unit?.manualOverride ?? false);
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
            const btn = this.autoNodes.get(uid);
            if (btn) fillRect(btn, auto ? Palette.panel : Palette.panelLight);
        }
    }

    private selectAlly(uid: string): void {
        if (this.selectedUid === uid && !this.pendingTarget) return;
        this.cancelTargeting();
        this.selectedUid = uid;
        const init = this.initData;
        if (init) this.rebuildSkillButtons(init);
        this.audio?.sfx('click');
    }

    private onSkillTap(uid: string, skill: BattleSkillSpec): void {
        if (needsTargetSelection(skill)) {
            this.pendingTarget = { uid, skillId: skill.id, skillName: skill.name };
            this.paused = this.sessionFacade?.state.settings.pauseOnTarget !== false;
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
        // 新手引导「集火与关键技」：第一次点敌人时提示一次，用过就算学会。
        if (!this.focusTaught) {
            this.focusTaught = true;
            this.sessionFacade?.ackGuide('battleFocus');
            uiManager.toast('点敌人头像可以集火；技能要先选技能再选目标');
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
        this.paused = false;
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
        if (this.battleKind !== 'battle' && !this.firstChargeSeen) {
            uiManager.toast('跳过将按当前战术直接结算');
        }
        const summary = session.skip(this.timeline.slice());
        this.finish(summary);
    }

    /** 每渲染帧推进。真实时间 × 倍率，攒够一个逻辑 tick 推进一帧。 */
    private step(dt: number): void {
        const session = this.session;
        if (!session || session.over) {
            return;
        }
        if (this.paused) {
            this.refreshBars();
            return;
        }
        this.accum += dt * this.speed;
        const tickInterval = 1 / 30;
        while (this.accum >= tickInterval && !session.over) {
            this.accum -= tickInterval;
            for (const e of session.advance(1)) {
                const data = e.data as { caster?: string; target?: string; amount?: number } | undefined;
                if (data?.caster) this.eventTypes.set(data.caster, e.type);
                if (data?.target) this.eventTypes.set(data.target, e.type);
                if (e.type === 'attack') this.audio?.sfx('hit');
                else if (e.type === 'skill') this.audio?.sfx('skill');
                else if (e.type === 'shield') this.audio?.sfx('shield');
                else if (e.type === 'chargeStart') {
                    this.firstChargeSeen = true;
                    if (!this.autoTaught && this.battleKind === 'boss') {
                        this.autoTaught = true;
                        this.paused = true;
                        uiManager.toast('Boss 蓄力：暂停教学 · 点带打断的技能再点 Boss');
                    } else {
                        uiManager.toast('Boss 开始蓄力！手动技可打断');
                    }
                }
                // 飘字与音效分开处理：原先飘字挂在音效的 else-if 链尾，
                // 'heal' 已被前面的分支吃掉，治疗飘字永远不出现。
                if (e.type === 'heal') this.audio?.sfx('heal');
                if (e.type === 'damage' || e.type === 'heal') {
                    // 飘字：打敌人金黄、我方挨打红、治疗绿。事件 data 的结构见契约 §8
                    const d = e.data as { target: string; amount: number };
                    const box = this.unitBoxes.get(d.target);
                    if (box) {
                        const allyHit = e.type === 'damage' && !box.isEnemy;
                        const text = e.type === 'heal' ? `+${d.amount}` : `-${d.amount}`;
                        const color = e.type === 'heal' ? FLOAT_HEAL : allyHit ? FLOAT_ALLY_DAMAGE : FLOAT_ENEMY_DAMAGE;
                        this.floatText(d.target, text, color);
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

    /** 常驻蓄力条：直接从 view 的权威快照读剩余 tick，不靠事件计时器。 */
    private refreshCharge(): void {
        if (!this.session || !this.chargeNode || !this.chargeLabel || !this.chargeBar) return;
        const charging = this.session.view().units.find((u) => u.charge);
        if (!charging || !charging.charge) {
            this.chargeNode.active = false;
            return;
        }
        this.chargeNode.active = true;
        const charge = charging.charge;
        const total = Math.max(1, charge.releaseTick - (this.session.tick - charge.remainingTicks));
        const ratio = Math.max(0, Math.min(1, charge.remainingTicks / total));
        this.chargeBar.getComponent(UITransform)!.setContentSize(480 * ratio, 8);
        const canInterrupt = this.skillButtons.some((b) => hasInterrupt(b.skill));
        this.chargeLabel.string = `${charging.uid} ${charge.skillName} · ${Math.ceil(charge.remainingTicks / 30)} 秒 · ${canInterrupt ? '可打断' : '无可打断技能'}`;
        this.chargeLabel.color = canInterrupt ? Palette.gold : Palette.hpEnemy;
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
        const result: CommandResult = skill && hasInterrupt(skill) && inChargeWindow
            ? session.command({ ...cmd, immediate: true })
            : session.command(cmd);
        if (result.ok) {
            if (skill && hasInterrupt(skill) && inChargeWindow) {
                // 真的打断了 Boss 蓄力，「蓄力可打断」这一步才算学会。
                this.sessionFacade?.ackGuide('battleCharge');
            }
            this.audio?.sfx('click');
            this.timeline.push({ ...cmd, tick: session.tick });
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
        for (const unit of this.session!.view().units) {
            const box = this.unitBoxes.get(unit.uid);
            if (!box) continue;
            box.refresh(unit, this.eventTypes.get(unit.uid));
        }
    }

    private refreshSkillButtons(): void {
        const view = this.session!.view();
        const tick = this.session!.tick;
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
        }
    }

    /** 在单位头顶飘一条战斗数字（伤害 / 治疗）。场上最多 24 条，多了丢弃保帧率。 */
    private floatText(unitUid: string, text: string, color: Color): void {
        if (this.activeFloats >= 24) {
            return;
        }
        const box = this.unitBoxes.get(unitUid);
        if (!box) {
            return;
        }
        const node = make('float', this.root, 140, 28, box.x, box.y + 40);
        const opacity = node.addComponent(UIOpacity);
        label(node, text, 26, color, 0, 0);
        this.activeFloats += 1;
        // 位移走节点补间；淡出走 UIOpacity 自己的补间，两条并行，结束后统一销毁
        tween(node).by(650, { position: new Vec3(0, 56, 0) }).start();
        tween(opacity)
            // Cocos 3.x 的补间没有 to(..., { delay }) 这个选项，延迟要用 delay() 单独排。
            .delay(470)
            .to(180, { opacity: 0 })
            .call(() => {
                this.activeFloats -= 1;
                node.destroy();
            })
            .start();
    }

    /** 战斗结束：结算 + 结果面板。settle 幂等，重复结算不会重复发奖。 */
    private finish(result?: BattleSummary): void {
        const summary = result ?? this.session!.summary!;
        this.ticker?.stop();
        this.audio?.sfx(summary.outcome === 'win' ? 'victory' : 'defeat');
        const settled = this.battleSource === 'tower'
            ? { ok: true as const, value: { duplicate: false, score: undefined } }
            : this.sessionFacade!.settleBattle(this.settlementKey, summary, this.timeline);
        const settledTower = this.battleSource === 'tower'
            ? this.sessionFacade!.settleTowerBattle(this.settlementKey, summary, this.timeline)
            : null;
        const win = summary.outcome === 'win';
        const mainObjectiveDone = win && settled.ok && settled.value.objectiveDone === true;
        const score = settled.ok ? settled.value.score : undefined;
        if (settledTower && !settledTower.ok) {
            uiManager.toast(`塔战结算失败：${settledTower.message}`);
        }

        const node = make('over', this.root, 700, 420, 0, 100);
        this.overNode = node;
        rect(node, 700, 420, Palette.panel);
        this.skin.onto(node, 'panel-dialog');
        const initNames = (): Array<[string, string]> => [...this.unitBoxes.values()].map((box) => [box.uid, box.unitName]);
        label(node, win ? '胜 利' : summary.outcome === 'timeout' ? '超 时' : '战 败', 52, win ? Palette.gold : Palette.hpEnemy, 0, 100);
        label(node, `剩余生命 ${Math.round(summary.allyHpPermille / 10)}% · 存活 ${summary.allyAlive} 人 · ${Math.round(summary.ticks / 30)} 秒`, 24, Palette.text, 0, 20);
        if (score !== undefined) {
            label(node, `Boss 挑战分 ${score}`, 26, Palette.gold, 0, -30);
        }
        const stats = summary.unitStats ?? [];
        const mine = stats.filter((s) => s.side === 'ally');
        const damage = mine.reduce((sum, s) => sum + s.damageDealt, 0);
        const healing = mine.reduce((sum, s) => sum + s.healingDone, 0);
        const downs = Object.values(summary.downedCounts ?? {}).reduce((sum, n) => sum + n, 0);
        label(node, `输出 ${damage} · 治疗 ${healing} · 倒地 ${downs} 次`, 20, Palette.text, 0, -58);
        // 排行榜按伤害降序；只给前两位，结果面板保持紧凑。
        const leaders = mine.slice().sort((a, b) => b.damageDealt - a.damageDealt).slice(0, 2);
        if (leaders.length > 0) {
            const names = new Map(initNames());
            label(node, leaders.map((s) => `${names.get(s.uid) ?? s.uid} ${s.damageDealt}`).join(' · '),
                18, Palette.dim, 0, -86);
        }
        if (!win) {
            // 诊断基于战斗摘要，不是战力差：至少给出一条可执行的下一步。
            label(node, defeatDiagnosis(summary, this.battleKind), 18, Palette.gold, 0, -118);
        }
        if (win && this.battleKind === 'battle') {
            // 普通战：简短奖励条 + 自动返回，不把统计面板拦在玩家面前。
            this.delay(1800, () => {
                if (this.overNode === node && node.isValid) {
                    this.teardown();
                    this.nav!.back();
                }
            });
        }
        if (mainObjectiveDone) {
            label(node, '主目标已达成：可继续清图，也可带奖励回城。', 19, Palette.heal, 0, -118);
            this.skin.onto(button(node, '继续探索', 250, 58, -135, -156, () => {
                this.teardown();
                this.nav!.back();
            }, Palette.panelLight, 24), 'btn-normal');
            this.skin.onto(button(node, '带奖励回城', 250, 58, 135, -156, () => {
                this.sessionFacade!.retreat();
                this.teardown();
                this.nav!.back();
            }, Palette.accent, 24), 'btn-primary');
        } else {
            const next = button(node, win ? '继续' : '再战', 360, 64, 0, -156, () => {
                // 回探索页；战败后探索页里可再「进入战斗」重试（attempt 已 +1，结算键是新的）
                this.teardown();
                this.nav!.back();
            }, Palette.accent, 26);
            this.skin.onto(next, 'btn-primary');
        }
        if (!win && this.battleSource === 'tower') {
            const entries: Array<[string, () => void]> = [
                ['调整编队并续打', () => this.nav!.openFormation()],
                ['调整战术', () => this.nav!.openTactics()],
                ['调整装备', () => this.nav!.openWarehouse()],
                ['返回塔页', () => this.nav!.back()],
            ];
            const gap = 168;
            entries.forEach(([text, action], i) => {
                const x = -((entries.length - 1) * gap) / 2 + i * gap;
                const btn = button(node, text, 158, 54, x, -220, action, Palette.panelLight, 19);
                this.skin.onto(btn, 'btn-normal');
            });
        } else if (mainObjectiveDone) {
            // 主目标战后的两个主按钮已经是「继续探索 / 带奖励回城」，不再叠加统计入口。
        } else if (!win && this.battleKind === 'boss') {
            const entries: Array<[string, () => void]> = [
                ['换编队', () => this.nav!.openFormation()],
                ['调整当前队', () => this.nav!.openTactics()],
                ['查看 Boss 机制', () => uiManager.toast(this.bossMechanicText())],
                ['回城恢复', () => this.nav!.openRecover()],
            ];
            const gap = 168;
            entries.forEach(([text, action], i) => {
                const x = -((entries.length - 1) * gap) / 2 + i * gap;
                const btn = button(node, text, 158, 54, x, -220, action, Palette.panelLight, 19);
                this.skin.onto(btn, 'btn-normal');
            });
        } else {
            const detail = button(node, '查看统计 / 恢复', 280, 52, 0, -216, () => {
                this.nav!.openRecover();
            }, Palette.panelLight, 20);
            this.skin.onto(detail, 'btn-normal');
        }
    }

    private bossMechanicText(): string {
        const charge = this.initData?.enemies.find((spec) => spec.skills.some((s) => s.charge));
        return charge ? `${charge.name} 会蓄力大招；带「打断」标签的技能在蓄力窗口内可插队打断。` : 'Boss 有阶段与蓄力机制，优先保证治疗与打断。';
    }

    private teardown(): void {
        this.ticker?.stop();
        this.ticker = null;
        this.session = null;
        this.initData = null;
        this.unitBoxes.clear();
        this.eventTypes.clear();
        this.skillButtons = [];
        this.autoLabels.clear();
        this.autoNodes.clear();
        this.cooldownReadyAt.clear();
        this.manualCost.clear();
        this.pendingTarget = null;
        this.paused = false;
        this.activeFloats = 0;
        this.chargeNode = null;
        this.chargeLabel = null;
        this.chargeBar = null;
        this.targetHint = null;
        this.speedLabel = null;
        this.pauseLabel = null;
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
    readonly isEnemy: boolean;
    readonly node: Node;
    private hpBar: Node;
    private hpLabel: Label;
    private energyBar: Node;
    private nameLabel: Label;
    private stateLabel: Label;
    private maxHp: number;
    private artNode: Node | null = null;
    private skeleton: sp.Skeleton | null = null;
    private currentAction = '';
    private lastEvent = '';
    private lastEventTick = 0;

    constructor(parent: Node, uid: string, enemy: boolean, name: string, maxHp: number, slot: number,
                paint: (node: Node, name: string) => void) {
        this.isEnemy = enemy;
        this.uid = uid;
        this.unitName = name;
        this.maxHp = Math.max(1, maxHp);
        // 上下两排：敌方顶部、我方底部，各自横向均分，卡片之间留缝不重叠。
        const perRow = 3;
        const col = slot % perRow;
        const row = Math.floor(slot / perRow);
        const x = enemy ? -230 + col * 230 : -230 + col * 230;
        const y = enemy ? 435 - row * 196 : -148 - row * 196;
        this.x = x;
        this.y = y;
        this.node = make(`unit:${uid}`, parent, 200, 182, x, y);
        rect(this.node, 200, 182, Palette.panel);
        paint(this.node, 'panel-main');
        // 立绘区（上半 118px）与信息区（下半）用分隔色带划开，信息不再压在脸上。
        rect(this.node, 200, 4, enemy ? Palette.hpEnemy : Palette.gold, 0, 30, 'unit-divider');
        this.nameLabel = label(this.node, name, 18, enemy ? Palette.hpEnemy : Palette.gold, 0, 70);
        this.hpBar = rect(this.node, 176, 12, Palette.hp, 0, 8);
        this.energyBar = rect(this.node, 176, 6, Palette.gold, 0, -6);
        this.hpLabel = label(this.node, `${maxHp}`, 16, Palette.text, 0, -26);
        // 力速比等诊断读数收成一行小字，默认留空，只有数据变化时显示。
        this.stateLabel = label(this.node, '', 12, Palette.dim, 0, -50);
    }

    /** 异步挂立绘：先 Spine（缩放锁在卡内），失败退静态 battle.png；两者都失败保留色块。 */
    mountArt(artId: string | number, assets: AssetRepo): void {
        if (!this.node.isValid) return;
        void spineDataOf(artId).then((data) => {
            if (!this.node.isValid) return;
            if (data && hasSpine(artId)) {
                const n = new Node('art-spine');
                n.layer = this.node.layer;
                n.addComponent(UITransform).setContentSize(96, 96);
                // 骨架按原始像素渲染，contentSize 无效；固定缩放让立绘落在 180×118 的卡内。
                n.setScale(0.42, 0.42, 1);
                n.setPosition(0, 52, 0);
                const sk = n.addComponent(sp.Skeleton);
                sk.skeletonData = data;
                sk.setSkin('default');
                sk.setAnimation(0, SPINE_ACTIONS[0], true);
                this.node.insertChild(n, 0);
                this.skeleton = sk;
                this.artNode = n;
                return;
            }
            void assets.roleBattleFrame(artId).then((frame) => {
                if (!this.node.isValid || !frame) return;
                this.artNode = attachSprite(this.node, frame, 150, 150, 'art-portrait', 0, 48);
            });
        });
    }

    refresh(unit: BattleUnitView, eventType?: string): void {
        const ratio = Math.max(0, Math.min(1, unit.hp / this.maxHp));
        this.hpBar.getComponent(UITransform)!.setContentSize(176 * ratio, 12);
        this.energyBar.getComponent(UITransform)!.setContentSize(176 * Math.min(1, unit.energy / 1000), 6);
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
        this.stateLabel.string = [
            unit.downed ? '重伤' : unit.queuedSkillId ? `排队:${unit.queuedSkillId}` : '',
            unit.attackIntervalTicks !== undefined ? `间隔${unit.attackIntervalTicks}` : '',
            unit.attacksPerSecondPermille !== undefined ? `${(unit.attacksPerSecondPermille / 10).toFixed(1)}/秒` : '',
            unit.powerSpeedRatioPermille !== undefined ? `力速${(unit.powerSpeedRatioPermille / 1000).toFixed(2)}` : '',
        ].filter(Boolean).join(' ');
        if (unit.downed) {
            this.hpLabel.string = '重伤·无法行动';
            this.hpLabel.color = Palette.accent;
            this.nameLabel.color = Palette.accent;
            if (this.artNode) this.artNode.setScale(1, 0.65, 1);
        } else if (unit.alive) {
            this.hpLabel.string = `${unit.hp}/${this.maxHp}`;
            this.hpLabel.color = Palette.dim;
            this.nameLabel.color = this.isEnemy ? Palette.hpEnemy : Palette.gold;
            if (this.artNode) this.artNode.setScale(1, 1, 1);
        } else {
            this.hpLabel.string = '阵亡';
            this.hpLabel.color = Palette.dead;
            this.nameLabel.color = Palette.dead;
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
    const downs = Object.values(summary.downedCounts ?? {}).reduce((sum, n) => sum + n, 0);
    const seconds = Math.round(summary.ticks / 30);
    if (summary.outcome === 'timeout' || damage < seconds * 8) return '输出不足：考虑换高输出武将或提升装备';
    if (healing < damage / 8 || downs > 0) return '治疗不足：增加治疗/护盾或回城恢复伤兵';
    if (kind === 'boss') return '未打断蓄力：带打断技能在 Boss 蓄力时插队';
    return '速度不适配：调整出手顺序与目标偏好';
}

/** 配置表里按英雄 id 查立绘键，头像条与单位卡共用。 */
function configArtId(config: import('../domain').DomainConfig, heroId: string): string | undefined {
    return config.heroes.find((h) => h.id === heroId)?.artId;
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
