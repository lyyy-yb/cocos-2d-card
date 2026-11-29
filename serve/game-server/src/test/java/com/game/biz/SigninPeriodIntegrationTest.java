package com.game.biz;

import com.game.wave1.Wave1Time;
import com.game.wave1.daily.DailyPeriod;
import com.game.wave1.daily.DailyTaskProgress;
import com.game.wave1.signin.SigninService;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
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
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 「签到口径统一」的集成测试（连真库）。
 *
 * <p><b>两条口径并存，各司其职</b>（本轮裁决）：
 * <ul>
 *   <li><b>签到面板 = 自然日历</b>：{@code yyyy-MM} 自然月 + 自然日「今天」。
 *       玩家心智是「今天签了没」，改它会牵动补签（只能补昨天）与跨月补签。</li>
 *   <li><b>每日任务的 SIGNIN 条件 = 周期窗口</b>：每日任务的周期按 05:00 切，
 *       00:00~05:00 之间签到记在自然日 D、而每日任务此刻属 D−1 周期——
 *       两个口径错开 5 小时，同一件事会算出两个答案。
 *       所以任务侧判「{@code signin_day_record.sign_date >= 周期起点}」，
 *       <b>不按自然日今天</b>。</li>
 * </ul>
 *
 * <p><b>时间怎么造</b>：给 {@link DailyPeriod} 注入一个可拨动的 {@link Clock}
 * （与项目里挂机 / 体力恢复走同一个 {@link Clock} 的做法一致），
 * 签到明细直接写死 {@code sign_date}。
 * 改的是时钟，不是系统时间，用例不 sleep、不受墙上时间影响。
 *
 * <p><b>为什么直接调用 {@link DailyTaskProgress}</b>：当前内容线权威表
 * {@code daily-task.json} 里<b>没有</b> SIGNIN 条件（口径先备好，条件随时能加），
 * 所以进度只能直接问进度服务；表里一旦加上这条条件，走的就是同一条路。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class SigninPeriodIntegrationTest {

    private static final AtomicLong SEQ = new AtomicLong();

    @Autowired
    private DailyTaskProgress progress;
    @Autowired
    private SigninService signin;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private JdbcTemplate jdbc;

    /** 拨动的时钟：口径链路的「现在」由它给。 */
    private MutableClock clock;

    @BeforeEach
    void installClock() {
        clock = new MutableClock();
        DailyPeriod.useClock(clock);
    }

    @AfterEach
    void restoreClock() {
        DailyPeriod.resetClock();
    }

    // ------------------------------------------------------------ 接缝

    @Test
    @DisplayName("05:00 是接缝：04:59 与 05:01 分属不同周期（周期标签 = 周期起始那一天）")
    void fiveAmSplitsPeriod() {
        assertEquals("2026-11-28", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 4, 59)));
        assertEquals("2026-11-29", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 5, 0)));
        assertEquals("2026-11-29", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 5, 1)));

        clock.setTo(LocalDateTime.of(2026, 11, 29, 4, 59));
        assertEquals("2026-11-28", DailyPeriod.today(), "04:59 仍属前一天那个周期");
        clock.setTo(LocalDateTime.of(2026, 11, 29, 5, 1));
        assertEquals("2026-11-29", DailyPeriod.today(), "05:01 已经翻页");
    }

    // ------------------------------------------------------------ 任务口径

    @Test
    @DisplayName("周期内签过一次 → 每日任务 SIGNIN 进度为 1")
    void signedInPeriodCounts() {
        long p = newPlayer();
        // 11-29 那天签过（签到明细是逐日表，签到记录是月度汇总，两张都写上）
        insertSigninDay(p, "2026-11-29");
        insertSigninRecord(p, "2026-11", "2026-11-29");

        clock.setTo(LocalDateTime.of(2026, 11, 29, 12, 0));
        assertEquals("2026-11-29", DailyPeriod.today());
        assertEquals(1L, signinProgress(p), "本周期内签过 → 进度 1");

        // 同一笔签到在下一个周期不算数（下一个周期它就是「上一周期的签到」）
        clock.setTo(LocalDateTime.of(2026, 11, 30, 12, 0));
        assertEquals("2026-11-30", DailyPeriod.today());
        assertEquals(0L, signinProgress(p), "本周期没签 → 进度 0");
    }

    @Test
    @DisplayName("上一周期签过、本周期没签 → 进度为 0（不把上一周期的签到算进来）")
    void signedInPreviousPeriodDoesNotCount() {
        long p = newPlayer();
        insertSigninDay(p, "2026-11-28");
        insertSigninRecord(p, "2026-11", "2026-11-28");

        // 签到当天：周期 2026-11-28，进度 1
        clock.setTo(LocalDateTime.of(2026, 11, 28, 12, 0));
        assertEquals("2026-11-28", DailyPeriod.today());
        assertEquals(1L, signinProgress(p), "签到当天的周期里进度是 1");

        // 周期翻页后：11-28 那笔签到属于上一周期，本周期没签 → 0
        clock.setTo(LocalDateTime.of(2026, 11, 29, 12, 0));
        assertEquals("2026-11-29", DailyPeriod.today());
        assertEquals(0L, signinProgress(p), "上一周期的签到不能算进本周期");
    }

    @Test
    @DisplayName("00:00~05:00：签到记在自然日 D、每日任务属 D−1 周期 → 进度仍为 1（旧口径会算出 0）")
    void signinBeforeFiveStillCountsInCurrentPeriod() {
        long p = newPlayer();
        // 11-29 凌晨签到：签到面板按自然日历，记在自然日 2026-11-29
        insertSigninDay(p, "2026-11-29");
        insertSigninRecord(p, "2026-11", "2026-11-29");

        // 11-30 凌晨 04:30：每日任务还没翻页，仍属 11-29 那个周期
        clock.setTo(LocalDateTime.of(2026, 11, 30, 4, 30));
        assertEquals("2026-11-29", DailyPeriod.today(), "05:00 前仍是 11-29 那个周期");

        assertEquals(1L, signinProgress(p),
                "周期窗口内签过 → 进度 1（按自然日今天判会错算成 0）");
        // 对照：自然日今天（11-30）没有任何签到记录 —— 旧口径正是在这里给出错误的 0
        assertEquals(0, countDayRecords(p, "2026-11-30"), "自然日今天没签，正是旧口径算错的地方");
    }

    // ------------------------------------------------------------ 面板口径不变

    @Test
    @DisplayName("签到面板保持自然日历：period 是自然月（yyyy-MM），且不随每日任务的 05:00 切日而变")
    void panelKeepsNaturalCalendar() {
        long p = newPlayer();
        insertSigninDay(p, "2026-11-29");
        insertSigninRecord(p, "2026-11", "2026-11-29");

        clock.setTo(LocalDateTime.of(2026, 11, 29, 4, 59));
        Object before = signin.state(p).get("period");
        clock.setTo(LocalDateTime.of(2026, 11, 29, 5, 1));
        Object after = signin.state(p).get("period");

        assertEquals(before, after, "签到面板不跟着每日任务的 05:00 切日走");
        assertEquals(7, ((String) before).length(),
                "面板 period 是自然月 yyyy-MM（7 位），不是每日任务的周期标签 yyyy-MM-dd（10 位）");
    }

    // ------------------------------------------------------------ 辅助

    /** 每日任务里 SIGNIN 条件的进度（当前权威表还没这条条件，直接问进度服务）。 */
    private long signinProgress(long playerId) {
        return progress.of(playerId, "SIGNIN", 0, "SigninPeriodIntegrationTest");
    }

    /** 写一条签到逐日记录（正常签到与补签都写在这张表）。 */
    private void insertSigninDay(long playerId, String signDate) {
        jdbc.update("INSERT INTO signin_day_record "
                        + "(player_id, server_id, sign_date, day_no, makeup, makeup_cost, created_at) "
                        + "SELECT id, server_id, ?, 1, 0, 0, NOW() FROM player WHERE id = ?",
                signDate, playerId);
    }

    /** 写一条签到月度汇总行（面板口径用：period = 自然月，last_day = 最后签到日）。 */
    private void insertSigninRecord(long playerId, String period, String lastDay) {
        jdbc.update("INSERT INTO signin_record (player_id, server_id, period, sign_days, streak, last_day) "
                        + "SELECT id, server_id, ?, 1, 1, ? FROM player WHERE id = ?",
                period, lastDay, playerId);
    }

    /** 某个自然日的签到记录条数。 */
    private int countDayRecords(long playerId, String signDate) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM signin_day_record WHERE player_id = ? AND sign_date = ?",
                Integer.class, playerId, signDate);
        return n == null ? 0 : n;
    }

    private long newPlayer() {
        String phone = "17" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, one, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    /**
     * 可拨动的时钟：口径链路的「现在」由它给。
     *
     * <p>做法沿用项目里 {@code AcceptanceTest} / {@code DailyPeriodSeamIntegrationTest}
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
