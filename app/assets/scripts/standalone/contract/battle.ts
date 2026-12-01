/**
 * 战斗对外接口（v1，战斗线定稿内部结构）。
 *
 * 对外形状自 v0 起未变：BattleEngine、BattleSession、BattleInit、BattleUnitSpec、BattleStats、
 * BattleCommand、TimedCommand、BattleOutcome、BattleSummary、BattleUnitView、BattleView、
 * BattleEventType、CommandRejection、CommandResult、BattleRun。
 *
 * v1 定稿的是内部结构，运行时形状与字段名不变，细则见 doc/contracts/sgcity-battle.md：
 * - BattleSkillSpec 增加 auto / target / intervalTicks / autoEnergyThreshold / priority /
 *   phase / phaseTable / charge，用来表达职业线的自动行为、手动技选目标与 Boss 机制；
 * - BattleEffectSpec 从占位改成可辨识联合，共 14 种效果；
 * - BattleEvent.data 的类型从 unknown 收窄为 BattleEventData 联合。
 *
 * 约定：
 * - 纯 TypeScript：不 import cc、不读配置表、不使用 Math.random / Date / performance——同样输入必然同样输出；
 * - 数值全为整数，比率用千分比（1000 = 100%），不出现浮点；
 * - 战斗是纯函数式的会话：simulate 与 createSession 共用同一套推进逻辑，
 *   一次算完和分段推进对同一条指令时间线必须给出相同的事件流与 summary。
 */

export type Side = 'ally' | 'enemy';

/** 战斗单位属性。领域层从英雄 / 怪物表算好后传入，引擎只认这里的数值。 */
export interface BattleStats {
    hp: number;
    atk: number;
    /** 防御减免点，千分比。100 = 减免 10%。取值 0~800。 */
    def: number;
    /** 行动速度。基准值 100：行动间隔 = floor(intervalTicks * 100 / spd)。 */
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
    /** 开场能量，千分比，缺省 0 */
    startEnergy?: number;
    /** 该单位获得能量的倍率，千分比，1000 表示不变，缺省 1000 */
    energyGainPermille?: number;
}

/** 目标选择规则。技能级决定这次行动打谁，效果级决定效果落在谁身上。 */
export type BattleTargetRule =
    | 'currentTarget'
    | 'frontEnemy'
    | 'lowestHpEnemy'
    | 'backEnemy'
    | 'randomEnemy'
    | 'lowestHpAlly'
    | 'allAllies'
    | 'allEnemies'
    | 'self';

/** 效果生效条件。条件不满足时效果静默跳过：不结算、不发事件。 */
export type BattleCondition =
    | { kind: 'always' }
    | { kind: 'casterHpBelow'; permille: number }
    | { kind: 'casterHpAtLeast'; permille: number }
    | { kind: 'targetHpBelow'; permille: number }
    | { kind: 'targetHpAtLeast'; permille: number }
    | { kind: 'targetIsCharging' }
    | { kind: 'targetIsBoss' }
    | { kind: 'selfIsTarget' };

/** 效果公共部分。 */
export interface BattleEffectBase {
    /** 目标规则。缺省时作用于技能本次选出的目标集合。 */
    target?: BattleTargetRule;
    /** 生效条件。缺省视为 always。 */
    when?: BattleCondition;
}

/** 单体伤害。power 是施法者 atk 的千分比。 */
export interface BattleDamageEffect extends BattleEffectBase {
    type: 'damage';
    power: number;
    flat?: number;
}

/** 群体伤害。target 常用 allEnemies。 */
export interface BattleAoeDamageEffect extends BattleEffectBase {
    type: 'aoeDamage';
    power: number;
    flat?: number;
}

/** 多段攻击。每段独立结算伤害与能量。 */
export interface BattleMultiHitEffect extends BattleEffectBase {
    type: 'multiHit';
    power: number;
    flat?: number;
    /** 段数，不小于 1 */
    hits: number;
}

/** 单次治疗。power 是施法者 atk 的千分比，上限为受治者最大生命。 */
export interface BattleHealEffect extends BattleEffectBase {
    type: 'heal';
    power: number;
    flat?: number;
}

/** 持续治疗。跳数量在施放时按施法者 atk 快照。 */
export interface BattleHotEffect extends BattleEffectBase {
    type: 'hot';
    power: number;
    flat?: number;
    durationTicks: number;
    /** 跳数间隔，缺省 30 */
    intervalTicks?: number;
}

/** 护盾。power 是受盾目标最大生命的千分比。护盾叠加不清零，过期才清零。 */
export interface BattleShieldEffect extends BattleEffectBase {
    type: 'shield';
    power: number;
    flat?: number;
    durationTicks: number;
}

