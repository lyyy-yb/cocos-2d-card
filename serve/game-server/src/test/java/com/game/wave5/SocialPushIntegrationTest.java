package com.game.wave5;

import com.game.biz.AuthService;
import com.game.biz.PlayerInitService;
import com.game.ws.WsCmd;
import com.game.ws.WsSessionRegistry;
import net.FrameOuterClass.Frame;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketExtension;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.Principal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 社交 WS 推送的集成测试（波 5b，schema-chat-friends.md §5.3）。
 *
 * <p>不真连 WebSocket：用假连接把服务端推来的帧记下来。
 * 这一条要验的是「有没有触发推送、cmd 对不对、**谁该收到谁不该收到**」，
 * 真连反而会被握手、顶号那些无关因素搅进来。
 *
 * <p>覆盖的正向：世界广播 / 私聊定向 / 好友申请 / 申请结果。
 * 覆盖的负向：拉黑方收不到（N14）、跨服不推（C2）、离线不推不报错、推送失败不影响主流程。
 */
@SpringBootTest
@ActiveProfiles("db")
class SocialPushIntegrationTest {

    private static final Path CONFIG_DIR = prepareConfig();

    @DynamicPropertySource
    static void configDir(DynamicPropertyRegistry registry) {
        registry.add("game.config-dir", () -> CONFIG_DIR.toString());
    }

