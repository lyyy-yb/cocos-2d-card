package com.game.biz;

import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.wave1.signin.SigninController;
import com.game.wave1.signin.SigninService;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 签到（连真库、真实配置）：首次签到、重复签到被拒、连续天数、跨月继承、同 rid 只发一次奖。
 *
 * <p>「今天」取 Asia/Shanghai，与服务端 {@code Wave1Time} 同口径——
 * 用本机时区算日期会在服务器与客户端时区不一致时差一天。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class SigninIntegrationTest {

    @Autowired
    private SigninService signin;
    @Autowired
    private SigninController signinController;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private SettleService settle;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    /** 新玩家的登录令牌：打控制器层幂等要用同一个玩家的令牌。 */
    private String token;

    // ------------------------------------------------------------ 正向

    @Test
    @DisplayName("新玩家：state 显示没签过且能签；签一次后已签 1 天、连续 1 天、余额按第 1 档增加")
    void firstSignin() {
        long p = newPlayer();
        Map<String, Object> before = signin.state(p);
        assertEquals(0, before.get("signDays"));
        assertEquals(0, before.get("streak"));
        assertEquals(false, before.get("signedToday"));
        assertEquals(true, before.get("canSign"));
        assertEquals(1, before.get("cycleDay"), "本月第一次签到对应周期第 1 天");
        assertFalse(((List<?>) before.get("todayRewards")).isEmpty(), "今天签到必须查得到能拿什么");

        long silverBefore = settle.walletOf(p).get("silver");
        long expect = amountOf((List<?>) before.get("todayRewards"), "silver");

        Map<String, Object> r = signin.claim(p, rid());
        assertEquals(1, r.get("signDays"));
        assertEquals(1, r.get("streak"));
        assertEquals(1, r.get("day"));
        assertEquals(today(), r.get("lastDay"));
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"), "银两要按第 1 档增加");

        Map<String, Object> after = signin.state(p);
        assertEquals(1, after.get("signDays"));
        assertEquals(1, after.get("streak"));
        assertEquals(true, after.get("signedToday"));
        assertEquals(false, after.get("canSign"), "今天签过了就不能再签");
        assertTrue(signinLogCount(p) > 0, "领奖必须留流水");
    }

    @Test
    @DisplayName("昨天签过：连续天数 +1（连续判定看「最近一次签到日 == 昨天」）")
    void streakContinuesWhenSignedYesterday() {
        long p = newPlayer();
        // 直接把「昨天签过一次」这个事实写进去，streak=3
        jdbc.update("INSERT INTO signin_record (player_id, server_id, period, sign_days, streak, last_day) "
                        + "SELECT id, server_id, ?, 1, 3, ? FROM player WHERE id = ?",
                YearMonth.now(ZONE).toString(), yesterday(), p);

        Map<String, Object> r = signin.claim(p, rid());
        assertEquals(2, r.get("signDays"), "本月签到天数 +1");
        assertEquals(4, r.get("streak"), "昨天签过，今天连续天数应当 +1");
        assertEquals(today(), r.get("lastDay"));
    }

    @Test
    @DisplayName("断了三天：连续天数重置为 1（不补签）")
    void streakResetsAfterGap() {
        long p = newPlayer();
        jdbc.update("INSERT INTO signin_record (player_id, server_id, period, sign_days, streak, last_day) "
                        + "SELECT id, server_id, ?, 1, 7, ? FROM player WHERE id = ?",
                YearMonth.now(ZONE).toString(), LocalDate.now(ZONE).minusDays(3).toString(), p);

        Map<String, Object> r = signin.claim(p, rid());
        assertEquals(1, r.get("streak"), "中间断了三天，连续天数从 1 重新算");
        assertEquals(2, r.get("signDays"));
    }

    @Test
    @DisplayName("跨月：上个月最后一天签过（= 昨天）时连续天数继承并 +1")
    void streakCarriesOverMonthBoundary() {
        long p = newPlayer();
        // 本月没有行，只有上个月那一行：last_day = 昨天，streak = 5
        jdbc.update("INSERT INTO signin_record (player_id, server_id, period, sign_days, streak, last_day) "
                        + "SELECT id, server_id, ?, 1, 5, ? FROM player WHERE id = ?",
                YearMonth.now(ZONE).minusMonths(1).toString(), yesterday(), p);

        Map<String, Object> r = signin.claim(p, rid());
        assertEquals(1, r.get("signDays"), "本月签到天数从 1 开始");
        assertEquals(6, r.get("streak"), "上个月最后一天签过 → 连续天数继承并 +1");
    }

    @Test
    @DisplayName("同 rid 重放：只发一次奖，第二次回放同一份结果")
    void sameRidGrantsOnce() {
        long p = newPlayer();
        String rid = "signin-replay-" + System.nanoTime();
        long silverBefore = settle.walletOf(p).get("silver");

        ApiResponse<Map<String, Object>> first = signinController.claim(token, Map.of("rid", rid));
        assertEquals(0, first.getCode());
        long silverAfterFirst = settle.walletOf(p).get("silver");
        assertTrue(silverAfterFirst > silverBefore, "第一次签到要发奖");

        ApiResponse<Map<String, Object>> second = signinController.claim(token, Map.of("rid", rid));
        assertEquals(0, second.getCode());
        assertEquals(first.getData().get("signDays"), second.getData().get("signDays"), "重放要回放同一份结果");
        assertEquals(silverAfterFirst, (long) settle.walletOf(p).get("silver"), "重放不能发第二次奖");
        assertEquals(1, signinLogCount(p), "同 rid 只能留下一条签到流水");
    }

    // ------------------------------------------------------------ 负向

    @Test
    @DisplayName("今天重复签到被拒，且不发第二次奖")
    void duplicateSigninIsRejected() {
        long p = newPlayer();
        signin.claim(p, rid());
        long silverAfterFirst = settle.walletOf(p).get("silver");

        BizException e = assertThrows(BizException.class, () -> signin.claim(p, rid()));
        assertTrue(e.getMessage().contains("已经签到过"), "实际: " + e.getMessage());
        assertEquals(silverAfterFirst, (long) settle.walletOf(p).get("silver"), "被拒的签到不能发奖");
        assertEquals(1, signinLogCount(p));
    }

    // ------------------------------------------------------------ 辅助

    private int signinLogCount(long playerId) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND reason = ?",
                Integer.class, playerId, SigninService.REASON_SIGNIN);
    }

    private static long amountOf(List<?> rewards, String key) {
        long sum = 0;
        for (Object o : rewards) {
            Map<?, ?> r = (Map<?, ?>) o;
            if (key.equals(r.get("key"))) {
                sum += ((Number) r.get("count")).longValue();
            }
        }
        return sum;
    }

    private static String today() {
        return LocalDate.now(ZONE).toString();
    }

    private static String yesterday() {
        return LocalDate.now(ZONE).minusDays(1).toString();
    }

    /** 走完登录 + 初始化的新玩家，同时记下它的登录令牌。 */
    private long newPlayer() {
        String phone = "17" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject("SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> login = auth.login(phone, one, false);
        long playerId = ((Number) login.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        token = String.valueOf(login.get("token"));
        return playerId;
    }

    private static String rid() {
        return "signin-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
