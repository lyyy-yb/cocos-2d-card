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

/**
 * 战斗内生命归零的处理方式（sg4a-0 新增，可选）。
 * - death：立即阵亡，移出目标集合（缺省值，与 sg4a 之前完全一致）；
 * - downed：进入重伤态，不行动但仍在场，可被攻击与被治疗（sg4a-1）。
 */
export type BattleLethalRule = 'death' | 'downed';

/**
 * 单个技能的战术规则（sg4a-0 新增，可选）。字段全部可缺省，全缺省 = 按技能自身 auto 字段行动。
 * 规则只影响「自动行为」，手动技仍由指令驱动。阈值一律千分比整数。
 */
export interface BattleSkillRule {
    /** always = 条件满足就释放（缺省）；off = 永不自动释放 */
    mode?: 'always' | 'off';
    /**
     * 治疗技能的触发阈值（千分比）：本技能只在「有队友生命低于该值」时释放。
     * 缺省不按阈值判定。取 0~1000。
     */
    healThresholdPermille?: number;
    /** 设为真表示该单位只治疗不攻击：本次行动不会落到普攻上 */
    healOnly?: boolean;
}

/** 攻击目标偏好（sg4a-0 新增）。缺省时用技能自身的 target 规则。 */
export type BattleAttackPreference = 'lowestHp' | 'currentTarget' | 'backEnemy';

/** 一个单位的战术配置（sg4a-0 新增）。战前由领域层落档，开战时塞进 BattleUnitSpec.tactics。 */
export interface BattleTactics {
    /** 技能 id 到规则的映射。未列出的技能按缺省规则（always） */
    skills?: Record<string, BattleSkillRule>;
    /** 普攻的目标偏好。缺省用普攻技能自身的 target */
    attackPreference?: BattleAttackPreference;
}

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
export type Troop = 'foot' | 'horse' | 'bow' | 'plan';
export type ArrayStyle = 'plain' | 'scale' | 'arrow' | 'wing';
export type Cooperation = 'coverFire' | 'counsel' | 'pincer' | 'relief';

export interface BattleUnitSpec {
    troop?: Troop;
    autoBreak?: boolean;
    arrayStyle?: ArrayStyle;
    roleAction?: 'cover' | 'pursue' | 'suppress' | 'aid' | 'guard' | 'finish' | 'recover';
    ranged?: boolean;
    whiteSets?: { mercy?: boolean; cleanse?: boolean; shield?: boolean; follow?: boolean };
    blueSet?: 'break' | 'fortify' | 'swift';
    /** 四个实穿防具槽的套装件数。 */
    setPieces?: Readonly<Record<string, number>>;
    /** 一场战斗内唯一 */
    uid: string;
    side: Side;
    /** 六人编队 0–2 为前排，3–5 为后排 */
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
    /**
     * 战前战术配置（sg4a-0 新增，可选）。缺省 = 引擎按技能自身 auto 字段行动，
     * 与 sg4a 之前的行为完全一致。规则由领域层落档后填入，引擎不读表。
     */
    tactics?: BattleTactics;
    /** 异常抗性（sg4a-3，可选）。四项独立，千分比 0~1000，缺省 0 */
    resist?: BattleResist;
    /** P5：同层连续战斗时的血量快照（千分比，0~1000）。缺省满血。 */
    startHpPermille?: number;
    /** P5：同层连续战斗时的能量快照（千分比，0~1000）。缺省 startEnergy。 */
    startEnergyOverride?: number;
    /** P5：技能 id 到剩余冷却 tick 的快照。缺省无冷却。 */
    startCooldowns?: Record<string, number>;
    /** CA-01：战前主动技默认控制。缺省或 true = 按战术/自动规则；false = 只由玩家指令释放。仅影响主动技，普攻照常。 */
    autoModeDefault?: boolean;
    /**
     * 同侧 Boss 被击倒时的怒吼联动（2026-12-10 新增，可选）。
     * 触发条件：同侧有 phaseTable 的单位（isBoss）进入重伤态，本字段持有者获得
     * 永久攻击加成（千分比点数，重复触发累加），每次触发发一条 'enrage' 事件（进校验和）。
     * 南中双首领用：孟获与祝融互相挂钩，谁先被击倒，另一人攻击提升。
     */
    enrageOnBossDowned?: { atkPermille: number };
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
    | { kind: 'selfIsTarget' }
    /** 目标身上挂着指定异常。用于「攻击中毒目标时额外施加一层」这类分支机制。 */
    | { kind: 'targetHasAilment'; ailment: BattleAilmentKind }
    /** 目标被标记过。标记由 mark 效果挂上，队友的标记效果可以据此加伤。 */
    | { kind: 'targetIsMarked' };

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
    /**
     * 触发概率千分比（0~1000）。缺省必触发。
     * 「普攻有概率追加一箭」这类分支用它；概率走战斗引擎的确定性随机。
     */
    chance?: number;
}

