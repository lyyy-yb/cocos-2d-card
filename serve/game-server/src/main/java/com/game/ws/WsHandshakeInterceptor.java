package com.game.ws;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.stereotype.Component;

/**
 * WS 握手校验：Origin 白名单 + 一次性票据。
 *
 * <p>票据从子协议头里取：{@code Sec-WebSocket-Protocol: sanguo-v1, ticket.<b64>}。
 * 这样长效 token **不进 URL**，也不进默认的 nginx access log——
 * 落到日志里的只是一张 30 秒后失效、用一次就作废的票据。
 *
 * <p>校验不过直接拒绝握手（401 / 403），连接都建不起来：
 * 比「先连上再拒绝每一条帧」更省事，也更安全。
 */
@Component
public class WsHandshakeInterceptor implements HandshakeInterceptor {

    private static final Logger log = LoggerFactory.getLogger(WsHandshakeInterceptor.class);

    /** 会话 token 放进握手属性，供帧处理时校验会话。 */
    public static final String ATTR_TOKEN = "ws.token";
    /** 玩家 id。 */
    public static final String ATTR_PLAYER_ID = "ws.playerId";
    /** 账号 id。 */
    public static final String ATTR_ACCOUNT_ID = "ws.accountId";
    /** 区服 id（埋点要写进流水）。 */
    public static final String ATTR_SERVER_ID = "ws.serverId";

    private final WsTicketService tickets;
    private final WsProperties props;
    private final com.game.biz.AuthService auth;

    public WsHandshakeInterceptor(WsTicketService tickets, WsProperties props,
                                com.game.biz.AuthService auth) {
        this.tickets = tickets;
        this.props = props;
        this.auth = auth;
    }

    @Override
    public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                   WebSocketHandler wsHandler, Map<String, Object> attributes) {
        String origin = request.getHeaders().getFirst(HttpHeaders.ORIGIN);
        if (!props.isOriginAllowed(origin)) {
            log.warn("WS 握手被拒：Origin 不在白名单 origin={}", origin);
            response.setStatusCode(HttpStatus.FORBIDDEN);
            return false;
        }

        String ticket = extractTicket(request.getHeaders().get("Sec-WebSocket-Protocol"));
        if (ticket == null) {
            log.warn("WS 握手被拒：没带一次性票据");
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }

        Optional<WsTicketService.Ticket> found = tickets.consume(ticket);
        if (found.isEmpty()) {
            log.warn("WS 握手被拒：票据无效 / 过期 / 已被使用");
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }

        // 握手时就把会话校验一遍：票据是 30 秒前的旧会话的话，
        // 这一下就能挡住（否则连上了才发现会话早就被踢了）。
        java.util.Optional<com.game.biz.AuthService.Session> session = auth.authenticate(found.get().token());
        if (session.isEmpty()) {
            log.warn("WS 握手被拒：票据对应的会话已失效");
            response.setStatusCode(HttpStatus.UNAUTHORIZED);
            return false;
        }
        attributes.put(ATTR_TOKEN, found.get().token());
        attributes.put(ATTR_PLAYER_ID, session.get().playerId());
        attributes.put(ATTR_ACCOUNT_ID, session.get().accountId());
        attributes.put(ATTR_SERVER_ID, session.get().serverId());
        return true;
    }

    @Override
    public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                               WebSocketHandler wsHandler, Exception exception) {
        // 握手成功：票据已经消费掉了，这里不用再做什么
    }

    /** 从子协议头里挑出票据。头可能是一个整体串，也可能被拆成多段。 */
    static String extractTicket(List<String> protocols) {
        if (protocols == null) {
            return null;
        }
        for (String raw : protocols) {
            for (String part : raw.split(",")) {
                String p = part.trim();
                if (p.startsWith(WsTicketService.SUBPROTOCOL_PREFIX)) {
                    return p.substring(WsTicketService.SUBPROTOCOL_PREFIX.length());
                }
            }
        }
        return null;
    }
}
