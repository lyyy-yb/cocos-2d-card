package com.game.gm;

import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * GM 接口（schema-gm.md §4，8 个端点）。
 *
 * <p><b>鉴权与审计都收在这一层</b>，业务在 {@link GmService}：
 * 被拒的请求（401 / 403 / 400）进不到业务，如果审计写在业务里，
 * 「谁试图发奖但被拒了」这条最该留的记录就永远不会有（§G9）。
 *
 * <p><b>统一的三段式</b>：鉴权 → 高危二次确认 → 业务 → 落审计。
 * 任何一步抛 {@link BizException} 都在 catch 里补一条 {@code REJECTED} 再往外抛，
 * 由 {@code GlobalExceptionHandler} 转成统一响应。
 *
 * <p><b>HTTP 状态码一律 200</b>：与项目其它接口一致，真正的结果在响应体的 {@code code}
 * 里（40100 / 40302 / 40001）。所谓「401 / 403 / 400」在本文档指业务码语义。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/gm")
public class GmController {

    private final GmAuthService auth;
    private final GmService gm;
    private final GmAuditService audit;

    public GmController(GmAuthService auth, GmService gm, GmAuditService audit) {
        this.auth = auth;
        this.gm = gm;
        this.audit = audit;
    }

    // ---------------------------------------------------------------- 查询

    /** 查玩家：档案 + 资产 + 卡包（PLAYER_QUERY）。 */
    @GetMapping("/player")
    public ApiResponse<Map<String, Object>> player(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestParam(name = "playerId") long playerId) {
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("playerId", playerId);
        return run(token, ops, GmPermission.PLAYER_QUERY, "PLAYER",
                String.valueOf(playerId), params, false, null,
                p -> gm.player(playerId));
    }

