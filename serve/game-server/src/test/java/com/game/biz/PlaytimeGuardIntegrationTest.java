package com.game.biz;

import com.game.common.BizException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 防沉迷时长的集成测试（缺陷②：时长从未累计）。
 *
 * <p>老实现的 {@code beginSession} 从来没被调用过：
 * 在线时长永远不落库，日配额永远触发不了，防沉迷只是一段没人调用的代码。
 * 这组用例盯住三件事：
 *
 * <ol>
 *   <li>登录成功后确实落了一次会话起点；</li>
 *   <li>在线满 N 分钟后配额真的生效（成年人 60 分钟 / 未成年人 30 分钟）；</li>
 *   <li>时长是<b>累计</b>的：重新登录、登出都不会把已经玩过的时间清零。</li>
 * </ol>
 *
 * <p>时间用可拨动的时钟模拟——真等一小时不算测试。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class PlaytimeGuardIntegrationTest {

    @TestConfiguration
    static class ClockConfig {
        @Bean
        @Primary
        MutableClock testClock() {
            // 从**当天中午**开始：往后拨 61 分钟不会跨零点。
            //
            // 为什么要钉死起点：每日配额是按自然日算的（跨零点的那一段
            // 算到第二天）。用例从「此刻」开始拨，23 点多跑就会跨零点，
            // 于是「在线 61 分钟」只剩 27 分钟落在当天——测试会莫名其妙地红，
            // 而线上行为其实是对的。用例不能依赖墙上时间。
            return new MutableClock(MutableClock.noonToday());
        }

    }

    /** 可拨动的时钟：在线时长、年龄判定、时段判定全部按它算。 */
    static final class MutableClock extends Clock {
        private Instant now;

        MutableClock(Instant start) {
            this.now = start;
        }

        void advance(Duration d) {
            now = now.plus(d);
        }

        void reset() {
            now = noonToday();
        }

        static Instant noonToday() {
            LocalDate today = LocalDate.now(ZoneId.systemDefault());
            return today.atTime(12, 0).atZone(ZoneId.systemDefault()).toInstant();
        }

        @Override
        public ZoneId getZone() {
            return ZoneId.systemDefault();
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

    @Autowired
    private MutableClock clock;

    @Autowired
    private PlaytimeGuardService playtime;

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    void resetClock() {
        // 上一条用例把时钟拨快过，不复位的话这条用例一开始就超时了
        clock.reset();
    }

    @Test
    @DisplayName("登录成功后必须落一次会话起点")
    void loginStartsSession() {
        long player = newPlayer();

        Timestamp start = jdbc.query(
                "SELECT session_start FROM player_playtime WHERE player_id = ? AND stat_date = ?",
                rs -> rs.next() ? rs.getTimestamp(1) : null, player, LocalDate.now(clock));
        assertNotNull(start,
                "登录后必须写 session_start：没有它在线时长永远不会累计");
    }

    @Test
    @DisplayName("成年人在线满 60 分钟后配额生效")
    void adultQuotaTriggersAfterLimit() {
        long player = newPlayer();

        clock.advance(Duration.ofMinutes(61));

        BizException e = assertThrows(BizException.class,
                () -> playtime.checkSessionQuota(player, false),
                "在线满 60 分钟必须被拦住");
        assertTrue(e.getMessage().contains("60"),
                "报错要说清上限是 60 分钟，实际: " + e.getMessage());
    }

    @Test
    @DisplayName("没到上限不拦（30 分钟时成年人还能继续玩）")
    void quotaNotTriggeredBeforeLimit() {
        long player = newPlayer();

        clock.advance(Duration.ofMinutes(30));

        assertDoesNotThrow(() -> playtime.checkSessionQuota(player, false),
                "未到上限不该被拦");
    }

    @Test
    @DisplayName("未成年人按 30 分钟上限判定")
    void minorQuotaUsesThirtyMinutes() {
        Map<String, Object> login = newLogin();
        long player = playerId(login);
        // 实名之后再判定：登录时未成年人时段窗口会把登录先拦掉，
        // 那是另一条规则，不该和时长配额混在一起测。
        jdbc.update("UPDATE account SET realname_status = 1, birth_ym = '2010-01' WHERE id = ?",
                accountId(login));

        clock.advance(Duration.ofMinutes(31));

        BizException e = assertThrows(BizException.class,
                () -> playtime.checkSessionQuota(player, true),
                "未成年人满 30 分钟必须被拦");
        assertTrue(e.getMessage().contains("30"),
                "报错要说清上限是 30 分钟，实际: " + e.getMessage());
    }

    @Test
    @DisplayName("登出时把本次在线时长折进当日累计")
    void logoutAccumulatesOnlineTime() {
        Map<String, Object> login = newLogin();
        long player = playerId(login);

        clock.advance(Duration.ofMinutes(25));
        auth.logout((String) login.get("token"));

        long seconds = onlineSeconds(player);
        assertTrue(seconds >= 25 * 60,
                "登出后累计时长应不少于 25 分钟，实际 " + seconds + " 秒");
    }

    @Test
    @DisplayName("重新登录不会把已经玩过的时长清零")
    void reLoginKeepsAccumulatedTime() {
        // 必须用同一个手机号：游客登录每次都是新账号，
        // 拿游客号测「重新登录」测到的其实是另一个玩家。
        String phone = "19" + String.format("%09d",
                Math.floorMod(System.nanoTime(), 1_000_000_000L));
        Map<String, Object> first = auth.login(phone, seedServer(), false);
        long player = playerId(first);

        clock.advance(Duration.ofMinutes(20));
        // 直接再登一次（不登出）：老实现这一段时长会被新 session 覆盖掉
        auth.login(phone, seedServer(), false);

        long seconds = onlineSeconds(player);
        assertTrue(seconds >= 20 * 60,
                "重新登录后累计时长不该被清零，实际 " + seconds + " 秒");
    }

    // ------------------------------------------------------------ 辅助

    private Map<String, Object> newLogin() {
        return auth.login(null, seedServer(), true);
    }

    private long newPlayer() {
        return playerId(newLogin());
    }

    private static long playerId(Map<String, Object> login) {
        return ((Number) login.get("playerId")).longValue();
    }

    private static long accountId(Map<String, Object> login) {
        return ((Number) login.get("accountId")).longValue();
    }

    private long onlineSeconds(long player) {
        Long seconds = jdbc.query(
                "SELECT online_seconds FROM player_playtime WHERE player_id = ? AND stat_date = ?",
                rs -> rs.next() ? rs.getLong(1) : null, player, LocalDate.now(clock));
        return seconds == null ? 0L : seconds;
    }

    private long seedServer() {
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        assertNotNull(one, "V1__init.sql 应已插入首个区服");
        return one;
    }
}
