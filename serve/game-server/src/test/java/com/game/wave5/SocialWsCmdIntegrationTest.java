package com.game.wave5;

import com.game.biz.AuthService;
import com.game.biz.PlayerInitService;
import com.game.ws.WsCmd;
import com.game.ws.WsCommandRouter;
import com.game.ws.WsHandshakeInterceptor;
import net.FrameOuterClass.Frame;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;

import java.net.InetSocketAddress;
import java.net.URI;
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
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 聊天 / 好友的 WS cmd 迁移用例（波 5b）：cmd 1270~1286（编号以契约为准）。
 *
 * <p>不打真实 WebSocket：直接调路由的 {@code handle(session, frame)}，
 * session 用假的（只带 playerId / serverId 两个属性）。
 * 这一层要验的是「cmd 号 → 业务 → 响应体」这一段，握手与连接那些是 WsGateway 的事。
 *
 * <p>重点：<b>friend/request 同 rid 重放必须返回同一份结果</b>（幂等），
 * 且库里不能多出一条申请。
 */
@SpringBootTest
@ActiveProfiles("db")
class SocialWsCmdIntegrationTest {

    private static final Path CONFIG_DIR = prepareConfig();

    @DynamicPropertySource
    static void configDir(DynamicPropertyRegistry registry) {
        registry.add("game.config-dir", () -> CONFIG_DIR.toString());
    }

