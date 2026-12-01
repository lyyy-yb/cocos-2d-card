/**
 * 战斗对外接口（v0，集成方起草）。
 *
 * 战斗线在契约 M-1 里定稿“技能 / 效果 / Boss 机制 / 事件 data”的内部结构（{@link BattleSkillSpec}、
 * {@link BattleEffectSpec}、{@link BattleEvent}.data），但本文件的**对外形状不得擅自更改**：
 * 领域层（探索、结算）和播放层（HUD、表现）都按它写代码，改动走 {@code doc/contracts/sgcity-battle.md} 评审。
 *
 * 约定：
 * - 纯 TypeScript：不 import 'cc'、不读配置表、不使用 Math.random / Date / performance——同样输入必然同样输出；
 * - 数值全为整数，比率用千分比（1000 = 100%），不出现浮点；
 * - 战斗是纯函数式的会话：{@link BattleEngine.simulate} 与 {@link BattleEngine.createSession} 共用同一套推进逻辑，
 *   “一次算完”和“分段推进”对同一条指令时间线必须给出相同的事件流与 {@link BattleSummary}。
 */

export type Side = 'ally' | 'enemy';

/** 战斗单位属性。领域层从英雄 / 怪物表算好后传入，引擎只认这里的数值。 */
export interface BattleStats {
    hp: number;
    atk: number;
    def: number;
    spd: number;
}

/** 战斗单位。 */
export interface BattleUnitSpec {
    /** 一场战斗内唯一 */
    uid: string;
    side: Side;
    /** 0、1 为前排，2、3 为后排 */
    slot: number;
    /** 显示名，只用于播放与日志，不参与结算 */
    name: string;
    /** 美术资源键，只用于播放，不参与结算 */
    art?: string;
    stats: BattleStats;
    skills: BattleSkillSpec[];
}

/** 技能。效果的可取范围由战斗线在契约 M-1 定稿为可辨识联合。 */
export interface BattleSkillSpec {
    /** 单位内唯一 */
    id: string;
    name: string;
    /** true = 玩家手动释放并消耗能量；false = 自动触发（普攻或自动技） */
    manual: boolean;
    /** 手动技的能量消耗（千分比，1000 = 满槽） */
    energyCost?: number;
    /** 冷却，单位 tick */
    cooldownTicks?: number;
    effects: BattleEffectSpec[];
}

/** v0 占位：M-1 定稿为可辨识联合，`type` 必填。 */
export interface BattleEffectSpec {
    type: string;
    [key: string]: unknown;
}

/** 开战输入。 */
export interface BattleInit {
    /** 确定性随机种子 */
    seed: number;
    /** 每秒逻辑帧数，默认 30，全工程统一 */
    tickRate?: number;
    /** tick 上限；到点未分出胜负记 timeout */
    maxTicks: number;
    allies: BattleUnitSpec[];
    enemies: BattleUnitSpec[];
}

/** 手动指令。会话在接收时盖上当前 tick；{@link TimedCommand} 用于无头结算与复现。 */
export interface BattleCommand {
    uid: string;
    skillId: string;
    targetUids?: string[];
}

export interface TimedCommand extends BattleCommand {
    tick: number;
}

export type BattleOutcome = 'win' | 'lose' | 'timeout';

/** 结算摘要。奖励结算只认它，且一个 settlementKey 只能结算一次。 */
export interface BattleSummary {
    outcome: BattleOutcome;
    ticks: number;
    /** 我方存活数，0~4 */
    allyAlive: number;
    /** 我方剩余生命占比（千分比，按上阵总生命计） */
    allyHpPermille: number;
    /** 等效回合数，Boss 挑战分用“胜利回合数”；口径由战斗线在契约里定稿 */
    rounds: number;
    /** 整条事件流的校验和（32 位无符号整数） */
    checksum: number;
}

export interface BattleUnitView {
    uid: string;
    hp: number;
    maxHp: number;
    /** 当前能量（千分比，1000 = 满槽） */
    energy: number;
    alive: boolean;
    /** 状态标签（护盾 / 减防 / 持续伤害等），HUD 只做展示 */
    states: string[];
}

/** 当前快照，HUD 每帧读。 */
export interface BattleView {
    tick: number;
    over: boolean;
    units: BattleUnitView[];
}

export type BattleEventType =
    | 'start'
    | 'attack'
    | 'skill'
    | 'damage'
    | 'heal'
    | 'shield'
    | 'state'
    | 'energy'
    | 'death'
    /** Boss 蓄力开始：播放层必须给出明确预警 */
    | 'chargeStart'
    | 'chargeInterrupt'
    | 'chargeRelease'
    /** Boss 阶段切换 */
    | 'phase'
    /** 指令被拒绝 */
    | 'rejected'
    | 'end';

/** 播放层只读。`data` 的内部结构由战斗线在契约 M-1 定稿；`tick` 与 `type` 的语义不变。 */
export interface BattleEvent {
    tick: number;
    type: BattleEventType;
    data?: unknown;
}

export type CommandRejection =
    | 'over'
    | 'unknown-unit'
    | 'enemy-unit'
    | 'unknown-skill'
    | 'not-manual'
    | 'dead'
    | 'energy'
    | 'cooldown'
    | 'target';

export type CommandResult = { ok: true } | { ok: false; reason: CommandRejection };

/** 可交互的一场战斗：播放层按帧推进、转发点击。 */
export interface BattleSession {
    readonly tick: number;
    readonly over: boolean;
    readonly summary: BattleSummary | null;
    /** 推进 `ticks` 帧（必须大于 0），返回这段时间内产生的事件（按 tick 升序）。已结束时不推进，返回空数组。 */
    advance(ticks: number): BattleEvent[];
    /** 手动释放技能。被拒绝时不改变任何战斗状态。 */
    command(cmd: BattleCommand): CommandResult;
    /** 当前快照。返回新对象，改它不影响战斗。 */
    view(): BattleView;
}

export interface BattleRun {
    summary: BattleSummary;
    events: BattleEvent[];
}

/** 战斗引擎。领域层通过依赖注入拿到它（测试里用替身），不直接 import 战斗实现。 */
export interface BattleEngine {
    createSession(init: BattleInit): BattleSession;
    /** 无头结算：按 tick 升序消费指令时间线，一次算完。 */
    simulate(init: BattleInit, commands?: readonly TimedCommand[]): BattleRun;
}
