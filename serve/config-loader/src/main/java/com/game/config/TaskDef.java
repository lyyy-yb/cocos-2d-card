package com.game.config;

import java.util.Set;

/**
 * 任务（配置表 task.json 的一行）。MVP 只有主线（{@code MAIN}）；每日 / 成就届时按 {@code type} 区分，不另开表。
 *
 * <p>主线是一条链：按 {@code order} 依次进行，领完一个才出现下一个（00 §3.3「主线任务全程牵引」）。
 *
 * <p><b>完成条件全部是"现状"而不是"事件计数"</b>：通关了没有、君主几级、战力多少、累计抽了几次……
 * 都能从现有表直接查出来，不需要在各个业务里埋点累加。好处是任务系统改了不会牵连战斗 / 抽卡代码，
 * 也不存在"埋点漏了一处，任务永远完不成"的问题。代价是计数类条件统计的是终身累计，
 * 不是"接任务之后"——主线任务按顺序出现，这个差别对玩家没有影响。
 *
 * @param cond   完成条件，见 {@link #CONDS}
 * @param target 条件对象：{@code CLEAR_STAGE} 填关卡 id，其它条件填 0
 * @param goal   目标值：{@code CLEAR_STAGE} 固定为 1
 * @param dropId 奖励，引用 drop.json
 */
public record TaskDef(
        int id,
        String type,
        int order,
        int descTerm,
        String cond,
        int target,
        long goal,
        int dropId) {

    public static final String TYPE_MAIN = "MAIN";
    public static final Set<String> TYPES = Set.of(TYPE_MAIN);

    public static final String CLEAR_STAGE = "CLEAR_STAGE";
    /** 君主等级（实时取自君主链接的卡）。 */
    public static final String LORD_LEVEL = "LORD_LEVEL";
    /** 当前战力（player.power）。 */
    public static final String POWER = "POWER";
    /** 累计招募次数（所有卡池合计）。 */
    public static final String GACHA_DRAWS = "GACHA_DRAWS";
    /** 主线阵容上阵人数（含君主）。 */
    public static final String LINEUP_SIZE = "LINEUP_SIZE";
    /** 累计领取挂机收益次数（离线领取 + 快速挂机）。 */
    public static final String IDLE_CLAIM = "IDLE_CLAIM";
    /** 累计扫荡操作次数（一次扫荡多次算一次）。 */
    public static final String SWEEP = "SWEEP";

    public static final Set<String> CONDS = Set.of(
            CLEAR_STAGE, LORD_LEVEL, POWER, GACHA_DRAWS, LINEUP_SIZE, IDLE_CLAIM, SWEEP);
}
