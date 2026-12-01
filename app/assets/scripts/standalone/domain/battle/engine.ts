/**
 * 战斗引擎。固定步长推进，同种子同指令必然同结果。
 *
 * tick 内部的全序见 doc/contracts/sgcity-battle.md 第 6 节：
 * T0 手动指令、T1 蓄力推进、T2 到期结算、T3 行动阶段、T4 状态过期、T5 阶段检查、T6 胜负。
 * 阶段检查放在 tick 末尾，是为了让「播放层立即结算手动指令」与「无头时间线结算」的事件流完全一致。
 */
import type {
    BattleCommand,
    BattleEvent,
    BattleInit,
    BattleOutcome,
    BattleSkillSpec,
    BattleSummary,
    BattleUnitSummary,
    BattleUnitView,
    BattleView,
    CommandRejection,
    CommandResult,
    TimedCommand,
} from '../../contract/battle';
import { DEFAULT_TARGET_RULE } from './constants';
import {
    applyEffects,
    createEffectContext,
    dealDamage,
    healUnit,
    pushEvent,
    removeState,
    spendEnergy,
} from './effects';
import {
    BattleRuntime,
    UnitRuntime,
    actionIntervalTicks,
    baseIntervalOf,
    canAct,
    createBattleRuntime,
    effectiveInterval,
    isIncapacitated,
} from './state';
import { resolveByRule, updateFocus } from './target';

const NO_COMMANDS: readonly TimedCommand[] = [];

function findSkill(unit: UnitRuntime, skillId: string): BattleSkillSpec | undefined {
    for (const skill of unit.spec.skills) {
        if (skill.id === skillId) {
            return skill;
        }
    }
    return undefined;
}

/** 普攻技能。每个单位有且只有一个。 */
function basicAttackSkill(unit: UnitRuntime): BattleSkillSpec | undefined {
    for (const skill of unit.spec.skills) {
        if (skill.auto === 'basicAttack') {
            return skill;
        }
    }
    return undefined;
}

/** 技能是否含敌方向效果。有的话，指令目标必须在敌方。 */
function hasEnemyEffect(skill: BattleSkillSpec): boolean {
    for (const effect of skill.effects) {
        switch (effect.type) {
            case 'damage':
            case 'aoeDamage':
            case 'multiHit':
            case 'defDown':
            case 'delayDamage':
            // A15：dot 是减益，和减防一样只能挂到敌人身上
            case 'dot':
                return true;
            default:
                break;
        }
    }
    return false;
}

function rejectCommand(rt: BattleRuntime, uid: string, skillId: string, reason: CommandRejection): CommandResult {
    pushEvent(rt, 'rejected', { uid, skillId, reason });
    return { ok: false, reason };
}

/** 指令目标去重。同一 tick 内相同目标只结算一次。 */
function dedupeUids(uids: readonly string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const uid of uids) {
        if (seen.has(uid)) {
            continue;
        }
        seen.add(uid);
        out.push(uid);
    }
    return out;
}

/** 战斗是否已经分出胜负。over 在 tick 末尾才更新，这里按「还有没有能行动的人」再判一次。 */
function battleDecided(rt: BattleRuntime): boolean {
    return rt.allies.every(isIncapacitated) || rt.enemies.every(isIncapacitated);
}

