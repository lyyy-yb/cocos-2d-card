package com.game.ws;

import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketSession;

/**
 * 在线连接登记表：一个玩家可能有多条连接（多端登录）。
 *
 * <p>推送按玩家找连接，而不是按连接找玩家——
 * 顶号与余额变更都是「这个玩家的事」，该落到他所有在线连接上。
 */
@Component
public class WsSessionRegistry {

    private final Map<Long, Set<WebSocketSession>> byPlayer = new ConcurrentHashMap<>();

    public void register(long playerId, WebSocketSession session) {
        byPlayer.computeIfAbsent(playerId, k -> ConcurrentHashMap.newKeySet()).add(session);
    }

    public void unregister(long playerId, WebSocketSession session) {
        Set<WebSocketSession> set = byPlayer.get(playerId);
        if (set == null) {
            return;
        }
        set.remove(session);
        if (set.isEmpty()) {
            byPlayer.remove(playerId, set);
        }
    }

    /** 某玩家的全部在线连接。 */
    /** 在线玩家 id 集合（聊天世界广播用：接收者候选）。 */
    public java.util.Set<Long> playerIds() {
        return java.util.Collections.unmodifiableSet(byPlayer.keySet());
    }

    public Set<WebSocketSession> of(long playerId) {
        return byPlayer.getOrDefault(playerId, Set.of());
    }
}
