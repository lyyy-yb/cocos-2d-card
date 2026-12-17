/**
 * 战斗运行时状态。全部是纯数据，没有 cc、没有平台依赖、没有模块级可变状态。
 */
import type {
    BattleAilmentKind,
    BattleEvent,
    BattleInit,
    BattleLethalRule,
    BattlePhaseSpec,
    BattleResist,
    BattleSkillSpec,
    BattleSummary,
    BattleTactics,
    BattleUnitSpec,
    Side,
} from '../../contract/battle';
import { ChecksumAccumulator } from './checksum';
import { DeterministicRandom } from './rng';
import {
    ACTION_SPEED_BASE,
    BASIC_ATTACK_INTERVAL,
    DEF_MAX,
    DEF_MIN,
    ENERGY_MAX,
    ENERGY_MIN,
    TICK_RATE,
} from './constants';

/** 状态种类。护盾不走这里，它是一个独立字段。 */
export type RuntimeStateKind =
    | 'defDown'
    | 'atkUp'
    | 'focusUp'
    | 'defUp'
    | 'spdUp'
    | 'dodgeUp'
    | 'mark'
    | 'taunt'
    | 'ailmentAmp'
    | 'dot'
    | 'hot'
    | 'reflect'
    | 'bleed'
    | 'poison'
    | 'burn'
    | 'plague';

/** 会造成每跳伤害的异常种类。瘟疫不跳伤害，只压治疗，不在这里。 */
const DAMAGE_AILMENTS: readonly RuntimeStateKind[] = ['bleed', 'poison', 'burn'];

/** 这个状态是否每跳扣血（含通用的 dot）。 */
export function isDamageOverTime(kind: RuntimeStateKind): boolean {
    return kind === 'dot' || DAMAGE_AILMENTS.indexOf(kind) >= 0;
}

export interface RuntimeState {
    kind: RuntimeStateKind;
    /** 效果数值。defDown 是减免点数（正数表示减少），atkUp 是千分比加成 */
    value: number;
    /** 每跳数值快照（dot / hot） */
    perTick: number;
    /** 跳数间隔（dot / hot） */
    interval: number;
    /** 下一次跳数的 tick */
    nextTick: number;
    /** 剩余 tick */
    remaining: number;
    expireTick: number;
    source: string | null;
    polarity: 'buff' | 'debuff';
    /** 叠加层数。异常按 stack 合并时层数单独累加，供引爆类效果读取。 */
    stacks: number;
    /** 子类型。异常增伤用它记住自己增幅的是哪一种异常。 */
    subKind?: string;
}

export interface ChargeRuntime {
    skillId: string;
    /** 剩余 tick */
    remaining: number;
    releaseTick: number;
    /** 开始蓄力的 tick。同一 tick 内不再递减，保证公告的 releaseTick 就是实际释放那一 tick。 */
    startTick: number;
}