/** 群体伤害。target 常用 allEnemies。 */
export interface BattleAoeDamageEffect extends BattleEffectBase {
    type: 'aoeDamage';
    power: number;
    flat?: number;
    /** 触发概率千分比，缺省必触发。 */
    chance?: number;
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

/** 增益。atk 是攻击千分比加成，def 是减免点加成，spd 是速度千分比加成，dodge 是闪避千分比。 */
export interface BattleBuffEffect extends BattleEffectBase {
    type: 'buff';
    stat: 'atk' | 'def' | 'spd' | 'dodge';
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
    /**
     * 按自身防御换算的额外反弹千分比（防御点 × 此值 / 1000）。
     * 「以守为攻」这类分支靠它把承伤转成输出；缺省 0。
     */
    powerFromDef?: number;
}

/** 标记。给目标挂一个可被条件读取的标记，用于「标记集火目标」这类协作机制。 */
export interface BattleMarkEffect extends BattleEffectBase {
    type: 'mark';
    durationTicks: number;
}

/**
 * 聚焦累计：连续对同一目标使用时逐层叠加攻击加成，换目标重新累计。
 * 用于「持续攻击同一目标时逐步提高输出」这类分支机制。
 */
export interface BattleFocusEffect extends BattleEffectBase {
    type: 'focus';
    /** 每层提供的攻击加成，千分比 */
    valuePerStack: number;
    /** 最大层数 */
    maxStacks: number;
    durationTicks: number;
}

/** 引爆：立即结算目标身上某类异常的累计伤害并移除该异常。 */
export interface BattleDetonateEffect extends BattleEffectBase {
    type: 'detonate';
    ailment: BattleAilmentKind;
    /** 每层异常折算的伤害（施法者 atk 的千分比） */
    powerPerStack: number;
    /** 最多引爆层数，缺省引爆全部 */
    maxStacks?: number;
}

/** 异常增伤：提高目标身上某类异常的每跳伤害。 */
export interface BattleAilmentAmpEffect extends BattleEffectBase {
    type: 'ailmentAmp';
    ailment: BattleAilmentKind;
    /** 提高的千分比 */
    value: number;
    durationTicks: number;
}

/** 冷却缩减：缩短目标（或全队）已挂技能的剩余冷却 tick 数。 */
export interface BattleCooldownReduceEffect extends BattleEffectBase {
    type: 'cooldownReduce';
    /** 缩短的 tick 数 */
    value: number;
}

/** 行动延迟：推迟目标下一次行动。用于沉默与「延迟敌方行动」类机制。 */
export interface BattleDelayActionEffect extends BattleEffectBase {
    type: 'delayAction';
    ticks: number;
}

/** 吸血：按本次行动已造成的伤害回血。 */
export interface BattleLifestealEffect extends BattleEffectBase {
    type: 'lifesteal';
    /** 吸血千分比 */
    value: number;
}

/** 嘲讽：吸引敌方优先攻击自身。 */
export interface BattleTauntEffect extends BattleEffectBase {
    type: 'taunt';
    durationTicks: number;
}

/** 状态叠加策略。 */
export type BattleStackMode = 'replace' | 'max' | 'stack';

/**
 * 四种异常（sg4a-3）。三种是持续伤害，一种是治疗压制。
 * - bleed 流血 / poison 中毒 / burn 灼烧：每 intervalTicks 跳一次伤害；
 * - plague 瘟疫：不跳伤害，按强度削减受到的治疗量。
 */
export type BattleAilmentKind = 'bleed' | 'poison' | 'burn' | 'plague';

/** 异常抗性（sg4a-3）。四项各自独立，千分比 0~1000，缺省 0。 */
export interface BattleResist {
    bleed?: number;
    poison?: number;
    burn?: number;
    plague?: number;
}

/**
 * 挂异常（sg4a-3）。抗性有两层作用，公式见契约第 15.2 节：
 * 先按 (1000 - 抗性) 掷一次触发判定，命中后再按 (1000 - 抗性) 削减效果强度。
 */
export interface BattleAilmentEffect extends BattleEffectBase {
    type: 'ailment';
    ailment: BattleAilmentKind;
    /** 持续伤害类的每跳基准 = 施法者 atk × power / 1000。瘟疫忽略此字段 */
    power?: number;
    /** 瘟疫专用：治疗削减千分比（0~1000） */
    value?: number;
    durationTicks: number;
    /** 跳数间隔，缺省 30 */
    intervalTicks?: number;
    /** 叠加策略，缺省 replace */
    stack?: BattleStackMode;
}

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
    | BattleReflectEffect
    | BattleAilmentEffect
    | BattleMarkEffect
    | BattleFocusEffect
    | BattleDetonateEffect
    | BattleAilmentAmpEffect
    | BattleCooldownReduceEffect
    | BattleDelayActionEffect
    | BattleLifestealEffect
    | BattleTauntEffect;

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
    /**
     * 行动间隔基准（tick），sg4a-0 新增，可选，缺省 30。
     * 行动间隔 = floor(baseActionIntervalTicks * 100 / max(1, spd))，下限 1。
     * 领域层从 balance 表填它，改出手节奏时不必改引擎。
     */
    baseActionIntervalTicks?: number;
    /**
     * 生命归零的处理方式，sg4a-0 新增，可选，缺省 'death'（立即阵亡，行为与 sg4a 之前一致）。
     * 传 'downed' 启用重伤态，见 doc/contracts/sgcity-battle.md 第 14.2 节。
     */
    lethalRule?: BattleLethalRule;
    /**
     * 手动技指令语义，sg4a-0 新增，可选，缺省 false。
     * false = 指令立刻结算并释放（现状）；true = 指令只排队，在该单位下次行动时优先释放。
     */
    manualQueue?: boolean;
    allies: BattleUnitSpec[];
    enemies: BattleUnitSpec[];
}