    /** 查订单（RECHARGE，只读）。 */
    @GetMapping("/orders")
    public ApiResponse<Map<String, Object>> orders(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestParam(name = "playerId", required = false) Long playerId,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "limit", required = false) Integer limit,
            @RequestParam(name = "offset", required = false) Integer offset) {
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("playerId", playerId);
        params.put("status", status);
        params.put("limit", limit);
        params.put("offset", offset);
        return run(token, ops, GmPermission.RECHARGE, "ORDER",
                playerId == null ? "" : String.valueOf(playerId), params, false, null,
                p -> gm.orders(playerId, status, limit, offset));
    }

    // ---------------------------------------------------------------- 写操作

    /** 给玩家发资产（REWARD，高危）。 */
    @PostMapping("/reward")
    public ApiResponse<Map<String, Object>> reward(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestBody Map<String, Object> body) {
        long playerId = longOf(body, "playerId", 0);
        int dropId = intOf(body, "dropId", 0);
        String reason = optional(body, "reason");
        String rid = rid(body);

        Map<String, Object> params = new LinkedHashMap<>();
        params.put("playerId", playerId);
        params.put("dropId", dropId);
        params.put("reason", reason);
        params.put("rid", rid);
        params.put("confirm", boolOf(body.get("confirm")));

        return run(token, ops, GmPermission.REWARD, "PLAYER", String.valueOf(playerId),
                params, true, rid,
                p -> {
                    if (playerId <= 0) {
                        throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 playerId");
                    }
                    if (dropId <= 0) {
                        throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 dropId");
                    }
                    return gm.reward(p.playerId(), playerId, dropId, reason, rid);
                });
    }

    /** 封号 / 解封（BAN，高危）。 */
    @PostMapping("/ban")
    public ApiResponse<Map<String, Object>> ban(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestBody Map<String, Object> body) {
        long accountId = longOf(body, "accountId", 0);
        Long until = nullableLong(body.get("bannedUntil"));

        Map<String, Object> params = new LinkedHashMap<>();
        params.put("accountId", accountId);
        params.put("bannedUntil", until);
        params.put("confirm", boolOf(body.get("confirm")));

        return run(token, ops, GmPermission.BAN, "ACCOUNT", String.valueOf(accountId),
                params, true, null,
                p -> {
                    if (accountId <= 0) {
                        throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 accountId");
                    }
                    return gm.ban(accountId, until);
                });
    }

    /** 活动开 / 关 / 改状态（ACTIVITY）。 */
    @PostMapping("/activity")
    public ApiResponse<Map<String, Object>> activity(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestBody Map<String, Object> body) {
        String action = optional(body, "action");
        String activityId = required(body, "activityId");
        long serverId = longOf(body, "serverId", 0);
        String type = optional(body, "type");
        Integer configId = nullableInt(body.get("configId"));
        Long startAt = nullableLong(body.get("startAt"));
        Long endAt = nullableLong(body.get("endAt"));
        String paramsJson = optional(body, "paramsJson");
        Integer state = nullableInt(body.get("state"));

        Map<String, Object> params = new LinkedHashMap<>();
        params.put("action", action);
        params.put("activityId", activityId);
        params.put("serverId", serverId);
        params.put("type", type);
        params.put("startAt", startAt);
        params.put("endAt", endAt);
        params.put("state", state);

        return run(token, ops, GmPermission.ACTIVITY, "ACTIVITY", activityId,
                params, false, null,
                p -> {
                    if (serverId <= 0) {
                        throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 serverId");
                    }
                    return gm.activity(action, activityId, serverId, type, configId,
                            startAt, endAt, paramsJson, state);
                });
    }

    /** 发全服公告（ANNOUNCE）。 */
    @PostMapping("/announce")
    public ApiResponse<Map<String, Object>> announce(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestBody Map<String, Object> body) {
        String announceId = required(body, "announceId");
        long serverId = longOf(body, "serverId", 0);
        int titleTerm = intOf(body, "titleTerm", 0);
        int bodyTerm = intOf(body, "bodyTerm", 0);
        int priority = intOf(body, "priority", 0);
        Long startAt = nullableLong(body.get("startAt"));
        Long endAt = nullableLong(body.get("endAt"));

        Map<String, Object> params = new LinkedHashMap<>();
        params.put("announceId", announceId);
        params.put("serverId", serverId);
        params.put("titleTerm", titleTerm);
        params.put("bodyTerm", bodyTerm);
        params.put("priority", priority);
        params.put("startAt", startAt);
        params.put("endAt", endAt);

        return run(token, ops, GmPermission.ANNOUNCE, "ACTIVITY", announceId,
                params, false, null,
                p -> {
                    if (serverId <= 0) {
                        throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 serverId");
                    }
                    return gm.announce(announceId, serverId, titleTerm, bodyTerm, priority,
                            startAt, endAt);
                });
    }

    /**
     * 发邮件（MAIL）。
     *
     * <p>{@code playerId=0} 是全服广播。全服 + 带附件时额外要求 {@code confirm=true}——
     * 契约 §G12 把「发全服奖」列进了二次确认，而这正是它最常见的形态。
     */
    @PostMapping("/mail")
    public ApiResponse<Map<String, Object>> mail(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestBody Map<String, Object> body) {
        long playerId = longOf(body, "playerId", 0);
        long serverId = longOf(body, "serverId", 0);
        int titleTerm = intOf(body, "titleTerm", 0);
        int bodyTerm = intOf(body, "bodyTerm", 0);
        int dropId = intOf(body, "dropId", 0);
        Long expireAt = nullableLong(body.get("expireAt"));
        String mailId = optional(body, "mailId");
        boolean confirm = boolOf(body.get("confirm"));

        Map<String, Object> params = new LinkedHashMap<>();
        params.put("playerId", playerId);
        params.put("serverId", serverId);
        params.put("titleTerm", titleTerm);
        params.put("bodyTerm", bodyTerm);
        params.put("dropId", dropId);
        params.put("expireAt", expireAt);
        params.put("mailId", mailId);
        params.put("confirm", confirm);

        boolean massWithPrize = playerId == 0 && dropId > 0;
        return run(token, ops, GmPermission.MAIL, "MAIL", mailId, params, massWithPrize, null,
                p -> {
                    if (serverId <= 0) {
                        throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 serverId");
                    }
                    return gm.mail(playerId, serverId, titleTerm, bodyTerm, dropId,
                            expireAt, mailId);
                });
    }

    /** 模拟发货（MOCK_PAY，高危）。 */
    @PostMapping("/mock-pay")
    public ApiResponse<Map<String, Object>> mockPay(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestBody Map<String, Object> body) {
        long playerId = longOf(body, "playerId", 0);
        String orderId = required(body, "orderId");
        Long amount = nullableLong(body.get("amount"));
        String rid = rid(body);

        Map<String, Object> params = new LinkedHashMap<>();
        params.put("playerId", playerId);
        params.put("orderId", orderId);
        params.put("amount", amount);
        params.put("rid", rid);
        params.put("confirm", boolOf(body.get("confirm")));

        return run(token, ops, GmPermission.MOCK_PAY, "ORDER", orderId,
                params, true, rid,
                p -> {
                    if (playerId <= 0) {
                        throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 playerId");
                    }
                    return gm.mockPay(playerId, orderId, amount, rid);
                });
    }

    // ---------------------------------------------------------------- 统一流程

    /**
     * 鉴权 → 高危确认 → 业务 → 审计。
     *
     * @param requireConfirm 是否要求 {@code confirm=true}
     * @param rid            幂等键（回包原样带回；无则空串）
     */
    private <T> ApiResponse<T> run(String token, String ops, GmPermission perm,
                                   String targetType, String targetId,
                                   Map<String, Object> params, boolean requireConfirm, String rid,
                                   Function<GmAuthService.Principal, T> body) {
        long started = System.currentTimeMillis();
        GmAuthService.Principal principal = null;
        try {
            principal = auth.authorize(token, ops, perm);
            if (requireConfirm && !truthy(params.get("confirm"))) {
                throw new BizException(ErrorCode.PARAM_INVALID,
                        "高危操作必须带 confirm=true（" + perm.name() + "）");
            }
            T data = body.apply(principal);
            audit.record(principal, perm, targetType, targetId, params,
                    GmAuditService.OK, null, System.currentTimeMillis() - started);
            return ApiResponse.ok(rid == null ? "" : rid, data);
        } catch (BizException e) {
            audit.record(actorOf(principal, token), perm, targetType, targetId, params,
                    GmAuditService.REJECTED, e.getMessage(), System.currentTimeMillis() - started);
            throw e;
        } catch (RuntimeException e) {
            audit.record(actorOf(principal, token), perm, targetType, targetId, params,
                    GmAuditService.ERROR, e.toString(), System.currentTimeMillis() - started);
            throw e;
        }
    }

    /**
     * 失败路径上补 actor：鉴权就挂了的时候 {@code principal} 是 null，
     * 但「谁登录着、想干什么」比「有个匿名请求被拒了」有用得多。
     */
    private GmAuthService.Principal actorOf(GmAuthService.Principal principal, String token) {
        if (principal != null) {
            return principal;
        }
        return auth.peek(token).orElse(null);
    }

    // ---------------------------------------------------------------- 解析

    private static boolean truthy(Object v) {
        if (v instanceof Boolean b) {
            return b;
        }
        if (v instanceof Number n) {
            return n.intValue() != 0;
        }
        return v != null && "true".equalsIgnoreCase(String.valueOf(v).trim());
    }

    private static boolean boolOf(Object v) {
        return truthy(v);
    }

    private static String rid(Map<String, Object> body) {
        Object v = body == null ? null : body.get("rid");
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 rid");
        }
        return String.valueOf(v).trim();
    }

    private static String required(Map<String, Object> body, String key) {
        String v = optional(body, key);
        if (v.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + key);
        }
        return v;
    }

    private static String optional(Map<String, Object> body, String key) {
        Object v = body == null ? null : body.get(key);
        return v == null ? "" : String.valueOf(v).trim();
    }

    private static int intOf(Map<String, Object> body, String key, int fallback) {
        Integer v = nullableInt(body == null ? null : body.get(key));
        return v == null ? fallback : v;
    }

    private static long longOf(Map<String, Object> body, String key, long fallback) {
        Long v = nullableLong(body == null ? null : body.get(key));
        return v == null ? fallback : v;
    }

    private static Integer nullableInt(Object v) {
        if (v == null || String.valueOf(v).isBlank()) {
            return null;
        }
        try {
            return Integer.parseInt(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, "参数必须是整数，实际 " + v);
        }
    }

    private static Long nullableLong(Object v) {
        if (v == null || String.valueOf(v).isBlank()) {
            return null;
        }
        try {
            return Long.parseLong(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, "参数必须是整数，实际 " + v);
        }
    }

    /** 供测试断言权限矩阵用。 */
    static Optional<GmPermission> permissionOf(String key) {
        return GmPermission.of(key);
    }
}
