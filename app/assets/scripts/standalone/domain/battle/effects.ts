/**
 * 效果结算。所有数值都是整数，不产生浮点。
 */
import { beats, columnLink } from '../fieldTactics';
import type {
    BattleAilmentKind,
    BattleDamageEventData,
    BattleEffectSpec,
    BattleEvent,
    BattleEventData,
    BattleEventType,
    BattleHealEventData,
    BattleShieldEventData,
    BattleStackMode,
} from '../../contract/battle';
import {
    CHARGE_RETRY_LOCK,
    DELAY_ACTION_CAP_TICKS,
    DEFAULT_STATE_INTERVAL,
    DOWNED_DODGE_PERMILLE,
    ENERGY_ON_DEAL_DAMAGE,
    ENERGY_ON_TAKE_DAMAGE,
    REVIVE_HP_PERMILLE,
} from './constants';
import {
    BattleRuntime,
    RuntimeState,
    RuntimeStateKind,
    UnitRuntime,
    clampEnergy,
    canAct,
    hasSet,
    currentAtk,
    currentDef,
    hpPermilleOf,
    plagueReductionOf,
    resistOf,
} from './state';
import { isCrossRule, resolveByRule } from './target';

/** 一次行动的上下文：受击能量只发一次，击杀标记给 onKillOnly 用。 */
export interface EffectContext {
    damaged?: Set<UnitRuntime>;
    /** 本次行动已经发过受击能量的目标 */
    tookEnergy: Set<string>;
    /** 本次行动是否杀死了敌方单位 */
    killedEnemy: boolean;
    /** 本次行动已造成的伤害合计。吸血按它结算。 */
    damageDealt: number;
}

export function createEffectContext(): EffectContext {
    return { tookEnergy: new Set<string>(), killedEnemy: false, damageDealt: 0 };
}

export function pushEvent(rt: BattleRuntime, type: BattleEventType, data: BattleEventData): void {
    const event: BattleEvent = { tick: rt.tick, type, data };
    rt.events.push(event);
    // A14：P4 逐人控制/暂停/选目标同样只是界面反馈，不进校验和：
    // 同一场战斗用不同操作面板配置，结算摘要必须一致。
    if (type !== 'rejected' && type !== 'autoMode' && type !== 'focus') {
        rt.hash.push(event);
    }
}

function hpPermille(unit: UnitRuntime): number {
    return unit.maxHp > 0 ? Math.floor((unit.hp * 1000) / unit.maxHp) : 0;
}

/** 闪避概率千分比：自身闪避增益之和。0 表示不闪避。 */
export function dodgePermilleOf(unit: UnitRuntime): number {
    let value = hasSet(unit, 'SET-HUANYING') ? 100 : 0;
    for (const state of unit.states) {
        if (state.kind === 'dodgeUp') {
            value += state.value;
        }
    }
    return Math.min(1000, value);
}

/** 目标身上是否挂着指定异常。 */
export function hasAilmentOf(unit: UnitRuntime, ailment: BattleAilmentKind): boolean {
    for (const state of unit.states) {
        if (state.kind === ailment) {
            return true;
        }
    }
    return false;
}

/** 指定异常在目标身上的累计层数。异常按叠加策略合并在一个状态里，层数单独记。 */
export function ailmentLayersOf(unit: UnitRuntime, ailment: BattleAilmentKind): number {
    for (const state of unit.states) {
        if (state.kind === ailment) {
            return state.stacks;
        }
    }
    return 0;
}

/** 指定异常的增伤千分比。 */
export function ailmentAmpOf(unit: UnitRuntime, ailment: BattleAilmentKind): number {
    let value = 0;
    for (const state of unit.states) {
        if (state.kind === 'ailmentAmp' && state.subKind === ailment) {
            value += state.value;
        }
    }
    return value;
}

/** 目标是否被标记过。 */
export function isMarkedOf(unit: UnitRuntime): boolean {
    for (const state of unit.states) {
        if (state.kind === 'mark') {
            return true;
        }
    }
    return false;
}

/** 能量变化。夹紧后没有变化就不发事件。 */
export function gainEnergy(rt: BattleRuntime, unit: UnitRuntime, amount: number, reason: 'deal' | 'take' | 'refund', fixed = false): void {
    if (!unit.alive) {
        return;
    }
    const before = unit.energy;
    // 单位级能量倍率：内容线用来让某个单位更早攒出手动技
    const factor = reason !== 'refund' && hasSet(unit, 'SET-SHENJI') ? 120 : 100;
    const scaled = fixed ? amount : Math.floor(amount * unit.energyGainPermille * factor / 100000);
    unit.energy = clampEnergy(unit.energy + scaled);
    const delta = unit.energy - before;
    if (delta === 0) {
        return;
    }
    pushEvent(rt, 'energy', { target: unit.uid, amount: delta, energyAfter: unit.energy, reason });
}