export interface UnitRuntime {
    lastStandUsed?: boolean;
    counterReady?: number;
    poisonReady?: number;
    extraAttackUsed?: boolean;
    completedActions?: number;
    covered?: boolean;
    shieldTriggered?: boolean;
    followed?: boolean;
    cleansed?: boolean;
    readonly spec: BattleUnitSpec;
    readonly uid: string;
    readonly side: Side;
    readonly slot: number;
    readonly name: string;
    readonly maxHp: number;
    readonly baseAtk: number;
    readonly baseDef: number;
    readonly spd: number;
    /** 开场能量，千分比 */
    readonly startEnergy: number;
    /** 获得能量的倍率，千分比，1000 表示不变 */
    readonly energyGainPermille: number;
    /** 有 phaseTable 的单位算 Boss。打断效果用它判定 bossOnly */
    readonly isBoss: boolean;
    readonly phaseTable: readonly BattlePhaseSpec[] | null;
    /** 战前战术配置；CA-06 允许本场指令替换，缺省 null 表示按技能自身 auto 行动 */
    tactics: BattleTactics | null;
    /** 异常抗性，四项千分比。缺省按全 0 处理 */
    readonly resist: BattleResist;
    hp: number;
    energy: number;
    /** 未真阵亡。重伤态下仍为 true（单位还在场，可被攻击与被治疗） */
    alive: boolean;
    /**
     * 重伤态（仅 lethalRule='downed'）。生命归零进入，被治疗到阈值以上复活。
     * 重伤期间不行动、持续伤害暂停、仍可被攻击与被治疗。
     */
    downed: boolean;
    /** 本场被击倒次数。复活后再归零继续累加 */
    downedCount: number;
    /** 最后一次被击倒的来源 uid，供战后「主要致死来源」 */
    lastDownedBy: string | null;
    /** 行动统计：实际执行的动作次数 */
    actions: number;
    /** 行动统计：造成的实伤总量 */
    damageDealt: number;
    /** 行动统计：造成的有效治疗量 */
    healingDone: number;
    /** 行动统计：承受的伤害总量（含被护盾吸收） */
    damageTaken: number;
    /** 行动统计：成功挂上的异常次数 */
    ailmentApplied: number;
    /** 行动统计：被抗性挡下的异常次数 */
    ailmentResisted: number;
    /** 已排队的手动技（manualQueue 模式）。没有排队为 null */
    queued: QueuedSkill | null;
    /** P4-1：本场技能控制覆盖。null 表示按战前编队默认（自动） */
    autoOverride: boolean | null;
    shield: number;
    shieldExpireTick: number;
    states: RuntimeState[];
    /** 技能 id 到可用 tick。0 表示不在冷却 */
    cooldowns: Record<string, number>;
    charge: ChargeRuntime | null;
    phase: number;
    /**
     * 怒吼联动的永久攻击加成累计（千分比点数，2026-12-10）。
     * 与限时增益分开记：怒吼来自同伴倒下，不随 tick 过期，也不被打断清掉。
     */
    enrageAtkPermille: number;
    /** 下一次可以行动的 tick */
    nextActionTick: number;
    /** 聚焦累计：当前累计的是哪个目标。null 表示没有在累计。 */
    focusTargetUid: string | null;
    /** 聚焦累计层数。换目标归零。 */
    focusStacks: number;
    /** 本次行动周期内已被推迟的 tick 合计。行动后归零。 */
    delayedTicks: number;
}

/** 排队中的手动技。目标在入队时就固定下来，避免排队期间目标变化导致语义漂移。 */
export interface QueuedSkill {
    skillId: string;
    /** 显式指定的目标 uid；空数组表示按技能自身的 target 规则选 */
    targetUids: string[];
}

export interface PendingDelay {
    dueTick: number;
    sourceUid: string | null;
    /** 施放时快照的施法者攻击力 */
    sourceAtk: number;
    power: number;
    flat: number;
    targetUid: string;
    skillId: string | null;
    /** 对蓄力目标的额外加成（千分比） */
    bonus: number;
}

export interface BattleRuntime {
    readonly init: BattleInit;
    readonly tickRate: number;
    readonly maxTicks: number;
    readonly seed: number;
    /** 生命归零的处理方式。'death' 为旧行为，'downed' 启用重伤态 */
    readonly lethalRule: BattleLethalRule;
    /** 行动间隔基准（tick）。技能没声明 intervalTicks 时用它 */
    readonly baseActionInterval: number;
    /** 手动技指令是排队还是立即释放 */
    readonly manualQueue: boolean;
    readonly rng: DeterministicRandom;
    readonly units: UnitRuntime[];
    readonly byUid: Map<string, UnitRuntime>;
    readonly allies: UnitRuntime[];
    readonly enemies: UnitRuntime[];
    /** 当前目标指针。ally 侧指向敌人，enemy 侧指向我方 */
    readonly focus: { ally: string | null; enemy: string | null };
    readonly hash: ChecksumAccumulator;
    /** 当前正在执行的 tick 序号。stepTick 结束后自增 */
    tick: number;
    over: boolean;
    summary: BattleSummary | null;
    events: BattleEvent[];
    /** 已经返回给播放层的事件条数 */
    returnedUpTo: number;
    pendingDelays: PendingDelay[];
}

/** 从单位身上取出它声明的阶段表。一个单位只允许声明一次。 */
function extractPhaseTable(spec: BattleUnitSpec): readonly BattlePhaseSpec[] | null {
    let found: readonly BattlePhaseSpec[] | null = null;
    for (const skill of spec.skills) {
        if (!skill.phaseTable) {
            continue;
        }
        if (found && JSON.stringify(found) !== JSON.stringify(skill.phaseTable)) {
            throw new Error('战斗配置错误：单位 ' + spec.uid + ' 声明了互相冲突的 phaseTable');
        }
        if (!found) {
            found = skill.phaseTable;
        }
    }
    return found;
}