/** 手动技能指令。会话在接收时盖上当前 tick；TimedCommand 用于无头结算与复现。 */
export interface BattleSkillCommand {
    kind?: 'skill';
    uid: string;
    skillId: string;
    targetUids?: string[];
    /**
     * P4-1：战中逐人技能控制。true = 按战术规则自动放技能，false = 只有玩家排队才放。
     * 只影响主动技的选择；普攻照常按行动条执行。已开始的动作不回滚。
     * 不写存档：仅本场有效，切换编队不会受影响。
     */
    auto?: boolean;
    /**
     * P4-3：带打断效果的手动技可插入即时打断，消耗该单位本次行动并重新计时。
     * 只在目标正在蓄力、技能确实带 interruptCharge 时生效，否则按正常指令处理。
     */
    immediate?: boolean;
}

/** CA-02：本场集火指令。只改当前目标指针，不写战术、不消耗能量与冷却。targetUid=null 表示清除。 */
export interface BattleFocusCommand {
    kind: 'focus';
    uid: string;
    targetUid: string | null;
}

/** CA-06：本场战术指令。整份替换该单位战术，结束后丢弃，不写英雄与编队存档。 */
export interface BattleTacticsCommand {
    kind: 'tactics';
    uid: string;
    /** 整份替换；undefined = 恢复战前装配。 */
    tactics?: BattleTactics;
}

/** 手动指令。旧技能指令省略 kind，行为与 CA-01 之前逐位一致。 */
export type BattleCommand = BattleSkillCommand | BattleFocusCommand | BattleTacticsCommand;

export interface TimedCommandBase {
    tick: number;
}

export type TimedCommand = (BattleSkillCommand | BattleFocusCommand | BattleTacticsCommand) & TimedCommandBase;

export type BattleOutcome = 'win' | 'lose' | 'timeout';

/**
 * 单个单位的战斗统计（sg4a-0 新增）。战后页与内容线测量表读它，
 * 让战果可解释：谁打了多少、谁治了多少、谁被击倒几次、异常被挡了几次。
 */
export interface BattleUnitSummary {
    uid: string;
    side: Side;
    /** 实际执行的动作次数：每释放一次技能或普攻计 1 */
    actions: number;
    /** 造成的伤害总量（已扣护盾的实伤，含溢出） */
    damageDealt: number;
    /** 造成的有效治疗量（不含溢出上限的部分） */
    healingDone: number;
    /** 承受的伤害总量（含护盾吸收的部分） */
    damageTaken: number;
    /** 本场被击倒次数，等价于 downedCounts[uid] */
    downedCount: number;
    /** 成功挂上的异常次数（sg4a-3） */
    ailmentApplied: number;
    /** 因抗性被挡下的异常次数（sg4a-3） */
    ailmentResisted: number;
    /** 最后一次被击倒的来源 uid；没有被击倒或来源不可归属时为 null */
    lastDownedBy: string | null;
}