/** 扣除能量并发事件。手动技消耗用。 */
export function spendEnergy(rt: BattleRuntime, unit: UnitRuntime, amount: number): void {
    const before = unit.energy;
    unit.energy = clampEnergy(unit.energy - amount);
    const delta = unit.energy - before;
    if (delta === 0) {
        return;
    }
    pushEvent(rt, 'energy', { target: unit.uid, amount: delta, energyAfter: unit.energy, reason: 'cost' });
}

/** 减免后的伤害。def 是减免点，夹在 0~800，所以结果不会为负。 */
export function mitigate(target: UnitRuntime, raw: number): number {
    if (raw <= 0) {
        return 0;
    }
    return Math.floor((raw * (1000 - currentDef(target))) / 1000);
}

/** 单位死亡。死亡后不再被选为目标，蓄力与状态一并清除。 */
export function killUnit(rt: BattleRuntime, target: UnitRuntime, killer: UnitRuntime | null): void {
    if (!target.alive) {
        return;
    }
    target.alive = false;
    target.downed = false;
    target.hp = 0;
    target.shield = 0;
    target.shieldExpireTick = -1;
    target.charge = null;
    target.states = [];
    pushEvent(rt, 'death', { target: target.uid, side: target.side, killer: killer ? killer.uid : null });
}

/**
 * 进入重伤态（lethalRule='downed'）。
 *
 * 与阵亡的区别：单位仍在场（alive 仍为 true），能被攻击、能被治疗；
 * 状态不清空——持续伤害只是暂停跳数，复活后接着跳；蓄力必须中断（倒地不能继续蓄力）。
 * 击倒次数是战后重伤层数的唯一来源，复活后再归零会继续累加。
 */
export function enterDowned(rt: BattleRuntime, target: UnitRuntime, source: UnitRuntime | null): void {
    // 已经重伤的不重复计数：重伤期间再次受击仍是同一层，计划 §3.4 的口径
    if (target.downed) {
        return;
    }
    target.hp = 0;
    target.downed = true;
    target.downedCount += 1;
    target.lastDownedBy = source ? source.uid : null;
    target.charge = null;
    target.shield = 0;
    target.shieldExpireTick = -1;
    pushEvent(rt, 'downed', {
        target: target.uid,
        side: target.side,
        downedCount: target.downedCount,
        source: source ? source.uid : null,
    });
    // 同侧 Boss 被击倒的怒吼联动（契约 §21，2026-12-10）：孟获/祝融互相挂钩。
    // 只看有 phaseTable 的单位（isBoss），普通小兵倒下不触发；函数开头的
    // 重伤态 guard 保证一次倒地只结算一次，复活后再倒地会再次触发并累加。
    if (rt.lethalRule === 'downed' && target.isBoss) {
        for (const mate of rt.units) {
            const enrage = mate.spec.enrageOnBossDowned;
            if (!enrage || mate === target || mate.side !== target.side) {
                continue;
            }
            if (!mate.alive || mate.downed) {
                continue;
            }
            mate.enrageAtkPermille += enrage.atkPermille;
            pushEvent(rt, 'enrage', {
                actor: mate.uid,
                source: target.uid,
                atkPermille: enrage.atkPermille,
                total: mate.enrageAtkPermille,
            });
        }
    }
}

/**
 * 从重伤态复活。被治疗到最大生命的 30%（含）以上时由 healUnit 触发，
 * 复活不额外回血——血量就是这次治疗结束时的血量。
 */
export function reviveUnit(rt: BattleRuntime, target: UnitRuntime, source: UnitRuntime | null): void {
    if (!target.downed) {
        return;
    }
    target.downed = false;
    pushEvent(rt, 'revive', {
        target: target.uid,
        side: target.side,
        hpAfter: target.hp,
        source: source ? source.uid : null,
    });
}