/** 结算一条手动指令。被拒时不改变任何战斗状态。 */
export function resolveCommand(rt: BattleRuntime, cmd: BattleCommand): CommandResult {
    // A9：胜负已定就不再接受指令
    if (rt.over || battleDecided(rt)) {
        return { ok: false, reason: 'over' };
    }
    const unit = rt.byUid.get(cmd.uid);
    if (!unit) {
        return rejectCommand(rt, cmd.uid, cmd.skillId, 'unknown-unit');
    }
    if (unit.side === 'enemy') {
        return rejectCommand(rt, cmd.uid, cmd.skillId, 'enemy-unit');
    }
    if (!canAct(unit)) {
        return rejectCommand(rt, cmd.uid, cmd.skillId, 'dead');
    }
    const skill = findSkill(unit, cmd.skillId);
    if (!skill) {
        return rejectCommand(rt, cmd.uid, cmd.skillId, 'unknown-skill');
    }
    if (!skill.manual) {
        return rejectCommand(rt, cmd.uid, cmd.skillId, 'not-manual');
    }
    const cost = skill.energyCost ?? 0;
    if (unit.energy < cost) {
        return rejectCommand(rt, cmd.uid, cmd.skillId, 'energy');
    }
    const readyTick = unit.cooldowns[skill.id] ?? 0;
    if (rt.tick < readyTick) {
        return rejectCommand(rt, cmd.uid, cmd.skillId, 'cooldown');
    }
    const explicit = cmd.targetUids && cmd.targetUids.length > 0 ? dedupeUids(cmd.targetUids) : null;
    if (explicit) {
        const enemyFacing = hasEnemyEffect(skill);
        for (const uid of explicit) {
            const target = rt.byUid.get(uid);
            if (!target || !target.alive) {
                return rejectCommand(rt, cmd.uid, cmd.skillId, 'target');
            }
            if (enemyFacing && target.side === unit.side) {
                return rejectCommand(rt, cmd.uid, cmd.skillId, 'target');
            }
        }
    }
    const targets = explicit
        ? explicit.map((uid) => rt.byUid.get(uid)).filter((t): t is UnitRuntime => !!t && t.alive)
        : resolveByRule(rt, unit, skill.target ?? DEFAULT_TARGET_RULE);
    updateFocus(rt, unit, targets);
    spendEnergy(rt, unit, cost);
    if (skill.cooldownTicks && skill.cooldownTicks > 0) {
        unit.cooldowns[skill.id] = rt.tick + skill.cooldownTicks;
    }
    if (skill.charge) {
        startCharge(rt, unit, skill);
        return { ok: true };
    }
    pushEvent(rt, 'skill', { actor: unit.uid, skillId: skill.id, skillName: skill.name, manual: true });
    applyEffects(rt, unit, skill.effects, targets, skill.id, createEffectContext());
    return { ok: true };
}

/** 进入蓄力。蓄力期间该单位不行动，但可被伤害、治疗与护盾。 */
function startCharge(rt: BattleRuntime, unit: UnitRuntime, skill: BattleSkillSpec): void {
    const ticks = skill.charge ? skill.charge.ticks : 1;
    const releaseTick = rt.tick + ticks;
    unit.charge = { skillId: skill.id, remaining: ticks, releaseTick, startTick: rt.tick };
    pushEvent(rt, 'chargeStart', {
        actor: unit.uid,
        skillId: skill.id,
        skillName: skill.name,
        chargeTicks: ticks,
        releaseTick,
    });
}

/** 蓄力结束，释放效果。 */
function releaseCharge(rt: BattleRuntime, unit: UnitRuntime): void {
    const charge = unit.charge;
    if (!charge) {
        return;
    }
    unit.charge = null;
    const skill = findSkill(unit, charge.skillId);
    pushEvent(rt, 'chargeRelease', { actor: unit.uid, skillId: charge.skillId });
    if (!skill) {
        return;
    }
    const effects = skill.charge && skill.charge.releaseEffects ? skill.charge.releaseEffects : skill.effects;
    const targets = resolveByRule(rt, unit, skill.target ?? DEFAULT_TARGET_RULE);
    updateFocus(rt, unit, targets);
    applyEffects(rt, unit, effects, targets, skill.id, createEffectContext());
}

