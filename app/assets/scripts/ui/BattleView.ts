import { Graphics, Label, Node, sp, tween, UIOpacity, Vec3 } from 'cc';
import { BattleEvent, BattlePlayableReport, BattleReportPlayer, BattleUnitSnapshot } from '../battle/BattleReport';
import {
    battleActionBar,
    battleEnergy,
    battleEventTag,
    battleGuardFor,
    battleHpUpdates,
    battleShield,
    battleStacks,
    battleSwap,
    battleWarn,
} from '../battle/BattleEventPresentation';
import { configService } from '../config/ConfigService';
import { UIBase } from './framework/UIBase';
import { findByName } from './framework/PrefabSupport';
import { ChallengeResult } from '../net/GameApi';
import { assetRepo, attachSprite } from '../core/AssetRepo';
import { spineDataOf } from '../core/SpineRepo';
import { samplePerf } from '../battle/PerfSampler';
import { button, CampColor, fillRect, label, make, Palette, rect } from './Ui';

const CELL = 165;
const UNIT = 150;
const BAR_W = 130;

/** 一个单位在画面上的表现节点。只存表现状态，不存任何战斗数值的"推算值"。 */
interface UnitView {
    snap: BattleUnitSnapshot;
    node: Node;
    bar: Node;
    hpText: Label;
    buffText: Label;
    energyText: Label;
    actionBar: Node;
    actionFill: Node;
    /** 展示态：服务端是权威，客户端不参与结算 */
    shield: number;
    energy: number;
    /** 身上的 buff id。用集合而非计数：不可叠加的 buff 重复施加会再发一次 BUFF_ADD，到期只发一次 REMOVE */
    buffs: Set<number>;
    /** 波 4：量产骨架（有则播 Spine 动作，无则静态 battle.png）。 */
    skeleton?: sp.Skeleton;
}

/**
 * 战斗播放界面（M1：客户端播放器，1x / 2x / 跳过）。
 *
 * <p>竖屏布局：敌方九宫格在上、我方在下，两边的前排（row 0）都朝向中线；
 * 路（lane 0/1/2 = 上/中/下路）在横向对齐，"同路优先寻敌"在画面上就是"打正对面"。
 *
 * <p>本界面<b>不算任何数</b>：血条跳到事件的 hpAfter，飘字用 value，阵亡看 UNIT_DEAD。
 */
export class BattleView extends UIBase {
    private result!: ChallengeResult;
    private onExit: () => void = () => undefined;
    private roundText!: Label;
    private castText!: Label;
    private unitsBox!: Node;
    private resultBox!: Node;
    private player!: BattleReportPlayer;
    private titleLabel!: Label;
    private views = new Map<string, UnitView>();

    /** UIManager.build 调用：绑定 prefab 骨架（纯色底仍由代码补）。 */
    bindSkeleton(): void {
        const bg = make('bg', this.root, 750, 1334);
        bg.addComponent(Graphics);
        fillRect(bg, Palette.bg);
        this.root.insertChild(bg, 0);

        this.unitsBox = findByName(this.root, 'units')!;
        this.resultBox = findByName(this.root, 'result')!;
        this.roundText = findByName(this.root, 'round')!.getComponent(Label)!;
        this.castText = findByName(this.root, 'cast')!.getComponent(Label)!;
        this.titleLabel = findByName(this.root, 'title')!.getComponent(Label)!;

        findByName(this.root, 'btn:speed1')!.on(Node.EventType.TOUCH_END, () => this.player.setSpeed(1));
        findByName(this.root, 'btn:speed2')!.on(Node.EventType.TOUCH_END, () => this.player.setSpeed(2));
        findByName(this.root, 'btn:skip')!.on(Node.EventType.TOUCH_END, () => this.player.skip());
    }

    /** UIManager 生命周期：收参数、建单位、装配播放器（不自动播，外部调 play）。 */
    public init(params: unknown): void {
        const p = (params ?? {}) as { result?: ChallengeResult; onExit?: () => void };
        this.result = p.result!;
        this.onExit = p.onExit ?? (() => undefined);

        for (const u of this.result.report.units) {
            const v = this.createUnit(u);
            this.views.set(u.unitId, v);
            // 骨架异步到位：从节点上取回挂到 UnitView（事件驱动切动作要用）
            const hook = (): void => {
                const sk = v.node.isValid ? (v.node as unknown as { _spine?: sp.Skeleton })._spine : undefined;
                if (sk) { v.skeleton = sk; return; }
                if (v.node.isValid) { setTimeout(hook, 200); }
            };
            hook();
        }
        this.player = new BattleReportPlayer(this.result.report, {
            onEvent: (e) => this.apply(e),
            onFinish: (res, ok) => this.showResult(res, ok),
        });
    }

