package com.game.ws;

import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import java.util.Iterator;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;

/**
 * WS 握手票据：短时效、一次性。
 *
 * <p><b>为什么不是直接把会话 token 交给浏览器</b>：
 * 浏览器的 WebSocket 握手不能自定义请求头，能带凭据的地方只有 URL / Cookie / 子协议。
 * 长效 token 进 URL = 进 access log = 进浏览器历史 = 拿到日志的人就能登号。
 *
 * <p><b>票据怎么用</b>：客户端先走 HTTPS（带 X-Auth-Token 头）换一张票据，
 * 握手时把票据放在子协议里：
 * {@code Sec-WebSocket-Protocol: sanguo-v1, ticket.<base64url>}。
 * 服务端取出即焚（{@code remove} 是原子的，先到先得），
 * 所以同一张票据被并发用两次时，只有一次能握手成功。
 *
 * <p>票据存内存：多实例部署时需要换成共享存储（Redis / DB），
 * 本期单实例，进程重启后未用的票据作废（重新换一张即可）。
 */
@Service
public class WsTicketService {

    /** 票据前缀：子协议里 {@code ticket.} 开头的那一段才是票据。 */
    public static final String SUBPROTOCOL_PREFIX = "ticket.";

    /** 一张票据：绑定的会话 token 与玩家。 */
    public record Ticket(String token, long playerId, long expiresAtMillis) {
    }

    private final Map<String, Ticket> tickets = new ConcurrentHashMap<>();
    private final SecureRandom random = new SecureRandom();
    private final Clock clock;
    private final WsProperties props;

    public WsTicketService(Clock clock, WsProperties props) {
        this.clock = clock;
        this.props = props;
    }

    /** 签发一张票据。 */
    public String issue(String token, long playerId) {
        byte[] raw = new byte[32];
        random.nextBytes(raw);
        // base64url：字母数字与 - _，正好是子协议名允许的字符集
        String ticket = Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
        long expiresAt = clock.millis() + props.getTicketTtlSeconds() * 1000L;
        tickets.put(ticket, new Ticket(token, playerId, expiresAt));
        purgeExpired();
        return ticket;
    }

    /**
     * 一次性消费票据：取到即焚。
     *
     * @return 票据对应的会话；不存在 / 过期 / 已被别人用掉都返回空
     */
    public Optional<Ticket> consume(String ticket) {
        if (ticket == null || ticket.isBlank()) {
            return Optional.empty();
        }
        // remove 是原子的：并发两次握手，只有一个能拿到票据
        Ticket found = tickets.remove(ticket);
        if (found == null || found.expiresAtMillis() <= clock.millis()) {
            return Optional.empty();
        }
        return Optional.of(found);
    }

    /** 清掉过期票据。票据量很小（每 30 秒才有一批），顺手清就行。 */
    public void purgeExpired() {
        long now = clock.millis();
        Iterator<Map.Entry<String, Ticket>> it = tickets.entrySet().iterator();
        while (it.hasNext()) {
            if (it.next().getValue().expiresAtMillis() <= now) {
                it.remove();
            }
        }
    }
}
