package com.game.controller;

import com.game.biz.AuthService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.ws.WsProperties;
import com.game.ws.WsTicketService;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * WS 握手票据签发。
 *
 * <p><b>为什么要有这一步</b>：浏览器的 WebSocket 握手不能自定义请求头，
 * 能带凭据的地方只有 URL / Cookie / 子协议。长效会话 token 进 URL，
 * 就会进 access log、代理日志、浏览器历史——拿到日志的人就能登号。
 * 所以这里换一张**短时效、一次性**的票据，握手时走 {@code Sec-WebSocket-Protocol}。
 *
 * <p>票据走 HTTPS + 请求头（{@code X-Auth-Token}），与其它业务接口一致。
 */
@RestController
public class WsTicketController {

    private final AuthService auth;
    private final WsTicketService tickets;
    private final WsProperties props;

    public WsTicketController(AuthService auth, WsTicketService tickets, WsProperties props) {
        this.auth = auth;
        this.tickets = tickets;
        this.props = props;
    }

    /** 换一张 WS 握手票据。 */
    @PostMapping("/api/ws/ticket")
    public ApiResponse<Map<String, Object>> ticket(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session session = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        String ticket = tickets.issue(token, session.playerId());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("ticket", ticket);
        data.put("expiresIn", (long) props.getTicketTtlSeconds());
        return ApiResponse.ok("", data);
    }
}
