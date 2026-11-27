package com.game.sim;

import java.util.Collections;
import java.util.List;

/**
 * 战斗引擎用的技能规格（<b>纯数据，零依赖</b>）。
 *
 * <p><b>为什么不在 sim-core 里直接用 config-loader 的 SkillDef</b>：sim-core 是零依赖模块
 * （doc/04 §3 边界铁律），它既不读配置也不依赖配置加载器。所以这里定义一份扁平的、
 * 只含数值的结构，由 {@code game-server} 在装配时从 {@code SkillDef} 转换后注入。
 *
 * <p>好处不只是"解耦"：这样模拟器能在没有任何配置上下文的情况下被批量跑分驱动，
 * 也让"配置里到底有哪些字段真的参与了计算"变得一目了然——
 * 没出现在这份结构里的字段，就一定没有影响战斗结果。
 *
 * <p>v2 起新增：15 种触发、22 种目标、10 种效果、16 参的效果条目。
 * 设计来源：doc/10-战斗引擎扩展设计.md §4 / §6。
 */
public final class SkillSpec {

    // ============================================================ 触发事件（15 种）

    /** 行动前（主动技）。 */
    public static final String ON_TURN_READY = "TURN_READY";
    /** 开战。 */
    public static final String ON_BATTLE_START = "BATTLE_START";
    /** 回合开始。 */
    public static final String ON_ROUND_START = "ROUND_START";
    /** 回合结束（tick 之后）。 */
    public static final String ON_ROUND_END = "ROUND_END";
    /** 我打出伤害后。 */
    public static final String ON_DEAL_DAMAGE = "ON_DEAL_DAMAGE";
    /** 我被打后。 */
    public static final String ON_STRUCK = "ON_STRUCK";
    /** 我击杀后。 */
    public static final String ON_KILL = "ON_KILL";
    /** 我暴击后。 */
    public static final String ON_CRIT_DEALT = "ON_CRIT_DEALT";
    /** 我被闪避后。 */
    public static final String ON_DODGED = "ON_DODGED";
    /** 我治疗后。 */
    public static final String ON_HEAL_DEALT = "ON_HEAL_DEALT";
    /** 我的 buff 到期 / 被驱散。 */
    public static final String ON_BUFF_EXPIRE = "ON_BUFF_EXPIRE";
    /** 我的护盾破碎。 */
    public static final String ON_SHIELD_BREAK = "ON_SHIELD_BREAK";
    /** 行动前血量低于阈值。 */
    public static final String ON_HP_BELOW = "HP_BELOW";
    /** 同侧友军阵亡。 */
    public static final String ON_ALLY_DEAD = "ALLY_DEAD";
    /** 任一友方血量低于阈值。 */
    public static final String ON_ALLY_HP_BELOW = "ALLY_HP_BELOW";

    /**
     * v1 的触发名，作为 <b>别名</b> 保留。
     *
     * <p>语义等同 {@link #ON_DEAL_DAMAGE}。装配期把配置里的 `ON_HIT` 归一化成
     * {@code ON_DEAL_DAMAGE}，并在配置校验 WARN 里点名——这样已有 3 条写着
     * `ON_HIT` 的技能**不需要迁移**，而新技能一律写 {@code ON_DEAL_DAMAGE}。
     *
     * <p>不直接改名是为了防一件更糟的事：配置里的触发名引擎不认时，
     * 技能会**静默地永不触发**，而现象是「这个被动好像没生效」，
     * 数值查错方向都可能错。
     */
    public static final String ON_HIT = "ON_HIT";

    /** 全部合法触发事件（配置校验放行用）。 */
    public static final List<String> TRIGGERS = List.of(
            ON_TURN_READY, ON_BATTLE_START, ON_ROUND_START, ON_ROUND_END,
            ON_DEAL_DAMAGE, ON_STRUCK, ON_KILL, ON_CRIT_DEALT, ON_DODGED,
            ON_HEAL_DEALT, ON_BUFF_EXPIRE, ON_SHIELD_BREAK,
            ON_HP_BELOW, ON_ALLY_DEAD, ON_ALLY_HP_BELOW,
            ON_HIT);

    /** 归一化：把别名折成引擎内部唯一使用的名字。 */
    public static String normalizeTrigger(String on) {
        return ON_HIT.equals(on) ? ON_DEAL_DAMAGE : on;
    }

    // ============================================================ 目标类型（22 种）