/** 行动阶段里一个单位的动作。 */
function actUnit(rt: BattleRuntime, unit: UnitRuntime): void {
    const cadence = basicAttackSkill(unit);
    // 读条先推进：无论这次放的是技能还是普攻，节奏都按普攻（cadence）的间隔走，
    // 技能不会打断读条。这也是「排队的大招不重置读条」能成立的前提。
    unit.nextActionTick = rt.tick + effectiveInterval(cadence, unit, rt.baseActionInterval, rt.maxTicks);
    let chosen: BattleSkillSpec | undefined;
    for (const skill of unit.spec.skills) {
        if (skill.manual || skill.auto !== 'autoCast') {
            continue;
        }
        if (skill.phase !== undefined && skill.phase !== unit.phase) {
            continue;
        }
        if (rt.tick < (unit.cooldowns[skill.id] ?? 0)) {
            continue;
        }
        if (unit.energy < (skill.autoEnergyThreshold ?? 0)) {
            continue;
        }
        if (!chosen) {
            chosen = skill;
            continue;
        }
        const sp = skill.priority ?? 0;
        const cp = chosen.priority ?? 0;
        if (sp > cp || (sp === cp && skill.id < chosen.id)) {
            chosen = skill;
        }
    }
    if (chosen) {
        unit.actions += 1;
        spendEnergy(rt, unit, chosen.energyCost ?? 0);
        if (chosen.cooldownTicks && chosen.cooldownTicks > 0) {
            unit.cooldowns[chosen.id] = rt.tick + chosen.cooldownTicks;
        }
        if (chosen.charge) {
            startCharge(rt, unit, chosen);
            return;
        }
        pushEvent(rt, 'skill', { actor: unit.uid, skillId: chosen.id, skillName: chosen.name, manual: false });
        const targets = resolveByRule(rt, unit, chosen.target ?? DEFAULT_TARGET_RULE);
        updateFocus(rt, unit, targets);
        applyEffects(rt, unit, chosen.effects, targets, chosen.id, createEffectContext());
        return;
    }
    if (!cadence) {
        return;
    }
    const targets = resolveByRule(rt, unit, cadence.target ?? DEFAULT_TARGET_RULE);
    if (targets.length === 0) {
        return;
    }
    updateFocus(rt, unit, targets);
    unit.actions += 1;
    pushEvent(rt, 'attack', { actor: unit.uid, target: targets[0].uid, skillId: cadence.id, skillName: cadence.name });
    // A2：普攻的伤害事件 kind 是 attack，技能才是 skill
    applyEffects(rt, unit, cadence.effects, targets, cadence.id, createEffectContext(), 'attack');
}

/** 行动顺序：速度降序，同速按 uid 升序。 */
function compareActionOrder(a: UnitRuntime, b: UnitRuntime): number {
    if (a.spd !== b.spd) {
        return b.spd - a.spd;
    }
    if (a.uid === b.uid) {
        return 0;
    }
    return a.uid < b.uid ? -1 : 1;
}

/** 到期结算：跳伤、跳治疗、延迟伤害。 */
function resolveDue(rt: BattleRuntime): void {
    for (const unit of rt.units) {
        if (!unit.alive) {
            continue;
        }
        for (const state of unit.states.slice()) {
            if (state.kind !== 'dot' && state.kind !== 'hot') {
                continue;
            }
            // 重伤期间持续伤害暂停：把错过的跳数空推过去，不扣血。
            // 空推而不是冻结 nextTick，是为了复活后按原节奏继续，不会把整段停摆期一次性补算成暴毙。
            if (state.kind === 'dot' && unit.downed) {
                while (rt.tick >= state.nextTick && state.nextTick <= state.expireTick) {
                    state.nextTick += state.interval;
                }
                continue;
            }
            while (unit.alive && rt.tick >= state.nextTick && state.nextTick <= state.expireTick) {
                const source = state.source ? rt.byUid.get(state.source) ?? null : null;
                if (state.kind === 'dot') {
                    dealDamage(rt, source, unit, state.perTick, 'dot', null, null);
                } else {
                    healUnit(rt, source, unit, state.perTick);
                }
                state.nextTick += state.interval;
            }
        }
    }
    const due = rt.pendingDelays.filter((d) => d.dueTick <= rt.tick);
    if (due.length > 0) {
        rt.pendingDelays = rt.pendingDelays.filter((d) => d.dueTick > rt.tick);
        for (const pending of due) {
            const target = rt.byUid.get(pending.targetUid);
            if (!target || !target.alive) {
                continue;
            }
            const raw = Math.floor((pending.sourceAtk * pending.power) / 1000) + pending.flat;
            const bonus = pending.bonus > 0 && target.charge ? Math.floor((raw * pending.bonus) / 1000) : 0;
            const source = pending.sourceUid ? rt.byUid.get(pending.sourceUid) ?? null : null;
            dealDamage(rt, source, target, raw + bonus, 'delay', pending.skillId, null);
        }
    }
}