/** 结算摘要。奖励结算只认它，且一个 settlementKey 只能结算一次。 */
export interface BattleSummary {
    outcome: BattleOutcome;
    /** 已执行的 tick 数 */
    ticks: number;
    /** 我方存活数，0~4。重伤态在 lethalRule='downed' 下算「存活」= 未阵亡 */
    allyAlive: number;
    /** 我方剩余生命占比（千分比，按上阵总生命计） */
    allyHpPermille: number;
    /** 等效回合数 = ceil(ticks / tickRate)，Boss 挑战分用「胜利回合数」 */
    rounds: number;
    /** 整条事件流的校验和（32 位无符号整数） */
    checksum: number;
    /**
     * 单位 uid 到本场被击倒次数的映射（sg4a-0 新增，可选）。
     * 只在 lethalRule='downed' 时出现；death 模式下缺省不写。
     */
    downedCounts?: Record<string, number>;
    /**
     * 战斗结束时仍处于重伤态的单位 uid，按 units 顺序（sg4a-0 新增，可选）。
     * 领域层据此写 HeroState.injured。death 模式下缺省不写。
     */
    downedAtEnd?: string[];
    /** 每个单位的行动统计（sg4a-0 新增，可选），顺序与 start 事件的 allies + enemies 一致 */
    unitStats?: BattleUnitSummary[];
    /** P5：我方单位战后血量快照（uid → 千分比），供同层下一场战斗续航。 */
    allyHpPermilleByUid?: Record<string, number>;
    /** P5：我方单位战后能量快照（uid → 千分比），供同层下一场战斗续航。 */
    allyEnergyByUid?: Record<string, number>;
    /** P5：我方单位战后技能剩余冷却（uid → 技能 id → tick），供同层下一场战斗续航。 */
    allyCooldownsByUid?: Record<string, Record<string, number>>;
}

export interface BattleUnitView {
    uid: string;
    hp: number;
    maxHp: number;
    /** 当前能量（千分比，1000 = 满槽） */
    energy: number;
    alive: boolean;
    /**
     * 是否处于重伤态（sg4a-1，可选，仅 lethalRule='downed'）。
     * 重伤单位 alive 仍为 true（还在场，可被攻击与被治疗），但不能行动。
     */
    downed?: boolean;
    /** 状态标签（护盾 / 减防 / 持续伤害等），HUD 只做展示 */
    states: string[];
    /**
     * 手动技的剩余冷却 tick。键是技能 id，值是剩余 tick（0 = 已就绪）。
     * 只列配置了冷却（cooldownTicks > 0）的手动技；没有冷却的技能与自动技不出现。
     * 字段可选：不需要冷却信息的消费方不受影响。
     */
    cooldowns?: Record<string, number>;
    /**
     * 出手间隔（tick），sg4a-2 新增，可选。= floor(baseActionIntervalTicks * 100 / max(1, spd))，下限 1。
     * UI 直接用这个值显示，不得另算一套。
     */
    attackIntervalTicks?: number;
    /** 每秒出手次数（千分比），sg4a-2 新增。= floor(1000 * tickRate / attackIntervalTicks) */
    attacksPerSecondPermille?: number;
    /** 力速比（千分比），sg4a-2 新增。= floor(atk * 1000 / max(1, spd))。只是读数，不参与任何结算 */
    powerSpeedRatioPermille?: number;
    /**
     * 已排队、尚未释放的手动技 id（sg4a-0 新增，仅 manualQueue 模式）。
     * 没有排队为 null；不在 manualQueue 模式下不写这个字段。
     */
    queuedSkillId?: string | null;
    /** P4-1：本场技能控制状态。true = 自动技，false = 手动接管；缺省按自动。 */
    manualOverride?: boolean;
    /**
     * P4-3：正在蓄力的技能快照。倒计时由 releaseTick 与 view.tick 推出，
     * 播放层不必自己维护事件计时器。
     */
    charge?: {
        skillId: string;
        skillName: string;
        remainingTicks: number;
        releaseTick: number;
    } | null;
}