/** 结算一次伤害。ctx 为空表示不是行动产生的伤害（跳伤、延迟、反弹），不发受击能量。 */
export function dealDamage(
    rt: BattleRuntime,
    source: UnitRuntime | null,
    target: UnitRuntime,
    raw: number,
    kind: 'attack' | 'skill' | 'dot' | 'reflect' | 'delay',
    skillId: string | null,
    ctx: EffectContext | null,
    allowReflect: boolean = true,
): void {
    if (!target.alive || raw <= 0) {
        return;
    }
    // 闪避：骑影迂回这类分支给自身挂闪避增益，增益值就是概率千分比。
    // 闪避与重伤闪避同口径：不扣血、不给受击能量、不触发反弹，但仍发一条 dodged 事件。
    const dodgePermille = dodgePermilleOf(target);
    if (dodgePermille > 0 && rt.rng.nextInt(1000) < dodgePermille) {
        const missed: BattleDamageEventData = {
            source: source ? source.uid : null,
            target: target.uid,
            amount: 0,
            shieldAbsorbed: 0,
            hpAfter: target.hp,
            overkill: 0,
            kind,
            dodged: true,
        };
        if (skillId) {
            missed.skillId = skillId;
        }
        pushEvent(rt, 'damage', missed);
        if (source && source.side !== target.side && canAct(source) && canAct(target)
            && allowReflect && (kind === 'attack' || kind === 'skill')
            && hasSet(target,'SET-HUANYING',4) && rt.tick >= (target.counterReady ?? 0)) {
            target.counterReady = rt.tick + 90;
            dealDamage(rt,target,source,mitigate(source,Math.floor(currentAtk(target)*80/100)),
                'skill','set-huanying',null,false);
        }
        return;
    }
    // 重伤闪避：倒地单位不是必中靶子。闪避时不扣血、不给受击能量、不触发反弹，
    // 但仍发一条 amount=0 的 damage（dodged=true），播放层据此播「闪避」而不是「无损命中」。
    if (target.downed && rt.lethalRule === 'downed' && rt.rng.nextInt(1000) < DOWNED_DODGE_PERMILLE) {
        const miss: BattleDamageEventData = {
            source: source ? source.uid : null,
            target: target.uid,
            amount: 0,
            shieldAbsorbed: 0,
            hpAfter: target.hp,
            overkill: 0,
            kind,
            dodged: true,
        };
        if (skillId) {
            miss.skillId = skillId;
        }
        pushEvent(rt, 'damage', miss);
        return;
    }
    // A5：反弹要在致死一击前抓出来，killUnit 会清空目标身上的状态
    const reflectStates: RuntimeState[] = [];
    if (allowReflect && source && source.alive && source.side !== target.side) {
        for (const state of target.states) {
            if (state.kind === 'reflect') {
                reflectStates.push(state);
            }
        }
    }
    if (kind === 'attack' && source && source.side !== target.side && isMarkedOf(target)) {
        raw = Math.floor(raw * 110 / 100);
    }
    let counter = false;
    let cooperation: BattleDamageEventData['cooperation'];
    if (kind === 'attack' && source && source.side !== target.side && source.spec.troop && target.spec.troop) {
        const ally = source.side === 'ally' ? source : target;
        const attacking = source === ally;
        const front = ally.slot < 3;
        const style = ally.spec.arrayStyle;
        let delta = 0;
        if (beats[source.spec.troop] === target.spec.troop) {
            counter = true;
            delta += 120;
        }
        if (style === 'scale' && !attacking) delta += front ? -120 : 120;
        if (style === 'arrow' && front) delta += 120;
        if (style === 'wing') delta += attacking ? (front ? 0 : 150) : (front ? 100 : 0);

        // 按实时站位查搭档，不能按存活列表下标配对。倒地、复起在下一击立即体现。
        const mate = rt.allies.find(u => u.slot === ally.slot + (front ? 3 : -3));
        if (mate && canAct(mate) && canAct(ally)) {
            const link = front ? columnLink(ally.spec.troop, mate.spec.troop) : columnLink(mate.spec.troop, ally.spec.troop);
            const half = target.hp * 2 <= target.maxHp;
            const amount = !front && attacking ? (link === 'coverFire' ? 100 : link === 'pincer' && half ? 180 : 0)
                : front && !attacking ? (link === 'counsel' ? -80 : link === 'relief' && half ? -150 : 0) : 0;
            if (amount) {
                cooperation = link;
                delta += amount;
            }
        }
        if (delta) raw = Math.max(1, Math.floor(raw * (1000 + delta) / 1000));
    }
    let remaining = raw;
    if (target.spec.whiteSets?.shield && !target.shieldTriggered && !target.downed
        && raw * 5 >= target.maxHp && kind !== 'dot' && kind !== 'reflect') {
        target.shieldTriggered = true;
        applyShield(rt, target, target, Math.floor(target.maxHp * 150 / 1000), 150);
    }
    let absorbed = 0;
    if (target.shield > 0) {
        absorbed = Math.min(target.shield, remaining);
        target.shield -= absorbed;
        remaining -= absorbed;
    }
    // A3：盾被打空就清掉过期时间，之后再上盾按新盾自己的时长过期
    if (target.shield <= 0) {
        target.shieldExpireTick = -1;
    }
    const survive = !target.lastStandUsed && canAct(target) && remaining >= target.hp && hasSet(target,'SET-BUMIE',4);
    if (survive) {
        target.lastStandUsed = true;
        remaining = Math.max(0, target.hp - 1);
    }
    const overkill = Math.max(0, remaining - target.hp);
    target.hp = Math.max(0, target.hp - remaining);
    // 战果统计：damageDealt 是落到生命上的实伤（含溢出），damageTaken 还要算上被护盾吃掉的部分
    if (source) {
        source.damageDealt += remaining;
    }
    // 吸血按本次行动的伤害结算，只统计攻击与技能伤害，反弹与延迟伤害不算
    if (ctx && source && (kind === 'attack' || kind === 'skill')) {
        ctx.damageDealt += remaining;
        if (kind === 'skill' && remaining > 0 && source.side !== target.side && hasSet(source,'SET-FENTIAN',4)) {
            (ctx.damaged ??= new Set()).add(target);
        }
    }
    target.damageTaken += remaining + absorbed;
    const data: BattleDamageEventData = {
        source: source ? source.uid : null,
        target: target.uid,
        amount: remaining,
        shieldAbsorbed: absorbed,
        hpAfter: target.hp,
        overkill,
        kind,
    };
    if (counter) data.counter = true;
    if (cooperation) data.cooperation = cooperation;
    if (skillId) {
        data.skillId = skillId;
    }
    pushEvent(rt, 'damage', data);
    if (survive) applyShield(rt,target,target,Math.floor(target.maxHp / 5),180);
    // A7：death 紧跟在 damage 后面，被这一击打死的单位不再从这一击拿受击能量
    const died = target.hp <= 0;
    if (died) {
        if (source && source.side !== target.side && ctx) {
            ctx.killedEnemy = true;
        }
        // 两种口径：death 立即阵亡（旧行为）；downed 只倒地，还能被救起来
        if (rt.lethalRule === 'downed') {
            enterDowned(rt, target, source);
        } else {
            killUnit(rt, target, source);
        }
    }
    if (source && kind !== 'reflect') {
        gainEnergy(rt, source, ENERGY_ON_DEAL_DAMAGE, 'deal');
    }
    if (!died && ctx && (kind === 'attack' || kind === 'skill') && !ctx.tookEnergy.has(target.uid)) {
        ctx.tookEnergy.add(target.uid);
        gainEnergy(rt, target, ENERGY_ON_TAKE_DAMAGE, 'take');
    }
    if (reflectStates.length > 0 && source) {
        for (const state of reflectStates) {
            const reflectRaw = Math.floor((raw * state.value) / 1000);
            if (reflectRaw > 0) {
                dealDamage(rt, target, source, reflectRaw, 'reflect', null, ctx, false);
            }
        }
    }
}