    play(): void {
        this.player.play();
        // B4 采样：战斗播放期采 12s（一次性、只读；结果进 logcat → client-perf.json）
        samplePerf('Claude / B4 战斗表现层', `战报回放 ${this.views.size} 单位`, 'gray-model', 12)
            .then((r) => console.log('[PerfSampler] ' + JSON.stringify(r)))
            .catch(() => undefined);
    }

    private createUnit(u: BattleUnitSnapshot): UnitView {
        const row = Math.floor(u.slot / 3);
        const lane = u.slot % 3;
        const x = (lane - 1) * CELL;
        // 我方 side=1 在下：前排靠近中线（y 越小越靠后）；敌方相反。
        // 三排都站满时后排要让出底部的 1x / 2x / 跳过按钮（y ≈ -600），所以格距收紧到 165
        const y = u.side === 1 ? -100 - row * CELL : 100 + row * CELL;
        const color = CampColor[u.camp] ?? Palette.panelLight;
        const node = rect(this.unitsBox, UNIT, UNIT, color, x, y, u.unitId);
        // 战斗立绘上屏（1b-4）：清单/约定路径加载，失败保持阵营色块底，不白屏
        assetRepo.roleBattleFrame(u.cardId).then((f) => {
            if (node.isValid && f) {
                attachSprite(node, f, UNIT, UNIT, 'battle-art');
            }
        });
        // 波 4：有量产骨架则叠一层 sp.Skeleton 播 idle（骨架到位后隐藏静态图）；
        // 未量产武将骨架为 null → 保留静态图（fallback 口径）。骨架挂在节点上，init 循环回填到 UnitView
        spineDataOf(u.cardId).then((data) => {
            if (!node.isValid || !data) { return; }
            const skNode = make('spine', node, UNIT, UNIT, 0, 0);
            const skeleton = skNode.addComponent(sp.Skeleton);
            skeleton.premultipliedAlpha = false;
            skeleton.setSkeletonData(data);
            skeleton.setAnimation(0, 'idle', true);
            const art = node.getChildByName('battle-art');
            if (art) { art.active = false; }
            (node as unknown as { _spine?: sp.Skeleton })._spine = skeleton;
        });
        node.addComponent(UIOpacity);
        label(node, u.isLord ? '君主' : configService.roleName(u.cardId), 26, Palette.text, 0, 30);
        const barBg = rect(node, BAR_W, 14, Palette.dead, 0, -40);
        const bar = rect(barBg, BAR_W, 14, u.side === 1 ? Palette.hp : Palette.hpEnemy, 0, 0);
        const hpText = label(node, `${u.hp}`, 18, Palette.text, 0, -62);
        const buffText = label(node, '', 18, Palette.gold, 0, 64);
        const energyText = label(node, '能量 0', 16, Palette.dim, 0, 86);
        // v2 行动条：默认隐藏，兼容模式没有 PUSH_BAR 事件时不占视觉噪音
        const actionBar = rect(node, BAR_W, 6, Palette.dead, 0, -88);
        const actionFill = rect(actionBar, BAR_W, 6, Palette.gold, 0, 0);
        actionFill.setPosition(-BAR_W / 2 + 0, 0);
        actionBar.active = false;
        return {
            snap: u,
            node,
            bar,
            hpText,
            buffText,
            energyText,
            actionBar,
            actionFill,
            shield: 0,
            energy: 0,
            buffs: new Set<number>(),
        };
    }

