package com.game.biz;

import com.game.common.BizException;
import com.game.common.IdempotentCodec;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave2.mail.AnnouncementService;
import com.game.wave2.mail.MailDef;
import com.game.wave2.mail.MailService;
import com.game.ws.WsSessionRegistry;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.ByteBuffer;
import java.security.Principal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import net.FrameOuterClass.Frame;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketExtension;
import org.springframework.web.socket.WebSocketMessage;
import org.springframework.web.socket.WebSocketSession;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 邮件与公告集成测试（连真库）。
 *
 * <p>期望值不从代码里写死：奖励按 dropId 从 {@link SharedConfig#dropItems} 取，
 * 与副本 / 塔 / 任务同一套口径。
 *
 * <p>跨用例的干扰（广播邮件会让同服所有玩家的未读数 +1）用「前后差值」断言，
 * 不用绝对值——绝对值断言在这种共享库上必然互相踩。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class MailIntegrationTest {

    /** 附件用的 drop（drop.json 里真实存在的一行）。 */
    private static final int DROP_ID = 1001;

    private static final AtomicLong SEQ = new AtomicLong();

    @Autowired
    private MailService mail;

    @Autowired
    private AnnouncementService announcements;

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private SharedConfig sharedConfig;

    @Autowired
    private IdempotentCodec codec;

    @Autowired
    private WsSessionRegistry registry;

    // ------------------------------------------------------------ 发信 / 列表

    @Test
    @DisplayName("发信后：列表能查到这封邮件，未读数 +1")
    void sentMailShowsUpInListAndBumpsUnread() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        long unreadBefore = mail.unreadCount(playerId, serverId);
        String mailId = mailId("solo");

        mail.send(playerId, serverId, 10001, 10002, MailDef.NO_DROP, null, mailId);

        Map<String, Object> list = mail.list(playerId, serverId);
        assertEquals(unreadBefore + 1, list.get("unread"), "新邮件未读数 +1");
        assertTrue(containsMail(list.get("items"), mailId), "列表里必须有这封邮件");
        assertTrue(unreadBefore == 0 || mail.unreadCount(playerId, serverId) == unreadBefore + 1);
    }

    @Test
    @DisplayName("标记已读后未读数回落，列表里这封变成已读")
    void markReadClearsUnread() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        String mailId = mailId("read");
        mail.send(playerId, serverId, 10001, 10002, MailDef.NO_DROP, null, mailId);
        long unreadAfterSend = mail.unreadCount(playerId, serverId);

        Map<String, Object> data = mail.markRead(playerId, serverId, mailId);

        assertEquals(Boolean.TRUE, data.get("isRead"));
        assertEquals(unreadAfterSend - 1, data.get("unread"), "已读后未读数 -1");
        assertEquals(Boolean.TRUE, mailItemOf(mail.list(playerId, serverId).get("items"), mailId).get("isRead"));
    }

    // ------------------------------------------------------------ 领附件

    @Test
    @DisplayName("领附件：奖励到账（余额按 drop 涨），mail.claimed 置 1")
    void claimGrantsAttachment() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        String mailId = mailId("attach");
        mail.send(playerId, serverId, 10001, 10002, DROP_ID, null, mailId);

        long silverBefore = walletOf(playerId).get("silver");
        long coinBefore = walletOf(playerId).get("coin");

        Map<String, Object> data = mail.claim(playerId, serverId, mailId, rid("claim"));

        assertEquals(Boolean.FALSE, data.get("replayed"), "第一次领不是回放");
        assertEquals(Boolean.TRUE, data.get("claimed"));
        assertEquals(silverBefore + dropAmount(DROP_ID, "silver"), walletOf(playerId).get("silver"),
                "银两按 dropId 发的量到账");
        assertEquals(coinBefore + dropAmount(DROP_ID, "coin"), walletOf(playerId).get("coin"),
                "元宝按 dropId 发的量到账");
        assertEquals(1, claimedFlag(playerId, mailId), "mail.claimed 必须是 1");
    }

    @Test
    @DisplayName("重复领同一封（换 rid）：不重复发奖，回放同一份结果")
    void secondClaimDoesNotGrantTwice() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        String mailId = mailId("twice");
        mail.send(playerId, serverId, 10001, 10002, DROP_ID, null, mailId);

        mail.claim(playerId, serverId, mailId, rid("first"));
        long silverAfterFirst = walletOf(playerId).get("silver");
        long coinAfterFirst = walletOf(playerId).get("coin");

        Map<String, Object> again = mail.claim(playerId, serverId, mailId, rid("second"));

        assertEquals(Boolean.TRUE, again.get("replayed"), "第二次领必须是回放");
        assertEquals(silverAfterFirst, walletOf(playerId).get("silver"), "银两不能再涨");
        assertEquals(coinAfterFirst, walletOf(playerId).get("coin"), "元宝不能再涨");
        assertEquals(1, claimedFlag(playerId, mailId));
    }

    @Test
    @DisplayName("同一 rid 重放：返回同一份结果，资产不变")
    void sameRidReplaysSameResult() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        String mailId = mailId("rid");
        mail.send(playerId, serverId, 10001, 10002, DROP_ID, null, mailId);
        String rid = rid("same");

        Map<String, Object> first = mail.claim(playerId, serverId, mailId, rid);
        long silverAfterFirst = walletOf(playerId).get("silver");
        Map<String, Object> replay = mail.claim(playerId, serverId, mailId, rid);

        assertEquals(codec.write(first), codec.write(replay), "同 rid 必须返回同一份结果");
        assertEquals(silverAfterFirst, walletOf(playerId).get("silver"), "重放不能再发奖");
    }

    @Test
    @DisplayName("领奖失败（邮件已过期）后 rid 被释放：换个 rid 还能重试")
    void failedClaimReleasesRid() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        String mailId = mailId("release");
        mail.send(playerId, serverId, 10001, 10002, DROP_ID, null, mailId);

        String rid = rid("release-me");
        assertThrows(BizException.class, () -> mail.claim(playerId, serverId, "no-such-mail", rid));

        // rid 必须被释放：同一个 rid 换成正常邮件还能用
        Map<String, Object> data = mail.claim(playerId, serverId, mailId, rid);
        assertEquals(Boolean.TRUE, data.get("claimed"));
    }

    // ------------------------------------------------------------ 到期

    @Test
    @DisplayName("已过期的邮件：列表里不出现，领奖被拒")
    void expiredMailIsHiddenAndClaimRejected() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        String mailId = mailId("expired");
        mail.send(playerId, serverId, 10001, 10002, DROP_ID,
                LocalDateTime.now().minusMinutes(5), mailId);

        Map<String, Object> list = mail.list(playerId, serverId);
        assertFalse(containsMail(list.get("items"), mailId), "过期邮件不该出现在列表里");

        BizException e = assertThrows(BizException.class,
                () -> mail.claim(playerId, serverId, mailId, rid("expired")));
        assertTrue(e.getMessage().contains("过期"), "实际: " + e.getMessage());
        assertEquals(0, claimedFlag(playerId, mailId), "被拒的领取不该改 claimed");
    }

    // ------------------------------------------------------------ 广播

    @Test
    @DisplayName("广播邮件（player_id=0）：同服每个玩家都能在自己的列表里看到")
    void broadcastMailVisibleToEveryPlayer() {
        long a = newPlayer();
        long b = newPlayer();
        long serverId = serverIdOf(a);
        String mailId = mailId("broadcast");

        mail.send(MailDef.BROADCAST_PLAYER_ID, serverId, 10001, 10002, MailDef.NO_DROP, null, mailId);

        assertTrue(containsMail(mail.list(a, serverId).get("items"), mailId), "A 要看到广播邮件");
        assertTrue(containsMail(mail.list(b, serverId).get("items"), mailId), "B 也要看到广播邮件");
    }

    @Test
    @DisplayName("广播邮件的领取状态各人独立：B 领了不影响 A")
    void broadcastClaimIsPerPlayer() {
        long a = newPlayer();
        long b = newPlayer();
        long serverId = serverIdOf(a);
        String mailId = mailId("broadcast-claim");
        mail.send(MailDef.BROADCAST_PLAYER_ID, serverId, 10001, 10002, DROP_ID, null, mailId);

        mail.claim(a, serverId, mailId, rid("a"));

        assertEquals(1, claimedFlag(a, mailId), "A 领了就是 A 那行 claimed=1");
        assertEquals(0, claimedFlag(b, mailId), "B 没领，B 那行还是 0");
        assertEquals(Boolean.FALSE,
                mailItemOf(mail.list(b, serverId).get("items"), mailId).get("claimed"),
                "B 看到的这封还是未领");
    }

    // ------------------------------------------------------------ 公告

    @Test
    @DisplayName("公告列表只返回有效期内的，并按 priority 降序")
    void announcementListOnlyReturnsEffectiveOnes() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        LocalDateTime now = LocalDateTime.now();

        String effectiveLow = announceId("low");
        String effectiveHigh = announceId("high");
        String notYet = announceId("future");
        String over = announceId("past");

        announcements.publish(effectiveLow, serverId, 10001, 10002, 10,
                now.minusHours(2), now.plusHours(2));
        announcements.publish(effectiveHigh, serverId, 10001, 10002, 90,
                now.minusHours(1), now.plusHours(1));
        announcements.publish(notYet, serverId, 10001, 10002, 100,
                now.plusHours(1), now.plusHours(2));
        announcements.publish(over, serverId, 10001, 10002, 100,
                now.minusHours(3), now.minusHours(2));

        List<Map<String, Object>> items = announcements.active(serverId);
        List<String> ids = new ArrayList<>();
        for (Map<String, Object> m : items) {
            ids.add(String.valueOf(m.get("announceId")));
        }
        assertTrue(ids.contains(effectiveLow), "生效中的公告要出现");
        assertTrue(ids.contains(effectiveHigh), "生效中的公告要出现");
        assertFalse(ids.contains(notYet), "还没生效的公告不该出现");
        assertFalse(ids.contains(over), "已过期的公告不该出现");
        assertTrue(ids.indexOf(effectiveHigh) < ids.indexOf(effectiveLow),
                "priority 大的排前面，实际顺序: " + ids);
    }

    // ------------------------------------------------------------ 推送

    @Test
    @DisplayName("发信立刻推给本人（cmd 10020），带当前未读数")
    void sendPushesToOnlinePlayer() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        FakeSession session = new FakeSession();
        registry.register(playerId, session);
        try {
            String mailId = mailId("push");
            mail.send(playerId, serverId, 10001, 10002, DROP_ID, null, mailId);

            assertEquals(1, session.pushed.size(), "在线玩家必须收到一条推送");
            Frame frame = session.pushed.get(0);
            assertEquals(MailDef.PUSH_MAIL_NEW, frame.getCmd(), "推送 cmd 必须是 10020");
            assertEquals(0, frame.getSeq(), "推送没有 seq 配对");

            net.Mail.MailPushMessage body = net.Mail.MailPushMessage.parseFrom(frame.getBody());
            assertEquals(mailId, body.getMailId());
            assertTrue(body.getHasAttachment());
            assertEquals((int) mail.unreadCount(playerId, serverId), body.getUnread(),
                    "推送要带收件人自己的未读数");
        } catch (Exception e) {
            throw new AssertionError(e);
        } finally {
            registry.unregister(playerId, session);
        }
    }

    @Test
    @DisplayName("广播邮件推给在线的每个玩家（cmd 10020）")
    void broadcastPushesToAllOnlinePlayers() {
        long a = newPlayer();
        long b = newPlayer();
        long serverId = serverIdOf(a);
        FakeSession sa = new FakeSession();
        FakeSession sb = new FakeSession();
        registry.register(a, sa);
        registry.register(b, sb);
        try {
            mail.send(MailDef.BROADCAST_PLAYER_ID, serverId, 10001, 10002, MailDef.NO_DROP,
                    null, mailId("broadcast-push"));
            assertEquals(1, sa.pushed.size(), "A 必须收到广播推送");
            assertEquals(1, sb.pushed.size(), "B 必须收到广播推送");
            assertEquals(MailDef.PUSH_MAIL_NEW, sa.pushed.get(0).getCmd());
        } finally {
            registry.unregister(a, sa);
            registry.unregister(b, sb);
        }
    }

    @Test
    @DisplayName("公告发布推给在线玩家（cmd 10021）")
    void announcementPushesToOnlinePlayers() {
        long playerId = newPlayer();
        long serverId = serverIdOf(playerId);
        FakeSession session = new FakeSession();
        registry.register(playerId, session);
        try {
            LocalDateTime now = LocalDateTime.now();
            String announceId = announceId("push");
            announcements.publish(announceId, serverId, 10001, 10002, 50,
                    now.minusMinutes(1), now.plusMinutes(10));

            assertEquals(1, session.pushed.size(), "在线玩家必须收到公告推送");
            Frame frame = session.pushed.get(0);
            assertEquals(MailDef.PUSH_ANNOUNCEMENT, frame.getCmd(), "公告推送 cmd 必须是 10021");
            net.Mail.AnnouncePushMessage body =
                    net.Mail.AnnouncePushMessage.parseFrom(frame.getBody());
            assertEquals(announceId, body.getAnnounceId());
        } catch (Exception e) {
            throw new AssertionError(e);
        } finally {
            registry.unregister(playerId, session);
        }
    }

    // ------------------------------------------------------------ 辅助

    /** 新玩家（登录即建号建钱包）。 */
    private long newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, one, false);
        return ((Number) r.get("playerId")).longValue();
    }

    private long serverIdOf(long playerId) {
        return jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
    }

    private Map<String, Long> walletOf(long playerId) {
        Map<String, Long> out = new HashMap<>();
        out.put("coin", jdbc.queryForObject(
                "SELECT coin FROM wallet WHERE player_id = ?", Long.class, playerId));
        out.put("silver", jdbc.queryForObject(
                "SELECT silver FROM wallet WHERE player_id = ?", Long.class, playerId));
        return out;
    }

    /** 该玩家这封邮件的 claimed 标志；广播邮件看本人那行。 */
    private int claimedFlag(long playerId, String mailId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT claimed FROM mail WHERE mail_id = ? AND player_id = ?",
                Integer.class, mailId, playerId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    /** dropId 里某个 key 的总量（期望值不写死在测试里）。 */
    private long dropAmount(int dropId, String key) {
        long sum = 0;
        for (DropDef.Item it : sharedConfig.dropItems(dropId)) {
            if (key.equals(it.key())) {
                sum += it.count();
            }
        }
        return sum;
    }

    private static boolean containsMail(Object items, String mailId) {
        return mailItemOf(items, mailId) != null;
    }

    private static Map<String, Object> mailItemOf(Object items, String mailId) {
        if (!(items instanceof List<?> list)) {
            return null;
        }
        for (Object o : list) {
            if (o instanceof Map<?, ?> m && mailId.equals(String.valueOf(m.get("mailId")))) {
                @SuppressWarnings("unchecked")
                Map<String, Object> row = (Map<String, Object>) m;
                return row;
            }
        }
        return null;
    }

    private static String mailId(String tag) {
        return "MT-" + tag + "-" + UUID.randomUUID();
    }

    private static String announceId(String tag) {
        return "AN-" + tag + "-" + UUID.randomUUID();
    }

    private static String rid(String tag) {
        return "RID-" + tag + "-" + UUID.randomUUID();
    }

    /**
     * 假 WS 连接：把服务端推来的帧记下来。
     *
     * <p>不用真连 WebSocket：这一条要验的是「发信有没有触发推送、cmd 是不是 10020」，
     * 真连反而会被握手、顶号那些无关因素搅进来。
     */
    private static final class FakeSession implements WebSocketSession {

        private final String id = "fake-" + UUID.randomUUID();
        private final List<Frame> pushed = new ArrayList<>();
        private boolean open = true;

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
            // WebSocketMessage<?> 的 payload 是通配捕获，只能显式转成 ByteBuffer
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