/** 状态过期。 */
function expireStates(rt: BattleRuntime): void {
    for (const unit of rt.units) {
        if (!unit.alive) {
            continue;
        }
        if (unit.shield > 0 && unit.shieldExpireTick >= 0 && rt.tick >= unit.shieldExpireTick) {
            unit.shield = 0;
            unit.shieldExpireTick = -1;
            pushEvent(rt, 'state', { target: unit.uid, state: 'shield', action: 'expire', value: 0, durationTicks: 0, source: null });
        }
        for (const state of unit.states.slice()) {
            if (rt.tick >= state.expireTick) {
                removeState(rt, unit, state);
            }
        }
    }
}

/** 阶段检查。放在 tick 末尾，切换在下一 tick 生效。 */
function checkPhases(rt: BattleRuntime): void {
    for (const unit of rt.units) {
        if (!unit.alive || unit.downed || !unit.phaseTable) {
            continue;
        }
        const permille = unit.maxHp > 0 ? Math.floor((unit.hp * 1000) / unit.maxHp) : 0;
        for (const entry of unit.phaseTable) {
            if (entry.index <= unit.phase || permille > entry.hpPermille) {
                continue;
            }
            const from = unit.phase;
            unit.phase = entry.index;
            pushEvent(rt, 'phase', { target: unit.uid, from, to: entry.index, hpPermille: permille });
        }
    }
}

/** 单个单位的战果统计。战后页的「谁打了多少、谁被击倒几次」全来自这里。 */
function toUnitSummary(unit: UnitRuntime): BattleUnitSummary {
    return {
        uid: unit.uid,
        side: unit.side,
        actions: unit.actions,
        damageDealt: unit.damageDealt,
        healingDone: unit.healingDone,
        damageTaken: unit.damageTaken,
        downedCount: unit.downedCount,
        ailmentApplied: unit.ailmentApplied,
        ailmentResisted: unit.ailmentResisted,
        lastDownedBy: unit.lastDownedBy,
    };
}

/**
 * 组装摘要。校验和取的是「已经封口」的事件流，所以必须在 end 事件入流之后才调用。
 *
 * downedCounts / downedAtEnd / unitStats 只在重伤模式下写入：
 * death 模式保持旧摘要逐位不变，基线样本的 JSON 对比不受影响。
 */
function buildSummary(rt: BattleRuntime, outcome: BattleOutcome, ticks: number): BattleSummary {
    let hpSum = 0;
    let maxSum = 0;
    for (const unit of rt.allies) {
        hpSum += unit.hp;
        maxSum += unit.maxHp;
    }
    const allyHpPermille = maxSum > 0 ? Math.floor((hpSum * 1000) / maxSum) : 0;
    const summary: BattleSummary = {
        outcome,
        ticks,
        allyAlive: rt.allies.filter((u) => u.alive).length,
        allyHpPermille,
        rounds: Math.ceil(ticks / rt.tickRate),
        checksum: rt.hash.value(),
    };
    if (rt.lethalRule === 'downed') {
        const counts: Record<string, number> = {};
        for (const unit of rt.units) {
            counts[unit.uid] = unit.downedCount;
        }
        summary.downedCounts = counts;
        summary.downedAtEnd = rt.units.filter((u) => u.downed).map((u) => u.uid);
        summary.unitStats = rt.units.map(toUnitSummary);
    }
    return summary;
}

/**
 * 胜负与摘要。end 事件先入流，再算校验和，这样校验和覆盖 end。
 *
 * 判定顺序不可交换：先看敌方是否全失去战斗力（判 win），再看我方（判 lose）。
 * 同归于尽算 win——打 Boss 的目标是杀 Boss，与既有口径一致。
 */
