package com.game.wave5;

import com.game.common.ApiResponse;
import com.game.common.ErrorCode;
import com.game.biz.IdempotentService;
import com.game.biz.IdempotentService.Claim;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * 好友接口（波 5，schema-chat-friends.md §5.2）：申请/同意/拒绝/删除/拉黑/解除拉黑/搜索/列表。
 * 写接口全走 rid 幂等（与 formation.save 同款两层：rid 在控制器，业务失败 release）。
 */
@RestController
@RequestMapping("/api/friend")
public class FriendController {

    private final com.game.biz.AuthService auth;
    private final FriendService friends;
    private final IdempotentService idem;
    private final JdbcTemplate jdbc;

    public FriendController(com.game.biz.AuthService auth, FriendService friends,
                            IdempotentService idem, JdbcTemplate jdbc) {
        this.auth = auth;
        this.friends = friends;
        this.idem = idem;
        this.jdbc = jdbc;
    }

    @GetMapping("/list")
    public ApiResponse<Map<String, Object>> list(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        return ApiResponse.ok("", friends.list(session(token).playerId()));
    }

    @GetMapping("/requests")
    public ApiResponse<Map<String, Object>> requests(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        return ApiResponse.ok("", friends.requests(session(token).playerId()));
    }

    @GetMapping("/sent")
    public ApiResponse<Map<String, Object>> sent(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        return ApiResponse.ok("", friends.sent(session(token).playerId()));
    }

    @GetMapping("/search")
    public ApiResponse<Map<String, Object>> search(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam("name") String name,
            @RequestParam(name = "serverId", defaultValue = "1") long serverId) {
        return ApiResponse.ok("", friends.search(session(token).playerId(), serverId, name));
    }

    @PostMapping("/request")
    public ApiResponse<Map<String, Object>> request(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        com.game.biz.AuthService.Session s = session(token);
        String rid = requireString(body, "rid");
        Claim claim = idem.claim(rid, "friend.request", s.playerId());
        if (!claim.fresh()) {
            throw new com.game.common.BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            long target = requireLong(body, "targetPlayerId");
            Map<String, Object> data = friends.request(s.playerId(), s.serverId(), target);
            idem.complete(rid, "friend.request", s.playerId(), null);
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, "friend.request", s.playerId());
            throw e;
        }
    }

    @PostMapping("/agree")
    public ApiResponse<Map<String, Object>> agree(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        com.game.biz.AuthService.Session s = session(token);
        String rid = requireString(body, "rid");
        Claim claim = idem.claim(rid, "friend.agree", s.playerId());
        if (!claim.fresh()) {
            throw new com.game.common.BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            long target = requireLong(body, "playerId");
            Map<String, Object> data = friends.agree(s.playerId(), target);
            idem.complete(rid, "friend.agree", s.playerId(), null);
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, "friend.agree", s.playerId());
            throw e;
        }
    }

    @PostMapping("/reject")
    public ApiResponse<Map<String, Object>> reject(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        com.game.biz.AuthService.Session s = session(token);
        friends.reject(s.playerId(), requireLong(body, "playerId"));
        return ApiResponse.ok(str(body.get("rid")), Map.of());
    }

    @PostMapping("/remove")
    public ApiResponse<Map<String, Object>> remove(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        com.game.biz.AuthService.Session s = session(token);
        friends.remove(s.playerId(), requireLong(body, "playerId"));
        return ApiResponse.ok(str(body.get("rid")), Map.of());
    }

    @PostMapping("/block")
    public ApiResponse<Map<String, Object>> block(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        com.game.biz.AuthService.Session s = session(token);
        friends.block(s.playerId(), requireLong(body, "playerId"));
        return ApiResponse.ok(str(body.get("rid")), Map.of());
    }

    @PostMapping("/unblock")
    public ApiResponse<Map<String, Object>> unblock(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        com.game.biz.AuthService.Session s = session(token);
        friends.unblock(s.playerId(), requireLong(body, "playerId"));
        return ApiResponse.ok(str(body.get("rid")), Map.of());
    }

    // ------------------------------------------------------------ 内部

    private com.game.biz.AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new com.game.common.BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }

    private String requireString(Map<String, Object> body, String field) {
        Object o = body.get(field);
        if (o == null || String.valueOf(o).isBlank()) {
            throw new com.game.common.BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + field);
        }
        return String.valueOf(o);
    }

    private String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private long requireLong(Map<String, Object> body, String field) {
        Object o = body.get(field);
        if (o instanceof Number n) {
            return n.longValue();
        }
        if (o instanceof String s && !s.isBlank()) {
            try {
                return Long.parseLong(s);
            } catch (NumberFormatException e) {
                throw new com.game.common.BizException(ErrorCode.PARAM_INVALID,
                        field + " 不是合法数字：" + s);
            }
        }
        throw new com.game.common.BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + field);
    }
}