/** 当前快照，HUD 每帧读。 */
export interface BattleView {
    tick: number;
    over: boolean;
    units: BattleUnitView[];
    /** CA-02：本方当前集火目标 uid；null = 没有显式目标，按 frontEnemy 回退。 */
    focusUid?: string | null;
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
    /** 进入重伤态（sg4a-1）：生命归零但仍在场，播放层播倒地，不是阵亡 */
    | 'downed'
    /** 从重伤态复活（sg4a-1）：被治疗到阈值以上，恢复行动 */
    | 'revive'
    /** Boss 蓄力开始：播放层必须给出明确预警 */
    | 'chargeStart'
    | 'chargeInterrupt'
    | 'chargeRelease'
    /** Boss 阶段切换 */
    | 'phase'
    /** 同侧 Boss 被击倒触发怒吼联动（2026-12-10）：永久攻击加成，影响后续结算，进校验和 */
    | 'enrage'
    /** 指令被拒绝 */
    | 'rejected'
    /** P4-1：本场逐人技能控制切换（不进校验和，只供界面反馈） */
    | 'autoMode'
    /** CA-02：本场集火指令反馈（不进校验和，只供界面反馈） */
    | 'focus'
    /** CA-06：本场战术规则替换（影响后续行动，进校验和） */
    | 'tactics'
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
    | 'target'
    /** 非 Boss 蓄力窗口，或技能没有打断效果 */
    | 'no-charge'
    /** 技能已经排队，等待下次行动（仅 manualQueue 模式） */
    | 'queued';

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
    /** 单体延迟伤害在施法时锁定的对象。 */
    target?: string;
    skillId: string;
    skillName: string;
    manual: boolean;
}

export interface BattleDamageEventData {
    /** 仅记录命中时参与此次修正的实际效果。 */
    counter?: true;
    cooperation?: Cooperation;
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
    /**
     * 本次攻击被重伤闪避（sg4a-1，可选，仅 lethalRule='downed' 且目标处于重伤态）。
     * 为真时 amount、shieldAbsorbed、overkill 恒为 0，生命未变。
     */
    dodged?: boolean;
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
    state:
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
        | 'shield'
        | 'bleed'
        | 'poison'
        | 'burn'
        | 'plague';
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

/** 进入重伤态（sg4a-1）。语义与 death 不同：单位仍在场，可被攻击与被治疗。 */
export interface BattleDownedEventData {
    target: string;
    side: Side;
    /** 本场第几次被击倒，从 1 开始 */
    downedCount: number;
    /** 造成本次击倒的来源 uid；来源不可归属时为 null */
    source: string | null;
}

/** 从重伤态复活（sg4a-1）。 */
export interface BattleReviveEventData {
    target: string;
    side: Side;
    /** 复活后的生命 */
    hpAfter: number;
    /** 触发复活的治疗来源 uid；持续治疗等情况下为施法者，无法归属为 null */
    source: string | null;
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

/** 同侧 Boss 被击倒的怒吼联动（2026-12-10）。atkPermille 为本次新增量，total 为该单位累计值。 */
export interface BattleEnrageEventData {
    /** 获得攻击加成的单位 */
    actor: string;
    /** 被击倒、触发怒吼的同伴 */
    source: string;
    atkPermille: number;
    total: number;
}

export interface BattleRejectedEventData {
    uid: string;
    skillId: string;
    reason: CommandRejection;
}

/** P4-1：本场自动/手动切换的事件数据。只做反馈，不参与结算与校验和。 */
export interface BattleAutoModeEventData {
    uid: string;
    auto: boolean;
}

/** CA-02：本场集火指令的事件数据。只做反馈，不参与校验和。 */
export interface BattleFocusEventData {
    uid: string;
    targetUid: string | null;
}

/** CA-06：本场战术替换的数据。规则影响后续行动，参与校验和。 */
export interface BattleTacticsEventData {
    uid: string;
    count: number;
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
    | BattleDownedEventData
    | BattleReviveEventData
    | BattleChargeStartEventData
    | BattleChargeInterruptEventData
    | BattleChargeReleaseEventData
    | BattlePhaseEventData
    | BattleEnrageEventData
    | BattleRejectedEventData
    | BattleAutoModeEventData
    | BattleFocusEventData
    | BattleTacticsEventData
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
    /**
     * P4-4：按已记录的指令时间线做同一确定性模拟，直接推进到结束。
     * 跳过只省过程，不省奖励、重伤、首通或失败诊断；返回摘要供常规结算。
     */
    skip(commands?: readonly TimedCommand[]): BattleSummary;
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