    public static final String T_SELF = "SELF";
    public static final String T_ENEMY_SINGLE = "ENEMY_SINGLE";
    public static final String T_ENEMY_RANDOM = "ENEMY_RANDOM";
    public static final String T_ENEMY_ALL = "ENEMY_ALL";
    public static final String T_ENEMY_FRONT_RANK = "ENEMY_FRONT_RANK";
    public static final String T_ENEMY_BACK_RANK = "ENEMY_BACK_RANK";
    public static final String T_ENEMY_LANE = "ENEMY_LANE";
    public static final String T_ENEMY_CROSS = "ENEMY_CROSS";
    public static final String T_ENEMY_LOWEST_HP = "ENEMY_LOWEST_HP";
    public static final String T_ALLY_ALL = "ALLY_ALL";
    public static final String T_ALLY_LOWEST_HP = "ALLY_LOWEST_HP";
    /** 刚打我的那个。 */
    public static final String T_ATTACKER = "ATTACKER";
    /** 刚打我的人。 */
    public static final String T_STRUCK_BY = "STRUCK_BY";
    /** 随机 N 个敌人（N 从效果 value 取）。 */
    public static final String T_ENEMY_RANDOM_N = "ENEMY_RANDOM_N";
    /** 最前 N 个存活敌人。 */
    public static final String T_ENEMY_FRONT_N = "ENEMY_FRONT_N";
    /** 敌方攻击力最高者。 */
    public static final String T_ENEMY_HIGHEST_ATK = "ENEMY_HIGHEST_ATK";
    /** 敌方攻击力最低者。 */
    public static final String T_ENEMY_LOWEST_ATK = "ENEMY_LOWEST_ATK";
    /** 离施法者最远的敌人。 */
    public static final String T_ENEMY_FURTHEST = "ENEMY_FURTHEST";
    /** 曼哈顿距离 1 的全体（含友方）。 */
    public static final String T_ADJACENT_ALL = "ADJACENT_ALL";
    /** 已阵亡友方中最先死的那个。 */
    public static final String T_ALLY_DEAD_ONE = "ALLY_DEAD_ONE";
    /** 全体已阵亡单位。 */
    public static final String T_DEAD_ALL = "DEAD_ALL";
    /** 嘲讽者。 */
    public static final String T_TAUNT_TARGET = "TAUNT_TARGET";

    public static final List<String> TARGET_TYPES = List.of(
            T_SELF, T_ENEMY_SINGLE, T_ENEMY_RANDOM, T_ENEMY_ALL, T_ENEMY_FRONT_RANK,
            T_ENEMY_BACK_RANK, T_ENEMY_LANE, T_ENEMY_CROSS, T_ENEMY_LOWEST_HP,
            T_ALLY_ALL, T_ALLY_LOWEST_HP,
            T_ATTACKER, T_STRUCK_BY, T_ENEMY_RANDOM_N, T_ENEMY_FRONT_N,
            T_ENEMY_HIGHEST_ATK, T_ENEMY_LOWEST_ATK, T_ENEMY_FURTHEST,
            T_ADJACENT_ALL, T_ALLY_DEAD_ONE, T_DEAD_ALL, T_TAUNT_TARGET);

    // ============================================================ 效果类型（10 种）

    public static final String E_DAMAGE = "DAMAGE";
    public static final String E_HEAL = "HEAL";
    /** 护盾。 */
    public static final String E_SHIELD = "SHIELD";
    /** 挂 buff（v1 的 BUFF / DEBUFF 合并为这一条，正负由 buffDef.type 区分）。 */
    public static final String E_ADD_BUFF = "ADD_BUFF";
    public static final String E_DISPEL = "DISPEL";
    public static final String E_REVIVE = "REVIVE";
    /** 能量增减。 */
    public static final String E_ENERGY = "ENERGY";
    /** 位置交换。 */
    public static final String E_SWAP_POS = "SWAP_POS";
    /** 行动条推 / 拉。 */
    public static final String E_PUSH_BAR = "PUSH_BAR";
    /** 替补上阵。 */
    public static final String E_ALTERNATE = "ALTERNATE";

    /**
     * v1 的效果类型名，作为 <b>别名</b> 保留。
     *
     * <p>装配期把 {@code BUFF} / {@code DEBUFF} 归一化成 {@link #E_ADD_BUFF}
     * （正负由 buff.json 的 {@code type} 字段决定），并在配置校验 WARN 里点名。
     */
    public static final String E_BUFF = "BUFF";
    public static final String E_DEBUFF = "DEBUFF";

    public static final List<String> EFFECT_TYPES = List.of(
            E_DAMAGE, E_HEAL, E_SHIELD, E_ADD_BUFF, E_DISPEL, E_REVIVE,
            E_ENERGY, E_SWAP_POS, E_PUSH_BAR, E_ALTERNATE,
            E_BUFF, E_DEBUFF);

