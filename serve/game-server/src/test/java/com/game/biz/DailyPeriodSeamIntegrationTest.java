package com.game.biz;

import com.game.wave1.Wave1Time;
import com.game.wave1.activity.ActivityBoxService;
import com.game.wave1.daily.DailyPeriod;
import com.game.wave1.daily.DailyTaskService;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * 每日任务「周期 05:00」与「计数窗口」接缝的回归测试。
 *
 * <p><b>背景</b>：每日任务的周期按 <b>05:00</b> 切（内容线权威表 daily-task.json
 * 写「每天 05:00 重置」），而计数窗口原先按<b>自然日 00:00</b> 切，
 * 两个口径错开 5 小时，00:00~05:00 的事会被算两遍、23:50 的事会白丢。
 * 现在窗口跟随周期（起点 = 当前周期起点 = 05:00），本类把三条接缝钉死。
 *
 * <p><b>时间怎么造</b>：不真改系统时间、不 sleep 等 5 点——给
 * {@link DailyPeriod} 注入一个可拨动的 {@link Clock}（与项目里挂机/体力恢复
 * 走同一个 {@link Clock} 的做法一致），战报的 {@code created_at} 直接写成
 * 指定时刻。拨时钟只拨本类的口径（{@link DailyPeriod#useClock}），
 * 用例结束恢复系统时钟（{@link DailyPeriod#resetClock}），
 * 不影响同一 JVM 里的其它用例。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class DailyPeriodSeamIntegrationTest {

    @Autowired
    private DailyTaskService dailyTasks;
    @Autowired
    private ActivityBoxService activityBoxes;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    /** 拨动的时钟：口径用「现在」= 它给的时刻。 */
    private MutableClock clock;

    @BeforeEach
    void installClock() {
        clock = new MutableClock();
        clock.setTo(LocalDateTime.of(2026, 11, 29, 4, 30));
        DailyPeriod.useClock(clock);
    }

    @AfterEach
    void restoreClock() {
        DailyPeriod.resetClock();
    }

    @Test
    @DisplayName("05:00 是接缝：04:59 与 05:01 分属两个周期，计数窗口起点跟着周期走（不是自然日零点）")
    void fiveAmSplitsPeriodAndWindow() {
        // 周期标签：04:59 还属于前一天，05:01 已经翻页
        assertEquals("2026-11-28", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 4, 59)));
        assertEquals("2026-11-29", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 5, 0)));
        assertEquals("2026-11-29", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 5, 1)));

        // 窗口起点 = 周期起点：04:59 的窗口从「前一天 05:00」起，05:01 的窗口从「当天 05:00」起
        assertEquals(Timestamp.valueOf(LocalDateTime.of(2026, 11, 28, 5, 0)),
                DailyPeriod.eventWindowStart(LocalDateTime.of(2026, 11, 29, 4, 59)));
        assertEquals(Timestamp.valueOf(LocalDateTime.of(2026, 11, 29, 5, 0)),
                DailyPeriod.eventWindowStart(LocalDateTime.of(2026, 11, 29, 5, 1)));

        // 走注入的时钟（口径链路上真实的取值）
        clock.setTo(LocalDateTime.of(2026, 11, 29, 4, 59));
        assertEquals("2026-11-28", DailyPeriod.today());
        assertEquals(Timestamp.valueOf(LocalDateTime.of(2026, 11, 28, 5, 0)), DailyPeriod.eventWindowStart());

        clock.setTo(LocalDateTime.of(2026, 11, 29, 5, 1));
        assertEquals("2026-11-29", DailyPeriod.today());
        assertEquals(Timestamp.valueOf(LocalDateTime.of(2026, 11, 29, 5, 0)), DailyPeriod.eventWindowStart());

        // 活跃度宝箱与每日任务共用同一个周期键：两边同一时刻一起翻页
        long p = newPlayer();
        clock.setTo(LocalDateTime.of(2026, 11, 29, 4, 59));
        assertEquals("2026-11-28", activityBoxes.list(p).get("period"), "宝箱与每日任务必须同一个周期键");
        clock.setTo(LocalDateTime.of(2026, 11, 29, 5, 1));
        assertEquals("2026-11-29", activityBoxes.list(p).get("period"), "宝箱与每日任务必须同一个周期键");
        assertEquals(DailyPeriod.today(), activityBoxes.list(p).get("period"));
    }

    @Test
    @DisplayName("00:00~05:00 做的事只算进前一个周期：切周期后不再重复计数（否则活跃度提前够档）")
    void eventBeforeFiveIsCountedOnlyInPreviousPeriod() {
        long p = newPlayer();
        // D 日 04:00 打的一场：D-1 周期（D-1 05:00 起）里算过一次
        insertBattleReportAt(p, 101, "WIN", LocalDateTime.of(2026, 11, 29, 4, 0));

        clock.setTo(LocalDateTime.of(2026, 11, 29, 4, 30));
        assertEquals("2026-11-28", DailyPeriod.today(), "04:30 仍属于 11-28 那个周期");
        Map<String, Object> before = dailyTasks.list(p);
        assertEquals(1L, progressOf(before, "CLEAR_STAGE", 0), "04:00 那场算进前一个周期");
        assertEquals(1L, progressOf(before, "CLEAR_STAGE", 101), "公共计数类（Wave1DailyCounter）同一个窗口");

        // 周期切换到 D 日：同一件事不能再算一遍
        clock.setTo(LocalDateTime.of(2026, 11, 29, 5, 1));
        assertEquals("2026-11-29", DailyPeriod.today());
        Map<String, Object> after = dailyTasks.list(p);
        assertEquals(0L, progressOf(after, "CLEAR_STAGE", 0),
                "切周期后 04:00 那场不能再算进新周期（自然日零点窗口会在这里重复计数）");
        assertEquals(0L, progressOf(after, "CLEAR_STAGE", 101));
    }

    @Test
    @DisplayName("23:50 做的事在次日 05:00 前仍算前一个周期：不过零点不丢（否则玩家看到进度 0）")
    void eventBeforeMidnightSurvivesUntilPeriodSwitch() {
        long p = newPlayer();
        insertBattleReportAt(p, 101, "WIN", LocalDateTime.of(2026, 11, 29, 23, 50));

        clock.setTo(LocalDateTime.of(2026, 11, 29, 23, 55));
        assertEquals(1L, progressOf(dailyTasks.list(p), "CLEAR_STAGE", 0), "当晚就在窗口里");

        // 次日 04:59：周期还没切（11-29），进度不能被清掉
        clock.setTo(LocalDateTime.of(2026, 11, 30, 4, 59));
        assertEquals("2026-11-29", DailyPeriod.today(), "次日 05:00 前仍是 11-29 那个周期");
        Map<String, Object> before = dailyTasks.list(p);
        assertEquals(1L, progressOf(before, "CLEAR_STAGE", 0),
                "23:50 做的事在次日 05:00 前不能丢（自然日零点窗口会在这里把它清掉）");
        assertEquals(1L, progressOf(before, "CLEAR_STAGE", 101));

        // 次日 05:01：周期切到 11-30，旧事才不再计入
        clock.setTo(LocalDateTime.of(2026, 11, 30, 5, 1));
        assertEquals("2026-11-30", DailyPeriod.today());
        assertEquals(0L, progressOf(dailyTasks.list(p), "CLEAR_STAGE", 0), "周期切换后旧事不再计入");
    }

    // ------------------------------------------------------------ 辅助

    /** 从任务列表里取某条任务的进度（按 cond + target 定位，不写死 id）。 */
    @SuppressWarnings("unchecked")
    private static long progressOf(Map<String, Object> list, String cond, int target) {
        for (Object o : (List<?>) list.get("tasks")) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (cond.equals(m.get("cond")) && ((Number) m.get("target")).intValue() == target) {
                return ((Number) m.get("progress")).longValue();
            }
        }
        throw new AssertionError("daily-task.json 里没有 cond=" + cond + " target=" + target + " 的任务");
    }

    /**
     * 插一条战报（战斗流水），{@code created_at} 写死到指定时刻。
     *
     * @param at 运营时区的时刻（窗口接缝的用例要精确到 04:00 / 23:50）
     */
    private void insertBattleReportAt(long playerId, int stageId, String result, LocalDateTime at) {
        jdbc.update("INSERT INTO battle_report "
                        + "(battle_id, player_id, server_id, stage_id, config_version, seed, checksum, result, report, created_at) "
                        + "SELECT ?, id, server_id, ?, 'test-cfg', 'seed', 'checksum', ?, '[]', ? FROM player WHERE id = ?",
                "seam-" + SEQ.incrementAndGet() + "-" + System.nanoTime(), stageId, result,
                Timestamp.valueOf(at), playerId);
    }

    private long newPlayer() {
        String phone = "19" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject("SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        long playerId = ((Number) auth.login(phone, one, false).get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    /**
     * 可拨动的时钟：口径链路的「现在」由它给。
     *
     * <p>做法沿用项目里 {@code AcceptanceTest} / {@code PlaytimeGuardIntegrationTest}
     * 的 {@code MutableClock}：改的是时钟，不是系统时间，用例不 sleep、不受墙上时间影响。
     */
    static final class MutableClock extends Clock {

        private Instant now;

        MutableClock() {
            this.now = Instant.now();
        }

        /** 把时钟拨到运营时区的某个时刻。 */
        void setTo(LocalDateTime localDateTime) {
            this.now = localDateTime.atZone(Wave1Time.ZONE).toInstant();
        }

        void advance(Duration d) {
            this.now = this.now.plus(d);
        }

        @Override
        public ZoneId getZone() {
            return Wave1Time.ZONE;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
