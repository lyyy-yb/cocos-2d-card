package com.game.biz;

import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.signin.SigninController;
import com.game.wave1.signin.SigninService;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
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
 * 签到（连真库、真实配置 {@code shared-config/signin.json}）：首次签到、重复签到被拒、连续天数、
 * 跨月继承、同 rid 只发一次奖、第 7 天大奖按表。
 *
 * <p>奖励按权威表的 {@code dropId} 从 drop.json 解，期望值从 {@link SharedConfig#dropItems} 取，
 * 不写死在测试里。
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
    private SharedConfig sharedConfig;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    /** 新玩家的登录令牌：打控制器层幂等要用同一个玩家的令牌。 */
    private String token;

    // ------------------------------------------------------------ 正向

    @Test
    @DisplayName("新玩家：state 显示没签过且能签；签一次后已签 1 天、连续 1 天、余额按第 1 档（dropId 9901）增加")
    void firstSignin() {
        long p = newPlayer();
        Map<String, Object> before = signin.state(p);
        assertEquals(0, before.get("signDays"));
        assertEquals(0, before.get("streak"));
        assertEquals(false, before.get("signedToday"));
        assertEquals(true, before.get("canSign"));
        assertEquals(1, before.get("cycleDay"), "本月第一次签到对应周期第 1 天");
        assertEquals(7, before.get("cycleDays"), "周期长度 = signin.json 的行数（7）");
        assertEquals(18471, before.get("nameTerm"), "第 1 天的词条 id 按表下发");
        assertEquals(50, before.get("makeupCost"), "补签消耗按表下发");
        assertEquals(rows(sharedConfig.dropItems(9901)), before.get("todayRewards"),
                "今天签到能拿什么 = 第 1 天的 dropId 解出来的奖励");

        long silverBefore = settle.walletOf(p).get("silver");
        long expect = amountOf((List<?>) before.get("todayRewards"), "silver");

        Map<String, Object> r = signin.claim(p, rid());
        assertEquals(1, r.get("signDays"));
        assertEquals(1, r.get("streak"));
        assertEquals(1, r.get("day"));
        assertEquals(18471, r.get("nameTerm"));
        assertEquals(today(), r.get("lastDay"));
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"), "银两要按第 1 档增加");

        Map<String, Object> after = signin.state(p);
        assertEquals(1, after.get("signDays"));
        assertEquals(1, after.get("streak"));
        assertEquals(true, after.get("signedToday"));
        assertEquals(false, after.get("canSign"), "今天签过了就不能再签");
        assertEquals(2, after.get("cycleDay"), "明天是周期第 2 天");
        assertTrue(signinLogCount(p) > 0, "领奖必须留流水");
    }

    @Test
    @DisplayName("周期第 7 天大奖：本月已签 6 天且昨天签过 → 第 7 次签到按 day=7 那行（dropId 9907）发")
    void seventhDayPaysBigDrop() {
        long p = newPlayer();
        jdbc.update("INSERT INTO signin_record (player_id, server_id, period, sign_days, streak, last_day) "
                        + "SELECT id, server_id, ?, 6, 6, ? FROM player WHERE id = ?",
                YearMonth.now(ZONE).toString(), yesterday(), p);

        long silverBefore = settle.walletOf(p).get("silver");
        long expect = amountOf((List<?>) rows(sharedConfig.dropItems(9907)), "silver");

        Map<String, Object> r = signin.claim(p, rid());
        assertEquals(7, r.get("day"), "第 7 次签到落在周期第 7 天");
        assertEquals(18477, r.get("nameTerm"), "第 7 天的词条 id 按表下发");
        assertEquals(rows(sharedConfig.dropItems(9907)), r.get("rewards"), "大奖按 day=7 那行的 dropId 发");
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"));

        // 签满一轮后下一次回到第 1 天
        assertEquals(1, signin.state(p).get("cycleDay"));
        assertEquals(1, signin.state(p).get("cycleRound"));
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

    /**
     * 签到流水笔数：按 rid 去重。一次签到可能发多种资源（drop 里几项就几行），
     * 按 rid 数才是「签了几次」——与主线任务 IDLE_CLAIM / SWEEP 的计数口径一致。
     */
    private int signinLogCount(long playerId) {
        return jdbc.queryForObject("SELECT COUNT(DISTINCT rid) FROM asset_log WHERE player_id = ? AND reason = ?",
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

    /** drop 项 → 与接口 rewards 同形的行，用来和响应做整体比对。 */
    private static List<Map<String, Object>> rows(List<DropDef.Item> items) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (DropDef.Item it : items) {
            out.add(Map.of("key", it.key(), "count", it.count()));
        }
        return out;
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