    private apply(e: BattleEvent): void {
        switch (e.type) {
            case 'ROUND_START':
                this.roundText.string = `第 ${e.round} 回合`;
                return;
            case 'SKILL_CAST': {
                const v = this.views.get(String(e.caster));
                this.castText.string = `${v ? this.nameOf(v) : ''} · ${configService.skillName(Number(e.skillId))}`;
                if (v) {
                    tween(v.node).to(0.08, { scale: new Vec3(1.08, 1.08, 1) }).to(0.08, { scale: Vec3.ONE }).start();
                    this.playAction(v, 'attack');
                }
                return;
            }
            case 'DAMAGE':
            case 'HEAL': {
                const v = this.views.get(String(e.dst));
                const heal = e.type === 'HEAL';
                const crit = e.crit === true;
                const value = Number(e.value);
                const tag = battleEventTag(e);
                const guardFor = battleGuardFor(e);

                // v2：护盾/守护/真实伤害等会给事件加 hurtType/params；只展示，不参与数值
                if (v) {
                    if (!heal) { this.playAction(v, 'hit'); }
                    this.float(v, `${heal ? '+' : '-'}${value}${crit ? '!' : ''}`,
                        heal ? Palette.heal : (crit ? Palette.crit : Palette.text), crit ? 36 : 28);
                    if (tag) {
                        this.float(v, tag, Palette.gold, 20);
                    }
                    if (guardFor) {
                        const guardView = this.views.get(guardFor);
                        if (guardView) {
                            this.float(guardView, '守护', Palette.text, 20);
                        }
                    }
                }

                // HP 目标由 update 决定：默认 dst；2=src（吸血反治疗）
                for (const hp of battleHpUpdates(e)) {
                    const target = this.views.get(hp.unitId);
                    if (target) {
                        this.setHp(target, hp.hpAfter, e.revive === true);
                    }
                }
                return;
            }
            case 'BUFF_ADD':
            case 'BUFF_REMOVE': {
                const v = this.views.get(String(e.unitId));
                if (!v) {
                    return;
                }
                if (e.type === 'BUFF_ADD') {
                    v.buffs.add(Number(e.buffId));
                    const shield = battleShield(e);
                    if (shield) {
                        v.shield += shield.gained;
                        this.float(v, `盾 +${shield.gained}`, Palette.text, 22);
                    }
                    const wake = e.wakeUp === true;
                    if (wake) {
                        this.float(v, '唤醒', Palette.gold, 22);
                    }
                } else {
                    v.buffs.delete(Number(e.buffId));
                }
                const stacks = battleStacks(e);
                const shieldText = v.shield > 0 ? ` 盾${v.shield}` : '';
                v.buffText.string = v.buffs.size > 0
                    ? `状态×${v.buffs.size}${stacks > 1 ? `(${stacks})` : ''}${shieldText}`
                    : shieldText;
                return;
            }
            case 'ENERGY_CHANGE': {
                const energy = battleEnergy(e);
                if (!energy) {
                    return;
                }
                const v = this.views.get(energy.unitId);
                if (!v) {
                    return;
                }
                v.energy = energy.energy;
                v.energyText.string = `能量 ${v.energy}`;
                this.float(v, `${energy.delta >= 0 ? '+' : ''}${energy.delta} 能量`,
                    energy.delta >= 0 ? Palette.heal : Palette.dim, 22);
                return;
            }
            case 'POSITION_SHIFT': {
                const swap = battleSwap(e);
                if (swap) {
                    const a = this.views.get(swap.unitId);
                    const b = this.views.get(swap.swappedWith);
                    if (a && b) {
                        const oldA = a.snap.slot;
                        a.snap.slot = swap.slot;
                        b.snap.slot = oldA;
                        this.moveUnitToSlot(a);
                        this.moveUnitToSlot(b);
                        this.float(a, '换位', Palette.text, 22);
                        this.float(b, '换位', Palette.text, 22);
                    }
                }

                const bar = battleActionBar(e);
                if (bar) {
                    const v = this.views.get(bar.unitId);
                    if (v) {
                        v.actionBar.active = true;
                        const width = Math.max(1, BAR_W * bar.ratio);
                        fillRect(v.actionFill, Palette.gold, width);
                        v.actionFill.setPosition(-BAR_W / 2 + width / 2, 0);
                    }
                }
                return;
            }
            case 'UNIT_DEAD': {
                const v = this.views.get(String(e.unitId));
                if (v) {
                    fillRect(v.bar, Palette.dead, 0);
                    v.node.getComponent(UIOpacity)!.opacity = 90;
                    v.shield = 0;
                    v.energy = 0;
                    v.energyText.string = '能量 0';
                }
                return;
            }
            default: {
                const warn = battleWarn(e);
                if (warn) {
                    this.castText.string = `${this.castText.string} · ${warn}`;
                }
            }
        }
    }

