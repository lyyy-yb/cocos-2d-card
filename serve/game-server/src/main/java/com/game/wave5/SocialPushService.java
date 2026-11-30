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
     * <p><b>为什么从在线集合出发、而不是查「该服全部玩家再过滤」</b>（2026-11-30 复核改）：
     * 世界频道是热路径，每发一条消息都 `SELECT id FROM player WHERE server_id = ?`
     * 会把「该服注册玩家总数」全捞出来——大服上是几千行，且随注册量线性增长。
     * 从在线集合（通常几百）出发做分批 `IN`，成本只跟在线人数走；空在线直接返回，不查库。
     */
    public List<Long> onlinePlayersOfServer(long serverId) {
        java.util.Set<Long> online = registry.playerIds();
        if (online.isEmpty()) {
            return List.of();
        }
        List<Long> ids = new ArrayList<>(online);
        List<Long> result = new ArrayList<>();
        final int batch = 500;
        for (int from = 0; from < ids.size(); from += batch) {
            List<Long> chunk = ids.subList(from, Math.min(from + batch, ids.size()));
            String marks = String.join(",", java.util.Collections.nCopies(chunk.size(), "?"));
            Object[] args = new Object[chunk.size() + 1];
            args[0] = serverId;
            for (int i = 0; i < chunk.size(); i++) {
                args[i + 1] = chunk.get(i);
            }
            result.addAll(jdbc.queryForList(
                    "SELECT id FROM player WHERE server_id = ? AND id IN (" + marks + ")",
                    Long.class, args));
        }
        return result;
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
