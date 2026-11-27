package com.game.config;

import java.util.List;

/**
 * 技能定义（配置表 skill.json 的一行）。
 *
 * <p>口径对齐 {@code 02_数据模型与数值.md} §4.2：<b>每个技能都是「触发条件 + 效果链」</b>，
 * 引擎里不区分主动 / 被动两套执行器。
 * <ul>
 *   <li>{@code slotType} 只是给玩家看的分类，也是君主装配时的槽位归类依据；
 *       引擎真正判断的是 {@code trigger}。</li>
 *   <li>{@code trigger.on == TURN_READY} 就是常规主动技；其余取值是开场 / 回合开始 /
 *       受击 / 血量阈值 / 友方阵亡等事件。触发链要有深度上限，否则反击能无限套娃。</li>
 *   <li>{@code builtIn} 为 true 的是引擎内置技能（如普通攻击），不占用任何技能槽，
 *       也不允许被任何卡牌的 skills 数组引用。</li>
 * </ul>
 *
 * <p>v2 起新增：15 种触发、22 种目标、10 种效果；效果条目扩出 16 个可选字段
 * （真实伤害 / 吸血 / 多段 / 效果级伤害类型 / 治疗暴击 / 驱散个数 / 复活方式 /
 * 位置交换 / 能量增减 / 行动条推移 / 替补位 / 条件表达式树 …）。
 * <b>新字段全部可选</b>：老配置一行不改也能装配。
 *
 * <p>设计来源：doc/10-战斗引擎扩展设计.md §4 / §6。
 */
public record SkillDef(
        int id,
        int nameTerm,
        String slotType,
        Trigger trigger,
        int cooldown,
        int priority,
        String damageType,
        String targetType,
        boolean builtIn,
        int descTerm,
        List<Effect> effects,
        /** 技能消耗的能量；0 = 不耗。能量制战斗（allowEnergy=true）才允许非 0。 */
        Integer energyCost) {

    /**
     * v1 口径的构造器（11 个参数，energyCost 缺省为 null = 不耗能量）。
     *
     * <p>老调用方按 v1 的形状 new 一个 SkillDef；这里补一个 energyCost 走完整构造器，
     * 语义完全一致。
     */
    public SkillDef(int id, int nameTerm, String slotType, Trigger trigger, int cooldown,
                    int priority, String damageType, String targetType, boolean builtIn,
                    int descTerm, List<Effect> effects) {
        this(id, nameTerm, slotType, trigger, cooldown, priority, damageType, targetType,
                builtIn, descTerm, effects, null);
    }

    /**
     * 触发条件。字段按触发类型取用，没用的留空。
     *
     * @param on              TURN_READY / BATTLE_START / ROUND_START / ROUND_END /
     *                        ON_DEAL_DAMAGE（旧名 ON_HIT 是它的别名）/ ON_STRUCK / ON_KILL /
     *                        ON_CRIT_DEALT / ON_DODGED / ON_HEAL_DEALT / ON_BUFF_EXPIRE /
     *                        ON_SHIELD_BREAK / HP_BELOW / ALLY_DEAD / ALLY_HP_BELOW
     * @param pct             HP_BELOW / ALLY_HP_BELOW 的血量阈值，万分比（3000 = 30%）
     * @param limitPerBattle  整场战斗内的触发次数上限，1 = 只触发一次
     */
    public record Trigger(String on, Integer pct, Integer limitPerBattle) {
    }

    /**
     * 一条效果。字段含义与 skill.json 的 effects[] 一一对应。
     *
     * <p>v1 的 12 个字段是必填口径；v2 新增的字段全部可选，缺省语义如下：
     * <ul>
     *   <li>{@code trueDamage}：无视防御与护盾的真实伤害，默认 false。</li>
     *   <li>{@code lifestealPct}：吸血比例（万分比），默认 0。</li>
     *   <li>{@code segments}：多段次数，1 = 单段；不填按 1。</li>
     *   <li>{@code segmentSplit}：多段分配方式 EVEN / RANDOM，默认 EVEN。</li>
     *   <li>{@code damageType}：效果级伤害类型覆盖（PHYSICAL / MAGIC / TRUE），
     *       不填沿用技能级 {@code damageType}。</li>
     *   <li>{@code healCanCrit}：治疗可暴击，默认 false。</li>
     *   <li>{@code dispelN}：驱散个数，0 表示沿用 {@code value}。</li>
     *   <li>{@code onlyDebuff}：只驱散减益，默认 false。</li>
     *   <li>{@code reviveMode}：复活方式 FLAT / PCT，默认 FLAT。</li>
     *   <li>{@code targetA} / {@code targetB}：SWAP_POS 的两个目标。</li>
     *   <li>{@code energyDelta}：ENERGY 的能量增减（正增负减）。</li>
     *   <li>{@code barDeltaPct}：PUSH_BAR 的行动条增减，万分比（正 = 前进）。</li>
     *   <li>{@code reservePos}：ALTERNATE 的替补位。</li>
     *   <li>{@code condTree}：条件表达式树，优先于字符串 {@code cond}。</li>
     * </ul>
     */
    public record Effect(
            String type,
            String attr,
            long coef,
            boolean crit,
            long variance,
            int buffId,
            String target,
            int rounds,
            long value,
            long penDefPct,
            String cond,
            long condCoefBonus,
            Boolean trueDamage,
            Long lifestealPct,
            Integer segments,
            String segmentSplit,
            String damageType,
            Boolean healCanCrit,
            Integer dispelN,
            Boolean onlyDebuff,
            String reviveMode,
            String targetA,
            String targetB,
            Integer energyDelta,
            Long barDeltaPct,
            Integer reservePos,
            Cond condTree) {

        /**
         * v1 口径的构造器（12 个参数）：v2 的 14 个新字段全部补成默认值。
         *
         * <p>老调用方按 v1 的形状 new 一个 Effect；语义完全一致。
         */
        public Effect(String type, String attr, long coef, boolean crit, long variance,
                      int buffId, String target, int rounds, long value, long penDefPct,
                      String cond, long condCoefBonus) {
            this(type, attr, coef, crit, variance, buffId, target, rounds, value, penDefPct,
                    cond, condCoefBonus,
                    null, null, null, null, null, null, null, null, null, null, null,
                    null, null, null, null);
        }

        /**
         * 条件表达式树（v2）。组合节点用 {@code op} + {@code children}，
         * 叶子节点用 {@code type} + 各自的参数。
         *
         * <p>叶子节点各参数按 {@code type} 取用：{@code value} 用于 HP_PCT_LT / ROUND_GE /
         * TARGET_COUNT_LT / ENERGY_GE / RANDOM_PCT，{@code buffId} 用于 HAS_BUFF，
         * {@code camp} 用于 CAMP_IS，{@code state} 用于 HAS_STATE。
         */
        public record Cond(
                String op,
                List<Cond> children,
                String type,
                String target,
                Long value,
                Integer buffId,
                Integer camp,
                String state) {

            /** 紧凑构造器：children 缺省成空列表（叶子节点本来就没有子节点）。 */
            public Cond {
                children = children == null
                        ? List.of()
                        : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(children));
            }
        }
    }
}
