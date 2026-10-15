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
 */
public final class SkillSpec {

    /** 触发事件。取值为 {@link Trigger} 里的常量。 */
    public static final String ON_TURN_READY = "TURN_READY";
    public static final String ON_BATTLE_START = "BATTLE_START";
    public static final String ON_ROUND_START = "ROUND_START";
    public static final String ON_HIT = "ON_HIT";
    public static final String ON_HP_BELOW = "HP_BELOW";
    public static final String ON_ALLY_DEAD = "ALLY_DEAD";

    /** 全部合法触发事件。校验器与引擎共用同一份，避免两处各写一遍。 */
    public static final List<String> TRIGGERS = List.of(
            ON_TURN_READY, ON_BATTLE_START, ON_ROUND_START,
            ON_HIT, ON_HP_BELOW, ON_ALLY_DEAD);

    /** 目标选择方式。 */
    public static final String T_SELF = "SELF";
    public static final String T_ENEMY_SINGLE = "ENEMY_SINGLE";
    public static final String T_ENEMY_RANDOM = "ENEMY_RANDOM";
    public static final String T_ENEMY_ALL = "ENEMY_ALL";
    public static final String T_ENEMY_FRONT_RANK = "ENEMY_FRONT_RANK";
    public static final String T_ENEMY_BACK_RANK = "ENEMY_BACK_RANK";
    public static final String T_ENEMY_CROSS = "ENEMY_CROSS";
    public static final String T_ENEMY_LANE = "ENEMY_LANE";
    public static final String T_ENEMY_LOWEST_HP = "ENEMY_LOWEST_HP";
    public static final String T_ALLY_ALL = "ALLY_ALL";
    public static final String T_ALLY_LOWEST_HP = "ALLY_LOWEST_HP";

    public static final List<String> TARGET_TYPES = List.of(
            T_SELF, T_ENEMY_SINGLE, T_ENEMY_RANDOM, T_ENEMY_ALL, T_ENEMY_FRONT_RANK,
            T_ENEMY_BACK_RANK, T_ENEMY_LANE, T_ENEMY_CROSS, T_ENEMY_LOWEST_HP,
            T_ALLY_ALL, T_ALLY_LOWEST_HP);

    /** 效果类型。 */
    public static final String E_DAMAGE = "DAMAGE";
    public static final String E_HEAL = "HEAL";
    public static final String E_BUFF = "BUFF";
    public static final String E_DEBUFF = "DEBUFF";
    public static final String E_DISPEL = "DISPEL";
    public static final String E_REVIVE = "REVIVE";

    public static final List<String> EFFECT_TYPES = List.of(
            E_DAMAGE, E_HEAL, E_BUFF, E_DEBUFF, E_DISPEL, E_REVIVE);

    /**
     * 伤害 / 治疗的<b>基数属性</b>（配置表 effect.attr）。
     *
     * <p>同一个 {@code coef} 乘在不同基数上，结果差一个数量级：
     * {@code coef=1500} 配 {@code CURRENT_HP} 是"按施法者当前血量打折"，
     * 配 {@code ATTACK} 则是"攻击力的一点五倍"。所以它必须进模拟器，
     * 不能在配置层"看情况"折算掉。
     */
    public static final String A_ATTACK = "ATTACK";
    /** 按最大血量结算：治疗按 maxHp × coef。 */
    public static final String A_MAX_HP = "MAX_HP";
    /**
     * 按施法者<b>当前</b>血量结算：血越低伤害越高。
     *
     * <p>残血时几乎打不出伤害是这个设计的固有代价，所以配置侧要用小系数
     * （skill.json 20005 用的是 1500 = 当前血量的 15%）。
     */
    public static final String A_CURRENT_HP = "CURRENT_HP";

    public static final List<String> ATTRS = List.of(A_ATTACK, A_MAX_HP, A_CURRENT_HP);

    /**
     * 条件表达式白名单。
     *
     * <p><b>MVP 只放行配置里真实存在的条件</b>（当前仅 {@code TARGET_COUNT_LT_3}）。
     * 留白名单而不是"不认识就当不成立"：后者会让配错的技能<b>静默少一段伤害</b>，
     * 数值配错却查不出来，正是这次要避免的那类事故。
     */
    public static final String C_TARGET_COUNT_LT_3 = "TARGET_COUNT_LT_3";

    public static final List<String> CONDITIONS = List.of(C_TARGET_COUNT_LT_3);

    /** 万分比基数。 */
    public static final long SCALE = 10000L;

    public final int id;
    public final String triggerOn;
    /** HP_BELOW 的血量阈值，万分比；其余触发为 -1。 */
    public final int triggerPct;
    /** 整场战斗内的触发次数上限；-1 表示不限。 */
    public final int limitPerBattle;
    public final int cooldown;
    public final int priority;
    public final String damageType;
    public final String targetType;
    public final List<EffectSpec> effects;

    public SkillSpec(int id, String triggerOn, int triggerPct, int limitPerBattle,
                     int cooldown, int priority, String damageType, String targetType,
                     List<EffectSpec> effects) {
        this.id = id;
        this.triggerOn = triggerOn;
        this.triggerPct = triggerPct;
        this.limitPerBattle = limitPerBattle;
        this.cooldown = cooldown;
        this.priority = priority;
        this.damageType = damageType;
        this.targetType = targetType;
        this.effects = Collections.unmodifiableList(effects);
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
        /** 伤害 / 治疗的基数属性，见 {@link #A_ATTACK} 等常量；其余效果为 null。 */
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
        public final long value;
        /** 破防百分比，万分比。 */
        public final long penDefPct;
        public final String cond;
        public final long condCoefBonus;

        public EffectSpec(String type, String attr, long coef, boolean crit, long variance, int buffId,
                          String target, int rounds, long value, long penDefPct,
                          String cond, long condCoefBonus) {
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
        }

        /** 效果没单独指定目标时，用技能级 targetType。 */
        public String effectiveTarget(String skillTargetType) {
            return target == null || target.isBlank() ? skillTargetType : target;
        }
    }
}