    private static Path prepareConfig() {
        try {
            Path dir = Files.createTempDirectory("wave5-push-config");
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
    private WsSessionRegistry registry;

    private static final AtomicLong SEQ = new AtomicLong();
    private final List<Long> created = new ArrayList<>();
    private final List<FakeSession> sessions = new ArrayList<>();
    private final List<Integer> tempServers = new ArrayList<>();

    // ------------------------------------------------------------ 正向

    @Test
    @DisplayName("世界频道：同服在线玩家收到 PUSH_CHAT_MESSAGE（10030），内容与落库一致")
    void worldMessagePushesToSameServerOnlinePlayers() throws Exception {
        long a = player(1L);
        long b = player(1L);
        FakeSession sa = online(a);
        FakeSession sb = online(b);

        chat.send(a, 1L, "WORLD", "世界频道你好", null);

        assertEquals(0, sa.pushed.size(), "发送者自己不该再收一遍推送（响应里已经有了）");
        assertEquals(1, sb.pushed.size(), "同服在线玩家必须收到一条广播");
        Frame frame = sb.pushed.get(0);
        assertEquals(WsCmd.PUSH_CHAT_MESSAGE, frame.getCmd(), "推送 cmd 必须是 10030");
        assertEquals(0, frame.getSeq(), "推送没有 seq 配对");
        net.Push.PushChatMessage body = net.Push.PushChatMessage.parseFrom(frame.getBody());
        assertEquals("世界频道你好", body.getContent());
        assertEquals(a, body.getPlayerId(), "推送要带发送者 id");
        assertEquals("WORLD", body.getChannel());
    }

    @Test
    @DisplayName("私聊：只推给目标（PUSH_CHAT_PRIVATE 10031），发送者与旁人都收不到")
    void privateMessagePushesOnlyToTarget() throws Exception {
        long a = player(1L);
        long b = player(1L);
        long c = player(1L);
        FakeSession sa = online(a);
        FakeSession sb = online(b);
        FakeSession sc = online(c);
        friends.request(a, 1L, b);
        friends.agree(b, a);
        // 好友流程本身也有推送（申请通知 / 同意结果），先把两边收到的清掉，
        // 这里要验的只是「私聊这条消息推给谁」
        sa.pushed.clear();
        sb.pushed.clear();

        chat.send(a, 1L, "PRIVATE", "只给你看", b);

        assertEquals(0, sa.pushed.size(), "发送者不收私聊推送");
        assertEquals(1, sb.pushed.size(), "目标必须收到私聊");
        assertEquals(0, sc.pushed.size(), "旁观者不该收到私聊");
        Frame frame = sb.pushed.get(0);
        assertEquals(WsCmd.PUSH_CHAT_PRIVATE, frame.getCmd(), "推送 cmd 必须是 10031");
        net.Push.PushChatPrivate body = net.Push.PushChatPrivate.parseFrom(frame.getBody());
        assertEquals("只给你看", body.getContent());
        assertEquals(b, body.getTargetId(), "私聊推送要带目标 id");
    }

    @Test
    @DisplayName("好友申请：推 PUSH_FRIEND_REQUEST（10032）给对方")
    void friendRequestPushesToTarget() throws Exception {
        long a = player(1L);
        long b = player(1L);
        FakeSession sa = online(a);
        FakeSession sb = online(b);

        friends.request(a, 1L, b);

        assertEquals(0, sa.pushed.size(), "申请人不收自己的申请通知");
        assertEquals(1, sb.pushed.size(), "被申请人必须收到申请通知");
        Frame frame = sb.pushed.get(0);
        assertEquals(WsCmd.PUSH_FRIEND_REQUEST, frame.getCmd(), "推送 cmd 必须是 10032");
        net.Push.PushFriendRequest body = net.Push.PushFriendRequest.parseFrom(frame.getBody());
        assertEquals(a, body.getFromPlayerId(), "申请通知要带申请人 id");
    }

    @Test
    @DisplayName("申请结果：同意推 ACCEPTED、拒绝推 REJECTED（PUSH_FRIEND_RESULT 10033）")
    void friendResultPushesAcceptAndReject() throws Exception {
        long a = player(1L);
        long b = player(1L);
        FakeSession sa = online(a);
        FakeSession sb = online(b);

        friends.request(a, 1L, b);
        sb.pushed.clear();
        friends.agree(b, a);
        assertEquals(1, sa.pushed.size(), "申请人必须收到同意结果");
        Frame accepted = sa.pushed.get(0);
        assertEquals(WsCmd.PUSH_FRIEND_RESULT, accepted.getCmd(), "推送 cmd 必须是 10033");
        assertEquals("ACCEPTED", net.Push.PushFriendResult.parseFrom(accepted.getBody()).getResult());

        // 拒绝：另一对号
        long c = player(1L);
        long d = player(1L);
        FakeSession sc = online(c);
        friends.request(c, 1L, d);
        sc.pushed.clear();
        friends.reject(d, c);
        assertEquals(1, sc.pushed.size(), "申请人必须收到拒绝结果");
        assertEquals("REJECTED", net.Push.PushFriendResult.parseFrom(sc.pushed.get(0).getBody()).getResult());
    }

    // ------------------------------------------------------------ 负向

    @Test
    @DisplayName("N14：拉黑方收不到对方的世界消息（拉黑 = 看不见，不只是藏列表）")
    void blockedPlayerDoesNotReceiveWorldMessage() throws Exception {
        long a = player(1L);
        long b = player(1L);
        FakeSession sa = online(a);
        FakeSession sb = online(b);
        // B 拉黑 A（单向 BLOCKED，契约 F3）
        friends.block(b, a);

        chat.send(a, 1L, "WORLD", "你收不到这条", null);

        assertEquals(0, sb.pushed.size(), "拉黑方不该收到对方的消息");
        assertEquals(0, sa.pushed.size(), "发送者自己也不收广播");
        // 但消息确实落库了（历史是真相，推送只是快了一步）
        var hist = chat.history(a, 1L, "WORLD", 50, null);
        assertTrue(((List<?>) hist.get("items")).stream()
                .anyMatch(m -> "你收不到这条".equals(((Map<?, ?>) m).get("content"))),
                "消息要照常落库——拉黑只是不看，不是没发");
    }

    @Test
    @DisplayName("C2：广播范围 = 同服，别的服的在线玩家收不到")
    void otherServerPlayerDoesNotReceiveWorldMessage() throws Exception {
        int otherServer = createTempServer();
        long a = player(1L);
        long c = player((long) otherServer);
        FakeSession sa = online(a);
        FakeSession sc = online(c);

        chat.send(a, 1L, "WORLD", "只给本服", null);

        assertEquals(0, sc.pushed.size(), "别的服的在线玩家不该收到世界消息");
        assertEquals(0, sa.pushed.size(), "发送者不收广播");
    }

    @Test
    @DisplayName("离线不推也不报错：消息照发，客户端上线后从历史读")
    void offlinePlayerGetsNoPushAndNoError() throws Exception {
        long a = player(1L);
        long b = player(1L);   // b 不注册连接 = 离线

        var r = chat.send(a, 1L, "WORLD", "有人吗", null);

        assertNotNull(r.message().get("seq"), "离线也要发成功（消息落库）");
    }

    @Test
    @DisplayName("推送失败不影响主流程：socket 写失败时发消息照样成功")
    void pushFailureDoesNotBreakSend() throws Exception {
        long a = player(1L);
        long b = player(1L);
        online(a);
        FakeSession broken = online(b);
        broken.failOnSend = true;

        var r = chat.send(a, 1L, "WORLD", "这条推送会失败", null);

        assertNotNull(r.message().get("seq"), "推送失败不能把发消息变成失败");
        var hist = chat.history(a, 1L, "WORLD", 50, null);
        assertTrue(((List<?>) hist.get("items")).stream()
                .anyMatch(m -> "这条推送会失败".equals(((Map<?, ?>) m).get("content"))),
                "消息仍然要落库");
    }

    // ------------------------------------------------------------ 辅助

    /** 建一个测试号，并直推关卡进度到 201（解锁 CHAT/FRIEND，见 guide.json 两行）。 */
    private long player(long serverId) {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Map<String, Object> r = auth.login(phone, (int) serverId, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        for (int sid : new int[] {101, 102, 103, 201}) {
            jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count, "
                    + "first_cleared_at, updated_at) VALUES (?, ?, ?, 1, NOW(), NOW())",
                    playerId, serverId, sid);
        }
        created.add(playerId);
        return playerId;
    }

    /** 临时建一个服（跨服广播用例），测完删。 */
    private int createTempServer() {
        jdbc.update("INSERT INTO server (name, status, recommend, open_at, seq) "
                + "VALUES (?, 0, 0, NOW(), 9998)", "波5b推送跨服用例专用服-" + UUID.randomUUID());
        Integer id = jdbc.queryForObject("SELECT id FROM server WHERE seq = 9998 ORDER BY id DESC LIMIT 1",
                Integer.class);
        tempServers.add(id);
        return id;
    }

    /** 注册一条假连接 = 这个玩家在线。 */
    private FakeSession online(long playerId) {
        FakeSession s = new FakeSession();
        sessions.add(s);
        registry.register(playerId, s);
        return s;
    }

    @AfterEach
    void cleanup() {
        for (FakeSession s : sessions) {
            for (Long pid : created) {
                registry.unregister(pid, s);
            }
        }
        sessions.clear();
        for (long id : created) {
            jdbc.update("DELETE FROM friend_relation WHERE player_id = ? OR target_id = ?", id, id);
            jdbc.update("DELETE FROM chat_message WHERE player_id = ? OR target_id = ?", id, id);
            jdbc.update("DELETE FROM player_stage WHERE player_id = ?", id);
            jdbc.update("DELETE FROM player_card WHERE player_id = ?", id);
            jdbc.update("DELETE FROM player_lord WHERE player_id = ?", id);
            jdbc.update("DELETE FROM player_item WHERE player_id = ?", id);
            jdbc.update("DELETE FROM asset_log WHERE player_id = ?", id);
            jdbc.update("DELETE FROM idem_record WHERE player_id = ?", id);
            jdbc.update("DELETE FROM wallet WHERE player_id = ?", id);
            jdbc.update("DELETE FROM guide_progress WHERE player_id = ?", id);
            List<Long> accounts = jdbc.queryForList("SELECT account_id FROM player WHERE id = ?",
                    Long.class, id);
            jdbc.update("DELETE FROM player WHERE id = ?", id);
            for (Long acc : accounts) {
                jdbc.update("DELETE FROM account WHERE id = ?", acc);
            }
        }
        created.clear();
        for (Integer sid : tempServers) {
            jdbc.update("DELETE FROM server WHERE id = ?", sid);
        }
        tempServers.clear();
    }

    /** 假 WS 连接：把服务端推来的帧记下来。 */
    private static final class FakeSession implements WebSocketSession {

        private final String id = "fake-" + UUID.randomUUID();
        private final List<Frame> pushed = new ArrayList<>();
        private boolean open = true;
        /** 让推送写失败（测「推送失败不影响主流程」）。 */
        private boolean failOnSend = false;

        @Override
        public String getId() {
            return id;
        }

        @Override
        public URI getUri() {
            return URI.create("ws://localhost/fake");
        }

        @Override
        public HttpHeaders getHandshakeHeaders() {
            return HttpHeaders.EMPTY;
        }

        @Override
        public Map<String, Object> getAttributes() {
            return new HashMap<>();
        }

        @Override
        public Principal getPrincipal() {
            return null;
        }

        @Override
        public InetSocketAddress getLocalAddress() {
            return null;
        }

        @Override
        public InetSocketAddress getRemoteAddress() {
            return null;
        }

        @Override
        public String getAcceptedProtocol() {
            return null;
        }

        @Override
        public void setTextMessageSizeLimit(int messageSizeLimit) {
        }

        @Override
        public int getTextMessageSizeLimit() {
            return 0;
        }

        @Override
        public void setBinaryMessageSizeLimit(int messageSizeLimit) {
        }

        @Override
        public int getBinaryMessageSizeLimit() {
            return 0;
        }

        @Override
        public List<WebSocketExtension> getExtensions() {
            return List.of();
        }

        @Override
        public void sendMessage(WebSocketMessage<?> message) throws IOException {
            if (failOnSend) {
                throw new IOException("模拟 socket 写失败");
            }
            ByteBuffer buf = (ByteBuffer) message.getPayload();
            byte[] bytes = new byte[buf.remaining()];
            buf.get(bytes);
            pushed.add(Frame.parseFrom(bytes));
        }

        @Override
        public boolean isOpen() {
            return open;
        }

        @Override
        public void close() {
            open = false;
        }

        @Override
        public void close(CloseStatus status) {
            open = false;
        }
    }
}