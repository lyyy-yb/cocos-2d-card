package com.game.biz;

import com.game.common.BizException;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 幂等与登录的集成测试（连真库，profile=db）。
 *
 * <p>这类测试必须连真库：幂等的正确性完全依赖 MySQL 的唯一键与事务行为，
 * 用内存库或 mock 测出来的是「看起来能跑」，上线才发现并发下会重复发奖。
 *
 * <p>对应 S0 验收项：「同一 rid 连发 10 次，资产只变一次」。
 *
 * <p><b>幂等键是 (player_id, rid)</b>：所以这里的每一笔都必须挂在某个真实玩家下，
 * 不能再传 {@code null}。跨玩家复复复用的负向用例见 {@link IdempotentNegativeTest}。
 *
 * <p>{@code game.config-dir} 必须显式给：默认的 {@code ../shared-config} 是相对
 * 打包后的启动目录算的，而测试的工作目录是 {@code serve/game-server}，会找不到表。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class IdempotentIntegrationTest {

    @Autowired
    private IdempotentService idem;

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    /** 本次测试用的玩家：幂等必须挂在真实玩家下。 */
    private long player;

    @BeforeEach
    void loginPlayer() {
        player = newPlayer();
    }

    // ------------------------------------------------------------ 幂等

    @Test
    @DisplayName("同一 rid 第二次拿不到 fresh，且回放上次的响应")
    void sameRidIsClaimedOnce() {
        String rid = newRid("once");
        String endpoint = "/api/test/echo";

        IdempotentService.Claim first = idem.claim(rid, endpoint, player);
        assertTrue(first.fresh(), "第一次必须是 fresh");

        IdempotentService.Claim second = idem.claim(rid, endpoint, player);
        assertFalse(second.fresh(), "同一 rid 第二次不能再是 fresh，否则就是重复执行");

        idem.complete(rid, endpoint, player, "{\"ok\":1}");

        IdempotentService.Claim third = idem.claim(rid, endpoint, player);
        assertFalse(third.fresh(), "完成后重放仍应是 fresh=false");
        assertEquals("{\"ok\":1}", third.cachedResponse(), "应回放上次响应，而不是重新执行");
    }

    @Test
    @DisplayName("rid 为空直接拒绝，不自动生成")
    void emptyRidIsRejected() {
        BizException e = assertThrows(BizException.class,
                () -> idem.claim(null, "/api/test/echo", player));
        assertTrue(e.getMessage().contains("rid"),
                "报错要说清是 rid 的问题，实际: " + e.getMessage());
    }

    @Test
    @DisplayName("释放后同一 rid 可以重新占用（失败可重试）")
    void releaseAllowsRetry() {
        String rid = newRid("retry");
        String endpoint = "/api/test/echo";

        assertTrue(idem.claim(rid, endpoint, player).fresh());
        idem.release(rid, endpoint, player);
        assertTrue(idem.claim(rid, endpoint, player).fresh(),
                "释放后应能重新占用，否则失败的请求永远重试不了");
        idem.release(rid, endpoint, player);
    }

    @Test
    @DisplayName("同一 rid 打到不同接口算同一笔请求（rid 是请求号，不含接口名）")
    void sameRidDifferentEndpointIsSameRequest() {
        String rid = newRid("ep");

        assertTrue(idem.claim(rid, "/api/test/a", player).fresh());
        IdempotentService.Claim second = idem.claim(rid, "/api/test/b", player);
        assertFalse(second.fresh(),
                "同一 rid 换接口仍是同一笔请求，不能再拿到执行权");

        idem.release(rid, "/api/test/a", player);
    }

    @Test
    @DisplayName("同一 rid 连发 10 次，只有一拿到执行权")
    void tenTimesOnlyOneWins() {
        String rid = newRid("ten");
        String endpoint = "/api/test/ten";

        int freshCount = 0;
        for (int i = 0; i < 10; i++) {
            if (idem.claim(rid, endpoint, player).fresh()) {
                freshCount++;
            }
        }
        assertEquals(1, freshCount, "连发 10 次只能有 1 次拿到执行权，实际 " + freshCount + " 次");
        idem.release(rid, endpoint, player);
    }

    // ------------------------------------------------------------ 登录

    @Test
    @DisplayName("登录后账号、角色、钱包三张表都要有记录")
    void loginCreatesAllRows() {
        Map<String, Object> r = auth.login(null, seedServer(), true);
        long accountId = ((Number) r.get("accountId")).longValue();
        long playerId = ((Number) r.get("playerId")).longValue();

        assertEquals(1, count("account", "id", accountId), "账号应落库");
        assertEquals(1, count("player", "id", playerId), "角色应落库");
        assertEquals(1, count("wallet", "player_id", playerId), "钱包应自动创建");

        // 角色的配置版本必须写上：排障时要能看出这个玩家是用哪张表算的战力
        String cfgVersion = jdbc.queryForObject(
                "SELECT config_version FROM player WHERE id = ?", String.class, playerId);
        assertNotNull(cfgVersion);
        assertFalse(cfgVersion.isBlank(), "player.config_version 不能为空");
    }

    @Test
    @DisplayName("同一手机号重复登录复用同一个角色")
    void samePhoneReusesPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(System.nanoTime(), 1_000_000_000L));

        Map<String, Object> first = auth.login(phone, seedServer(), false);
        Map<String, Object> second = auth.login(phone, seedServer(), false);

        assertEquals(first.get("playerId"), second.get("playerId"), "同账号同服应复用角色");
        assertEquals(first.get("accountId"), second.get("accountId"), "应复用账号");

        long playerId = ((Number) first.get("playerId")).longValue();
        assertEquals(1, jdbc.queryForObject(
                        "SELECT COUNT(*) FROM player WHERE account_id = ?",
                        Integer.class, first.get("accountId")),
                "一个账号在一个服只能有一个角色");
        assertNotNull(playerId);
    }

    @Test
    @DisplayName("非法手机号与不存在的区服都要被拒")
    void badInputIsRejected() {
        assertThrows(BizException.class, () -> auth.login("123", seedServer(), false),
                "手机号格式不对必须拒绝");
        assertThrows(BizException.class, () -> auth.login(null, 999_999L, true),
                "不存在的区服必须拒绝，不能静默落到 1 号服");
    }

    @Test
    @DisplayName("登出后会话立即失效")
    void logoutInvalidatesSession() {
        Map<String, Object> r = auth.login(null, seedServer(), true);
        String token = (String) r.get("token");

        assertTrue(auth.authenticate(token).isPresent(), "登录后会话应有效");
        auth.logout(token);
        assertFalse(auth.authenticate(token).isPresent(), "登出后会话应立即失效");
    }

    @Test
    @DisplayName("每次登录令牌不同（不能所有玩家共用一个 token）")
    void tokensAreUnique() {
        Map<String, Object> a = auth.login(null, seedServer(), true);
        Map<String, Object> b = auth.login(null, seedServer(), true);
        assertNotEquals(a.get("token"), b.get("token"), "两个游客会话的令牌必须不同");
    }

    // ------------------------------------------------------------ 辅助

    private long newPlayer() {
        Map<String, Object> r = auth.login(null, seedServer(), true);
        return ((Number) r.get("playerId")).longValue();
    }

    private static String newRid(String prefix) {
        return "itest_" + prefix + "_" + System.nanoTime();
    }

    /** 保证有一个可进入的测试区服，返回其 id。 */
    private long seedServer() {
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        assertNotNull(one, "V1__init.sql 应已插入首个区服");
        return one;
    }

    private int count(String table, String column, Object value) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM " + table + " WHERE " + column + " = ?",
                Integer.class, value);
    }
}
