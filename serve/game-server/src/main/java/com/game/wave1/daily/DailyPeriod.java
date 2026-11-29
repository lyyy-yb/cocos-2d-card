package com.game.wave1.daily;

import com.game.wave1.Wave1Time;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;

/**
 * 每日任务与活跃度宝箱的「周期」口径：<b>05:00 切日</b>，<b>计数窗口跟随周期</b>。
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
 * <p><b>计数窗口 = 周期窗口</b>（本类唯一的窗口定义，见 {@link #eventWindowStart()}）：
 * 「当日累计」这件事必须和「当日」用同一个口径，否则两头对不上：
 *
 * <ul>
 *   <li>若窗口按自然日 00:00 切、周期按 05:00 切，两个口径错开 5 小时：
 *       00:00~05:00 做的事在 D-1 周期里已经算过，D 日 05:00 周期切换后<b>又被算一遍</b>
 *       → 重复计数，活跃度会提前够到宝箱档位；
 *       而 D-1 日 23:50 做的事过了 00:00 就不在计数窗口里了，
 *       D-1 周期却还没关 → 玩家看到一个「进度 0」的任务，<b>进度白丢</b>。</li>
 *   <li>窗口跟随周期后：00:00~05:00 的事只算进前一个周期（不重复），
 *       23:50 的事在次日 05:00 周期切换前一直留在窗口里（不丢）。</li>
 * </ul>
 *
 * <p>所以事件类计数的窗口起点就是<b>当前周期的起点</b>，05:00 这条规则在本类里
 * 只有一处——{@link #RESET_TIME}。别的地方（{@link com.game.wave1.Wave1DailyCounter}）
 * 不许自己再算一份 05:00 规则：写一遍就多一处可能写歪的地方。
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

    /**
     * 口径用的时间源：默认系统时钟。
     *
     * <p><b>为什么留一个可换的时间源</b>：本类的口径全是「某个时刻属于哪个周期」，
     * 而 05:00 接缝这种问题只能在「04:59 / 05:01」这种时刻验证。
     * 真去改系统时间、或 sleep 等到 5 点，测试会变成随机失败。
     * 测试注入一个可拨动的时钟即可（项目里 {@link java.time.Clock} 注入已有先例：
     * 挂机、体力恢复都走它），生产逻辑一行都不用改。
     */
    private static volatile Clock clock = Clock.system(Wave1Time.ZONE);

    private DailyPeriod() {
    }

    /**
     * 换掉口径用的时间源（<b>仅供测试注入可拨动的时钟</b>；生产代码不要调用）。
     *
     * @param c 时间源；传 null 恢复系统时钟
     */
    public static void useClock(Clock c) {
        clock = (c == null) ? Clock.system(Wave1Time.ZONE) : c;
    }

    /** 恢复默认时间源（系统时钟）。测试用例结束后调用，避免影响同一 JVM 里的其它用例。 */
    public static void resetClock() {
        clock = Clock.system(Wave1Time.ZONE);
    }

    /**
     * 当前时刻（运营时区）。
     *
     * <p>不取 {@code clock.getZone()}：运营时区固定 Asia/Shanghai，
     * 不能跟着注入时钟的时区或机器时区漂。
     */
    static LocalDateTime now() {
        return LocalDateTime.ofInstant(clock.instant(), Wave1Time.ZONE);
    }

    /**
     * 当前周期标签（{@code period} 列的值）。
     *
     * @return yyyy-MM-dd；05:00 之前的算前一天
     */
    public static String today() {
        return periodOf(now());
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
        return periodStart(now());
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
     * 「当日累计」事件计数的<b>窗口起点</b>：<b>当前周期的起点</b>（运营时区 05:00）。
     *
     * <p><b>窗口跟随周期</b>——这与 {@link com.game.wave1.Wave1DailyCounter} 的
     * 计数窗口是同一份定义（那边直接调这里，不另算）：
     *
     * <ul>
     *   <li>00:00~05:00 做的事只算进<b>前一个</b>周期，周期切换后不会被再算一遍
     *       （否则活跃度会提前够到宝箱档位）；</li>
     *   <li>23:50 做的事在次日 05:00 周期切换前都还在窗口里，不会白丢
     *       （否则玩家会看到一个「进度 0」的任务）。</li>
     * </ul>
     *
     * <p>本包内只有这一处窗口定义；{@code DailyTaskProgress} 的两处兜底也走它。
     *
     * @return 当前周期起始时刻的时间戳
     */
    public static Timestamp eventWindowStart() {
        return eventWindowStart(now());
    }

    /**
     * 给定时刻所属周期的窗口起点（运营时区 05:00）。给测试与纯函数推算用。
     *
     * @param now 时刻（运营时区）
     * @return 该周期起始时刻的时间戳
     */
    public static Timestamp eventWindowStart(LocalDateTime now) {
        return Timestamp.valueOf(periodStart(now));
    }
}
