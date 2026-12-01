/**
 * 战斗运行时状态。全部是纯数据，没有 cc、没有平台依赖、没有模块级可变状态。
 */
import type {
    BattleEvent,
    BattleInit,
    BattlePhaseSpec,
    BattleSkillSpec,
    BattleSummary,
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
export type RuntimeStateKind = 'defDown' | 'atkUp' | 'defUp' | 'dot' | 'hot' | 'reflect';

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
    hp: number;
    energy: number;
    alive: boolean;
    shield: number;
    shieldExpireTick: number;
    states: RuntimeState[];
    /** 技能 id 到可用 tick。0 表示不在冷却 */
    cooldowns: Record<string, number>;
    charge: ChargeRuntime | null;
    phase: number;
    /** 下一次可以行动的 tick */
    nextActionTick: number;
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
        hp: spec.stats.hp,
        energy: Math.min(ENERGY_MAX, Math.max(ENERGY_MIN, Math.trunc(spec.startEnergy ?? 0))),
        alive: true,
        shield: 0,
        shieldExpireTick: -1,
        states: [],
        cooldowns: {},
        charge: null,
        phase: sorted && sorted.length > 0 ? sorted[0].index : 1,
        nextActionTick: 0,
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

/** 行动间隔。速度基准 100：spd = 100 时等于技能表写的 intervalTicks。 */
export function effectiveInterval(skill: BattleSkillSpec | undefined, unit: UnitRuntime, maxTicks: number): number {
    const base = skill && skill.intervalTicks && skill.intervalTicks > 0 ? skill.intervalTicks : BASIC_ATTACK_INTERVAL;
    const spd = unit.spd > 1 ? unit.spd : 1;
    const scaled = Math.floor((base * ACTION_SPEED_BASE) / spd);
    return Math.min(maxTicks, Math.max(1, scaled));
}

/** 当前攻击力：基础攻击乘以全部攻击加成。 */
export function currentAtk(unit: UnitRuntime): number {
    let bonus = 0;
    for (const state of unit.states) {
        if (state.kind === 'atkUp') {
            bonus += state.value;
        }
    }
    const scaled = Math.floor((unit.baseAtk * (1000 + bonus)) / 1000);
    return Math.max(0, scaled);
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
