package com.game.sim;

/**
 * 触发上下文：一次事件发生时，附带的信息。
 *
 * <p>v1 的被动技只知道「有人被打了」，不知道是谁打的、打多少、有没有暴击。
 * v2 的触发器把上下文带进去，`ATTACKER` / `STRUCK_BY` 这类目标类型
 * 以及反击、连锁触发才有依据。
 *
 * <p>设计来源：doc/10-战斗引擎扩展设计.md §6.1。
 */
public final class TriggerContext {

    /** 空上下文：没有来源。 */
    public static final TriggerContext NONE = new TriggerContext(-1, -1, -1, 0L, false, 0);

    /** 攻击方下标；-1 = 无。 */
    public final int attacker;
    /** 受击 / 被治疗方下标；-1 = 无。 */
    public final int victim;
    /** 触发源下标（如被击杀者）；-1 = 无。 */
    public final int source;
    /** 伤害量 / 治疗量等数值。 */
    public final long amount;
    /** 是否暴击。 */
    public final boolean crit;
    /** 关联的技能 id。 */
    public final int skillId;

    public TriggerContext(int attacker, int victim, int source, long amount,
                          boolean crit, int skillId) {
        this.attacker = attacker;
        this.victim = victim;
        this.source = source;
        this.amount = amount;
        this.crit = crit;
        this.skillId = skillId;
    }

    public static TriggerContext damage(int attacker, int victim, long amount, boolean crit, int skillId) {
        return new TriggerContext(attacker, victim, -1, amount, crit, skillId);
    }
}
