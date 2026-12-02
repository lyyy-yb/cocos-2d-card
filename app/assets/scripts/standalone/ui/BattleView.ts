import { Color, Component, Label, Node, UITransform, UIOpacity, Vec3, tween } from 'cc';
import type { BattleCommand, BattleInit, BattleSession, BattleUnitView, CommandResult, TimedCommand } from '../contract/battle';
import { battleEngine } from '../domain/battle';
import type { PageParams } from './page';
import type { BattlePageParams } from '../contract/routes';
import { button, fillRect, label, make, Palette, rect } from '../../ui/Ui';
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
    private timeline: TimedCommand[] = [];
    private settlementKey = '';
    private audio: PageParams['audio'] | null = null;
    private nav: PageParams['nav'] | null = null;
    private sessionFacade: PageParams['session'] | null = null;
    private speed = 1;
    private accum = 0;
    private ticker: BattleTicker | null = null;
    private unitBoxes = new Map<string, UnitBox>();
    /** 战场事件的类型只做展示：攻击/治疗/蓄力切换单位动画与状态。 */
    private eventTypes = new Map<string, string>();
    private skillButtons: Array<{ uid: string; skillId: string; status: Label; node: Node; cooldownTicks: number }> = [];
    private manualCost = new Map<string, number>();
    /** key = `${uid}:${skillId}`，值 = 该手动技就绪的 tick。冷却遮罩按它倒计时（客户端自行计时，不依赖引擎状态）。 */
    private cooldownReadyAt = new Map<string, number>();
    private overNode: Node | null = null;
    /** 场上活跃飘字数：上限 24，战斗密集时丢掉多余飘字保帧率。 */
    private activeFloats = 0;
    /** 换肤助手。战斗页不是 SgPage（没有 full 层骨架），所以自己持有一个。 */
    private readonly skin = new Skin(new AssetRepo());

    init(params: unknown): void {
        const p = params as PageParams & BattlePageParams;
        this.audio = p.audio;
        this.nav = p.nav;
        this.sessionFacade = p.session;
        this.settlementKey = p.settlementKey;
        this.timeline = [];
        this.eventTypes.clear();
        this.speed = 1;
        this.accum = 0;

        const init = p.session.nodeBattle();
        if (!init) {
            // 理论上不会走到：探索页只在有待结算战斗时打开本页
            uiManager.toast('没有待进行的战斗');
            p.nav.back();
            return;
        }
        this.session = battleEngine.createSession(init);
        this.build(p, init);
        p.audio.bgm('boss');
    }

    /** 一次性搭建战场布局；后续每帧只改数值。 */
    private build(p: PageParams & BattlePageParams, init: BattleInit): void {
        const bg = rect(this.root, 750, 1334, Palette.bg);
        // 战场底用野地图，暗色不抢单位框与飘字
        this.skin.onto(bg, 'bg-field');
        this.applySafeArea(96, 16);

        label(this.root, p.nodeLabel, 30, Palette.gold, 0, 620);
        const speedNode = button(this.root, '×1', 90, 44, 300, 620, () => {
            this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1;
            speedNode.getChildByName('label')!.getComponent(Label)!.string = `×${this.speed}`;
        }, Palette.panelLight, 24);
        this.skin.onto(speedNode, 'btn-normal');

        // 敌方（上）与我方（下）单位框
        const paint = (node: Node, name: string): void => this.skin.onto(node, name);
        // 站位用**队伍内下标**，不要从 uid 里抠序号：英雄 uid 是 `hero:h10001` 这种，
        // 抠不出结尾数字时全返回 0，四个我方单位会叠在同一个点上（看起来只剩一个人）。
        const assets = new AssetRepo();
        init.enemies.forEach((spec, i) => {
            this.unitBoxes.set(spec.uid, new UnitBox(this.root, spec.uid, true, spec.name, spec.stats.hp, i, paint));
        });
        init.allies.forEach((spec, i) => {
            this.unitBoxes.set(spec.uid, new UnitBox(this.root, spec.uid, false, spec.name, spec.stats.hp, i, paint));
        });
        void preloadSpineBundle().then(() => {
            for (const spec of [...init.enemies, ...init.allies]) {
                this.unitBoxes.get(spec.uid)?.mountArt(spec.art, assets);
            }
        });

        // 手动技按钮：我方每单位一个
        let x = -265;
        for (const ally of init.allies) {
            const manual = ally.skills.find((s) => s.manual);
            if (!manual) continue;
            if (manual.energyCost !== undefined) this.manualCost.set(manual.id, manual.energyCost);
            const node = rect(this.root, 150, 64, Palette.panel, x, -505, `skill:${ally.uid}`);
            this.skin.onto(node, 'btn-normal');
            label(node, manual.name, 18, Palette.text, 0, 18);
            const status = label(node, '', 15, Palette.dim, 0, -14);
            node.on(Node.EventType.TOUCH_END, (e) => {
                e.propagationStopped = true;
                this.cast(ally.uid, manual.id);
            });
            this.skillButtons.push({ uid: ally.uid, skillId: manual.id, status, node, cooldownTicks: manual.cooldownTicks ?? 0 });
            x += 175;
        }

        this.ticker = BattleTicker.attach(this.root, (dt) => this.step(dt));
    }

    /** 每渲染帧推进。真实时间 × 倍率，攒够一个逻辑 tick 推进一帧。 */
    private step(dt: number): void {
        const session = this.session;
        if (!session || session.over) {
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
                else if (e.type === 'heal') this.audio?.sfx('heal');
                else if (e.type === 'shield') this.audio?.sfx('shield');
                else if (e.type === 'chargeStart') uiManager.toast('Boss 开始蓄力！手动技可打断');
                else if (e.type === 'damage' || e.type === 'heal') {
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
    }

    private cast(uid: string, skillId: string): void {
        const session = this.session;
        if (!session || session.over) {
            return;
        }
        const cmd: BattleCommand = { uid, skillId };
        const result: CommandResult = session.command(cmd);
        if (result.ok) {
            this.audio?.sfx('click');
            this.timeline.push({ ...cmd, tick: session.tick });
            // 客户端自行倒计时：手动技释放后按冷却 tick 数记就绪时间点（不依赖引擎状态）
            const btn = this.skillButtons.find((b) => b.uid === uid && b.skillId === skillId);
            if (btn && btn.cooldownTicks > 0) {
                this.cooldownReadyAt.set(`${uid}:${skillId}`, session.tick + btn.cooldownTicks);
            }
        } else if (result.reason === 'energy') {
            uiManager.toast('能量不足');
        } else if (result.reason === 'cooldown') {
            uiManager.toast('冷却中');
        }
        // 其余拒绝原因不打扰：按钮状态已经反映了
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
            .to(180, { opacity: 0 }, { delay: 470 })
            .call(() => {
                this.activeFloats -= 1;
                node.destroy();
            })
            .start();
    }

    /** 战斗结束：结算 + 结果面板。settle 幂等，重复结算不会重复发奖。 */
    private finish(): void {
        const summary = this.session!.summary!;
        this.ticker?.stop();
        this.audio?.sfx(summary.outcome === 'win' ? 'victory' : 'defeat');
        const settled = this.sessionFacade!.settleBattle(this.settlementKey, summary, this.timeline);
        const score = settled.ok ? settled.value.score : undefined;

        const node = make('over', this.root, 700, 420, 0, 100);
        this.overNode = node;
        rect(node, 700, 420, Palette.panel);
        this.skin.onto(node, 'panel-dialog');
        const initNames = (): Array<[string, string]> => [...this.unitBoxes.values()].map((box) => [box.uid, box.unitName]);
        const win = summary.outcome === 'win';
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
            // 重伤是回城后才结算的，所以这里说「回城后可恢复」，不能承诺「已重伤」
            label(node, '回城后到「恢复」页用草药治疗伤兵', 18, Palette.dim, 0, -118);
        }
        const next = button(node, win ? '继续' : '再战', 400, 72, 0, -140, () => {
            // 回探索页；战败后探索页里可再「进入战斗」重试（attempt 已 +1，结算键是新的）
            this.teardown();
            this.nav!.back();
        }, Palette.accent, 30);
        this.skin.onto(next, 'btn-primary');
    }

    private teardown(): void {
        this.ticker?.stop();
        this.ticker = null;
        this.session = null;
        this.unitBoxes.clear();
        this.eventTypes.clear();
        this.skillButtons = [];
        this.cooldownReadyAt.clear();
        this.activeFloats = 0;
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
    private node: Node;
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
