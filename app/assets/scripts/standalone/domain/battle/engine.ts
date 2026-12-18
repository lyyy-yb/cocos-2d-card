/**
 * 战斗引擎。固定步长推进，同种子同指令必然同结果。
 *
 * tick 内部的全序见 doc/contracts/sgcity-battle.md 第 6 节：
 * T0 手动指令、T1 蓄力推进、T2 到期结算、T3 行动阶段、T4 状态过期、T5 阶段检查、T6 胜负。
 * 阶段检查放在 tick 末尾，是为了让「播放层立即结算手动指令」与「无头时间线结算」的事件流完全一致。
 */
import type {
    BattleAttackPreference,
    BattleCommand,
    BattleTactics,
    BattleEvent,
    BattleInit,
    BattleOutcome,
    BattleSkillRule,
    BattleSkillSpec,
    BattleSummary,
    BattleTargetRule,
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
    applyShield,
    applyState,
    gainEnergy,
    createEffectContext,
    dealDamage,
    healUnit,
    mitigate,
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
    currentAtk,
    effectiveInterval,
    hpPermilleOf,
    hasSet,
    isDamageOverTime,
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
            // sg4a-3：四种异常也是减益，目标必须在敌方
            case 'ailment':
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

/** CA-02：本场集火。只改当前目标指针与反馈事件，不改战术、不扣能量、不占行动。 */
function setFocus(rt: BattleRuntime, cmd: { uid: string; targetUid: string | null }): CommandResult {
    const unit = rt.byUid.get(cmd.uid);
    if (!unit || unit.side !== 'ally') {
        return { ok: false, reason: 'unknown-unit' };
    }
    if (!canAct(unit)) {
        return { ok: false, reason: 'dead' };
    }
    if (rt.over || battleDecided(rt)) {
        return { ok: false, reason: 'over' };
    }
    let targetUid: string | null = null;
    if (cmd.targetUid !== null) {
        const target = rt.byUid.get(cmd.targetUid);
        if (!target || target.side === unit.side || !target.alive) {
            return { ok: false, reason: 'target' };
        }
        targetUid = target.uid;
    }
    rt.focus[unit.side] = targetUid;
    pushEvent(rt, 'focus', { uid: unit.uid, targetUid });
    return { ok: true };
}

/** CA-06：战中替换单个单位的本场战术，不改英雄与编队存档。 */
function setBattleTactics(rt: BattleRuntime, cmd: { uid: string; tactics?: BattleTactics }): CommandResult {
    const unit = rt.byUid.get(cmd.uid);
    if (!unit || unit.side !== 'ally') return { ok: false, reason: 'unknown-unit' };
    if (!canAct(unit)) return { ok: false, reason: 'dead' };
    if (rt.over || battleDecided(rt)) return { ok: false, reason: 'over' };
    const tactics = cmd.tactics ? {
        ...(cmd.tactics.skills ? { skills: { ...cmd.tactics.skills } } : {}),
        ...(cmd.tactics.attackPreference ? { attackPreference: cmd.tactics.attackPreference } : {}),
    } : null;
    unit.tactics = tactics;
    pushEvent(rt, 'tactics', { uid: unit.uid, count: tactics?.skills ? Object.keys(tactics.skills).length : 0 });
    return { ok: true };
}

export function resolveCommand(rt: BattleRuntime, cmd: BattleCommand): CommandResult {
    // CA-02：集火是独立指令形态，不伪造 skillId，也不改持久化战术。
    if (cmd.kind === 'focus') {
        return setFocus(rt, cmd);
    }
    // CA-06：本场战术替换。空规则表示恢复战前装配。
    if (cmd.kind === 'tactics') {
        return setBattleTactics(rt, cmd);
    }
    /** 结算一条手动技能指令。被拒时不改变任何战斗状态。 */
    // P4-1：逐人自动/手动切换是界面状态，不写存档、不改伤害结算。
    if (cmd.auto !== undefined) {
        return setAutoMode(rt, cmd.uid, cmd.auto);
    }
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
    if (cmd.immediate) {
        const interruptTargets = explicit
            ? explicit.map((uid) => rt.byUid.get(uid)).filter((t): t is UnitRuntime => !!t && t.alive)
            : [];
        for (const target of interruptTargets) {
            if (!target.charge || target.side === unit.side) {
                return rejectCommand(rt, cmd.uid, cmd.skillId, 'no-charge');
            }
        }
        if (hasInterruptEffect(skill) && interruptTargets.some((t) => t.charge !== null)) {
            immediateInterrupt(rt, unit, skill, interruptTargets);
            return { ok: true };
        }
        if (hasInterruptEffect(skill)) {
            return rejectCommand(rt, cmd.uid, cmd.skillId, 'no-charge');
        }
    }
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
    // 排队模式：指令只占一个槽，真正释放发生在该单位下次行动（第 1 优先级）。
    // 能量与冷却在这里就付掉，避免同一份能量被排入两次。读条不动。
    if (rt.manualQueue) {
        if (unit.queued) {
            return rejectCommand(rt, cmd.uid, cmd.skillId, 'queued');
        }
        spendEnergy(rt, unit, cost);
        if (skill.cooldownTicks && skill.cooldownTicks > 0) {
            unit.cooldowns[skill.id] = rt.tick + skill.cooldownTicks;
        }
        unit.queued = { skillId: skill.id, targetUids: explicit ?? [] };
        return { ok: true };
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

/** 自动技在当前 tick 是否可用（手动技不走这里）。 */
function autoSkillReady(rt: BattleRuntime, unit: UnitRuntime, skill: BattleSkillSpec): boolean {
    if (skill.manual || skill.auto !== 'autoCast') {
        return false;
    }
    if (skill.phase !== undefined && skill.phase !== unit.phase) {
        return false;
    }
    if (rt.tick < (unit.cooldowns[skill.id] ?? 0)) {
        return false;
    }
    if (unit.energy < (skill.autoEnergyThreshold ?? 0)) {
        return false;
    }
    return true;
}

/**
 * 手动技能不能由引擎按战术规则自动使用。
 *
 * 手动技默认只由玩家排队释放（计划 §3.4「现有能量手动技降为辅助」）。
 * 但玩家在战术面板上给某个手动技写了「始终释放」或治疗阈值，就等于把这条技能
 * 交给了引擎——这就是 DC2 的「写规则、角色自己打」。
 * 没有规则的技能不接管：energy 与冷却照付，等同玩家排队释放。
 */
function ruledManualReady(rt: BattleRuntime, unit: UnitRuntime, skill: BattleSkillSpec): boolean {
    if (!skill.manual) {
        return false;
    }
    const rule = ruleOf(unit, skill.id);
    if (!rule || rule.mode === 'off') {
        return false;
    }
    // 只有明确的接管意图才接管：写了「始终释放」或设了治疗阈值。
    if (rule.mode !== 'always' && rule.healThresholdPermille === undefined) {
        return false;
    }
    if (skill.phase !== undefined && skill.phase !== unit.phase) {
        return false;
    }
    if (rt.tick < (unit.cooldowns[skill.id] ?? 0)) {
        return false;
    }
    // 手动技的能量门槛就是它自己的消耗：不够就不放，不能打了再扣成 0。
    if (unit.energy < (skill.energyCost ?? 0)) {
        return false;
    }
    return true;
}

/** 技能在当前 tick 能否被战术规则选中（自动技按 auto 字段，手动技按规则接管）。 */
function ruleSelectable(rt: BattleRuntime, unit: UnitRuntime, skill: BattleSkillSpec): boolean {
    return skill.manual ? ruledManualReady(rt, unit, skill) : autoSkillReady(rt, unit, skill);
}

/** 取某个技能的战术规则。没配置视为全缺省。 */
function ruleOf(unit: UnitRuntime, skillId: string): BattleSkillRule | undefined {
    return unit.tactics && unit.tactics.skills ? unit.tactics.skills[skillId] : undefined;
}

function isHealSkill(skill: BattleSkillSpec): boolean {
    for (const effect of skill.effects) {
        if (effect.type === 'heal') {
            return true;
        }
    }
    return false;
}

function hasInterruptEffect(skill: BattleSkillSpec): boolean {
    for (const effect of skill.effects) {
        if (effect.type === 'interruptCharge') {
            return true;
        }
    }
    return false;
}

/** P4-1：战中切换单个单位的技能控制（只本场有效，不写存档、不进校验和）。 */
function setAutoMode(rt: BattleRuntime, uid: string, auto: boolean): CommandResult {
    if (rt.over || battleDecided(rt)) {
        return { ok: false, reason: 'over' };
    }
    const unit = rt.byUid.get(uid);
    if (!unit || unit.side !== 'ally') {
        return { ok: false, reason: 'unknown-unit' };
    }
    if (!unit.alive || unit.downed) {
        return { ok: false, reason: 'dead' };
    }
    unit.autoOverride = auto;
    pushEvent(rt, 'autoMode', { uid, auto });
    return { ok: true };
}

/**
 * P4-3：带打断标签的技能在蓄力窗口内可插队即时释放。
 * 消耗该单位本次行动并重新计时；不占用队列，避免排队等到下次行动才打断。
 */
function immediateInterrupt(rt: BattleRuntime, unit: UnitRuntime, skill: BattleSkillSpec, explicit: UnitRuntime[]): boolean {
    if (!hasInterruptEffect(skill)) {
        return false;
    }
    const charging = explicit.length > 0
        ? explicit.filter((target) => target.alive && target.charge !== null)
        : rt.enemies.filter((target) => target.alive && target.charge !== null);
    if (charging.length === 0) {
        return false;
    }
    const cadence = basicAttackSkill(unit);
    unit.nextActionTick = rt.tick + effectiveInterval(cadence, unit, rt.baseActionInterval, rt.maxTicks);
    unit.delayedTicks = 0;
    unit.actions += 1;
    spendEnergy(rt, unit, skill.energyCost ?? 0);
    if (skill.cooldownTicks && skill.cooldownTicks > 0) {
        unit.cooldowns[skill.id] = rt.tick + skill.cooldownTicks;
    }
    pushEvent(rt, 'skill', { actor: unit.uid, skillId: skill.id, skillName: skill.name, manual: true });
    updateFocus(rt, unit, charging);
    applyEffects(rt, unit, skill.effects, charging, skill.id, createEffectContext());
    return true;
}

/** 攻击目标偏好到目标规则的映射。规则值由战斗线定稿，领域层只传偏好。 */
const PREFERENCE_RULE: Record<BattleAttackPreference, BattleTargetRule> = {
    lowestHp: 'lowestHpEnemy',
    currentTarget: 'currentTarget',
    backEnemy: 'backEnemy',
};

/** 执行一个自动技（含蓄力分支）。手动技的排队释放不走这里，因为能量在入队时已经扣过。 */
function castAutoSkill(rt: BattleRuntime, unit: UnitRuntime, skill: BattleSkillSpec, targets?: UnitRuntime[]): void {
    unit.actions += 1;
    spendEnergy(rt, unit, skill.energyCost ?? 0);
    if (skill.cooldownTicks && skill.cooldownTicks > 0) {
        unit.cooldowns[skill.id] = rt.tick + skill.cooldownTicks;
    }
    if (skill.charge) {
        startCharge(rt, unit, skill);
        return;
    }
    const charging = skill.manual && hasInterruptEffect(skill) && skill.target === 'currentTarget'
        ? rt.units.find(t=>t.side !== unit.side && canAct(t) && t.charge) : undefined;
    const resolved = targets && targets.length > 0 ? targets : charging ? [charging]
        : resolveByRule(rt, unit, skill.target ?? DEFAULT_TARGET_RULE);
    const telegraph = resolved.length === 1 && skill.effects.some(effect =>
        effect.type === 'delayDamage' && (!effect.target || effect.target === skill.target));
    pushEvent(rt, 'skill', { actor: unit.uid, skillId: skill.id, skillName: skill.name, manual: false,
        ...(telegraph ? { target: resolved[0].uid } : {}) });
    updateFocus(rt, unit, resolved);
    applyEffects(rt, unit, skill.effects, resolved, skill.id, createEffectContext());
}

/**
 * 释放排队的手动技。能量与冷却在指令被接受时就付过了，这里只负责结算效果。
 * 排队时指定的目标若已不在场（阵亡或换了阵营），退回技能自身的 target 规则。
 */
function releaseQueued(rt: BattleRuntime, unit: UnitRuntime, skill: BattleSkillSpec, explicit: UnitRuntime[]): void {
    unit.actions += 1;
    if (skill.charge) {
        startCharge(rt, unit, skill);
        return;
    }
    pushEvent(rt, 'skill', { actor: unit.uid, skillId: skill.id, skillName: skill.name, manual: true });
    const resolved = explicit.length > 0 ? explicit : resolveByRule(rt, unit, skill.target ?? DEFAULT_TARGET_RULE);
    updateFocus(rt, unit, resolved);
    applyEffects(rt, unit, skill.effects, resolved, skill.id, createEffectContext());
}

/**
 * 战术规则下的技能选择。判定顺序见 doc/contracts/sgcity-battle.md 第 14.4 节：
 * 可打断的敌方蓄力 → 达到阈值的治疗 → 「始终释放」。同优先级取技能列表靠前者。
 * 返回 undefined 表示这一轮落到普攻。
 */
function chooseByTactics(rt: BattleRuntime, unit: UnitRuntime): BattleSkillSpec | undefined {
    const foes = unit.side === 'ally' ? rt.enemies : rt.allies;
    const own = unit.side === 'ally' ? rt.allies : rt.enemies;

    // 第 2 优先：能打断敌方蓄力的技能。蓄力预警的意义就在于「你有机会打断」，
    // 所以它排在治疗之前——打断成功省下的伤害通常大于一次治疗。
    for (const skill of unit.spec.skills) {
        if (!ruleSelectable(rt, unit, skill)) {
            continue;
        }
        const rule = ruleOf(unit, skill.id);
        if (rule && rule.mode === 'off') {
            continue;
        }
        if (rule && rule.healThresholdPermille !== undefined) {
            continue;
        }
        if (!hasInterruptEffect(skill)) {
            continue;
        }
        const charging = foes.filter((foe) => foe.alive && foe.charge !== null);
        if (charging.length === 0) {
            continue;
        }
        return skill;
    }

    // 第 3 优先：达到阈值的治疗。阈值判定看「有没有低于阈值的存活队友」，重伤单位也算。
    for (const skill of unit.spec.skills) {
        if (!ruleSelectable(rt, unit, skill) || !isHealSkill(skill)) {
            continue;
        }
        const rule = ruleOf(unit, skill.id);
        if (!rule || rule.mode === 'off' || rule.healThresholdPermille === undefined) {
            continue;
        }
        const anyWounded = own.some((mate) => mate.alive && hpPermilleOf(mate) < rule.healThresholdPermille!);
        if (!anyWounded) {
            continue;
        }
        return skill;
    }

    // 第 4 优先：「始终释放」。按技能列表顺序，不看 priority——
    // priority 只在无战术配置的旧行为里用来在多个自动技之间定序。
    for (const skill of unit.spec.skills) {
        if (!ruleSelectable(rt, unit, skill)) {
            continue;
        }
        const rule = ruleOf(unit, skill.id);
        if (rule && rule.mode === 'off') {
            continue;
        }
        if (rule && rule.healThresholdPermille !== undefined) {
            continue;
        }
        return skill;
    }
    return undefined;
}

/** 无战术配置时的选择：沿用旧口径（priority 降序，并列按 skillId 升序）。 */
function chooseLegacy(rt: BattleRuntime, unit: UnitRuntime): BattleSkillSpec | undefined {
    let chosen: BattleSkillSpec | undefined;
    for (const skill of unit.spec.skills) {
        if (!autoSkillReady(rt, unit, skill)) {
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
    return chosen;
}

/** 只治疗不攻击：任意一条规则声明了 healOnly 就生效。 */
function isHealOnly(unit: UnitRuntime): boolean {
    const rules = unit.tactics && unit.tactics.skills ? unit.tactics.skills : null;
    if (!rules) {
        return false;
    }
    for (const id of Object.keys(rules)) {
        if (rules[id].healOnly === true) {
            return true;
        }
    }
    return false;
}

/** 只在没有排队或战术施法时替代普攻，冷却沿用战斗时钟。 */
function roleSkill(rt: BattleRuntime, unit: UnitRuntime): BattleSkillSpec | undefined {
    const role = unit.spec.roleAction;
    if (role !== 'aid' && role !== 'recover' && role !== 'guard') return;
    const id = 'role-' + role;
    if ((unit.cooldowns[id] ?? 0) > rt.tick) return;
    if (role === 'guard') {
        if (hpPermilleOf(unit) >= 500) return;
        return {id, name: '坚守', manual: false, cooldownTicks: 360, target: 'self',
            effects: [{type: 'shield', power: 200, durationTicks: 180}]};
    }
    const group = role === 'recover';
    const wounded = resolveByRule(rt, unit, 'lowestHpAlly')[0];
    if (!wounded || hpPermilleOf(wounded) >= (group ? 750 : 550)) return;
    return {id, name: group ? '抚军' : '急救', manual: false, cooldownTicks: group ? 360 : 270,
        target: group ? 'allAllies' : 'lowestHpAlly', effects: [{type: 'heal', power: group ? 800 : 2000}]};
}

/** 行动阶段里一个单位的动作。 */
function actUnit(rt: BattleRuntime, unit: UnitRuntime): void {
    const cadence = basicAttackSkill(unit);
    // 读条先推进：无论这次放的是技能还是普攻，节奏都按普攻（cadence）的间隔走，
    // 技能不会打断读条。这也是「排队的大招不重置读条」能成立的前提。
    unit.nextActionTick = rt.tick + effectiveInterval(cadence, unit, rt.baseActionInterval, rt.maxTicks);
    // 本次行动周期内累计的延迟到此清零：下一轮延迟重新开始算
    unit.delayedTicks = 0;

    // 第 1 优先：已排队的手动大招。释放完就结束本次行动，读条已经在上一步推进过。
    if (unit.queued) {
        const queued = unit.queued;
        unit.queued = null;
        const skill = findSkill(unit, queued.skillId);
        if (skill) {
            const explicit = queued.targetUids
                .map((uid) => rt.byUid.get(uid))
                .filter((target): target is UnitRuntime => !!target && target.alive);
            releaseQueued(rt, unit, skill, explicit);
            return;
        }
    }

    // P4-1：战中逐人切到手动后，主动技不再自动释放；普攻与读条照常，不取消已开始动作。
    const manualOnly = unit.side === 'ally' && unit.autoOverride === false;
    if (!manualOnly) {
        // 默认自动破招只在本人的行动回合消耗一次机会。明确的技能规则仍由战术选择器处理。
        const charging = unit.spec.autoBreak && unit.side === 'ally' && !isHealOnly(unit)
            ? rt.enemies.find(t => canAct(t) && t.charge) : undefined;
        const breaker = charging && unit.spec.skills.find(s => s.manual && hasInterruptEffect(s)
            && !ruleOf(unit, s.id)?.mode && ruleOf(unit, s.id)?.healThresholdPermille === undefined
            && (s.phase === undefined || s.phase === unit.phase)
            && rt.tick >= (unit.cooldowns[s.id] ?? 0) && unit.energy >= (s.energyCost ?? 0));
        if (charging && breaker) {
            castAutoSkill(rt, unit, breaker, [charging]);
            return;
        }
        const chosen = (unit.tactics ? chooseByTactics(rt, unit) : chooseLegacy(rt, unit)) ?? roleSkill(rt, unit);
        if (chosen) {
            castAutoSkill(rt, unit, chosen);
            return;
        }
    }
    if (!cadence) {
        return;
    }
    if (isHealOnly(unit)) {
        // 只治疗不攻击：这一轮没触发治疗就空转，不普攻
        return;
    }
    // 「关闭」对普攻同样生效：普攻也是技能，关掉它这个单位就不出手（DC2 的常见配法）。
    const cadenceRule = ruleOf(unit, cadence.id);
    if (cadenceRule && cadenceRule.mode === 'off') {
        return;
    }
    const attackRule: BattleTargetRule =
        unit.tactics && unit.tactics.attackPreference
            ? PREFERENCE_RULE[unit.tactics.attackPreference]
            : unit.spec.roleAction === 'finish' ? 'lowestHpEnemy' : cadence.target ?? DEFAULT_TARGET_RULE;
    const ranged = !unit.tactics?.attackPreference && unit.spec.roleAction === 'suppress'
        ? rt.units.find(u => u.side !== unit.side && u.spec.ranged && canAct(u)) : undefined;
    const targets = ranged ? [ranged] : resolveByRule(rt, unit, attackRule);
    if (targets.length === 0) {
        return;
    }
    const focused = rt.focus[unit.side] === targets[0].uid;
    updateFocus(rt, unit, targets);
    unit.actions += 1;
    pushEvent(rt, 'attack', { actor: unit.uid, target: targets[0].uid, skillId: cadence.id, skillName: cadence.name });
    // A2：普攻的伤害事件 kind 是 attack，技能才是 skill
    const hit = createEffectContext();
    applyEffects(rt, unit, cadence.effects, targets, cadence.id, hit, 'attack');
    if (unit.spec.blueSet === 'break' && focused && hit.damageDealt > 0
        && targets[0].side !== unit.side && canAct(unit) && canAct(targets[0])) {
        dealDamage(rt, unit, targets[0], mitigate(targets[0], Math.floor(currentAtk(unit) * 35 / 100)),
            'skill', 'set-pozhen', null);
    }
    if (unit.spec.whiteSets?.follow && !unit.followed && canAct(unit)) {
        unit.followed = true;
        const next = canAct(targets[0]) ? targets[0] : resolveByRule(rt, unit, attackRule)[0];
        if (next && next.side !== unit.side) dealDamage(rt, unit, next,
            mitigate(next, Math.floor(currentAtk(unit) / 2)), 'skill', 'set-youlie', null);
    }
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
            const damageOverTime = isDamageOverTime(state.kind);
            if (!damageOverTime && state.kind !== 'hot') {
                continue;
            }
            // 重伤期间持续伤害暂停：把错过的跳数空推过去，不扣血。
            // 空推而不是冻结 nextTick，是为了复活后按原节奏继续，不会把整段停摆期一次性补算成暴毙。
            if (damageOverTime && unit.downed) {
                while (rt.tick >= state.nextTick && state.nextTick <= state.expireTick) {
                    state.nextTick += state.interval;
                }
                continue;
            }
            while (unit.alive && rt.tick >= state.nextTick && state.nextTick <= state.expireTick) {
                const source = state.source ? rt.byUid.get(state.source) ?? null : null;
                // 持续伤害按种类分流：dot 与流血/中毒/灼烧都跳伤，只有 hot 跳治疗
                if (damageOverTime) {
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
            const guard = pending.skillId === 'skill-e0290-mark' && rt.units.find(u => u !== target
                && u.side === target.side && u.spec.roleAction === 'cover' && canAct(u) && !u.covered);
            const shared = guard ? Math.floor((raw + bonus) / 2) : 0;
            if (guard && shared > 0) {
                guard.covered = true;
                dealDamage(rt, source, guard, shared, 'delay', 'role-cover', null);
            }
            dealDamage(rt, source, target, raw + bonus - shared, 'delay', pending.skillId, null);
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
            if (unit.isBoss) for (const foe of rt.units) {
                if (foe.side === unit.side || !canAct(foe) || !hasSet(foe,'SET-CHIBI',4)) continue;
                applyState(rt,foe,foe,'atkUp',200,180,{polarity:'buff',subKind:'chibi'});
                applyState(rt,foe,foe,'defUp',100,180,{polarity:'buff',subKind:'chibi'});
            }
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
        const hpByUid: Record<string, number> = {};
        const energyByUid: Record<string, number> = {};
        const cooldownsByUid: Record<string, Record<string, number>> = {};
        for (const unit of rt.units) {
            counts[unit.uid] = unit.downedCount;
        }
        summary.downedCounts = counts;
        summary.downedAtEnd = rt.units.filter((u) => u.downed).map((u) => u.uid);
        summary.unitStats = rt.units.map(toUnitSummary);
        for (const unit of rt.allies) {
            hpByUid[unit.uid] = hpPermilleOf(unit);
            energyByUid[unit.uid] = unit.energy;
            cooldownsByUid[unit.uid] = buildCooldowns(rt, unit);
        }
        summary.allyHpPermilleByUid = hpByUid;
        summary.allyEnergyByUid = energyByUid;
        summary.allyCooldownsByUid = cooldownsByUid;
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
    for (const unit of rt.units) {
        if (canAct(unit) && hasSet(unit,'SET-TIANCE',4)) gainEnergy(rt,unit,250,'refund',true);
        if (unit.spec.blueSet === 'fortify' && canAct(unit)) {
            applyShield(rt, unit, unit, Math.floor(unit.maxHp / 5), 180);
        }
        const guardian = rt.units.find(u => u.side === unit.side && canAct(u) && hasSet(u,'SET-ZHENGUO',4));
        if (guardian && canAct(unit)) {
            applyState(rt,guardian,unit,'atkUp',120,240,{polarity:'buff',subKind:'zhenguo'});
            applyState(rt,guardian,unit,'defUp',80,240,{polarity:'buff',subKind:'zhenguo'});
        }
    }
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
    const order = rt.units.filter(canAct).sort(rt.tick === 0
        ? (a,b) => Number(b.spec.blueSet === 'swift') - Number(a.spec.blueSet === 'swift') || compareActionOrder(a,b)
        : compareActionOrder);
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
            downed: rt.lethalRule === 'downed' ? unit.downed : undefined,
            states: labels,
            cooldowns: buildCooldowns(rt, unit),
            // 三个读数只在 view 里出现，不进结算。UI 直接显示，不得另算一套（计划 §3.4）
            attackIntervalTicks: interval,
            attacksPerSecondPermille: Math.floor((1000 * rt.tickRate) / interval),
            powerSpeedRatioPermille: Math.floor((unit.baseAtk * 1000) / spd),
        });
        // 排队状态只在排队模式下写，避免给旧消费方多出一个没有意义的 null 字段
        if (rt.manualQueue) {
            units[units.length - 1].queuedSkillId = unit.queued ? unit.queued.skillId : null;
        }
        // P4-1/P4-3：逐人控制与蓄力倒计时都从权威运行时读，UI 不另算一套。
        units[units.length - 1].manualOverride = unit.autoOverride === null ? undefined : !unit.autoOverride;
        if (unit.charge) {
            const chargeSkill = findSkill(unit, unit.charge.skillId);
            units[units.length - 1].charge = {
                skillId: unit.charge.skillId,
                skillName: chargeSkill?.name ?? unit.charge.skillId,
                remainingTicks: Math.max(0, unit.charge.remaining),
                releaseTick: unit.charge.releaseTick,
            };
        }
    }
    return { tick: rt.tick, over: rt.over, units, focusUid: rt.focus.ally };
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

    skip(commands?: readonly TimedCommand[]): BattleSummary {
        if (!this.rt.over) {
            const byTick = new Map<number, TimedCommand[]>();
            for (const cmd of commands ?? NO_COMMANDS) {
                const list = byTick.get(cmd.tick);
                if (list) {
                    list.push(cmd);
                } else {
                    byTick.set(cmd.tick, [cmd]);
                }
            }
            while (!this.rt.over) {
                const list = byTick.get(this.rt.tick) ?? NO_COMMANDS;
                stepTick(this.rt, list);
                this.rt.tick++;
            }
        }
        this.rt.returnedUpTo = this.rt.events.length;
        if (this.rt.summary) {
            return { ...this.rt.summary };
        }
        forceTimeout(this.rt);
        return this.rt.summary!;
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

// ---------------------------------------------------------------------------
// CA-01/CA-02 自评回归：本文件不含测试代码，相关确定性用例见
// app/tests/sg-remediation-v1.test.ts（集火复现、战前默认、非法目标、HUD 回退）。