/** 治疗。不超上限。重伤单位被治到阈值以上时在这里复活。瘟疫会削减治疗量。 */
export function healUnit(rt: BattleRuntime, source: UnitRuntime | null, target: UnitRuntime, amount: number): void {
    if (!target.alive || amount <= 0) {
        return;
    }
    // 瘟疫只影响治疗：削减的是「治进来多少」，不影响护盾与伤害
    if (source?.spec.whiteSets?.mercy) amount = Math.floor(amount * 1200 / 1000);
    const reduction = plagueReductionOf(target);
    const scaled = reduction > 0 ? Math.floor((amount * (1000 - reduction)) / 1000) : amount;
    const room = target.maxHp - target.hp;
    const actual = Math.min(scaled, room);
    if (actual <= 0) {
        return;
    }
    target.hp += actual;
    if (source) {
        source.healingDone += actual;
        if (source.spec.whiteSets?.cleanse && !source.cleansed) {
            const debuff = target.states.find(s => s.polarity === 'debuff');
            if (debuff) {
                source.cleansed = true;
                removeState(rt, target, debuff);
            }
        }
    }
    const data: BattleHealEventData = {
        source: source ? source.uid : null,
        target: target.uid,
        amount: actual,
        hpAfter: target.hp,
    };
    pushEvent(rt, 'heal', data);
    // 复活判定放在 heal 之后：事件流是「先治疗、后复活」，播放层先跳治疗数字再播起身
    if (target.downed && hpPermilleOf(target) >= REVIVE_HP_PERMILLE) {
        reviveUnit(rt, target, source);
    }
}

/** 护盾。叠加不清零，取较晚的到期时间。 */
export function applyShield(rt: BattleRuntime, source: UnitRuntime | null, target: UnitRuntime, amount: number, durationTicks: number): void {
    if (!target.alive || amount <= 0) {
        return;
    }
    if (hasSet(target,'SET-BUMIE')) amount = Math.floor(amount * 115 / 100);
    target.shield += amount;
    const expire = rt.tick + durationTicks;
    if (expire > target.shieldExpireTick) {
        target.shieldExpireTick = expire;
    }
    const data: BattleShieldEventData = {
        source: source ? source.uid : null,
        target: target.uid,
        amount,
        shieldAfter: target.shield,
    };
    pushEvent(rt, 'shield', data);
}

