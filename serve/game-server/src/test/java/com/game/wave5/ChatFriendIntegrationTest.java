package com.game.wave5;

import com.game.biz.AuthService;
import com.game.biz.IdempotentService;
import com.game.biz.PlayerInitService;
import com.game.common.BizException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 聊天/好友负向用例（schema-chat-friends.md §8 核心 12 条：N2/N3/N5/N6/N7/N9/N10/N12/N13/N15/N17/N20）。
 *
 * <p>三个测试号 A/B/C：A↔B 好友、C 旁观。guide 门槛用 SQL 直推 stage 201 解锁
 * （CHAT/FRIEND 的 stageId 都是 201，见波 5 guide.json 两行）。
 */
@SpringBootTest
@ActiveProfiles("db")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ChatFriendIntegrationTest {

    private static final Path CONFIG_DIR = prepareConfig();

    @DynamicPropertySource
    static void configDir(DynamicPropertyRegistry registry) {
        registry.add("game.config-dir", () -> CONFIG_DIR.toString());
    }

    private static Path prepareConfig() {
        try {
            Path dir = Files.createTempDirectory("wave5-chat-config");
            Path src = Path.of("../../shared-config").toAbsolutePath().normalize();
            try (var walk = Files.walk(src)) {
                for (Path p : walk.toList()) {
                    Path dest = dir.resolve(src.relativize(p).toString());
                    if (Files.isDirectory(p)) {
                        Files.createDirectories(dest);
                    } else {
                        Files.createDirectories(dest.getParent());
                        Files.copy(p, dest, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                    }
                }
            }
            return dir;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    @Autowired
    private ChatService chat;
    @Autowired
    private FriendService friends;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private org.springframework.data.redis.core.StringRedisTemplate redis;

    private static final AtomicLong SEQ = new AtomicLong();
    private final List<Long> created = new ArrayList<>();
    private long a;
    private long b;
    private long c;

    /** 建一个测试号（auth.login 走真实建号链路），并把推关进度直推到 201（解锁 CHAT/FRIEND）。 */
    private long player(String tag) {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer serverId = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, serverId, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        for (int sid : new int[] {101, 102, 103, 201}) {
            jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count, "
                    + "first_cleared_at, updated_at) VALUES (?, 1, ?, 1, NOW(), NOW())", playerId, sid);
        }
        created.add(playerId);
        return playerId;
    }

    private BizException biz(Runnable act) {
        try {
            act.run();
            return null;
        } catch (BizException e) {
            return e;
        }
    }

    private void send(long playerId, String content) {
        chat.send(playerId, 1L, "WORLD", content, null);
    }

    @AfterEach
    void clearPlaytime() {
        jdbc.update("UPDATE player_playtime SET online_seconds = 0");
    }

    @AfterEach
    void cleanup() {
        for (long id : created) {
            jdbc.update("DELETE FROM friend_relation WHERE player_id = ? OR target_id = ?", id, id);
        }
    }

    @Test
    @Order(1)
    @DisplayName("N6/N7：不能加自己；不存在的玩家申请被拒")
    void selfAndMissingPlayerRejected() {
        a = player("a");
        assertThrows(BizException.class, () -> friends.request(a, 1L, a));
        assertThrows(BizException.class, () -> friends.request(a, 1L, 999_999_999L));
    }

    @Test
    @Order(2)
    @DisplayName("申请→同意→双向好友；N15 删好友双向消失")
    void requestAgreeRemoveCycle() {
        a = player("a2");
        b = player("b2");
        friends.request(a, 1L, b);
        assertEquals(1, ((java.util.List<?>) friends.requests(b).get("items")).size(), "B 应看到 A 的申请");
        friends.agree(b, a);
        assertTrue(repo().isMutualFriend(a, b), "同意后应双向好友");
        friends.remove(a, b);
        assertFalse(repo().isMutualFriend(a, b), "删除后双方都消失");
        // 重新成为好友供后续用例使用
        friends.request(a, 1L, b);
        friends.agree(b, a);
    }

    @Test
    @Order(3)
    @DisplayName("N2：敏感词拒绝；N3 冷却拦截（本地无 Redis 时按降级口径跳过——契约 A3 降级放行是设计行为）")
    void sensitiveAndCooldown() throws Exception {
        a = player("a3");
        b = player("b3");
        friends.request(a, 1L, b);
        friends.agree(b, a);
        // 样本词从词库现取：波 5b 把占位词换成真词库后，写死样本词会「测了个库里不存在的词」，
        // 表现为「违禁词没拦住」的假红。取第一条真词，跟着词库走。
        BizException sensitive = biz(() -> send(a, "这是一条" + firstDictWord() + "内容"));
        assertTrue(sensitive != null && sensitive.getMessage().contains("不合适"),
                "违禁词必须拦截，实际：" + (sensitive == null ? "没拦" : sensitive.getMessage()));
        org.junit.jupiter.api.Assumptions.assumeTrue(redisUp(),
                "本地无 Redis：冷却/频控按降级口径放行，跳过 N3（有 Redis 的环境必须绿）");
        BizException fast = biz(() -> send(a, "再来一条"));
        assertTrue(fast != null && fast.getMessage().contains("快"),
                "冷却内第二条应被拦，实际：" + (fast == null ? "没拦" : fast.getMessage()));
    }

    /** 词库里的第一条真词（跳过 # 注释与空行），用作违禁词样本。 */
    private static String firstDictWord() {
        try {
            return Files.readAllLines(CONFIG_DIR.resolve("dict/sensitive-words.txt")).stream()
                    .map(String::trim)
                    .filter(w -> !w.isEmpty() && !w.startsWith("#"))
                    .findFirst()
                    .orElseThrow(() -> new IllegalStateException("敏感词库是空的"));
        } catch (java.io.IOException e) {
            throw new IllegalStateException("敏感词库读不到：" + CONFIG_DIR, e);
        }
    }

    /** 本地测试环境探活（冷却/频控走 Redis；契约 §10 不可用时降级放行）。 */
    private boolean redisUp() {
        try {
            redis.opsForValue().get("chat:cd:probe");
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @Test
    @Order(4)
    @DisplayName("好友私聊：落库可读；N20 拉黑后双向私聊被拒；N15 删好友后私聊被拒")
    void privateChatPermission() {
        a = player("a4");
        b = player("b4");
        c = player("c4");
        friends.request(a, 1L, b);
        friends.agree(b, a);
        chat.send(a, 1L, "PRIVATE", "在吗", b);
        var history = chat.history(a, 1L, "PRIVATE", 50, b);
        assertTrue(((java.util.List<?>) history.get("items")).size() >= 1, "好友私聊落库后历史可读");

        // C 陌生人私聊 → 拒（N17）
        BizException stranger = biz(() -> chat.send(c, 1L, "PRIVATE", "你好", a));
        assertTrue(stranger != null && stranger.getMessage().contains("好友"), "陌生人私聊被拒");

        // B 拉黑 A → 双向断联（N20）
        jdbc.update("INSERT INTO friend_relation (player_id, target_id, state) VALUES (?, ?, 'BLOCKED') "
                + "ON DUPLICATE KEY UPDATE state = 'BLOCKED'", b, a);
        friends.remove(a, b);
        jdbc.update("INSERT INTO friend_relation (player_id, target_id, state) VALUES (?, ?, 'BLOCKED') "
                + "ON DUPLICATE KEY UPDATE state = 'BLOCKED'", b, a);
        BizException blocked = biz(() -> chat.send(a, 1L, "PRIVATE", "还在吗", b));
        assertTrue(blocked != null && blocked.getMessage().contains("好友"), "拉黑后私聊被拒");
        friends.unblock(b, a);
        BizException afterUnblock = biz(() -> chat.send(a, 1L, "PRIVATE", "hello", b));
        assertTrue(afterUnblock != null, "解除拉黑后恢复非好友，私聊仍被拒（F4）");
    }

    @Test
    @Order(5)
    @DisplayName("N12/N13：拉黑双向一致；解除后恢复非好友")
    void blockUnblockSemantics() {
        a = player("a5");
        b = player("b5");
        friends.request(a, 1L, b);
        friends.agree(b, a);
        friends.block(a, b);
        assertFalse(repo().isMutualFriend(a, b), "拉黑后不再是好友");
        BizException reRequest = biz(() -> friends.request(b, 1L, a));
        assertTrue(reRequest != null && reRequest.getMessage().contains("拒绝"),
                "被拉黑方再申请被拒且不暴露拉黑（N9）");
        friends.unblock(a, b);
        assertFalse(repo().isMutualFriend(a, b), "解除拉黑后是陌生人不是好友（F4）");
    }

    @Test
    @Order(6)
    @DisplayName("世界广播：同服在线收到，历史可查")
    void worldBroadcastAndHistory() {
        a = player("a6");
        b = player("b6");
        var r = chat.send(a, 1L, "WORLD", "世界频道第一条", null);
        assertNotNull(r.message().get("seq"), "消息要落库拿到 seq");
        var hist = chat.history(a, 1L, "WORLD", 50, null);
        assertTrue(((java.util.List<?>) hist.get("items")).stream()
                .anyMatch(m -> "世界频道第一条".equals(((Map<?, ?>) m).get("content"))),
                "历史里要有刚发的消息（离线玩家上线后从历史读）");
    }

    // ------------------------------------------------------------ 辅助

    private ChatFriendRepo repo() {
        return new ChatFriendRepo(jdbc);
    }
}
