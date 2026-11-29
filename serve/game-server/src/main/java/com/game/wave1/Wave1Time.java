package com.game.wave1;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.WeekFields;
import java.util.Locale;

/**
 * 波 1 玩法的「周期」口径。
 *
 * <p>每日次数、每周次数都靠 period 列归零，所以周期怎么算必须只有一处。
 * 各包自己写一遍日期格式化，早晚出现「副本按服务器时区、塔按本地时区」
 * 这种跨时区差一天的问题——玩家晚上 0 点刷新次数却没刷新，就是这么来的。
 *
 * <p>时区固定 Asia/Shanghai：与数据库连接时区（{@code serverTimezone=Asia/Shanghai}）
 * 和运营口径一致，不用跟着机器时区漂。
 */
public final class Wave1Time {

    /** 运营时区。数据库与运营口径都用它。 */
    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("yyyy-MM");

    private Wave1Time() {
    }

    /**
     * 今天（运营时区）。
     *
     * @return 今天的日期
     */
    public static LocalDate today() {
        return LocalDate.now(ZONE);
    }

    /**
     * 今天的日期串，用于 period 列。
     *
     * @return yyyy-MM-dd
     */
    public static String todayPeriod() {
        return today().format(DAY);
    }

    /**
     * 本月月份串，用于按月重置的 period 列。
     *
     * @return yyyy-MM
     */
    public static String monthPeriod() {
        return today().format(MONTH);
    }

    /**
     * 本周 ISO 周串，用于按周重置的 period 列。
     *
     * <p>用 ISO 周（周一为一周之首）而不是「按自然周切」：自然周在周日/周一交界处
     * 会把同一次活动切成两半，玩家看到的剩余次数会突然变多。
     *
     * @return yyyy-Www，例如 2026-W48
     */
    public static String weekPeriod() {
        LocalDate d = today();
        int week = d.get(WeekFields.of(Locale.ROOT).weekOfWeekBasedYear());
        int year = d.get(WeekFields.of(Locale.ROOT).weekBasedYear());
        return String.format(Locale.ROOT, "%d-W%02d", year, week);
    }
}