/** 减防。value 是减掉的减免点（千分比点），正数。 */
export interface BattleDefDownEffect extends BattleEffectBase {
    type: 'defDown';
    value: number;
    durationTicks: number;
    /** 叠加策略，缺省 replace */
    stack?: BattleStackMode;
}

/** 增益。atk 是攻击千分比加成，def 是减免点加成。 */
export interface BattleBuffEffect extends BattleEffectBase {
    type: 'buff';
    stat: 'atk' | 'def';
    value: number;
    durationTicks: number;
    stack?: BattleStackMode;
}

/** 持续伤害。跳伤害在施放时按施法者 atk 快照，施法者阵亡也不影响已挂上的跳伤。 */
export interface BattleDotEffect extends BattleEffectBase {
    type: 'dot';
    power: number;
    flat?: number;
    durationTicks: number;
    /** 跳数间隔，缺省 30 */
    intervalTicks?: number;
    /** 叠加策略，缺省 replace */
    stack?: BattleStackMode;
}

/** 能量返还。value 是千分比刻度的能量值。 */
export interface BattleEnergyRefundEffect extends BattleEffectBase {
    type: 'energyRefund';
    value: number;
    /** onKillOnly 为真时只有本次技能杀死了敌方单位才生效 */
    onKillOnly?: boolean;
}

/** 打断蓄力。只有带这个效果的技能能打断 Boss 蓄力。 */
export interface BattleInterruptChargeEffect extends BattleEffectBase {
    type: 'interruptCharge';
    /** 为真时只对 Boss（有 phaseTable 的单位）生效 */
    bossOnly?: boolean;
}

/** 延迟伤害。施放时快照施法者 atk，到期时按快照结算。 */
export interface BattleDelayDamageEffect extends BattleEffectBase {
    type: 'delayDamage';
    power: number;
    flat?: number;
    /** 延迟 tick 数 */
    delayTicks: number;
    /** 目标正在蓄力时的额外加成（千分比），用于对 Boss 特化 */
    vsChargingBonus?: number;
}

/** 净化。移除负面状态（减防、持续伤害）。count 缺省为全部。 */
export interface BattleDispelEffect extends BattleEffectBase {
    type: 'dispel';
    count?: number;
}

/** 反弹。受击时按本次伤害的千分比反弹给攻击者，不递归。 */
export interface BattleReflectEffect extends BattleEffectBase {
    type: 'reflect';
    value: number;
    durationTicks: number;
}

/** 状态叠加策略。 */
export type BattleStackMode = 'replace' | 'max' | 'stack';

/** 效果联合。用 type 判别。 */
export type BattleEffectSpec =
    | BattleDamageEffect
    | BattleAoeDamageEffect
    | BattleMultiHitEffect
    | BattleHealEffect
    | BattleHotEffect
    | BattleShieldEffect
    | BattleDefDownEffect
    | BattleBuffEffect
    | BattleDotEffect
    | BattleEnergyRefundEffect
    | BattleInterruptChargeEffect
    | BattleDelayDamageEffect
    | BattleDispelEffect
    | BattleReflectEffect;

/** 自动技的触发方式。 */
export type BattleAutoMode = 'basicAttack' | 'autoCast';

/** Boss 蓄力配置。技能带它就先蓄力再释放，蓄力期间可被 interruptCharge 打断。 */
export interface BattleChargeSpec {
    /** 蓄力 tick 数，不小于 1 */
    ticks: number;
    /** 释放时结算的效果。缺省用技能自身的 effects。 */
    releaseEffects?: BattleEffectSpec[];
}

/** Boss 阶段阈值。生命千分比小于等于阈值时进入该阶段。 */
export interface BattlePhaseSpec {
    /** 阶段序号，从 1 开始 */
    index: number;
    /** 进入该阶段的生命千分比阈值 */
    hpPermille: number;
    /** 提示文案，播放层展示 */
    label?: string;
}

/** 技能。 */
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
    /** 自动技的触发方式。manual 为 true 时忽略。 */
    auto?: BattleAutoMode;
    /** 自动技的选目标规则。手动技可被指令的 targetUids 覆盖。 */
    target?: BattleTargetRule;
    /** 行动间隔（tick）。basicAttack 缺省 30，即每秒一次 */
    intervalTicks?: number;
    /** 自动技的能量门槛（千分比）。autoCast 缺省 0 */
    autoEnergyThreshold?: number;
    /** 同一 tick 内多个自动技就绪时的优先级，大者先放。缺省 0 */
    priority?: number;
    /** 所属阶段，从 1 开始。缺省表示任何阶段都可用 */
    phase?: number;
    /** Boss 阶段阈值表。一个单位只允许声明一次 */
    phaseTable?: BattlePhaseSpec[];
    /** 蓄力配置。有它就是蓄力技 */
    charge?: BattleChargeSpec;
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