/** 移除一个状态并发过期事件。 */
export function removeState(rt: BattleRuntime, target: UnitRuntime, state: RuntimeState): void {
    const index = target.states.indexOf(state);
    if (index < 0) {
        return;
    }
    target.states.splice(index, 1);
    pushEvent(rt, 'state', {
        target: target.uid,
        state: state.kind,
        action: 'expire',
        value: state.value,
        durationTicks: state.remaining,
        source: state.source,
    });
}

export interface StateOptions {
    stack?: BattleStackMode;
    perTick?: number;
    interval?: number;
    polarity: 'buff' | 'debuff';
    /** 子类型。同一种状态按子类型分开挂，异常增伤用它区分增幅的是哪种异常。 */
    subKind?: string;
}

/** 挂一个状态。叠加策略由内容表决定。 */
export function applyState(
    rt: BattleRuntime,
    source: UnitRuntime | null,
    target: UnitRuntime,
    kind: RuntimeStateKind,
    value: number,
    durationTicks: number,
    options: StateOptions,
): void {
    if (!target.alive) {
        return;
    }
    if (source && source.side === target.side && options.polarity === 'buff' && !options.subKind) {
        const extra = (hasSet(source,'SET-TIANCE') ? 25 : 0) + (hasSet(source,'SET-SHENJI') ? 15 : 0);
        durationTicks = Math.floor(durationTicks * (100 + extra) / 100);
    }
    const stack: BattleStackMode = options.stack ?? 'replace';
    const existing = target.states.find((s) => s.kind === kind && s.subKind === options.subKind);
    if (existing) {
        if (stack === 'max') {
            if (existing.value >= value) {
                return;
            }
        } else if (stack === 'stack') {
            existing.value += value;
            // A1：dot/hot 真正结算的是每跳数值，叠加时必须一起涨，否则状态事件报的数字与实际伤害对不上
            existing.perTick += options.perTick ?? 0;
            existing.stacks += 1;
            existing.remaining = durationTicks;
            existing.expireTick = rt.tick + durationTicks;
            pushEvent(rt, 'state', {
                target: target.uid,
                state: kind,
                action: 'apply',
                value: existing.value,
                durationTicks,
                source: source ? source.uid : null,
            });
            return;
        }
        removeState(rt, target, existing);
    }
    const state: RuntimeState = {
        kind,
        value,
        perTick: options.perTick ?? 0,
        interval: options.interval ?? DEFAULT_STATE_INTERVAL,
        nextTick: rt.tick + (options.interval ?? DEFAULT_STATE_INTERVAL),
        remaining: durationTicks,
        expireTick: rt.tick + durationTicks,
        source: source ? source.uid : null,
        polarity: options.polarity,
        stacks: 1,
        subKind: options.subKind,
    };
    target.states.push(state);
    pushEvent(rt, 'state', {
        target: target.uid,
        state: kind,
        action: 'apply',
        value,
        durationTicks,
        source: source ? source.uid : null,
    });
}

/** 条件判定。条件不满足时效果静默跳过。 */
function conditionOk(rt: BattleRuntime, actor: UnitRuntime, effect: BattleEffectSpec, target: UnitRuntime | undefined): boolean {
    const cond = effect.when;
    if (!cond) {
        return true;
    }
    switch (cond.kind) {
        case 'always':
            return true;
        case 'casterHpBelow':
            return hpPermille(actor) < cond.permille;
        case 'casterHpAtLeast':
            return hpPermille(actor) >= cond.permille;
        case 'targetHpBelow':
            return target ? hpPermille(target) < cond.permille : false;
        case 'targetHpAtLeast':
            return target ? hpPermille(target) >= cond.permille : false;
        case 'targetIsCharging':
            return target ? target.charge !== null : false;
        case 'targetIsBoss':
            return target ? target.isBoss : false;
        case 'selfIsTarget':
            return target === actor;
        case 'targetHasAilment':
            return target ? hasAilmentOf(target, cond.ailment) : false;
        case 'targetIsMarked':
            return target ? isMarkedOf(target) : false;
        default:
            return true;
    }
}

/** 效果的目标集合。跨集合规则单独解析，其余继承技能目标集合。 */
function resolveEffectTargets(rt: BattleRuntime, actor: UnitRuntime, effect: BattleEffectSpec, skillTargets: readonly UnitRuntime[]): UnitRuntime[] {
    const rule = effect.target;
    if (!rule) {
        if (effect.type === 'energyRefund' || effect.type === 'reflect') {
            return actor.alive ? [actor] : [];
        }
        return skillTargets.slice();
    }
    if (isCrossRule(rule)) {
        return resolveByRule(rt, actor, rule);
    }
    return skillTargets.slice();
}

