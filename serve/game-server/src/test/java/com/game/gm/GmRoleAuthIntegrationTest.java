package com.game.gm;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.AuthService;
import com.game.common.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * GM 系统 <b>ROLE 模式</b>的鉴权、权限与审计验收（schema-gm.md §7 / §10）。
 *
 * <p>覆盖 G-1 ~ G-9、G-12 与 A1/A3/A5/A6。G-10（ROLE 下令牌无效）与 G-11
 * （TOKEN 下角色表不生效）分别在 {@link #tokenHeaderIsIgnoredInRoleMode()} 与
 * {@code GmTokenModeIntegrationTest} 里。
 *
 * <p>上下文刻意把两个开关都<b>关掉</b>：
 * <ul>
 *   <li>{@code game.ops.mail-send-enabled=false} —— 证明 ROLE 模式下 GM 发信不受它约束；</li>
 *   <li>{@code game.commercial.mock-pay-enabled=false} —— 证明 GM 模拟发货不受它约束；</li>
 *   <li>{@code game.ops-token=legacy-token-must-not-work} —— 证明令牌已退休。</li>
 * </ul>
 * 这三条同时成立，才说明「GM 权限真的接管了」，而不是「碰巧业务开关也开着」。
 */
@SpringBootTest(properties = {
        "game.config-dir=../../shared-config",
        "game.gm.auth-mode=ROLE",
        "game.ops-token=legacy-token-must-not-work",
        "game.ops.mail-send-enabled=false",
        "game.commercial.mock-pay-enabled=false"})
@ActiveProfiles("db")
@AutoConfigureMockMvc
@DisplayName("GM · ROLE 模式")
class GmRoleAuthIntegrationTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final AtomicLong SEQ = new AtomicLong();

    /** 内置角色 id（V27 的种子数据）。 */
    private static final int ROLE_CS = 1;
    private static final int ROLE_OPS = 2;
    private static final int ROLE_SUPER = 3;

    /** drop.json 里固定掉落为 coin 50 / silver 1000 的那一行。 */
    private static final int DROP_COIN_50 = 1001;

    @Autowired
    private MockMvc mvc;

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    // ------------------------------------------------------------ G-1 未登录

    @Test
    @DisplayName("G-1 没登录 → 40100（先判身份，再判权限）")
    void noLoginYields401() throws Exception {
        JsonNode resp = call(get("/api/gm/player").param("playerId", "1"), null);

        assertEquals(ErrorCode.UNAUTHORIZED.code(), resp.path("code").asInt(),
                "没有登录态必须是 40100，实际: " + resp);
    }

    // ------------------------------------------------------------ G-2 不在 gm_user

    @Test
    @DisplayName("G-2 登录但不在 gm_user → 40302，且查不到任何玩家数据")
    void notGmUserYields403() throws Exception {
        User u = newUser();

        JsonNode resp = call(get("/api/gm/player").param("playerId", String.valueOf(u.playerId())),
                u.token());

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "不在 gm_user 必须 40302，实际: " + resp);
        assertTrue(resp.path("data").isNull() || resp.path("data").isMissingNode(),
                "被拒的请求不能带出玩家数据");
    }

    // ------------------------------------------------------------ G-3 角色没有该权限

    @Test
    @DisplayName("G-3 在 gm_user 但角色没有该权限（CS 发奖）→ 40302，且资产未变")
    void roleWithoutPermissionYields403() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_CS, true, null);
        User target = newUser();
        long coinBefore = coinOf(target.playerId());

        JsonNode resp = reward(gm, target.playerId(), DROP_COIN_50, true, rid());

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "CS 没有 REWARD 权限，必须是 40302，实际: " + resp);
        assertEquals(coinBefore, coinOf(target.playerId()), "被拒的发奖不能改动资产");
    }

    // ------------------------------------------------------------ G-4 enabled=0

    @Test
    @DisplayName("G-4 gm_user.enabled=0 → 40302（停用立即生效，不用删行）")
    void disabledGmUserYields403() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_SUPER, false, null);
        User target = newUser();

        JsonNode resp = reward(gm, target.playerId(), DROP_COIN_50, true, rid());

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "停用的 GM 授权必须 40302，实际: " + resp);
    }

    // ------------------------------------------------------------ G-5 过期

    @Test
    @DisplayName("G-5 gm_user.expire_at 已过期 → 40302")
    void expiredGmUserYields403() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_SUPER, true, LocalDateTime.now().minusDays(1));
        User target = newUser();

        JsonNode resp = reward(gm, target.playerId(), DROP_COIN_50, true, rid());

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "过期授权必须 40302，实际: " + resp);
    }

    @Test
    @DisplayName("G-5b expire_at 在将来 → 放行（过期判定用 now 比较，不是「配了就长期」）")
    void futureExpireStillWorks() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_SUPER, true, LocalDateTime.now().plusDays(1));
        User target = newUser();

        JsonNode resp = reward(gm, target.playerId(), DROP_COIN_50, true, rid());

        assertEquals(ErrorCode.OK.code(), resp.path("code").asInt(),
                "未到期的授权应放行，实际: " + resp);
    }

    // ------------------------------------------------------------ G-6 高危二次确认

    @Test
    @DisplayName("G-6 高危操作没带 confirm=true → 40001，且资产未变")
    void dangerousWithoutConfirmYields400() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_OPS, true, null);
        User target = newUser();
        long coinBefore = coinOf(target.playerId());

        JsonNode resp = reward(gm, target.playerId(), DROP_COIN_50, false, rid());

        assertEquals(ErrorCode.PARAM_INVALID.code(), resp.path("code").asInt(),
                "缺 confirm 必须是 40001，实际: " + resp);
        assertEquals(coinBefore, coinOf(target.playerId()), "缺确认的发奖不能改动资产");
    }

    // ------------------------------------------------------------ G-7 重放

    @Test
    @DisplayName("G-7 同 rid 重放发奖 → 只发一次（asset_log 只有一条流水）")
    void replayRewardOnlyOnce() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_OPS, true, null);
        User target = newUser();
        long coinBefore = coinOf(target.playerId());
        String rid = rid();

        JsonNode first = reward(gm, target.playerId(), DROP_COIN_50, true, rid);
        JsonNode second = reward(gm, target.playerId(), DROP_COIN_50, true, rid);

        assertEquals(ErrorCode.OK.code(), first.path("code").asInt(), "首次应成功: " + first);
        assertEquals(ErrorCode.OK.code(), second.path("code").asInt(), "重放也应回成功: " + second);
        assertEquals(coinBefore + 50, coinOf(target.playerId()), "重放不能发两次");

        Integer logs = jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND item_key = 'coin' AND rid = ?",
                Integer.class, target.playerId(), rid);
        assertEquals(1, logs, "同一 rid 只能有一条 coin 流水");
    }

    // ------------------------------------------------------------ G-8 dropId 不存在

    @Test
    @DisplayName("G-8 发奖的 dropId 不存在 → 业务错误，不发任何东西")
    void unknownDropIdGrantsNothing() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_OPS, true, null);
        User target = newUser();
        long coinBefore = coinOf(target.playerId());

        JsonNode resp = reward(gm, target.playerId(), 999_999, true, rid());

        assertEquals(ErrorCode.PARAM_INVALID.code(), resp.path("code").asInt(),
                "不存在的 dropId 必须报参数错，实际: " + resp);
        assertEquals(coinBefore, coinOf(target.playerId()), "失败的发放不能改动资产");
    }

    // ------------------------------------------------------------ G-9 被拒也落审计

    @Test
    @DisplayName("G-9 被拒的操作也要落审计（result=REJECTED）")
    void rejectedOperationIsAudited() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_CS, true, null); // CS 无 REWARD
        User target = newUser();

        long before = auditCount(gm.accountId(), "REWARD");
        JsonNode resp = reward(gm, target.playerId(), DROP_COIN_50, true, rid());
        long after = auditCount(gm.accountId(), "REWARD");

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(), "前提：这次是拒绝");
        assertEquals(before + 1, after, "被拒的请求必须留下一条审计");
        assertEquals("REJECTED", jdbc.queryForObject(
                "SELECT result FROM gm_audit WHERE actor_id = ? AND perm_key = 'REWARD' "
                        + "ORDER BY id DESC LIMIT 1", String.class, gm.accountId()),
                "被拒审计的 result 必须是 REJECTED");
    }

    // ------------------------------------------------------------ G-10 令牌退休

    @Test
    @DisplayName("G-10 ROLE 模式下带正确的 X-Ops-Token → 仍然拒绝（令牌不能当后门）")
    void tokenHeaderIsIgnoredInRoleMode() throws Exception {
        User u = newUser(); // 不在 gm_user

        MockHttpServletRequestBuilder req = get("/api/gm/player")
                .param("playerId", String.valueOf(u.playerId()))
                .header("X-Auth-Token", u.token())
                .header("X-Ops-Token", "legacy-token-must-not-work");
        JsonNode resp = call(req, null);

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "令牌在 ROLE 模式下必须完全失效，实际: " + resp);
    }

    // ------------------------------------------------------------ 正向：发奖走 SettleService

    @Test
    @DisplayName("A5 SUPER 发奖 → 资产到账，asset_log 有 GM_GRANT 流水")
    void superCanRewardAndAssetLogIsWritten() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_SUPER, true, null);
        User target = newUser();
        long coinBefore = coinOf(target.playerId());
        String rid = rid();

        JsonNode resp = reward(gm, target.playerId(), DROP_COIN_50, true, rid);

        assertEquals(ErrorCode.OK.code(), resp.path("code").asInt(), "SUPER 应能发奖: " + resp);
        assertEquals(coinBefore + 50, coinOf(target.playerId()), "coin 应 +50");

        Integer logs = jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND item_key = 'coin' "
                        + "AND reason = 'GM_GRANT' AND rid = ?", Integer.class, target.playerId(), rid);
        assertEquals(1, logs, "必须有一条 GM_GRANT 来源的流水，否则对账缺账");

        assertEquals("OK", jdbc.queryForObject(
                "SELECT result FROM gm_audit WHERE actor_id = ? AND perm_key = 'REWARD' "
                        + "ORDER BY id DESC LIMIT 1", String.class, gm.accountId()),
                "成功的操作要落 OK 审计");
    }

    // ------------------------------------------------------------ A6 封号 / 解封

    @Test
    @DisplayName("A6 封号写 account.banned_until，解封置 NULL（不删号不删档）")
    void banAndUnbanWriteBannedUntil() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_SUPER, true, null);
        User target = newUser();
        long until = System.currentTimeMillis() + 3_600_000L;

        JsonNode banned = call(post("/api/gm/ban")
                .header("X-Auth-Token", gm.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.<String, Object>of("accountId", target.accountId(),
                        "bannedUntil", until, "confirm", true))), null);
        assertEquals(ErrorCode.OK.code(), banned.path("code").asInt(), "封号应成功: " + banned);
        assertNotNull(bannedUntilOf(target.accountId()), "banned_until 必须被写入");

        JsonNode unbanned = call(post("/api/gm/ban")
                .header("X-Auth-Token", gm.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.<String, Object>of("accountId", target.accountId(), "confirm", true))), null);
        assertEquals(ErrorCode.OK.code(), unbanned.path("code").asInt(), "解封应成功: " + unbanned);
        assertNull(bannedUntilOf(target.accountId()), "解封必须把 banned_until 置回 NULL");

        Integer players = jdbc.queryForObject(
                "SELECT COUNT(*) FROM player WHERE account_id = ?", Integer.class, target.accountId());
        assertEquals(1, players, "封号不删档：玩家行必须还在");
    }

    @Test
    @DisplayName("BAN 也是高危：不带 confirm → 40001，且 banned_until 不变")
    void banWithoutConfirmIsRejected() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_SUPER, true, null);
        User target = newUser();

        JsonNode resp = call(post("/api/gm/ban")
                .header("X-Auth-Token", gm.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(Map.<String, Object>of("accountId", target.accountId(),
                        "bannedUntil", System.currentTimeMillis() + 3_600_000L))), null);

        assertEquals(ErrorCode.PARAM_INVALID.code(), resp.path("code").asInt(),
                "封号缺 confirm 必须 40001，实际: " + resp);
        assertNull(bannedUntilOf(target.accountId()), "被拒的封号不能改 banned_until");
    }

    // ------------------------------------------------------------ 只读权限

    @Test
    @DisplayName("CS 角色可以查玩家（PLAYER_QUERY 在 CS 的权限集里）")
    void csCanQueryPlayer() throws Exception {
        User gm = newUser();
        grant(gm.accountId(), ROLE_CS, true, null);
        User target = newUser();

        JsonNode resp = call(get("/api/gm/player")
                .param("playerId", String.valueOf(target.playerId()))
                .header("X-Auth-Token", gm.token()), null);

        assertEquals(ErrorCode.OK.code(), resp.path("code").asInt(), "客服应能查玩家: " + resp);
        assertEquals(target.playerId(), resp.path("data").path("playerId").asLong());
        assertTrue(resp.path("data").path("wallet").has("coin"), "档案里要带资产");
    }

    // ------------------------------------------------------------ A1 默认安全

    @Test
    @DisplayName("A1 授权表里没有这个人 = 进不去（默认安全）")
    void absenceOfGrantMeansClosed() throws Exception {
        User u = newUser();
        assertEquals(0, jdbc.queryForObject(
                "SELECT COUNT(*) FROM gm_user WHERE account_id = ?", Integer.class, u.accountId()),
                "前提：这个账号没有任何 GM 授权");

        JsonNode resp = call(get("/api/gm/orders").header("X-Auth-Token", u.token()), null);
        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "没有授权就必须 40302，实际: " + resp);
    }

    // ------------------------------------------------------------ G-12 审计不可删

    @Test
    @DisplayName("G-12 审计服务没有任何删除/修改入口（只有 record）")
    void auditServiceHasNoDeleteEntry() {
        for (var m : GmAuditService.class.getDeclaredMethods()) {
            if (!java.lang.reflect.Modifier.isPublic(m.getModifiers())) {
                continue;
            }
            String name = m.getName().toLowerCase(java.util.Locale.ROOT);
            assertFalse(name.contains("delete") || name.contains("remove")
                            || name.contains("update") || name.contains("clear"),
                    "审计服务不应暴露删除/修改方法，实际发现: " + m.getName());
        }
    }

    // ------------------------------------------------------------ 辅助

    /** 一个已登录的账号（登录即建号建钱包）。 */
    record User(long accountId, long playerId, long serverId, String token) {
    }

    private User newUser() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer serverId = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, serverId, false);
        return new User(((Number) r.get("accountId")).longValue(),
                ((Number) r.get("playerId")).longValue(),
                ((Number) r.get("serverId")).longValue(),
                (String) r.get("token"));
    }

    /** 授予（或改写）GM 授权。 */
    private void grant(long accountId, int roleId, boolean enabled, LocalDateTime expireAt) {
        jdbc.update("INSERT INTO gm_user (account_id, role_id, enabled, expire_at) "
                        + "VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE role_id = VALUES(role_id), "
                        + "enabled = VALUES(enabled), expire_at = VALUES(expire_at)",
                accountId, roleId, enabled ? 1 : 0,
                expireAt == null ? null : java.sql.Timestamp.valueOf(expireAt));
    }

    private JsonNode reward(User gm, long targetPlayerId, int dropId, boolean confirm, String rid)
            throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("playerId", targetPlayerId);
        body.put("dropId", dropId);
        body.put("reason", "GM_GRANT");
        body.put("rid", rid);
        body.put("confirm", confirm);
        return call(post("/api/gm/reward")
                .header("X-Auth-Token", gm.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content(json(body)), null);
    }

    /** 发请求并解析响应；token 非空时补 X-Auth-Token（部分用例在 builder 里已带）。 */
    private JsonNode call(MockHttpServletRequestBuilder req, String token) throws Exception {
        if (token != null) {
            req.header("X-Auth-Token", token);
        }
        MvcResult res = mvc.perform(req).andExpect(status().isOk()).andReturn();
        return MAPPER.readTree(res.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    private static String json(Map<String, Object> body) throws Exception {
        return MAPPER.writeValueAsString(body);
    }

    private static String rid() {
        return "GMR-" + UUID.randomUUID();
    }

    private long coinOf(long playerId) {
        Long v = jdbc.queryForObject(
                "SELECT coin FROM wallet WHERE player_id = ?", Long.class, playerId);
        return v == null ? 0L : v;
    }

    private long auditCount(long actorId, String permKey) {
        Long v = jdbc.queryForObject(
                "SELECT COUNT(*) FROM gm_audit WHERE actor_id = ? AND perm_key = ?",
                Long.class, actorId, permKey);
        return v == null ? 0L : v;
    }

    private Object bannedUntilOf(long accountId) {
        return jdbc.queryForObject(
                "SELECT banned_until FROM account WHERE id = ?", Object.class, accountId);
    }
}
