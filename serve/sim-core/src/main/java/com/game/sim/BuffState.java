package com.game.sim;

/**
 * 运行时 buff 状态（v2）。
 *
 * <p>与配置侧的 {@link BuffSpec} 分开：这里是「某个单位身上挂着的那一条 buff」，
 * 带剩余回合、层数与实例编号。配置说「这条 buff 是什么」，状态说「挂了多久、叠了几层」。
 *
 * <p><b>为什么 DOT 要快照数值</b>：灼烧 / 中毒 / 流血的伤害在<b>挂载那一刻</b>定下，
 * 之后不吃施法者面板。这样「挂毒者先死，毒就变强了」这类不可解释的情况不会发生。
 *
 * <p>设计来源：doc/10-战斗引擎扩展设计.md §5。
 */
public final class BuffState {

    public final int buffId;
    /** 1 = 加益，2 = 减益。 */
    public final int type;
    /** 剩余回合。 */
    public int rounds;
    /** 层数。 */
    public int stacks;
    /** 独立实例编号（refreshPolicy=INDEPENDENT 时区分两次挂载）。 */
    public final int instanceId;
    /** DOT / HOT 挂载时快照的数值。 */
    public final long snapValue;
    /** DOT / HOT 挂载时快照的系数。 */
    public final int snapCoef;

    public BuffState(int buffId, int type, int rounds, int stacks, int instanceId,
                     long snapValue, int snapCoef) {
        this.buffId = buffId;
        this.type = type;
        this.rounds = rounds;
        this.stacks = stacks;
        this.instanceId = instanceId;
        this.snapValue = snapValue;
        this.snapCoef = snapCoef;
    }

    /** 无快照的普通 buff。 */
    public BuffState(int buffId, int type, int rounds, int stacks) {
        this(buffId, type, rounds, stacks, 0, 0L, 0);
    }
}
