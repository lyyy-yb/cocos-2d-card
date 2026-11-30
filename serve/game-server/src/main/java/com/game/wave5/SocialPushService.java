package com.game.wave5;

import com.game.ws.WsCommandRouter;
import com.game.ws.WsSessionRegistry;
import com.google.protobuf.Message;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.WebSocketSession;

/**
 * 社交（聊天 / 好友）的 WS 推送（波 5b）。
 *
 * <p><b>推不达不算丢</b>：推送失败（玩家不在线、连接刚断、socket 写失败）只记日志，
 * 绝不回抛到发消息流程里——消息已经落库了，客户端重连后靠 history 接口兜底。
 * 列表接口才是真相，推送只是「快了一步」。
 *
 * <p><b>依赖口径</b>：只依赖 {@link WsSessionRegistry}（无依赖的叶子）与
 * {@link WsCommandRouter#pushFrame}（静态方法，不构成 Bean 依赖）——
 * 否则 ChatService → SocialPushService → WsCommandRouter → ChatService 成环，Spring 起不来。
 */
@Component
public class SocialPushService {

    private static final Logger log = LoggerFactory.getLogger(SocialPushService.class);

    private final WsSessionRegistry registry;
    private final JdbcTemplate jdbc;

    public SocialPushService(WsSessionRegistry registry, JdbcTemplate jdbc) {
        this.registry = registry;
        this.jdbc = jdbc;
    }

    /**
     * 同服**在线**玩家 id（世界广播的接收者名单）。
     *
     * <p><b>为什么不能直接用 registry.playerIds()</b>：那是**全服**在线玩家，
     * 世界频道的广播范围是同服（契约 C2）——直接用会把 A 服的消息推给 B 服的玩家。
     *
     * <p>大服上这会扫全服玩家表；真到那个量级得把「在线玩家集合」放进 Redis，
     * 那是榜 / 推送的基建，不在本轮范围。
     */
    public List<Long> onlinePlayersOfServer(long serverId) {
        List<Long> players = jdbc.queryForList(
                "SELECT id FROM player WHERE server_id = ?", Long.class, serverId);
        List<Long> online = new ArrayList<>();
        for (Long pid : players) {
            if (!registry.of(pid).isEmpty()) {
                online.add(pid);
            }
        }
        return online;
    }

    /** 推给一个玩家的全部在线连接。 */
    public void pushTo(long playerId, int pushCmd, Message body) {
        for (WebSocketSession session : registry.of(playerId)) {
            send(session, pushCmd, body);
        }
    }

    /** 推给一批玩家（内容逐人给时用 bodyOf）。 */
    public void pushToAll(Collection<Long> playerIds, int pushCmd, Function<Long, Message> bodyOf) {
        for (Long pid : playerIds) {
            pushTo(pid, pushCmd, bodyOf.apply(pid));
        }
    }

    private void send(WebSocketSession session, int pushCmd, Message body) {
        try {
            if (!session.isOpen()) {
                return;
            }
            session.sendMessage(new BinaryMessage(
                    WsCommandRouter.pushFrame(pushCmd, body).toByteArray()));
        } catch (Exception e) {
            // 推不达不算丢：消息在库里，客户端重连后从 history 接口兜底
            log.warn("社交推送失败 cmd={} session={} {}", pushCmd, session.getId(), e.getMessage());
        }
    }
}
