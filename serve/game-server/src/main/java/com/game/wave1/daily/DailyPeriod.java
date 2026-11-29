package com.game.wave1.daily;

import com.game.wave1.Wave1Time;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

/**
 * 每日任务与活跃度宝箱的「周期」口径：<b>05:00 切日</b>。
 *
 * <p>内容线权威表 {@code daily-task.json} 与 {@code activity-box.json} 都写着
 * 「每天 05:00 重置」，而 {@link Wave1Time#todayPeriod()} 是自然日（00:00 切）。
 * 两个口径必须挑一个，这里挑 05:00，理由是：
 *
 * <ul>
 *   <li><b>凌晨活跃的玩家不会被硬切一刀</b>：00:00 切日时，0 点到 5 点之间还在玩的玩家
 *       手上的「今天这组任务」刚被清空——前一天没领的奖励作废、进度从零重来，
 *       玩家的体感就是「我昨天做的白做了」。改成 05:00 切日，这段时间仍算前一天，
 *       玩家能先把前一天没领的领完，5 点之后才真正换新任务。</li>
 *   <li><b>和运营的日切点对齐</b>：每日 05:00 是运营口径上的日切点（发奖、维护、
 *       日志切分都按这个点走），活动与任务跟着运营口径走，
 *       玩家看到的「今天」和运营看到的「今天」是同一天，不会出现
 *       「客服说的今天和客户端显示的今天差一天」。</li>
 * </ul>
 *
 * <p><b>不要改 {@link Wave1Time#todayPeriod()}</b>：副本 / 试炼塔 / 世界 Boss 的每日次数
 * 用的仍是自然日，动了会把那几个玩法的重置时间一起挪走。
 * 这里另起一个类，是为了让「05:00 口径」只存在于每日任务这一条链上，一眼能查得到。
 *
 * <p>周期标签（{@code period} 列）= 周期<b>起始那一天</b>的日期，格式 {@code yyyy-MM-dd}：
 * <ul>
 *   <li>11-29 04:59 → 周期 {@code 2026-11-28}（窗口 11-28 05:00 ~ 11-29 05:00）</li>
 *   <li>11-29 05:00 → 周期 {@code 2026-11-29}（窗口 11-29 05:00 ~ 11-30 05:00）</li>
 * </ul>
 */
public final class DailyPeriod {

    /** 每日任务与活跃度宝箱的重置时刻（内容线权威表的口径）。 */
    public static final LocalTime RESET_TIME = LocalTime.of(5, 0);

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    private DailyPeriod() {
    }

    /**
     * 当前周期标签（{@code period} 列的值）。
     *
     * @return yyyy-MM-dd；05:00 之前的算前一天
     */
    public static String today() {
        return periodOf(LocalDateTime.now(Wave1Time.ZONE));
    }

    /**
     * 给定时刻所属的周期标签。
     *
     * <p>这是本包唯一一处「时间 → 周期」的换算，测试也只测它：
     * 业务代码不要自己写 {@code now.getHour() < 5} 这类判断，写一遍就多一处可能写错的。
     *
     * @param now 时刻（运营时区）
     * @return yyyy-MM-dd
     */
    public static String periodOf(LocalDateTime now) {
        return periodDate(now).format(DAY);
    }

    /**
     * 给定时刻所属的周期日期（周期起始那一天）。
     *
     * @param now 时刻（运营时区）
     * @return 05:00 之前的算前一天
     */
    public static LocalDate periodDate(LocalDateTime now) {
        return now.toLocalTime().isBefore(RESET_TIME)
                ? now.toLocalDate().minusDays(1)
                : now.toLocalDate();
    }

    /**
     * 当前周期的起点（运营时区 05:00）。
     *
     * @return 周期起始时刻
     */
    public static LocalDateTime periodStart() {
        return periodStart(LocalDateTime.now(Wave1Time.ZONE));
    }

    /**
     * 给定时刻所属周期的起点（运营时区 05:00）。
     *
     * @param now 时刻（运营时区）
     * @return 周期起始时刻
     */
    public static LocalDateTime periodStart(LocalDateTime now) {
        return periodDate(now).atTime(RESET_TIME);
    }

    /**
     * 「当日累计」事件计数的窗口起点（自然日零点）。
     *
     * <p><b>与 {@link com.game.wave1.Wave1DailyCounter} 的窗口保持一致</b>——
     * 计数走公共类，这里给出同一个窗口起点，两边口径才不会打架
     * （一个按自然日、一个按 05:00 周期，同一条任务的两个条件会给出不同答案）。
     *
     * <p>公共类补齐条件分支后（见 {@code DailyTaskProgress} 里的两处兜底），
     * 若窗口改成周期口径，这里要跟着改——本包内只有这一处窗口定义。
     *
     * @return 当天零点的时间戳
     */
    public static Timestamp eventWindowStart() {
        return Timestamp.valueOf(LocalDate.now(Wave1Time.ZONE).atStartOfDay());
    }
}
