package com.game.wave5;

import com.game.common.ApiResponse;
import com.game.common.ErrorCode;
import com.game.ws.WsCmd;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 聊天接口（波 5，schema-chat-friends.md §5.1）：发送 / 历史。
 *
 * <p>响应统一 ApiResponse 外壳 + rid 透传；发送成功后由网关层把消息推给同服在线玩家
 * （PUSH_CHAT_MESSAGE 10030），客户端也可以轮询 history。
 */
@RestController
@RequestMapping("/api/chat")
public class ChatController {

    private final com.game.biz.AuthService auth;
    private final ChatService chat;
    private final com.game.config.SharedConfig config;

    public ChatController(com.game.biz.AuthService auth, ChatService chat,
                          com.game.config.SharedConfig config) {
        this.auth = auth;
        this.chat = chat;
        this.config = config;
    }

    @PostMapping("/send")
    public ApiResponse<Map<String, Object>> send(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        com.game.biz.AuthService.Session s = session(token);
        String channel = str(body.getOrDefault("channel", "WORLD"));
        String content = str(body.get("content"));
        Long target = body.get("targetPlayerId") instanceof Number n ? n.longValue() : null;
        ChatService.SendResult r = chat.send(s.playerId(), s.serverId(), channel, content, target);
        // 同服在线广播：写进响应由网关/客户端处理（MVP 先轮询 history；WS 推送号段已占 10030）
        Map<String, Object> out = new LinkedHashMap<>(r.message());
        out.put("delivered", r.receivers().size());
        return ApiResponse.ok("", out);
    }

    @GetMapping("/history")
    public ApiResponse<Map<String, Object>> history(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "channel", defaultValue = "WORLD") String channel,
            @RequestParam(name = "limit", defaultValue = "50") int limit,
            @RequestParam(name = "targetPlayerId", required = false) Long targetPlayerId) {
        com.game.biz.AuthService.Session s = session(token);
        return ApiResponse.ok("", chat.history(s.playerId(), s.serverId(), channel,
                Math.min(Math.max(limit, 1), 50), targetPlayerId));
    }

    @GetMapping("/private")
    public ApiResponse<Map<String, Object>> privateHistory(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam("targetPlayerId") long targetPlayerId,
            @RequestParam(name = "limit", defaultValue = "50") int limit) {
        com.game.biz.AuthService.Session s = session(token);
        return ApiResponse.ok("", chat.history(s.playerId(), s.serverId(), "PRIVATE",
                Math.min(Math.max(limit, 1), 50), targetPlayerId));
    }

    private com.game.biz.AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new com.game.common.BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }

    private String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }
}