    /** 归一化：把别名折成引擎内部唯一使用的名字。 */
    public static String normalizeEffect(String type) {
        if (E_BUFF.equals(type) || E_DEBUFF.equals(type)) {
            return E_ADD_BUFF;
        }
        return type;
    }

    // ============================================================ 基数属性

    public static final String A_ATTACK = "ATTACK";
    public static final String A_MAX_HP = "MAX_HP";
    public static final String A_CURRENT_HP = "CURRENT_HP";
    /** 按防御值结算（伤害减免 / 治疗加成等）。 */
    public static final String A_DEFENSE = "DEFENSE";
    /** 按护盾值结算。 */
    public static final String A_SHIELD = "SHIELD";

    public static final List<String> ATTRS = List.of(
            A_ATTACK, A_MAX_HP, A_CURRENT_HP, A_DEFENSE, A_SHIELD);

    // ============================================================ 其它枚举

    /** 多段伤害的分配方式：均分。 */
    public static final String SPLIT_EVEN = "EVEN";
    /** 多段伤害的分配方式：随机分配。 */
    public static final String SPLIT_RANDOM = "RANDOM";

    public static final List<String> SEGMENT_SPLITS = List.of(SPLIT_EVEN, SPLIT_RANDOM);

    /** 复活方式：固定血量。 */
    public static final String REVIVE_FLAT = "FLAT";
    /** 复活方式：按最大生命百分比。 */
    public static final String REVIVE_PCT = "PCT";

    public static final List<String> REVIVE_MODES = List.of(REVIVE_FLAT, REVIVE_PCT);

    /** 伤害类型：物理。 */
    public static final String DT_PHYSICAL = "PHYSICAL";
    /** 伤害类型：法术。 */
    public static final String DT_MAGIC = "MAGIC";
    /** 伤害类型：真实（无视防御与护盾）。 */
    public static final String DT_TRUE = "TRUE";

    public static final List<String> DAMAGE_TYPES = List.of(DT_PHYSICAL, DT_MAGIC, DT_TRUE);

    /** v1 的条件表达式白名单（字符串形态，仍支持）。 */
    public static final String C_TARGET_COUNT_LT_3 = "TARGET_COUNT_LT_3";

    public static final List<String> CONDITIONS = List.of(C_TARGET_COUNT_LT_3);

    /** 万分比基数。 */
    public static final long SCALE = 10000L;

    public final int id;
    public final String triggerOn;
    /** HP_BELOW / ALLY_HP_BELOW 的血量阈值，万分比；其余触发为 -1。 */
    public final int triggerPct;
    /** 整场战斗内的触发次数上限；-1 表示不限。 */
    public final int limitPerBattle;
    public final int cooldown;
    public final int priority;
    public final String damageType;
    public final String targetType;
    public final List<EffectSpec> effects;
    /** 技能消耗的能量；0 = 不耗。兼容模式下必须为 0。 */
    public final int energyCost;

    public SkillSpec(int id, String triggerOn, int triggerPct, int limitPerBattle,
                     int cooldown, int priority, String damageType, String targetType,
                     List<EffectSpec> effects) {
        this(id, triggerOn, triggerPct, limitPerBattle, cooldown, priority,
                damageType, targetType, effects, 0);
    }

    public SkillSpec(int id, String triggerOn, int triggerPct, int limitPerBattle,
                     int cooldown, int priority, String damageType, String targetType,
                     List<EffectSpec> effects, int energyCost) {
        this.id = id;
        this.triggerOn = triggerOn;
        this.triggerPct = triggerPct;
        this.limitPerBattle = limitPerBattle;
        this.cooldown = cooldown;
        this.priority = priority;
        this.damageType = damageType;
        this.targetType = targetType;
        this.effects = Collections.unmodifiableList(effects);
        this.energyCost = energyCost;
    }

    /**
     * 免死技：{@code HP_BELOW} 触发 + 对 {@code SELF} 的 REVIVE（如 20006 拔矢啖睛
     * 「受到致命伤害时以 1 点生命存活」）。
     *
     * <p>它不能走「行动前查血线」的常规 HP_BELOW 路径：单位一刀被打死时根本等不到
     * 自己的回合，而活着时对自己 REVIVE 又没有目标。所以引擎在<b>结算致命伤害的那一刻</b>
     * 拦截（{@link SkillExecutor#applyDamage}），常规路径一律跳过它。
     */
    public boolean isDeathGuard() {
        if (!ON_HP_BELOW.equals(triggerOn)) {
            return false;
        }
        for (EffectSpec e : effects) {
            if (E_REVIVE.equals(e.type) && T_SELF.equals(e.effectiveTarget(targetType))) {
                return true;
            }
        }
        return false;
    }

