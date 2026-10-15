package com.game.sim;

/**
 * 战斗调参。全部是万分比定点数。
 *
 * <p>刻意做成对象而不是静态常量：难度旋钮最终要来自配置表，
 * 而配置表由 config-loader 在启动时校验后注入。写成常量就等于把数值焊死在代码里，
 * 违反「数值只有一个来源」这条铁律。
 *
 * <p>注意本类<b>不依赖 config-loader</b>（sim-core 是零依赖模块，见 04 §3 边界铁律）：
 * 常量由 {@code game-server} 在装配时从 {@code SharedConfig} 取出来传进来。
 * 这样模拟器既能独立跑批量模拟，也能被线上业务按配置驱动。
 */
public final class BattleTuning {

    /** 万分比基数。 */
    public static final long SCALE = 10000L;

    /** 防御常数 K：减伤 = def / (def + K)。K 越大，减伤越难堆高。 */
    public final long defConst;
    /** 普攻伤害浮动上限，万分比（500 = ±5%）。 */
    public final long variancePct;
    /**
     * 触发链深度上限：反击不能再触发反击，否则会死循环。
     *
     * <p><b>这里刻意没有 maxRounds 字段</b>：回合上限是"这一场战斗"的属性，
     * 由 {@link BattleInput#maxRounds} 承载（关卡配什么就是几回合）。
     * 曾经两边各有一个，引擎只读 tuning 的那个，于是 {@code BattleInput.maxRounds}
     * 变成"有字段、有校验、没人读"的摆设——数值出现两份却只有一份生效，
     * 这比压根没有这个参数更难查。
     */
    /** 触发链深度上限：反击不能再触发反击，否则会死循环。 */
    public final int triggerDepthLimit;
    /** 单场行动次数兜底上限。 */
    public final int actionHardCap;
    /** 伤害下限，保证溢防时也能掉血。 */
    public final long minDamage;
    /** 剩余血量百分比差小于此值判平；0 表示必须完全相等才判平。 */
    public final long drawMargin;
    /** 平局是否判防守方胜（避免玩家在挑战关卡里被平局卡住）。 */
    public final boolean drawWinnerIsDefender;

    public BattleTuning(long defConst, long variancePct) {
        this(defConst, variancePct, 3, 20000, 1L, 0L, true);
    }

    @SuppressWarnings("checkstyle:ParameterNumber")
    public BattleTuning(long defConst, long variancePct,
                         int triggerDepthLimit, int actionHardCap, long minDamage,
                         long drawMargin, boolean drawWinnerIsDefender) {
        this.defConst = defConst;
        this.variancePct = variancePct;
        this.triggerDepthLimit = triggerDepthLimit;
        this.actionHardCap = actionHardCap;
        this.minDamage = minDamage;
        this.drawMargin = drawMargin;
        this.drawWinnerIsDefender = drawWinnerIsDefender;
    }

    /**
     * 仅供批量模拟与单测使用的默认值。
     *
     * <p><b>线上业务不要用这个</b>——线上必须走 {@code game-server} 从 {@code SharedConfig}
     * 读 {@code const.json} 后构造。数值与 {@code const.json} 的
     * {@code battle.*} 保持一致，改动两边都要改。
     */
    public static BattleTuning defaultTuning() {
        return new BattleTuning(20000L, 500L);
    }

    /**
     * 减伤率，万分比。采用增益递减的减法模型：
     * 防御再高也永远不会 100% 免疫，属性堆到后期收益下降，数值可长期调控。
     */
    public long mitigationPct(long defEff) {
        return defEff * SCALE / (defEff + defConst);
    }
}
