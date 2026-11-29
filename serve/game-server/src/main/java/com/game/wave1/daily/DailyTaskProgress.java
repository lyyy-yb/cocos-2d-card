package com.game.wave1.daily;

import com.game.config.TaskDef;
import com.game.wave1.Wave1DailyCounter;
import com.game.wave1.Wave1Progress;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 每日任务的进度口径：<b>事件类按天累计，状态类取当前值</b>。
 *
 * <p>为什么每日任务不能直接用 {@link Wave1Progress}（那是一条终身累计的线）：
 * {@code daily-task.json} 的注释写得很清楚——「goal 为<b>当日累计</b>目标」，
 * 每天 05:00 重置。拿终身累计当当日进度，玩家第一天做完的任务第二天永远显示已完成，
 * 每日任务就变成了「一次性任务」。
 *
 * <p>于是按条件分两类，分流只在这一处做（成就那边<b>不动</b>——成就是终身累计，
 * 口径本来就不该变）：
 * <ul>
 *   <li><b>事件类</b>（{@code CLEAR_STAGE} / {@code IDLE_CLAIM} / {@code SWEEP} /
 *       {@code GACHA_DRAWS}）：是「做几次」的事，必须按天切片 → 走
 *       {@link Wave1DailyCounter#countToday}，它现查 {@code battle_report} /
 *       {@code asset_log} / {@code gacha_log} 的 {@code created_at}，不新增计数表。</li>
 *   <li><b>状态类</b>（{@code LORD_LEVEL} / {@code POWER} / {@code LINEUP_SIZE}）：
 *       是「现在是什么」的事，本来就没有「累计」这一说 → 走
 *       {@link Wave1Progress}，取当前值（与主线任务、成就同一份查询）。</li>
 *   <li><b>表外的 {@code SIGNIN}</b>：今日是否已签到，同样是「现在是什么」，
 *       仍走 {@link Wave1Progress}（它内部认这个条件，真相在 {@code signin_record}）。</li>
 * </ul>
 *
 * <p><b>不认识的 cond 仍然要炸出来</b>：不在这两类里的条件一律交给
 * {@link Wave1Progress}，由它抛 {@code CONFIG_VERSION_MISMATCH}。
 * 静默当 0 的表现是「这条任务永远完不成」，上线后极难定位。
 *
 * <h3>两处兜底（公共类 {@link Wave1DailyCounter} 补齐后可删）</h3>
 *
 * <p>公共类的两个分支与 {@code TaskDef.CONDS} 的权威口径对不上，
 * 这里在本包内补齐，补的是<b>语义</b>而不是窗口：
 * <ol>
 *   <li><b>{@code CLEAR_STAGE} 且 target=0</b>：{@code daily-task.json} 第 1 行是
 *       「通关<b>任意</b>关卡 3 次」，与主线 {@code TaskService#progress} 的
 *       target=0 分支（{@code SUM(clear_count)}，不限关卡）同一个口径；
 *       而公共类的 SQL 固定按 {@code stage_id = target} 精确匹配，
 *       target=0 时只会去数 stage_id=0 的行——那种关卡不存在，
 *       结果恒为 0，这条任务将永远完不成（20 活跃度拿不到，
 *       120 档的活跃度宝箱也就永远开不了）。</li>
 *   <li><b>{@code IDLE_CLAIM}</b>：{@code TaskDef} 的定义是「累计领取挂机收益次数
 *       （<b>离线领取 + 快速挂机</b>）」，主线那条 SQL 也是
 *       {@code reason IN ('IDLE','QUICK_IDLE')}；公共类只数 {@code 'IDLE'}，
 *       只用快速挂机的玩家进度恒为 0。</li>
 * </ol>
 *
 * <p>窗口与公共类一致（<b>每日任务周期窗口</b>，见 {@link DailyPeriod#eventWindowStart()}），
 * 不另起一套：两个条件给出两个答案，比一个条件算错更难查。
 * <p>周期按 05:00 切（内容表「每天 05:00 重置」），所以窗口起点也是 05:00 而不是自然日零点；
 * 否则 00:00~05:00 做的事会被前后两个周期各算一次。
 */
@Component
@Profile("!local")
public class DailyTaskProgress {

    /** 事件类条件：当日累计，走 {@link Wave1DailyCounter}。 */
    public static final Set<String> EVENT_CONDS =
            Set.of(TaskDef.CLEAR_STAGE, TaskDef.IDLE_CLAIM, TaskDef.SWEEP, TaskDef.GACHA_DRAWS);

    private final Wave1DailyCounter counter;
    private final Wave1Progress progress;
    private final JdbcTemplate jdbc;

    public DailyTaskProgress(Wave1DailyCounter counter, Wave1Progress progress, JdbcTemplate jdbc) {
        this.counter = counter;
        this.progress = progress;
        this.jdbc = jdbc;
    }

    /**
     * 某条每日任务当前的进度。
     *
     * @param playerId 玩家
     * @param cond     条件名，见 {@link TaskDef#CONDS}
     * @param target   条件对象：{@code CLEAR_STAGE} 填关卡 id，其它条件填 0
     * @param source   报错时的来源描述（哪张表哪行写错了）
     * @return 当前进度值
     */
    public long of(long playerId, String cond, int target, String source) {
        if (!EVENT_CONDS.contains(cond)) {
            // 状态类（LORD_LEVEL / POWER / LINEUP_SIZE）与表外的 SIGNIN：取当前值。
            // 不认识的条件也走这里，由 Wave1Progress 抛 CONFIG_VERSION_MISMATCH。
            return progress.of(playerId, cond, target, source);
        }
        if (TaskDef.CLEAR_STAGE.equals(cond) && target == 0) {
            // 「任意关卡」：不限 stage_id（兜底一，公共类补齐后可删）
            return countAnyStageToday(playerId);
        }
        if (TaskDef.IDLE_CLAIM.equals(cond)) {
            // 离线领取 + 快速挂机（兜底二，公共类补齐后可删）
            return countIdleClaimToday(playerId);
        }
        return counter.countToday(playerId, cond, target, source);
    }

    /** 当日通关任意关卡的次数（{@code CLEAR_STAGE} / target=0）。 */
    private long countAnyStageToday(long playerId) {
        Long n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM battle_report "
                        + "WHERE player_id = ? AND result = 'WIN' AND created_at >= ?",
                Long.class, playerId, DailyPeriod.eventWindowStart());
        return n == null ? 0L : n;
    }

    /** 当日领取挂机收益的次数（离线领取 + 快速挂机，按 rid 去重）。 */
    private long countIdleClaimToday(long playerId) {
        Long n = jdbc.queryForObject(
                "SELECT COUNT(DISTINCT rid) FROM asset_log "
                        + "WHERE player_id = ? AND reason IN ('IDLE', 'QUICK_IDLE') AND created_at >= ?",
                Long.class, playerId, DailyPeriod.eventWindowStart());
        return n == null ? 0L : n;
    }
}