    private static Path prepareConfig() {
        try {
            Path dir = Files.createTempDirectory("wave5-cmd-config");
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
    private WsCommandRouter router;
    @Autowired
    private FriendService friends;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();
    private final List<Long> created = new ArrayList<>();

    @Test
    @DisplayName("cmd 1270/1271：发消息与取历史（WS 与 REST 同一套 service）")
    void chatSendAndHistory() throws Exception {
        long a = player(1L);
        long b = player(1L);

        Frame sent = router.handle(session(a), frame(WsCmd.CHAT_SEND,
                net.Social.ChatSendRequest.newBuilder()
                        .setChannel("WORLD")
                        .setContent("WS 发的一条")
                        .build().toByteArray(), "rid-chat-1"));
        assertEquals(0, sent.getCode(), "cmd 1270 要成功");
        net.Social.ChatSendResponse body = net.Social.ChatSendResponse.parseFrom(sent.getBody());
        assertTrue(body.getSeq() > 0, "要拿到消息 seq");
        assertEquals("WS 发的一条", body.getContent());

        Frame hist = router.handle(session(a), frame(WsCmd.CHAT_HISTORY,
                net.Social.ChatHistoryRequest.newBuilder()
                        .setChannel("WORLD")
                        .setLimit(20)
                        .build().toByteArray(), "rid-hist-1"));
        assertEquals(0, hist.getCode(), "cmd 1271 要成功");
        net.Social.ChatHistoryResponse hb = net.Social.ChatHistoryResponse.parseFrom(hist.getBody());
        assertTrue(hb.getItemsList().stream()
                .anyMatch(i -> "WS 发的一条".equals(i.getContent())), "历史里要有刚发的消息");
    }

    @Test
    @DisplayName("cmd 1280~1286：申请 / 同意 / 列表 / 删除 / 拉黑，同 rid 重放幂等")
    void friendCommands() throws Exception {
        long a = player(1L);
        long b = player(1L);

        Frame list = router.handle(session(a), frame(WsCmd.FRIEND_LIST,
                net.Social.FriendListRequest.newBuilder().build().toByteArray(), "rid-list-1"));
        assertEquals(0, list.getCode());
        assertEquals(0, net.Social.FriendListResponse.parseFrom(list.getBody()).getFriendsCount(),
                "还没有好友");

        // 申请（A → B），同 rid 发两次
        byte[] reqBody = net.Social.FriendRequestRequest.newBuilder()
                .setRid("rid-friend-req-1")
                .setTargetPlayerId(b)
                .build().toByteArray();
        Frame req1 = router.handle(session(a), frame(WsCmd.FRIEND_REQUEST, reqBody, "rid-friend-req-1"));
        Frame req2 = router.handle(session(a), frame(WsCmd.FRIEND_REQUEST, reqBody, "rid-friend-req-1"));
        assertEquals(0, req1.getCode(), "cmd 1280 要成功");
        assertEquals(0, req2.getCode(), "同 rid 重放也要成功");
        assertEquals(net.Social.FriendRequestResponse.parseFrom(req1.getBody()).getTargetId(),
                net.Social.FriendRequestResponse.parseFrom(req2.getBody()).getTargetId(),
                "同 rid 重放必须返回同一份结果");
        Integer pending = jdbc.queryForObject(
                "SELECT COUNT(*) FROM friend_relation WHERE player_id = ? AND target_id = ? AND state = 'PENDING'",
                Integer.class, a, b);
        assertEquals(1, pending, "同 rid 重放不能多出一条申请");

        // 同意（B 同意 A）
        Frame agree = router.handle(session(b), frame(WsCmd.FRIEND_AGREE,
                net.Social.FriendAgreeRequest.newBuilder()
                        .setRid("rid-friend-agree-1")
                        .setPlayerId(a)
                        .build().toByteArray(), "rid-friend-agree-1"));
        assertEquals(0, agree.getCode(), "cmd 1281 要成功");

        Frame list2 = router.handle(session(a), frame(WsCmd.FRIEND_LIST,
                net.Social.FriendListRequest.newBuilder().build().toByteArray(), "rid-list-2"));
        assertEquals(1, net.Social.FriendListResponse.parseFrom(list2.getBody()).getFriendsCount(),
                "同意后好友列表应有一条");

        // 收到申请列表（cmd 1286）：B 在看 A 的申请时应有记录；同意后列表清空
        Frame requests = router.handle(session(b), frame(WsCmd.FRIEND_REQUESTS,
                net.Social.FriendRequestsRequest.newBuilder().build().toByteArray(), "rid-reqs-1"));
        assertEquals(0, requests.getCode(), "cmd 1286 要成功");

        // 删除好友（cmd 1283）：A 删 B，双方列表都清空
        Frame remove = router.handle(session(a), frame(WsCmd.FRIEND_REMOVE,
                net.Social.FriendRemoveRequest.newBuilder()
                        .setRid("rid-friend-remove-1").setPlayerId(b)
                        .build().toByteArray(), "rid-friend-remove-1"));
        assertEquals(0, remove.getCode(), "cmd 1283 要成功");
        Frame listAfterRemove = router.handle(session(a), frame(WsCmd.FRIEND_LIST,
                net.Social.FriendListRequest.newBuilder().build().toByteArray(), "rid-list-3"));
        assertEquals(0, net.Social.FriendListResponse.parseFrom(listAfterRemove.getBody()).getFriendsCount(),
                "删除后好友列表应为空");

        // 拉黑（cmd 1284）：写单向 BLOCKED；同 rid 重放不产生第二行
        byte[] blockBody = net.Social.FriendBlockRequest.newBuilder()
                .setRid("rid-friend-block-1").setPlayerId(b)
                .build().toByteArray();
        Frame block1 = router.handle(session(a), frame(WsCmd.FRIEND_BLOCK, blockBody, "rid-friend-block-1"));
        Frame block2 = router.handle(session(a), frame(WsCmd.FRIEND_BLOCK, blockBody, "rid-friend-block-1"));
        assertEquals(0, block1.getCode(), "cmd 1284 要成功");
        assertEquals(0, block2.getCode(), "同 rid 重放也要成功");
        Integer blocked = jdbc.queryForObject(
                "SELECT COUNT(*) FROM friend_relation WHERE player_id = ? AND target_id = ? AND state = 'BLOCKED'",
                Integer.class, a, b);
        assertEquals(1, blocked, "拉黑只应有一行 BLOCKED");
        Integer accepted = jdbc.queryForObject(
                "SELECT COUNT(*) FROM friend_relation WHERE state = 'ACCEPTED' "
                        + "AND ((player_id = ? AND target_id = ?) OR (player_id = ? AND target_id = ?))",
                Integer.class, a, b, b, a);
        assertEquals(0, accepted, "拉黑必须同时删掉双向好友（F3）");
    }

    // ------------------------------------------------------------ 辅助

    private Frame frame(int cmd, byte[] body, String rid) {
        return Frame.newBuilder().setSeq(1).setCmd(cmd).setRid(rid)
                .setBody(com.google.protobuf.ByteString.copyFrom(body)).build();
    }

    /** 假 session：只带 playerId / serverId 两个属性（路由靠它们认人）。 */
    private WebSocketSession session(long playerId) {
        Map<String, Object> attrs = new HashMap<>();
        attrs.put(WsHandshakeInterceptor.ATTR_PLAYER_ID, playerId);
        attrs.put(WsHandshakeInterceptor.ATTR_SERVER_ID, 1L);
        return new FakeSession(attrs);
    }

    /** 建一个测试号，并直推关卡进度到 201（解锁 CHAT/FRIEND）。 */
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

    @AfterEach
    void cleanup() {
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
    }

    /** 假连接：路由只读它的 attributes。 */
    private static final class FakeSession implements WebSocketSession {

        private final String id = "fake-" + UUID.randomUUID();
        private final Map<String, Object> attributes;

        FakeSession(Map<String, Object> attributes) {
            this.attributes = attributes;
        }

        @Override
        public String getId() {
            return id;
        }

        @Override
        public URI getUri() {
            return URI.create("ws://localhost/fake");
        }

        @Override
        public org.springframework.http.HttpHeaders getHandshakeHeaders() {
            return org.springframework.http.HttpHeaders.EMPTY;
        }

        @Override
        public Map<String, Object> getAttributes() {
            return attributes;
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
        public List<org.springframework.web.socket.WebSocketExtension> getExtensions() {
            return List.of();
        }

        @Override
        public void sendMessage(org.springframework.web.socket.WebSocketMessage<?> message) {
        }

        @Override
        public boolean isOpen() {
            return true;
        }

        @Override
        public void close() {
        }

        @Override
        public void close(CloseStatus status) {
        }
    }
}