function createUnit(spec: BattleUnitSpec): UnitRuntime {
    const phaseTable = extractPhaseTable(spec);
    const sorted = phaseTable ? phaseTable.slice().sort((a, b) => a.index - b.index) : null;
    return {
        spec,
        uid: spec.uid,
        side: spec.side,
        slot: spec.slot,
        name: spec.name,
        maxHp: spec.stats.hp,
        baseAtk: spec.stats.atk,
        baseDef: spec.stats.def,
        spd: spec.stats.spd,
        startEnergy: Math.min(ENERGY_MAX, Math.max(ENERGY_MIN, Math.trunc(spec.startEnergy ?? 0))),
        energyGainPermille: spec.energyGainPermille === undefined ? 1000 : Math.trunc(spec.energyGainPermille),
        isBoss: sorted !== null,
        phaseTable: sorted,
        hp: Math.max(0, Math.min(spec.stats.hp,
            Math.floor((spec.stats.hp * clampPercent(spec.startHpPermille ?? 1000)) / 1000))),
        energy: Math.min(ENERGY_MAX, Math.max(ENERGY_MIN,
            Math.trunc(spec.startEnergyOverride ?? spec.startEnergy ?? 0))),
        alive: true,
        downed: false,
        downedCount: 0,
        lastDownedBy: null,
        actions: 0,
        damageDealt: 0,
        healingDone: 0,
        damageTaken: 0,
        ailmentApplied: 0,
        ailmentResisted: 0,
        queued: null,
        autoOverride: spec.autoModeDefault === false ? false : null,
        tactics: spec.tactics ?? null,
        resist: spec.resist ?? {},
        shield: 0,
        shieldExpireTick: -1,
        states: [],
        cooldowns: sanitizeCooldowns(spec.startCooldowns),
        charge: null,
        phase: sorted && sorted.length > 0 ? sorted[0].index : 1,
        enrageAtkPermille: 0,
        nextActionTick: 0,
        focusTargetUid: null,
        focusStacks: 0,
        delayedTicks: 0,
    };
}

/** 建立一场战斗的运行时。相同输入必然得到相同初始状态。 */
export function createBattleRuntime(init: BattleInit): BattleRuntime {
    const units: UnitRuntime[] = [];
    const byUid = new Map<string, UnitRuntime>();
    for (const spec of init.allies) {
        const unit = createUnit(spec);
        units.push(unit);
        byUid.set(unit.uid, unit);
    }
    for (const spec of init.enemies) {
        const unit = createUnit(spec);
        units.push(unit);
        byUid.set(unit.uid, unit);
    }
    return {
        init,
        // A13：seed 与 tickRate 归一到整数，start 事件不能回显浮点
        tickRate: init.tickRate && init.tickRate > 0 ? Math.max(1, Math.floor(init.tickRate)) : TICK_RATE,
        maxTicks: init.maxTicks,
        lethalRule: init.lethalRule === 'downed' ? 'downed' : 'death',
        baseActionInterval:
            init.baseActionIntervalTicks && init.baseActionIntervalTicks > 0
                ? Math.max(1, Math.floor(init.baseActionIntervalTicks))
                : BASIC_ATTACK_INTERVAL,
        manualQueue: init.manualQueue === true,
        seed: Number.isFinite(init.seed) ? Math.trunc(init.seed) : 0,
        rng: new DeterministicRandom(init.seed),
        units,
        byUid,
        allies: units.filter((u) => u.side === 'ally'),
        enemies: units.filter((u) => u.side === 'enemy'),
        focus: { ally: null, enemy: null },
        hash: new ChecksumAccumulator(),
        tick: 0,
        over: false,
        summary: null,
        events: [],
        returnedUpTo: 0,
        pendingDelays: [],
    };
}

/**
 * 行动间隔（tick）。速度基准 100：spd = 100 时等于传入的基准间隔。
 * 公式见 doc/contracts/sgcity-battle.md 第 14.3 节：只在最后一步向下取整一次。
 * 力量完全不进这个公式——出手快慢只由速度决定。
 */
export function actionIntervalTicks(unit: UnitRuntime, baseTicks: number): number {
    // 速度增益（锦囊妙计这类全队提速）进入间隔计算：间隔 = 基准 × 100 / 速度
    const spd = currentSpd(unit);
    return Math.max(1, Math.floor((baseTicks * ACTION_SPEED_BASE) / spd));
}

/**
 * 一个单位实际使用的基准间隔：技能声明了 intervalTicks 就用技能的，
 * 否则用 BattleInit 的基准间隔（缺省 30）。
 */
