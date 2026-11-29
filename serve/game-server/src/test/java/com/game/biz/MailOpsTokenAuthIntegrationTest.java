package com.game.biz;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.common.ErrorCode;
import com.game.wave2.mail.MailController;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.env.Environment;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.NestedTestConfiguration;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 邮件发信接口的<b>运营令牌鉴权负向测试</b>（阶段 3 GM 系统落地前的过渡方案）。
 *
 * <p>鉴权现状（服务端 {@code MailController.send}）：
 * <ul>
 *   <li>配置项 {@code game.ops-token}（服务器 {@code .env} 注入 {@code GAME_OPS_TOKEN}）；</li>
 *   <li>请求头 {@code X-Ops-Token}，常量时间比较；</li>
 *   <li><b>未配置 = 接口完全关闭</b>（默认安全）；</li>
 *   <li>鉴权不过回 {@link ErrorCode#FORBIDDEN}（40302；40300 是「功能未开放」，不撞号）。</li>
 * </ul>
 *
 * <p>这组用例只做一件事：<b>把「鉴权不过」和「邮件真的没发出去」两件事都钉死</b>。
 * 只断言错误码是不够的——万一以后有人把「先发信再鉴权」的顺序写反，
 * 错误码照样是 40300，但全服已经被塞了一封垃圾邮件。所以每条负向用例都同时查库
 * （{@code mail} 表里不能有这封邮件）并查列表接口（玩家的邮件列表里不能出现、未读数不能变）。
 *
 * <p>三个上下文覆盖三种配置态（{@code @NestedTestConfiguration(EnclosingConfiguration.OVERRIDE)} 让每个
 * {@code @Nested} 用自己的 Spring 上下文）：
 * <ol>
 *   <li>本类：{@code game.ops-token=ops-token-mail-auth-test}（已配置）；</li>
 *   <li>{@link NotConfigured}：属性根本不存在（未配置）；</li>
 *   <li>{@link ConfiguredAsEmptyString}：属性存在但为空串（配置为空串）。</li>
 * </ol>
 * 后两个要证明的是：<b>「未配置」与「配置为空串」在实现语义下是等价的</b>——
 * {@code @Value("${game.ops-token:}")} 在属性缺失时取默认值空串，
 * 两种情况拿到的都是空串，接口都关闭。
 */
@SpringBootTest(properties = {
        "game.ops-token=" + MailOpsTokenFixtures.OPS_TOKEN,
        // 发信是双层门：运营令牌（本类测的）+ 运营开关（2a-wave2 加，默认关）。
        // 本类要验"令牌对了就放行"，开关必须显式打开，否则正确令牌也会被 FEATURE_LOCKED 拦下。
        "game.ops.mail-send-enabled=true",
        "game.config-dir=../../shared-config"})
@ActiveProfiles("db")
@AutoConfigureMockMvc
class MailOpsTokenAuthIntegrationTest {

    /** 固定测试令牌。 */
    static final String OPS_TOKEN = MailOpsTokenFixtures.OPS_TOKEN;

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private static final AtomicLong SEQ = new AtomicLong();

    @Autowired
    private MockMvc mvc;

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private Environment env;

    @Autowired
    private MailController controller;

    // ------------------------------------------------------------ 1 未配置 = 接口关闭

    @Nested
    @NestedTestConfiguration(NestedTestConfiguration.EnclosingConfiguration.OVERRIDE)
    @SpringBootTest(properties = "game.config-dir=../../shared-config")
    @ActiveProfiles("db")
    @AutoConfigureMockMvc
    @DisplayName("场景一：服务器未配置 game.ops-token（属性不存在）")
    class NotConfigured {

        @Autowired
        private MockMvc mvc;

        @Autowired
        private AuthService auth;

        @Autowired
        private JdbcTemplate jdbc;

        @Autowired
        private Environment env;

        @Autowired
        private MailController controller;

        @Test
        @DisplayName("未配置令牌：带任何令牌（哪怕看起来是对的）→ 40300，接口完全关闭且不发信")
        void interfaceIsClosedWhenOpsTokenNotConfigured() throws Exception {
            // 先把「未配置」这件事本身钉住：属性不存在，@Value 的默认值是空串。
            assertNull(env.getProperty("game.ops-token"), "这个上下文里不该存在 game.ops-token 属性");
            assertEquals("", ReflectionTestUtils.getField(controller, "opsToken"),
                    "属性缺失时注入的应该是 @Value 的默认空串");

            Player p = newPlayer(auth, jdbc);
            String mailId = mailId("not-configured");
            long unreadBefore = unreadOf(jdbc, p);

            // 令牌给的是「未配置前的旧值」形态，甚至给一个完全正确的形态：
            // 未配置时接口是**关闭**，不是「谁都能进」。
            JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", OPS_TOKEN);

            assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                    "未配置令牌时发信接口必须关闭（40300）");
            assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
        }

        @Test
        @DisplayName("未配置令牌：随便带一个令牌 → 40300，且没有发出任何邮件")
        void anyTokenIsRejectedWhenNotConfigured() throws Exception {
            Player p = newPlayer(auth, jdbc);
            String mailId = mailId("not-configured-any");
            long unreadBefore = unreadOf(jdbc, p);

            JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", "随便什么值");

            assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt());
            assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
        }
    }

    // ------------------------------------------------------------ 1b 配置为空串 = 同样关闭

    @Nested
    @NestedTestConfiguration(NestedTestConfiguration.EnclosingConfiguration.OVERRIDE)
    @SpringBootTest(properties = {
            "game.ops-token=",
            "game.config-dir=../../shared-config"})
    @ActiveProfiles("db")
    @AutoConfigureMockMvc
    @DisplayName("场景二：game.ops-token 配置为空串（属性存在但为空）")
    class ConfiguredAsEmptyString {

        @Autowired
        private MockMvc mvc;

        @Autowired
        private AuthService auth;

        @Autowired
        private JdbcTemplate jdbc;

        @Autowired
        private Environment env;

        @Autowired
        private MailController controller;

        @Test
        @DisplayName("配置为空串：带对令牌 → 40300（与「未配置」等价，接口同样关闭）")
        void interfaceIsClosedWhenOpsTokenConfiguredAsEmptyString() throws Exception {
            // 属性存在但值是空串：与「属性不存在」拿到的注入值完全一样（都是 ""），
            // 所以两种配置的语义**等价**：接口都是关闭的。
            assertEquals("", env.getProperty("game.ops-token"), "属性存在但值为空串");
            assertEquals("", ReflectionTestUtils.getField(controller, "opsToken"));

            Player p = newPlayer(auth, jdbc);
            String mailId = mailId("empty-config");
            long unreadBefore = unreadOf(jdbc, p);

            JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", OPS_TOKEN);

            assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                    "配置为空串时发信接口必须关闭（40300）");
            assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
        }
    }

    // ------------------------------------------------------------ 2 错令牌

    @Test
    @DisplayName("带错令牌 → 40300，且没有发出邮件")
    void wrongOpsTokenIsRejectedAndSendsNoMail() throws Exception {
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("wrong-token");
        long unreadBefore = unreadOf(jdbc, p);

        JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", "wrong-ops-token");

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "错令牌必须回 40300，实际: " + resp);
        assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
    }

    // ------------------------------------------------------------ 3 不带令牌头

    @Test
    @DisplayName("完全不带 X-Ops-Token 头 → 40300，且没有发出邮件")
    void missingOpsTokenHeaderIsRejectedAndSendsNoMail() throws Exception {
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("missing-token");
        long unreadBefore = unreadOf(jdbc, p);

        JsonNode resp = send(mvc, p, mailId, null, null);

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "缺令牌头必须回 40300，实际: " + resp);
        assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
    }

    // ------------------------------------------------------------ 4 空串令牌

    @Test
    @DisplayName("带空串令牌 → 40300（空串不能被当成「匹配」），且没有发出邮件")
    void emptyOpsTokenIsRejectedAndSendsNoMail() throws Exception {
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("empty-token");
        long unreadBefore = unreadOf(jdbc, p);

        JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", "");

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "空串令牌必须回 40300，实际: " + resp);
        assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
    }

    // ------------------------------------------------------------ 5 正确令牌放行

    @Test
    @DisplayName("带对令牌 → 放行：邮件真的发出，列表里查得到，未读数 +1")
    void correctOpsTokenIsAcceptedAndMailIsSent() throws Exception {
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("ok-token");
        long unreadBefore = unreadOf(jdbc, p);

        JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", OPS_TOKEN);

        assertEquals(ErrorCode.OK.code(), resp.path("code").asInt(),
                "正确令牌必须放行，实际: " + resp);
        JsonNode data = resp.path("data");
        assertEquals(mailId, data.path("mailId").asText(), "返回的 mailId 要与请求一致");
        assertTrue(data.path("sent").asBoolean(), "sent 必须为 true（这封是新发的）");

        Integer rows = jdbc.queryForObject(
                "SELECT COUNT(*) FROM mail WHERE mail_id = ? AND player_id = ?",
                Integer.class, mailId, p.playerId());
        assertEquals(1, rows, "邮件必须真的落库");

        JsonNode list = listOf(mvc, p);
        assertTrue(listItemsContain(list, mailId), "列表里必须能查到这封邮件");
        assertEquals(unreadBefore + 1, list.path("unread").asLong(), "未读数 +1");
    }

    @Test
    @DisplayName("令牌确实来自 Spring 配置（@SpringBootTest 属性优先级高于 application.yml）")
    void opsTokenIsInjectedFromSpringProperty() {
        assertEquals(OPS_TOKEN, env.getProperty("game.ops-token"),
                "测试属性必须覆盖配置文件里的值");
        assertEquals(OPS_TOKEN, ReflectionTestUtils.getField(controller, "opsToken"),
                "控制器注入的必须是配置里的令牌");
    }

    // ------------------------------------------------------------ 6 越权面（现状钉住）

    @Test
    @DisplayName("越权面（现状钉住）：普通玩家带对令牌也能发信 —— 阶段 3 GM 上线后这条要改成拒绝")
    void ordinaryPlayerWithCorrectOpsTokenCanSend() throws Exception {
        // 过渡方案的已知边界：鉴权只认令牌，**不认角色**。任何登录玩家只要拿到令牌，
        // 就能发信（playerId 传 0 就是全服广播）。
        // 这条断言把「现状」钉死：现在确实是放行的，且邮件真的发出去。
        //
        // 【阶段 3 GM 系统上线后，必须把这条改成拒绝】
        // —— 届时 GM 鉴权（角色/权限）取代运营令牌，普通玩家即使带对令牌也要回 40300，
        //    并且下面的「邮件真的发出」断言要反过来断言「没有发出」。
        // 在那之前不要动这条：它现在的作用是让「过渡方案的边界」在报告和测试里都可见，
        // 免得有人以为发信接口已经有角色鉴权了。
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("privilege");
        long unreadBefore = unreadOf(jdbc, p);

        JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", OPS_TOKEN);

        assertEquals(ErrorCode.OK.code(), resp.path("code").asInt(),
                "现状：普通玩家带对令牌就是放行的（阶段 3 GM 上线后此处应改为 40300）");
        Integer rows = jdbc.queryForObject(
                "SELECT COUNT(*) FROM mail WHERE mail_id = ? AND player_id = ?",
                Integer.class, mailId, p.playerId());
        assertEquals(1, rows, "现状：邮件确实发出去了（这正是要治的越权面）");
        assertTrue(listItemsContain(listOf(mvc, p), mailId));
    }

    // ------------------------------------------------------------ 7 比较不可被旁路

    @Test
    @DisplayName("令牌头名大小写不同：按 HTTP 规范仍放行（头名大小写不敏感，不是鉴权漏洞）")
    void headerNameCaseDoesNotBypass() throws Exception {
        // X-Ops-Token / x-ops-token / X-OPS-TOKEN 在 HTTP 里是同一个头（RFC 7230 §3.2），
        // Servlet 容器按不敏感名查找，Spring 拿到的还是同一个值 → 带对值就放行。
        // 这不是绕过：攻击者仍然必须知道令牌本身。
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("headercase");

        JsonNode resp = send(mvc, p, mailId, "x-ops-token", OPS_TOKEN);

        assertEquals(ErrorCode.OK.code(), resp.path("code").asInt(),
                "头名大小写不该改变鉴权结果，实际: " + resp);
        assertTrue(listItemsContain(listOf(mvc, p), mailId), "放行后邮件要真的发出");
    }

    @Test
    @DisplayName("令牌值首尾多空格 → 40300（实现层严格比较），且没有发出邮件")
    void tokenValueWithSurroundingWhitespaceIsRejected() throws Exception {
        // 实现是严格逐字符比较（常量时间），所以「令牌 + 空格」不等于「令牌」。
        // 注意：MockMvc 不像真实容器那样裁剪请求头值首尾空白（RFC 7230 §3.2.4 要求服务端裁剪），
        // 生产 Tomcat 会裁剪 → 真实链路上「 token 」等价于「token」。
        // 这不是漏洞（仍然要知道令牌），但要知道这条差异，别把它当成防护。
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("ws-token");
        long unreadBefore = unreadOf(jdbc, p);

        JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", " " + OPS_TOKEN + " ");

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "带空白的令牌值必须被拒，实际: " + resp);
        assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
    }

    @Test
    @DisplayName("令牌值中间多空格 → 40300（容器也不会裁剪），且没有发出邮件")
    void tokenValueWithInnerWhitespaceIsRejected() throws Exception {
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("inner-ws-token");
        long unreadBefore = unreadOf(jdbc, p);

        JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", OPS_TOKEN.replace('-', ' '));

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "令牌值里的空格不能被忽略，实际: " + resp);
        assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
    }

    @Test
    @DisplayName("令牌值大小写不同 → 40300（比较大小写敏感），且没有发出邮件")
    void tokenValueWithDifferentCaseIsRejected() throws Exception {
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("case-token");
        long unreadBefore = unreadOf(jdbc, p);

        JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", OPS_TOKEN.toUpperCase());

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "令牌比较必须大小写敏感，实际: " + resp);
        assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
    }

    @Test
    @DisplayName("令牌值多一个字符（前缀/后缀）→ 40300，且没有发出邮件")
    void tokenValueWithExtraCharacterIsRejected() throws Exception {
        Player p = newPlayer(auth, jdbc);
        String mailId = mailId("long-token");
        long unreadBefore = unreadOf(jdbc, p);

        JsonNode resp = send(mvc, p, mailId, "X-Ops-Token", OPS_TOKEN + "x");

        assertEquals(ErrorCode.FORBIDDEN.code(), resp.path("code").asInt(),
                "多一个字符的令牌必须被拒，实际: " + resp);
        assertNoMail(mvc, jdbc, p, mailId, unreadBefore);
    }

    @Test
    @DisplayName("重复的 X-Ops-Token 头：按 Servlet 语义取第一个（首个对=放行，首个错=拒绝）")
    void duplicateOpsTokenHeadersFollowServletSemantics() throws Exception {
        // Servlet 规范：getHeader 返回同名头的**第一个**值。MockMvc 与 Tomcat 行为一致。
        // 所以后附一个错值并不能把首个正确值顶掉（攻击者仍需知道令牌）；
        // 反过来首个是错值时整体被拒。
        Player ok = newPlayer(auth, jdbc);
        String okMailId = mailId("dup-ok");
        JsonNode okResp = send(mvc, ok, okMailId, "X-Ops-Token", OPS_TOKEN);
        assertEquals(ErrorCode.OK.code(), okResp.path("code").asInt(),
                "首个头正确时应放行，实际: " + okResp);

        Player bad = newPlayer(auth, jdbc);
        String badMailId = mailId("dup-bad");
        long unreadBefore = unreadOf(jdbc, bad);
        MockHttpServletRequestBuilder req = post("/api/mail/send")
                .header("X-Auth-Token", bad.token())
                .header("X-Ops-Token", "wrong-first")
                .header("X-Ops-Token", OPS_TOKEN)
                .contentType(MediaType.APPLICATION_JSON)
                .content(bodyOf(bad, badMailId));
        JsonNode badResp = MAPPER.readTree(mvc.perform(req)
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertEquals(ErrorCode.FORBIDDEN.code(), badResp.path("code").asInt(),
                "首个头错误时应被拒，实际: " + badResp);
        assertNoMail(mvc, jdbc, bad, badMailId, unreadBefore);
    }

    // ------------------------------------------------------------ 辅助

    /** 玩家 + 登录态（登录即建号建钱包）。 */
    record Player(long playerId, long serverId, String token) {
    }

    private static Player newPlayer(AuthService auth, JdbcTemplate jdbc) {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer serverId = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, serverId, false);
        return new Player(((Number) r.get("playerId")).longValue(),
                ((Number) r.get("serverId")).longValue(),
                (String) r.get("token"));
    }

    private static String mailId(String tag) {
        return "MOT-" + tag + "-" + UUID.randomUUID();
    }

    private static byte[] bodyOf(Player p, String mailId) {
        Map<String, Object> body = new HashMap<>();
        body.put("playerId", p.playerId());
        body.put("serverId", p.serverId());
        body.put("titleTerm", 10001);
        body.put("bodyTerm", 10002);
        body.put("mailId", mailId);
        try {
            return MAPPER.writeValueAsBytes(body);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** 发信请求；headerName 为 null 表示完全不带这个头。 */
    private static JsonNode send(MockMvc mvc, Player p, String mailId,
                                 String headerName, String headerValue) throws Exception {
        MockHttpServletRequestBuilder req = post("/api/mail/send")
                .header("X-Auth-Token", p.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content(bodyOf(p, mailId));
        if (headerName != null) {
            req.header(headerName, headerValue);
        }
        MvcResult res = mvc.perform(req).andExpect(status().isOk()).andReturn();
        return MAPPER.readTree(res.getResponse().getContentAsString(StandardCharsets.UTF_8));
    }

    /** 玩家邮件列表（走真实列表接口）。 */
    private static JsonNode listOf(MockMvc mvc, Player p) throws Exception {
        MvcResult res = mvc.perform(get("/api/mail/list").header("X-Auth-Token", p.token()))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode root = MAPPER.readTree(res.getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertEquals(ErrorCode.OK.code(), root.path("code").asInt(), "列表接口本身要成功");
        return root.path("data");
    }

    private static boolean listItemsContain(JsonNode data, String mailId) {
        for (JsonNode item : data.path("items")) {
            if (mailId.equals(item.path("mailId").asText())) {
                return true;
            }
        }
        return false;
    }

    private static long unreadOf(JdbcTemplate jdbc, Player p) {
        Long v = jdbc.queryForObject(
                "SELECT COUNT(*) FROM mail WHERE server_id = ? AND (player_id = ? OR player_id = 0) "
                        + "AND (expire_at IS NULL OR expire_at > NOW()) AND is_read = 0",
                Long.class, p.serverId(), p.playerId());
        return v == null ? 0L : v;
    }

    /**
     * 「没有发出邮件」的双重证明：库里不能有这行，列表里也不能出现、未读数不能变。
     *
     * <p>只看错误码是不够的：万一顺序写成「先发信再鉴权」，错误码照样 40300，
     * 但邮件已经发出去了。
     */
    private static void assertNoMail(MockMvc mvc, JdbcTemplate jdbc, Player p,
                                     String mailId, long unreadBefore) throws Exception {
        Integer rows = jdbc.queryForObject(
                "SELECT COUNT(*) FROM mail WHERE mail_id = ?", Integer.class, mailId);
        assertEquals(0, rows, "被拒的发信不能留下邮件行：" + mailId);

        JsonNode list = listOf(mvc, p);
        assertFalse(listItemsContain(list, mailId), "列表里不该出现这封邮件：" + mailId);
        assertEquals(unreadBefore, list.path("unread").asLong(), "未读数不能变");
    }
}

/**
 * 测试令牌常量。
 *
 * <p>单独一个类是因为：类上的注解（{@code @SpringBootTest(properties=...)}）不能引用
 * 本类的成员（自己引用自己 = 前向引用，编译不过）。
 */
final class MailOpsTokenFixtures {

    /** 固定测试令牌：已配置场景用它；未配置 / 空串场景用它验证「接口是关着的」。 */
    static final String OPS_TOKEN = "ops-token-mail-auth-test";

    private MailOpsTokenFixtures() {
    }
}