/** 结算一个技能的效果列表。效果按数组顺序结算。kind 决定伤害事件的类型：普攻 attack，技能 skill。 */
export function applyEffects(
    rt: BattleRuntime,
    actor: UnitRuntime,
    effects: readonly BattleEffectSpec[],
    skillTargets: readonly UnitRuntime[],
    skillId: string | null,
    ctx: EffectContext,
    kind: 'attack' | 'skill' = 'skill',
): void {
    for (const effect of effects) {
        applyEffect(rt, actor, effect, skillTargets, skillId, ctx, kind);
    }
    if (!canAct(actor) || !skillId || skillId.startsWith('set-')) return;
    if (hasSet(actor,'SET-SHENJI',4)) {
        actor.completedActions = (actor.completedActions ?? 0) + 1;
        if (actor.completedActions % 3 === 0) gainEnergy(rt,actor,180,'refund',true);
    }
    if (kind !== 'skill' || !actor.spec.skills.some(s => s.id === skillId && s.manual)) return;
    if (hasSet(actor,'SET-DUCHAO',4) && rt.tick >= (actor.poisonReady ?? 0)) {
        for (const enemy of skillTargets) {
            const poison = enemy.states.find(s => s.kind === 'poison');
            if (enemy.side === actor.side || !canAct(enemy) || !poison?.perTick) continue;
            actor.poisonReady = rt.tick + 120;
            dealDamage(rt,actor,enemy,poison.perTick,'dot','set-duchao',null);
            break;
        }
    }
    if (hasSet(actor,'SET-FENTIAN',4) && ctx.damaged) {
        for (const enemy of ctx.damaged) {
            const burn = enemy.states.find(s => s.kind === 'burn');
            if (!canAct(actor) || !canAct(enemy) || !burn?.perTick) continue;
            dealDamage(rt,actor,enemy,burn.perTick,'dot','set-fentian',null);
        }
    }
    if (hasSet(actor,'SET-WUSHUANG',4) && !actor.extraAttackUsed && canAct(actor)) {
        const basic = actor.spec.skills.find(s=>s.auto === 'basicAttack');
        if (!basic || actor.tactics?.skills?.[basic.id]?.mode === 'off') return;
        const target = skillTargets.find(t=>t.side !== actor.side && canAct(t))
            ?? resolveByRule(rt,actor,basic.target ?? 'currentTarget')[0];
        if (!target || target.side === actor.side || !canAct(target)) return;
        actor.extraAttackUsed = true;
        pushEvent(rt,'attack',{actor:actor.uid,target:target.uid,skillId:'set-wushuang',skillName:'无双追击'});
        applyEffects(rt,actor,basic.effects,[target],'set-wushuang',createEffectContext(),'attack');
    }
}