/** 手动指令。会话在接收时盖上当前 tick；TimedCommand 用于无头结算与复现。 */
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
    /** 已执行的 tick 数 */
    ticks: number;
    /** 我方存活数，0~4 */
    allyAlive: number;
    /** 我方剩余生命占比（千分比，按上阵总生命计） */
    allyHpPermille: number;
    /** 等效回合数 = ceil(ticks / tickRate)，Boss 挑战分用「胜利回合数」 */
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
    /**
     * 手动技的剩余冷却 tick。键是技能 id，值是剩余 tick（0 = 已就绪）。
     * 只列配置了冷却（cooldownTicks > 0）的手动技；没有冷却的技能与自动技不出现。
     * 字段可选：不需要冷却信息的消费方不受影响。
     */
    cooldowns?: Record<string, number>;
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

/** 事件 data 的内部结构。字段与语义见 doc/contracts/sgcity-battle.md 第 8 节。 */
export interface BattleUnitBrief {
    uid: string;
    side: Side;
    slot: number;
    name: string;
}

export interface BattleStartEventData {
    seed: number;
    tickRate: number;
    allies: BattleUnitBrief[];
    enemies: BattleUnitBrief[];
}

export interface BattleAttackEventData {
    actor: string;
    target: string;
    skillId: string;
    skillName: string;
}

export interface BattleSkillEventData {
    actor: string;
    skillId: string;
    skillName: string;
    manual: boolean;
}

export interface BattleDamageEventData {
    /** 施法者 uid。来源已无法归属时为 null */
    source: string | null;
    target: string;
    /** 本次造成的伤害总量（已扣护盾，含超出目标剩余生命的部分） */
    amount: number;
    /** 被护盾吸收的部分 */
    shieldAbsorbed: number;
    hpAfter: number;
    /** amount 里超出目标剩余生命的部分 */
    overkill: number;
    kind: 'attack' | 'skill' | 'dot' | 'reflect' | 'delay';
    skillId?: string;
}

export interface BattleHealEventData {
    source: string | null;
    target: string;
    amount: number;
    hpAfter: number;
}

export interface BattleShieldEventData {
    source: string | null;
    target: string;
    amount: number;
    shieldAfter: number;
}

export interface BattleStateEventData {
    target: string;
    state: 'defDown' | 'atkUp' | 'defUp' | 'dot' | 'hot' | 'reflect' | 'shield';
    action: 'apply' | 'expire';
    value: number;
    durationTicks: number;
    source: string | null;
}

export interface BattleEnergyEventData {
    target: string;
    amount: number;
    energyAfter: number;
    reason: 'deal' | 'take' | 'refund' | 'cost';
}

export interface BattleDeathEventData {
    target: string;
    side: Side;
    killer: string | null;
}

export interface BattleChargeStartEventData {
    actor: string;
    skillId: string;
    skillName: string;
    chargeTicks: number;
    releaseTick: number;
}

export interface BattleChargeInterruptEventData {
    actor: string;
    target: string;
    skillId: string;
    bySkillId: string;
}

export interface BattleChargeReleaseEventData {
    actor: string;
    skillId: string;
}

export interface BattlePhaseEventData {
    target: string;
    from: number;
    to: number;
    hpPermille: number;
}

export interface BattleRejectedEventData {
    uid: string;
    skillId: string;
    reason: CommandRejection;
}

export interface BattleEndEventData {
    outcome: BattleOutcome;
    ticks: number;
    allyAlive: number;
    allyHpPermille: number;
    rounds: number;
}

export type BattleEventData =
    | BattleStartEventData
    | BattleAttackEventData
    | BattleSkillEventData
    | BattleDamageEventData
    | BattleHealEventData
    | BattleShieldEventData
    | BattleStateEventData
    | BattleEnergyEventData
    | BattleDeathEventData
    | BattleChargeStartEventData
    | BattleChargeInterruptEventData
    | BattleChargeReleaseEventData
    | BattlePhaseEventData
    | BattleRejectedEventData
    | BattleEndEventData;

/** 播放层只读。data 的结构由战斗线定稿，见 doc/contracts/sgcity-battle.md 第 8 节。 */
export interface BattleEvent {
    tick: number;
    type: BattleEventType;
    data?: BattleEventData;
}

export type CommandResult = { ok: true } | { ok: false; reason: CommandRejection };

/** 可交互的一场战斗：播放层按帧推进、转发点击。 */
export interface BattleSession {
    /** 下一个要执行的 tick 序号。战斗开始的 tick 是 0。 */
    readonly tick: number;
    readonly over: boolean;
    readonly summary: BattleSummary | null;
    /** 推进 ticks 帧，返回这段时间内产生的事件（按 tick 升序）。已结束时不推进，返回空数组。 */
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