function resolveOutcome(rt: BattleRuntime): void {
    if (rt.over) {
        return;
    }
    let outcome: BattleOutcome | null = null;
    if (rt.enemies.every(isIncapacitated)) {
        outcome = 'win';
    } else if (rt.allies.every(isIncapacitated)) {
        outcome = 'lose';
    } else if (rt.tick + 1 >= rt.maxTicks) {
        outcome = 'timeout';
    }
    if (!outcome) {
        return;
    }
    rt.over = true;
    const ticks = rt.tick + 1;
    let hpSum = 0;
    let maxSum = 0;
    for (const unit of rt.allies) {
        hpSum += unit.hp;
        maxSum += unit.maxHp;
    }
    const allyHpPermille = maxSum > 0 ? Math.floor((hpSum * 1000) / maxSum) : 0;
    const allyAlive = rt.allies.filter((u) => u.alive).length;
    const rounds = Math.ceil(ticks / rt.tickRate);
    pushEvent(rt, 'end', { outcome, ticks, allyAlive, allyHpPermille, rounds });
    rt.summary = buildSummary(rt, outcome, ticks);
}

/** 开战事件。simulate 与 createSession 共用，保证事件流一致。 */
function startBattle(rt: BattleRuntime): void {
    pushEvent(rt, 'start', {
        seed: rt.seed,
        tickRate: rt.tickRate,
        allies: rt.allies.map((u) => ({ uid: u.uid, side: u.side, slot: u.slot, name: u.name })),
        enemies: rt.enemies.map((u) => ({ uid: u.uid, side: u.side, slot: u.slot, name: u.name })),
    });
}

/** 推进一个 tick。顺序即 doc/contracts/sgcity-battle.md 第 6 节的全序。 */
function stepTick(rt: BattleRuntime, commands: readonly TimedCommand[]): void {
    for (const cmd of commands) {
        resolveCommand(rt, cmd);
    }
    for (const unit of rt.units) {
        if (!unit.alive || !unit.charge) {
            continue;
        }
        // A4：蓄力开始的同一 tick 不递减，释放 tick 与 chargeStart 公告的一致
        if (unit.charge.startTick === rt.tick) {
            continue;
        }
        unit.charge.remaining -= 1;
        if (unit.charge.remaining <= 0) {
            releaseCharge(rt, unit);
        }
    }
    resolveDue(rt);
    const order = rt.units.filter((u) => canAct(u)).slice().sort(compareActionOrder);
    for (const unit of order) {
        if (!canAct(unit) || unit.charge) {
            continue;
        }
        if (rt.tick < unit.nextActionTick) {
            continue;
        }
        actUnit(rt, unit);
    }
    expireStates(rt);
    checkPhases(rt);
    resolveOutcome(rt);
}

/**
 * 手动技的剩余冷却。键是配置了冷却的手动技 id，值是剩余 tick（0 = 已就绪）。
 * 战斗页只显示手动技的冷却遮罩，所以自动技不统计；没有冷却的技能也不出现。
 */
function buildCooldowns(rt: BattleRuntime, unit: UnitRuntime): Record<string, number> {
    const cooldowns: Record<string, number> = {};
    for (const skill of unit.spec.skills) {
        if (!skill.manual) {
            continue;
        }
        if (!skill.cooldownTicks || skill.cooldownTicks <= 0) {
            continue;
        }
        const readyTick = unit.cooldowns[skill.id] ?? 0;
        cooldowns[skill.id] = Math.max(0, readyTick - rt.tick);
    }
    return cooldowns;
}