    /** 一次效果。字段含义与 skill.json 的 effects[] 一一对应。 */
    public static final class EffectSpec {
        public final String type;
        /** 伤害 / 治疗的基数属性，见 {@link #A_ATTACK} 等常量。 */
        public final String attr;
        /** 万分比系数：10000 = 1.0 倍基数。 */
        public final long coef;
        public final boolean crit;
        /** 伤害浮动上限，万分比。 */
        public final long variance;
        public final int buffId;
        /** 效果级目标覆盖；为空则沿用技能的 targetType。 */
        public final String target;
        public final int rounds;
        /** 绝对数值（治疗下限 / 驱散个数 / 复活血量 / 目标个数 N）。 */
        public final long value;
        /** 破防百分比，万分比。 */
        public final long penDefPct;
        /** v1 的条件表达式（字符串）。 */
        public final String cond;
        public final long condCoefBonus;

        // ---- v2 新增
        /** 真实伤害：无视防御与护盾，直接扣血。 */
        public final boolean trueDamage;
        /** 吸血比例，万分比。 */
        public final long lifestealPct;
        /** 多段次数；1 = 单段。 */
        public final int segments;
        /** 多段分配方式：EVEN / RANDOM。 */
        public final String segmentSplit;
        /** 效果级伤害类型覆盖（PHYSICAL / MAGIC / TRUE）。 */
        public final String damageType;
        /** 治疗可暴击。 */
        public final boolean healCanCrit;
        /** 驱散个数；0 表示沿用 value。 */
        public final int dispelN;
        /** 只驱散减益。 */
        public final boolean onlyDebuff;
        /** 复活方式：FLAT / PCT。 */
        public final String reviveMode;
        /** SWAP_POS 的第一个目标。 */
        public final String targetA;
        /** SWAP_POS 的第二个目标。 */
        public final String targetB;
        /** ENERGY 的能量增减（正增负减）。 */
        public final int energyDelta;
        /** PUSH_BAR 的行动条增减，万分比（正 = 前进）。 */
        public final long barDeltaPct;
        /** ALTERNATE 的替补位。 */
        public final int reservePos;
        /** 条件表达式树（优先于字符串 cond）。 */
        public final ConditionSpec condTree;

        /** v1 构造器（保留）。 */
        public EffectSpec(String type, String attr, long coef, boolean crit, long variance, int buffId,
                          String target, int rounds, long value, long penDefPct,
                          String cond, long condCoefBonus) {
            this(type, attr, coef, crit, variance, buffId, target, rounds, value, penDefPct,
                    cond, condCoefBonus,
                    false, 0L, 1, SPLIT_EVEN, null, false, 0, false,
                    REVIVE_FLAT, null, null, 0, 0L, 0, null);
        }

        /** v2 完整构造器。 */
        @SuppressWarnings("checkstyle:ParameterNumber")
        public EffectSpec(String type, String attr, long coef, boolean crit, long variance, int buffId,
                          String target, int rounds, long value, long penDefPct,
                          String cond, long condCoefBonus,
                          boolean trueDamage, long lifestealPct, int segments, String segmentSplit,
                          String damageType, boolean healCanCrit, int dispelN, boolean onlyDebuff,
                          String reviveMode, String targetA, String targetB,
                          int energyDelta, long barDeltaPct, int reservePos,
                          ConditionSpec condTree) {
            this.type = type;
            this.attr = attr;
            this.coef = coef;
            this.crit = crit;
            this.variance = variance;
            this.buffId = buffId;
            this.target = target;
            this.rounds = rounds;
            this.value = value;
            this.penDefPct = penDefPct;
            this.cond = cond;
            this.condCoefBonus = condCoefBonus;
            this.trueDamage = trueDamage;
            this.lifestealPct = lifestealPct;
            this.segments = segments < 1 ? 1 : segments;
            this.segmentSplit = segmentSplit == null ? SPLIT_EVEN : segmentSplit;
            this.damageType = damageType;
            this.healCanCrit = healCanCrit;
            this.dispelN = dispelN;
            this.onlyDebuff = onlyDebuff;
            this.reviveMode = reviveMode == null ? REVIVE_FLAT : reviveMode;
            this.targetA = targetA;
            this.targetB = targetB;
            this.energyDelta = energyDelta;
            this.barDeltaPct = barDeltaPct;
            this.reservePos = reservePos;
            this.condTree = condTree;
        }

        /** 效果没单独指定目标时，用技能级 targetType。 */
        public String effectiveTarget(String skillTargetType) {
            return target == null || target.isBlank() ? skillTargetType : target;
        }
    }
}
