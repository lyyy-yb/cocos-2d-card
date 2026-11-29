package com.game.wave1.worldboss;

import com.game.wave1.Wave1Time;
import java.time.Clock;
import java.time.LocalDate;
import java.time.temporal.WeekFields;
import java.util.Locale;
import org.springframework.stereotype.Component;

/**
 * 世界 Boss 的「今天 / 本周」口径。
 *
 * <p><b>为什么单独一个类</b>：世界 Boss 有两条周期相关的规则都依赖「今天」——
 * {@code openDays}（周内第几天能打）与 {@code weeklyAttempts}（每周几次，跨开放日累计）。
 * 这两条规则如果各写一份日期口径，早晚出现「开放日按本地时区、次数按运营时区」，
 * 于是「周一开放的 Boss 在周日晚上还能打」这种投诉。
 *
 * <p><b>时区固定 Asia/Shanghai</b>（{@link Wave1Time#ZONE}），与数据库连接时区、
 * 运营口径一致。这里<b>不</b>用 {@code clock.getZone()}：注入的 {@link Clock}
 * 在测试里是可拨动的，机器时区也会变，运营时区不能跟着漂。
 *
 * <p><b>为什么可以拨</b>：{@code openDays} 是真实周内日期（周一/周三/周五），
 * 测试要「周三能打、周二不能打」就必须能拨时间。项目里已有 {@link Clock} 注入的先例
 * （挂机、体力恢复都走它），这里沿用同一口径：测试注入一个可拨动的 {@link Clock}，
 * 生产注入的是系统时钟——<b>生产逻辑与真实日期的判断一行都没改</b>。
 *
 * <p>周期的算法与 {@link Wave1Time#weekPeriod()} 逐字一致（ISO 周，周一为一周之首），
 * 只是把「今天」换成了可注入的来源。
 */
@Component
public class WorldBossClock {

    private final Clock clock;

    /**
     * @param clock 业务时钟（生产 = 系统时钟；测试 = 可拨动的时钟）
     */
    public WorldBossClock(Clock clock) {
        this.clock = clock;
    }

    /**
     * 今天（运营时区）。
     *
     * @return 今天的日期
     */
    public LocalDate today() {
        return LocalDate.ofInstant(clock.instant(), Wave1Time.ZONE);
    }

    /**
     * 本周 ISO 周串（{@code yyyy-Www}），与 {@link Wave1Time#weekPeriod()} 同口径。
     *
     * <p>为什么用 ISO 周而不是自然周：自然周在周日/周一交界处会把同一次活动切成两半，
     * 玩家看到的剩余次数会突然变多。
     *
     * @return 例如 2026-W48
     */
    public String weekPeriod() {
        return weekPeriodOf(today());
    }

    /**
     * 任意日期的 ISO 周串（与 {@link Wave1Time#weekPeriod()} 的算法逐字一致）。
     *
     * <p>公开出来是为了让「上一周期」这类推算只有一份实现：
     * 结算要算「周期结束后的上一周」，测试也要算「上一周」，
     * 两边各写一遍格式化，早晚差一个周。
     *
     * @param date 日期
     * @return 例如 2026-W48
     */
    public static String weekPeriodOf(LocalDate date) {
        int week = date.get(WeekFields.of(Locale.ROOT).weekOfWeekBasedYear());
        int year = date.get(WeekFields.of(Locale.ROOT).weekBasedYear());
        return String.format(Locale.ROOT, "%d-W%02d", year, week);
    }
}