function applyEffect(
    rt: BattleRuntime,
    actor: UnitRuntime,
    effect: BattleEffectSpec,
    skillTargets: readonly UnitRuntime[],
    skillId: string | null,
    ctx: EffectContext,
    kind: 'attack' | 'skill',
): void {
    const targets = resolveEffectTargets(rt, actor, effect, skillTargets);
    const atk = currentAtk(actor);
    switch (effect.type) {
        case 'damage':
        case 'aoeDamage': {
            // 概率触发：缺省必触发，配置了 chance 就先掷一次确定性随机
            if (effect.chance !== undefined && effect.chance < 1000) {
                if (rt.rng.nextInt(1000) >= effect.chance) {
                    break;
                }
            }
            const raw = Math.floor((atk * effect.power) / 1000) + (effect.flat ?? 0);
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                dealDamage(rt, actor, target, mitigate(target, raw), kind, skillId, ctx);
            }
            break;
        }
        case 'multiHit': {
            const raw = Math.floor((atk * effect.power) / 1000) + (effect.flat ?? 0);
            const hits = effect.hits > 0 ? effect.hits : 1;
            for (const initial of targets) {
                for (let i = 0; i < hits; i++) {
                    const target = i > 0 && skillId === 'skill-prof-heavycav-1'
                        ? resolveByRule(rt, actor, 'randomEnemy')[0] : initial;
                    if (!target || !target.alive) {
                        break;
                    }
                    // A15：施法者被反弹打死后，剩下的段数不再落地
                    if (!canAct(actor)) {
                        break;
                    }
                    if (!conditionOk(rt, actor, effect, target)) {
                        break;
                    }
                    dealDamage(rt, actor, target, mitigate(target, raw), kind, skillId, ctx);
                }
            }
            break;
        }
        case 'heal': {
            const amount = Math.floor((atk * effect.power) / 1000) + (effect.flat ?? 0);
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                healUnit(rt, actor, target, amount);
            }
            break;
        }
        case 'hot': {
            const perTick = Math.floor((atk * effect.power) / 1000) + (effect.flat ?? 0);
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                applyState(rt, actor, target, 'hot', perTick, effect.durationTicks, {
                    perTick,
                    interval: effect.intervalTicks ?? DEFAULT_STATE_INTERVAL,
                    polarity: 'buff',
                });
            }
            break;
        }
        case 'shield': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                const amount = Math.floor((target.maxHp * effect.power) / 1000) + (effect.flat ?? 0);
                applyShield(rt, actor, target, amount, effect.durationTicks);
            }
            break;
        }
        case 'defDown': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                applyState(rt, actor, target, 'defDown', effect.value, effect.durationTicks, {
                    stack: effect.stack,
                    polarity: 'debuff',
                });
            }
            break;
        }
        case 'buff': {
            const kind: RuntimeStateKind =
                effect.stat === 'atk' ? 'atkUp'
                    : effect.stat === 'def' ? 'defUp'
                        : effect.stat === 'spd' ? 'spdUp'
                            : 'dodgeUp';
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                applyState(rt, actor, target, kind, effect.value, effect.durationTicks, {
                    stack: effect.stack,
                    polarity: 'buff',
                });
            }
            break;
        }
        case 'dot': {
            const perTick = Math.floor((atk * effect.power) / 1000) + (effect.flat ?? 0);
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                applyState(rt, actor, target, 'dot', perTick, effect.durationTicks, {
                    perTick,
                    interval: effect.intervalTicks ?? DEFAULT_STATE_INTERVAL,
                    stack: effect.stack,
                    polarity: 'debuff',
                });
            }
            break;
        }
        case 'energyRefund': {
            if (effect.onKillOnly && !ctx.killedEnemy) {
                break;
            }
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                gainEnergy(rt, target, effect.value, 'refund');
            }
            break;
        }
        case 'interruptCharge': {
            for (const target of targets) {
                if (!target.alive || !target.charge || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                if (effect.bossOnly && !target.isBoss) {
                    continue;
                }
                const chargeSkillId = target.charge.skillId;
                target.charge = null;
                // A6：打断后该蓄力技至少再冷却 CHARGE_RETRY_LOCK，打断必须买得到停顿
                const lockedUntil = rt.tick + CHARGE_RETRY_LOCK;
                const current = target.cooldowns[chargeSkillId] ?? 0;
                target.cooldowns[chargeSkillId] = Math.max(current, lockedUntil);
                pushEvent(rt, 'chargeInterrupt', {
                    actor: actor.uid,
                    target: target.uid,
                    skillId: chargeSkillId,
                    bySkillId: skillId ?? '',
                });
                const pursuer = rt.units.find(u => u !== actor && u.side === actor.side
                    && u.spec.roleAction === 'pursue' && u.alive && !u.downed);
                if (pursuer) dealDamage(rt, pursuer, target, mitigate(target, currentAtk(pursuer)), 'skill', 'role-pursue', null);
            }
            break;
        }
        case 'delayDamage': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                rt.pendingDelays.push({
                    dueTick: rt.tick + effect.delayTicks,
                    sourceUid: actor.uid,
                    sourceAtk: atk,
                    power: effect.power,
                    flat: effect.flat ?? 0,
                    targetUid: target.uid,
                    skillId,
                    bonus: effect.vsChargingBonus ?? 0,
                });
            }
            break;
        }
        case 'dispel': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                const limit = effect.count === undefined ? target.states.length : effect.count;
                let removed = 0;
                for (const state of target.states.slice()) {
                    if (removed >= limit) {
                        break;
                    }
                    if (state.polarity !== 'debuff') {
                        continue;
                    }
                    removeState(rt, target, state);
                    removed++;
                }
            }
            break;
        }
        case 'reflect': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                // 以守为攻：防御越高反弹越强。防御点按千分比折算成额外反弹比例。
                const fromDef = effect.powerFromDef
                    ? Math.floor((currentDef(target) * effect.powerFromDef) / 1000)
                    : 0;
                applyState(rt, actor, target, 'reflect', effect.value + fromDef, effect.durationTicks, { polarity: 'buff' });
            }
            break;
        }
        case 'ailment': {
            // 抗性两层作用（契约第 15.2 节）：
            // 第一层缩触发率，第二层缩效果强度。两层都用同一份抗性值，但作用点不同。
            const kind = effect.ailment;
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                const resist = resistOf(target, kind);
                const triggerPermille = 1000 - resist;
                // resist = 0 时必然 < 1000，必触发；resist = 1000 时上界为 0，必不触发
                if (triggerPermille <= 0 || rt.rng.nextInt(1000) >= triggerPermille) {
                    actor.ailmentResisted += 1;
                    continue;
                }
                actor.ailmentApplied += 1;
                if (kind === 'plague') {
                    const rawValue = Math.floor((effect.value ?? 0) * (hasSet(actor,'SET-DUCHAO') ? 130 : 100) / 100);
                    const reduced = Math.floor((rawValue * (1000 - resist)) / 1000);
                    if (reduced <= 0) {
                        continue;
                    }
                    applyState(rt, actor, target, 'plague', reduced, effect.durationTicks, {
                        stack: effect.stack,
                        polarity: 'debuff',
                    });
                    continue;
                }
                const multiplier = kind === 'poison' && hasSet(actor,'SET-DUCHAO') ? 130
                    : kind === 'burn' && hasSet(actor,'SET-FENTIAN') ? 140 : 100;
                const base = Math.floor(atk * (effect.power ?? 0) * multiplier / 100000);
                let perTick = Math.floor((base * (1000 - resist)) / 1000);
                // 异常增伤（火上添油）：目标身上已有的同类增幅会提高这一次挂上的每跳伤害
                const amp = ailmentAmpOf(target, kind);
                if (amp > 0) {
                    perTick = Math.floor((perTick * (1000 + amp)) / 1000);
                }
                if (perTick <= 0) {
                    continue;
                }
                applyState(rt, actor, target, kind, perTick, effect.durationTicks, {
                    perTick,
                    interval: effect.intervalTicks ?? DEFAULT_STATE_INTERVAL,
                    stack: effect.stack,
                    polarity: 'debuff',
                });
            }
            break;
        }
        case 'mark': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                applyState(rt, actor, target, 'mark', 1, effect.durationTicks, { polarity: 'debuff' });
            }
            break;
        }
        case 'focus': {
            // 聚焦累计：同一目标连续命中才叠层，换目标从第一层重新开始。
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                if (actor.focusTargetUid === target.uid) {
                    actor.focusStacks = Math.min(effect.maxStacks, actor.focusStacks + 1);
                } else {
                    actor.focusTargetUid = target.uid;
                    actor.focusStacks = 1;
                }
                applyState(rt, actor, actor, 'focusUp', effect.valuePerStack * actor.focusStacks, effect.durationTicks, {
                    stack: 'replace',
                    polarity: 'buff',
                });
            }
            break;
        }
        case 'detonate': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                const layers = ailmentLayersOf(target, effect.ailment);
                if (layers <= 0) {
                    continue;
                }
                const used = effect.maxStacks ? Math.min(effect.maxStacks, layers) : layers;
                const raw = Math.floor((atk * effect.powerPerStack * used) / 1000);
                // 引爆会消耗异常：层数归零，异常状态移除
                for (const state of target.states.slice()) {
                    if (state.kind === effect.ailment) {
                        removeState(rt, target, state);
                    }
                }
                if (raw > 0) {
                    dealDamage(rt, actor, target, mitigate(target, raw), 'skill', skillId, ctx);
                }
            }
            break;
        }
        case 'ailmentAmp': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                applyState(rt, actor, target, 'ailmentAmp', effect.value, effect.durationTicks, {
                    stack: 'stack',
                    polarity: 'buff',
                    subKind: effect.ailment,
                });
            }
            break;
        }
        case 'cooldownReduce': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                for (const key of Object.keys(target.cooldowns)) {
                    const remaining = target.cooldowns[key];
                    if (remaining > rt.tick) {
                        target.cooldowns[key] = Math.max(rt.tick, remaining - effect.value);
                    }
                }
            }
            break;
        }
        case 'delayAction': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                // 延迟有上限：每个行动周期内累计最多 90 tick。
                // 不封顶的话，敌方的下一次行动会被永久推后，战斗变成单方面演出。
                if (target.delayedTicks >= DELAY_ACTION_CAP_TICKS) {
                    continue;
                }
                target.nextActionTick += effect.ticks;
                target.delayedTicks += effect.ticks;
            }
            break;
        }
        case 'lifesteal': {
            const amount = Math.floor((ctx.damageDealt * effect.value) / 1000);
            if (amount > 0 && actor.alive) {
                healUnit(rt, actor, actor, amount);
            }
            break;
        }
        case 'taunt': {
            for (const target of targets) {
                if (!target.alive || !conditionOk(rt, actor, effect, target)) {
                    continue;
                }
                applyState(rt, actor, target, 'taunt', 1, effect.durationTicks, { polarity: 'buff' });
            }
            break;
        }
        default:
            break;
    }
}