export function baseIntervalOf(baseActionInterval: number, skill: BattleSkillSpec | undefined): number {
    return skill && skill.intervalTicks && skill.intervalTicks > 0 ? skill.intervalTicks : baseActionInterval;
}

/**
 * 出手间隔。技能没声明 intervalTicks 时用 BattleInit 的基准间隔（缺省 30）。
 * 上限夹在 maxTicks，避免单场战斗里出现一次行动跨过整场的情况。
 */
export function effectiveInterval(
    skill: BattleSkillSpec | undefined,
    unit: UnitRuntime,
    baseActionInterval: number,
    maxTicks: number,
): number {
    return Math.min(maxTicks, actionIntervalTicks(unit, baseIntervalOf(baseActionInterval, skill)));
}

/** 能行动：未阵亡且不在重伤态。重伤单位不行动，也不累积读条。 */
export function canAct(unit: UnitRuntime): boolean {
    return unit.alive && !unit.downed;
}

/** 已失去战斗力：阵亡或重伤。胜负判定与「能不能行动」都用它。 */
export function isIncapacitated(unit: UnitRuntime): boolean {
    return !unit.alive || unit.downed;
}

/** 生命千分比。 */
export function hpPermilleOf(unit: UnitRuntime): number {
    return unit.maxHp > 0 ? Math.floor((unit.hp * 1000) / unit.maxHp) : 0;
}

export function hasSet(unit: UnitRuntime, id: string, pieces = 2): boolean {
    return (unit.spec.setPieces?.[id] ?? 0) >= pieces;
}

/** 某项异常的抗性，夹在 0~1000。缺省 0。 */
export function resistOf(unit: UnitRuntime, kind: BattleAilmentKind): number {
    const raw = unit.resist ? unit.resist[kind] : undefined;
    const base = raw !== undefined && Number.isFinite(raw) ? Math.trunc(raw) : 0;
    return Math.min(1000, Math.max(0, base + (kind === 'burn' && hasSet(unit, 'SET-CHIBI') ? 250 : 0)));
}

/** 瘟疫造成的治疗削减（千分比）。取身上最强的那一层，不叠加。 */
export function plagueReductionOf(unit: UnitRuntime): number {
    let best = 0;
    for (const state of unit.states) {
        if (state.kind === 'plague' && state.value > best) {
            best = state.value;
        }
    }
    return Math.min(1000, best);
}

/** 当前攻击力：基础攻击乘以全部攻击加成（限时增益 + 怒吼联动累计）。 */
export function currentAtk(unit: UnitRuntime): number {
    let bonus = 0;
    for (const state of unit.states) {
        if (state.kind === 'atkUp' || state.kind === 'focusUp') {
            bonus += state.value;
        }
    }
    if (unit.enrageAtkPermille > 0) {
        bonus += unit.enrageAtkPermille;
    }
    const scaled = Math.floor((unit.baseAtk * (1000 + bonus)) / 1000);
    return Math.max(0, scaled);
}

/** 当前速度：基础速度加上速度增益（千分比）。锦囊妙计这类全队提速靠它生效。 */
export function currentSpd(unit: UnitRuntime): number {
    let bonus = 0;
    for (const state of unit.states) {
        if (state.kind === 'spdUp') {
            bonus += state.value;
        }
    }
    return Math.max(1, Math.floor((unit.spd * (1000 + bonus)) / 1000));
}

/** 当前防御减免点：基础减免点加增益减减益，夹在 0~800。 */
export function currentDef(unit: UnitRuntime): number {
    let value = unit.baseDef;
    for (const state of unit.states) {
        if (state.kind === 'defUp') {
            value += state.value;
        } else if (state.kind === 'defDown') {
            value -= state.value;
        }
    }
    return Math.min(DEF_MAX, Math.max(DEF_MIN, value));
}

/** 能量夹紧。 */
export function clampEnergy(value: number): number {
    return Math.min(ENERGY_MAX, Math.max(ENERGY_MIN, value));
}

function clampPercent(value: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(1000, Math.trunc(value))) : 1000;
}

function sanitizeCooldowns(value: Record<string, number> | undefined): Record<string, number> {
    const out: Record<string, number> = {};
    if (!value) return out;
    for (const [skillId, ticks] of Object.entries(value)) {
        if (!Number.isFinite(ticks) || ticks <= 0) continue;
        out[skillId] = Math.trunc(ticks);
    }
    return out;
}