    /** 按当前快照 slot 回到九宫格位置；SWAP_POS 后调用。 */
    private moveUnitToSlot(v: UnitView): void {
        const row = Math.floor(v.snap.slot / 3);
        const lane = v.snap.slot % 3;
        const x = (lane - 1) * CELL;
        const y = v.snap.side === 1 ? -100 - row * CELL : 100 + row * CELL;
        v.node.setPosition(x, y, 0);
    }


    private nameOf(v: UnitView): string {
        return v.snap.isLord ? '君主' : configService.roleName(v.snap.cardId);
    }

    private setHp(v: UnitView, hpAfter: number, revive: boolean): void {
        const ratio = v.snap.maxHp > 0 ? Math.max(0, Math.min(1, hpAfter / v.snap.maxHp)) : 0;
        fillRect(v.bar, v.snap.side === 1 ? Palette.hp : Palette.hpEnemy, BAR_W * ratio);
        v.hpText.string = `${hpAfter}`;
        if (revive) {
            v.node.getComponent(UIOpacity)!.opacity = 255;
        }
    }

    private float(v: UnitView, text: string, color: typeof Palette.text, size: number): void {
        const n = make('float', this.unitsBox, 0, 0, v.node.position.x, v.node.position.y + 40);
        const l = n.addComponent(Label);
        l.string = text;
        l.fontSize = size;
        l.color = color;
        tween(n).by(0.5, { position: new Vec3(0, 60, 0) }).call(() => n.destroy()).start();
    }

    /** 波 4：有骨架的单位切动作，播完回 idle；无骨架（静态图）只做原有的缩放/飘字。 */
    private playAction(v: UnitView, action: 'attack' | 'skill' | 'hit'): void {
        const sk = v.skeleton;
        if (!sk || !sk.isValid) { return; }
        sk.setAnimation(0, action, false);
        sk.addAnimation(0, 'idle', true, 0);
    }

    private showResult(res: string, checksumOk: boolean): void {
        const panel = rect(this.resultBox, 600, 520, Palette.panel, 0, 0, 'result');
        const win = res === 'WIN';
        label(panel, win ? '胜利' : '失败', 60, win ? Palette.gold : Palette.accent, 0, 180);
        // 失败时服务端不下发 rewards（null）——老号一路赢从没暴露过这条路径
        const rewards = (this.result.rewards ?? []).map((r) => `${rewardName(r.key)} +${r.count}`).join('   ');
        label(panel, win ? (rewards || '无奖励') : '失败不消耗体力', 26, Palette.text, 0, 70);
        if (!win) {
            // 可归因（00 §3.1）：战力差摆出来，再给方向——数字都来自服务端，客户端只做比较与文案
            const mine = this.result.playerPower;
            const enemy = this.result.enemyPower;
            label(panel, `我方战力 ${mine}  ·  敌方战力 ${enemy}`, 24, Palette.gold, 0, 20);
            // 归因由服务端判定（BattleService#lossHints），客户端只把码翻成文案，最多显示两条
            this.result.hints.slice(0, 2).forEach((h, i) => {
                label(panel, HINT_TEXT[h] ?? h, 22, i === 0 ? Palette.text : Palette.dim, 0, -14 - i * 30);
            });
        }
        if (win && this.result.firstClear) {
            label(panel, '首次通关', 26, Palette.gold, 0, 20);
        }
        // 校验不一致不影响结算（服务端已结算），但必须让人看见——它说明两端配置或实现分叉了
        label(panel, checksumOk ? '战报校验通过' : '战报校验不一致（已上报）', 22,
            checksumOk ? Palette.dim : Palette.accent, 0, -90);
        // 1b-13 遗留：模拟器上「返回」点击命中不稳——加大点击区（260×90 → 300×110）并上移远离面板底边，
        // 真机级验证在 demo 复验用 adb 实测坐标后再校
        button(panel, '返回', 300, 110, 0, -160, () => this.onExit(), Palette.accent);
    }
}

/** 失败归因文案。码与服务端 BattleService.HINT_* 一一对应。 */
const HINT_TEXT: Record<string, string> = {
    POWER: '战力不足：去「武将」升级',
    NEED_MAGIC: '敌方物防极高：多带谋士 / 辅助（法术伤害）',
    NEED_PHYSICAL: '敌方法防极高：多带武将 / 护卫（物理伤害）',
    LINEUP: '战力已够：试试调整站位或阵营',
};

function rewardName(key: string): string {
    return ({ coin: '元宝', silver: '银两', stamina: '体力', diamond: '钻石' } as Record<string, string>)[key] ?? key;
}