function buildView(rt: BattleRuntime): BattleView {
    const units: BattleUnitView[] = [];
    for (const unit of rt.units) {
        const labels: string[] = [];
        if (unit.shield > 0) {
            labels.push('shield');
        }
        for (const state of unit.states) {
            if (labels.indexOf(state.kind) < 0) {
                labels.push(state.kind);
            }
        }
        const interval = actionIntervalTicks(unit, baseIntervalOf(rt.baseActionInterval, basicAttackSkill(unit)));
        const spd = unit.spd > 1 ? unit.spd : 1;
        units.push({
            uid: unit.uid,
            hp: unit.hp,
            maxHp: unit.maxHp,
            energy: unit.energy,
            alive: unit.alive,
            states: labels,
            cooldowns: buildCooldowns(rt, unit),
            // 三个读数只在 view 里出现，不进结算。UI 直接显示，不得另算一套（计划 §3.4）
            attackIntervalTicks: interval,
            attacksPerSecondPermille: Math.floor((1000 * rt.tickRate) / interval),
            powerSpeedRatioPermille: Math.floor((unit.baseAtk * 1000) / spd),
        });
        // 重伤态只在开启重伤模式时出现；death 模式的 view 与旧版逐位一致
        if (rt.lethalRule === 'downed') {
            units[units.length - 1].downed = unit.downed;
        }
    }
    return { tick: rt.tick, over: rt.over, units };
}

/** 可交互的战斗会话。 */
export class BattleSessionImpl {
    private readonly rt: BattleRuntime;

    constructor(init: BattleInit) {
        this.rt = createBattleRuntime(init);
        startBattle(this.rt);
    }

    get tick(): number {
        return this.rt.tick;
    }

    get over(): boolean {
        return this.rt.over;
    }

    get summary(): BattleSummary | null {
        // A12：返回副本，外部改动不能污染会话内部状态
        return this.rt.summary ? { ...this.rt.summary } : null;
    }

    advance(ticks: number): BattleEvent[] {
        if (!Number.isFinite(ticks) || ticks <= 0) {
            return [];
        }
        const from = this.rt.returnedUpTo;
        let remaining = Math.floor(ticks);
        while (remaining > 0 && !this.rt.over) {
            stepTick(this.rt, NO_COMMANDS);
            this.rt.tick++;
            remaining--;
        }
        const events = this.rt.events.slice(from, this.rt.events.length);
        this.rt.returnedUpTo = this.rt.events.length;
        return events;
    }

    command(cmd: BattleCommand): CommandResult {
        return resolveCommand(this.rt, cmd);
    }

    view(): BattleView {
        return buildView(this.rt);
    }
}

/** 无头结算：按 tick 升序消费指令时间线，一次算完。 */
export function simulateBattle(init: BattleInit, commands?: readonly TimedCommand[]): { summary: BattleSummary; events: BattleEvent[] } {
    const rt = createBattleRuntime(init);
    startBattle(rt);
    const byTick = new Map<number, TimedCommand[]>();
    for (const cmd of commands ?? NO_COMMANDS) {
        const list = byTick.get(cmd.tick);
        if (list) {
            list.push(cmd);
        } else {
            byTick.set(cmd.tick, [cmd]);
        }
    }
    const limit = Math.max(1, rt.maxTicks);
    while (!rt.over && rt.tick < limit) {
        const list = byTick.get(rt.tick);
        stepTick(rt, list ?? NO_COMMANDS);
        rt.tick++;
    }
    if (!rt.over) {
        forceTimeout(rt);
    }
    return { summary: rt.summary as BattleSummary, events: rt.events };
}

/** maxTicks 不合法时的兜底结算。 */
function forceTimeout(rt: BattleRuntime): void {
    rt.over = true;
    const ticks = rt.tick;
    const allyAlive = rt.allies.filter((u) => u.alive).length;
    let hpSum = 0;
    let maxSum = 0;
    for (const unit of rt.allies) {
        hpSum += unit.hp;
        maxSum += unit.maxHp;
    }
    const allyHpPermille = maxSum > 0 ? Math.floor((hpSum * 1000) / maxSum) : 0;
    const rounds = Math.ceil(ticks / rt.tickRate);
    pushEvent(rt, 'end', { outcome: 'timeout', ticks, allyAlive, allyHpPermille, rounds });
    rt.summary = buildSummary(rt, 'timeout', ticks);
}
