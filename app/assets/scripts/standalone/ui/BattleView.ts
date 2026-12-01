import { Component, Label, Node, UITransform } from 'cc';
import type { BattleCommand, BattleInit, BattleSession, BattleUnitView, CommandResult, TimedCommand } from '../contract/battle';
import { battleEngine } from '../domain/battle';
import type { PageParams } from './page';
import type { BattlePageParams } from '../contract/routes';
import { button, label, make, Palette, rect } from '../../ui/Ui';
import { UIBase } from '../../ui/framework/UIBase';
import { uiManager } from '../../ui/framework/UIManager';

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
    private skillButtons: Array<{ uid: string; skillId: string; status: Label }> = [];
    private manualCost = new Map<string, number>();
    private overNode: Node | null = null;

    init(params: unknown): void {
        const p = params as PageParams & BattlePageParams;
        this.audio = p.audio;
        this.nav = p.nav;
        this.sessionFacade = p.session;
        this.settlementKey = p.settlementKey;
        this.timeline = [];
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
        rect(this.root, 750, 1334, Palette.bg);
        this.applySafeArea(96, 16);

        label(this.root, p.nodeLabel, 30, Palette.gold, 0, 620);
        const speedNode = button(this.root, '×1', 90, 44, 300, 620, () => {
            this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1;
            speedNode.getChildByName('label')!.getComponent(Label)!.string = `×${this.speed}`;
        }, Palette.panelLight, 24);

        // 敌方（上）与我方（下）单位框
        for (const spec of [...init.enemies, ...init.allies]) {
            this.unitBoxes.set(spec.uid, new UnitBox(this.root, spec.uid, spec.side === 'enemy', spec.name, spec.stats.hp));
        }

        // 手动技按钮：我方每单位一个
        let x = -265;
        for (const ally of init.allies) {
            const manual = ally.skills.find((s) => s.manual);
            if (!manual) continue;
            if (manual.energyCost !== undefined) this.manualCost.set(manual.id, manual.energyCost);
            const node = rect(this.root, 150, 64, Palette.panel, x, -450, `skill:${ally.uid}`);
            label(node, manual.name, 18, Palette.text, 0, 18);
            const status = label(node, '', 15, Palette.dim, 0, -14);
            node.on(Node.EventType.TOUCH_END, (e) => {
                e.propagationStopped = true;
                this.cast(ally.uid, manual!.id);
            });
            this.skillButtons.push({ uid: ally.uid, skillId: manual.id, status });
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
                if (e.type === 'attack') this.audio?.sfx('hit');
                else if (e.type === 'skill') this.audio?.sfx('skill');
                else if (e.type === 'heal') this.audio?.sfx('heal');
                else if (e.type === 'shield') this.audio?.sfx('shield');
                else if (e.type === 'chargeStart') uiManager.toast('Boss 开始蓄力！手动技可打断');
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
        } else if (result.reason === 'energy') {
            uiManager.toast('能量不足');
        } else if (result.reason === 'cooldown') {
            uiManager.toast('冷却中');
        }
        // 其余拒绝原因不打扰：按钮状态已经反映了
    }

    private refreshBars(): void {
        for (const unit of this.session!.view().units) {
            this.unitBoxes.get(unit.uid)?.refresh(unit);
        }
    }

    private refreshSkillButtons(): void {
        const view = this.session!.view();
        for (const btn of this.skillButtons) {
            const unit = view.units.find((u) => u.uid === btn.uid);
            if (!unit || !unit.alive) {
                btn.status.string = '已阵亡';
                continue;
            }
            const cost = this.manualCost.get(btn.skillId) ?? 0;
            btn.status.string = unit.energy >= cost ? '可释放' : `能量 ${unit.energy}`;
        }
    }

    /** 战斗结束：结算 + 结果面板。settle 幂等，重复结算不会重复发奖。 */
    private finish(): void {
        const summary = this.session!.summary!;
        this.ticker?.stop();
        this.audio?.sfx(summary.outcome === 'win' ? 'victory' : 'defeat');
        const settled = this.sessionFacade!.settleBattle(this.settlementKey, summary, this.timeline);
        const score = settled.ok ? settled.value.score : undefined;

        const node = make('over', this.root, 640, 320, 0, 100);
        this.overNode = node;
        rect(node, 640, 320, Palette.panel);
        const win = summary.outcome === 'win';
        label(node, win ? '胜 利' : summary.outcome === 'timeout' ? '超 时' : '战 败', 52, win ? Palette.gold : Palette.hpEnemy, 0, 100);
        label(node, `剩余生命 ${Math.round(summary.allyHpPermille / 10)}% · 存活 ${summary.allyAlive} 人 · ${Math.round(summary.ticks / 30)} 秒`, 24, Palette.text, 0, 20);
        if (score !== undefined) {
            label(node, `Boss 挑战分 ${score}`, 26, Palette.gold, 0, -30);
        }
        button(node, win ? '继续' : '再战', 400, 72, 0, -110, () => {
            // 回探索页；战败后探索页里可再「进入战斗」重试（attempt 已 +1，结算键是新的）
            this.teardown();
            this.nav!.back();
        }, Palette.accent, 30);
    }

    private teardown(): void {
        this.ticker?.stop();
        this.ticker = null;
        this.session = null;
        this.unitBoxes.clear();
        this.skillButtons = [];
        if (this.overNode && this.overNode.isValid) {
            this.overNode.destroy();
        }
        this.overNode = null;
        this.audio?.bgm('explore');
    }

    destroy(): void {
        this.teardown();
        super.destroy();
    }
}

/** 单位框：名称 + 生命条 + 能量条。每帧 refresh 只改宽度。 */
class UnitBox {
    private node: Node;
    private hpBar: Node;
    private hpLabel: Label;
    private energyBar: Node;
    private nameLabel: Label;
    private maxHp: number;

    constructor(parent: Node, uid: string, enemy: boolean, name: string, maxHp: number) {
        this.maxHp = Math.max(1, maxHp);
        const slot = uidSlot(uid);
        const x = enemy ? -180 + (slot % 4) * 120 : -265 + (slot % 4) * 180;
        const y = enemy ? 380 + Math.floor(slot / 4) * 90 : -140 - Math.floor(slot / 4) * 90;
        this.node = make(`unit:${uid}`, parent, 110, 84, x, y);
        rect(this.node, 110, 84, Palette.panel);
        this.nameLabel = label(this.node, name, 18, enemy ? Palette.hpEnemy : Palette.gold, 0, 28);
        this.hpBar = rect(this.node, 100, 10, Palette.hp, 0, 6);
        this.energyBar = rect(this.node, 100, 6, Palette.gold, 0, -12);
        this.hpLabel = label(this.node, `${maxHp}`, 14, Palette.dim, 0, -28);
    }

    refresh(unit: BattleUnitView): void {
        const ratio = Math.max(0, Math.min(1, unit.hp / this.maxHp));
        this.hpBar.getComponent(UITransform)!.setContentSize(100 * ratio, 10);
        this.energyBar.getComponent(UITransform)!.setContentSize(100 * Math.min(1, unit.energy / 1000), 6);
        if (unit.alive) {
            this.hpLabel.string = `${unit.hp}/${this.maxHp}`;
        } else {
            this.hpLabel.string = '阵亡';
            this.nameLabel.color = Palette.dead;
        }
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

/** uid 形如 `e0101:0`，取结尾序号做槽位。 */
function uidSlot(uid: string): number {
    const m = uid.match(/:(\d+)$/);
    return m ? Number(m[1]) : 0;
}
