package com.game.gm;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.AuthService;
import com.game.common.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.Map;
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

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * GM 系统 <b>TOKEN 模式</b>（过渡期，默认值）的回归验收（schema-gm.md §G11 / G-11）。
 *
 * <p>要钉死的一件事：<b>切到 ROLE 之前，线上行为一个字都不能变</b>。
 * 具体是两点：
 * <ol>
 *   <li>{@code TOKEN} 模式下只有令牌说了算，{@code gm_user} 有数据也不影响；</li>
 *   <li>没有令牌就照旧关闭（默认安全），不会因为「V27 建了角色表」就放开。</li>
 * </ol>
 * 这条测试的价值在<b>切换之后</b>：它证明「过渡期的门是关着的」，
 * 而不是「为了让新功能跑起来，顺手把旧门拆了」。
 */
@SpringBootTest(properties = {
        "game.config-dir=../../shared-config",
        "game.gm.auth-mode=TOKEN",
        "game.ops-token=" + GmFixtures.LEGACY_TOKEN})
@ActiveProfiles("db")
@AutoConfigureMockMvc
@DisplayName("GM · TOKEN 模式（过渡期）")
class GmTokenModeIntegrationTest {


    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final AtomicLong SEQ = new AtomicLong();

    @Autowired
    private MockMvc mvc;

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private GmAuthService gmAuth;

    @Test
    @DisplayName("模式解析：game.gm.auth-mode=TOKEN → Mode.TOKEN")
    void modeIsToken() {
        assertEquals(GmAuthService.Mode.TOKEN, gmAuth.mode());
    }

    @Test
    @DisplayName("G-11 TOKEN 模式下 gm_user 有数据也不生效：不在表里的账号带对令牌照样放行")
    void gmTableIsNotConsultedInTokenMode() throws Exception {
        User u = newUser();
        assertEquals(0, jdbc.queryForObject(
                "SELECT COUNT(*) FROM gm_user WHERE account_id = ?", Integer.class, u.accountId()),
                "前提：这个账号不在 gm_user");

        JsonNode ok = call(get("/api/gm/player")
                .param("playerId", String.valueOf(u.playerId()))
                .header("X-Auth-Token", u.token())
                .header("X-Ops-Token", GmFixtures.LEGACY_TOKEN));

        assertEquals(ErrorCode.OK.code(), ok.path("code").asInt(),
                "过渡期只认令牌，角色表不参与，实际: " + ok);
    }

    @Test
    @DisplayName("TOKEN 模式：不带令牌 → 40302（默认安全，不因建了角色表而放开）")
    void tokenModeStillClosedWithoutToken() throws Exception {
        User u = newUser();

        JsonNode resp = call(get("/api/gm/player")
                .param("playerId", String.valueOf(u.playerId()))
                .header("X-Auth-Token", u.token()));

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "没令牌必须 40302，实际: " + resp);
    }

    @Test
    @DisplayName("TOKEN 模式：令牌错误 → 40302，且不返回任何数据")
    void tokenModeRejectsWrongToken() throws Exception {
        User u = newUser();

        JsonNode resp = call(get("/api/gm/player")
                .param("playerId", String.valueOf(u.playerId()))
                .header("X-Auth-Token", u.token())
                .header("X-Ops-Token", "definitely-wrong"));

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "错令牌必须 40302，实际: " + resp);
        assertTrue(resp.path("data").isNull() || resp.path("data").isMissingNode());
    }

    @Test
    @DisplayName("TOKEN 模式：令牌正确 + confirm → 可以发奖（过渡期能力不缩水）")
    void tokenModeCanStillReward() throws Exception {
        User gm = newUser();
        User target = newUser();
        long before = jdbc.queryForObject(
                "SELECT coin FROM wallet WHERE player_id = ?", Long.class, target.playerId());

        JsonNode resp = call(post("/api/gm/reward")
                .header("X-Auth-Token", gm.token())
                .header("X-Ops-Token", GmFixtures.LEGACY_TOKEN)
                .contentType(MediaType.APPLICATION_JSON)
                .content(MAPPER.writeValueAsString(Map.of(
                        "playerId", target.playerId(),
                        "dropId", 1001,
                        "rid", "GMT-" + SEQ.incrementAndGet(),
                        "confirm", true))));

        assertEquals(ErrorCode.OK.code(), resp.path("code").asInt(),
                "过渡期发奖能力不能缩水，实际: " + resp);
        long after = jdbc.queryForObject(
                "SELECT coin FROM wallet WHERE player_id = ?", Long.class, target.playerId());
        assertEquals(before + 50, after, "drop 1001 固定给 50 coin");
    }

    @Test
    @DisplayName("TOKEN 模式下被拒的操作同样落审计（审计不依赖鉴权模式）")
    void rejectedIsAuditedInTokenModeToo() throws Exception {
        User gm = newUser();
        long before = jdbc.queryForObject(
                "SELECT COUNT(*) FROM gm_audit WHERE actor_id = ? AND perm_key = 'PLAYER_QUERY'",
                Long.class, gm.accountId());

        call(get("/api/gm/player")
                .param("playerId", String.valueOf(gm.playerId()))
                .header("X-Auth-Token", gm.token())
                .header("X-Ops-Token", "wrong"));

        long after = jdbc.queryForObject(
                "SELECT COUNT(*) FROM gm_audit WHERE actor_id = ? AND perm_key = 'PLAYER_QUERY'",
                Long.class, gm.accountId());
        assertEquals(before + 1, after, "令牌错误的请求也要留一条审计");
        assertEquals("REJECTED", jdbc.queryForObject(
                "SELECT result FROM gm_audit WHERE actor_id = ? AND perm_key = 'PLAYER_QUERY' "
                        + "ORDER BY id DESC LIMIT 1", String.class, gm.accountId()));
    }

    // ------------------------------------------------------------ 辅助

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

    private JsonNode call(org.springframework.test.web.servlet.request
                                  .MockHttpServletRequestBuilder req) throws Exception {
        MvcResult res = mvc.perform(req).andExpect(status().isOk()).andReturn();
        return MAPPER.readTree(res.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }
}

/**
 * 测试常量。
 *
 * <p>单独立类是因为类上的 {@code @SpringBootTest(properties=...)} 不能引用本类成员
 * （自己引用自己 = 前向引用）。与 {@code MailOpsTokenFixtures} 同一个理由。
 */
final class GmFixtures {

    /** 过渡期运营令牌：TOKEN 模式用它，ROLE 模式下它必须失效。 */
    static final String LEGACY_TOKEN = "ops-token-gm-token-mode-test";

    private GmFixtures() {
    }
}
