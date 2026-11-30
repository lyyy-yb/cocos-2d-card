package com.game.wave2.commercial;

import com.game.biz.AuthService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.gm.GmAuditService;
import com.game.gm.GmAuthService;
import com.game.gm.GmPermission;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商业化接口：商品列表 / 下单 / 模拟发货 / 我的订单（cmd 1230~1233）。
 *
 * <p><b>支付开关默认关</b>（{@code const.payment.enabled=0}）。关闭时
 * {@code products} / {@code order} / {@code mock-pay} 一律 {@code FEATURE_LOCKED}，
 * 客户端据此把整个充值入口藏掉——而不是让玩家点进去再吃一个错。
 *
 * <p><b>幂等位置</b>：下单与发货的 rid 层在服务层
 * （{@link CommercialService#createOrder} / {@link CommercialService#mockPay}），
 * 控制器不再包一层——两层包 rid 会互相踩。
 *
 * <p><b>模拟发货的权限</b>：登录态 + <b>运营令牌</b>两道门（与 {@code mail/send} 同一套过渡鉴权，
 * 阶段 3 GM 系统落地后换成角色 / 权限鉴权）。令牌没配 = 接口完全关闭（默认安全）。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/commercial")
public class CommercialController {

    private final AuthService auth;
    private final CommercialService commercial;
    private final CommercialClaimService claims;
    private final GmAuthService gmAuth;
    private final GmAuditService gmAudit;

    /**
     * 运营令牌（阶段 3 GM 系统前的过渡鉴权）：服务器 .env 注入 GAME_OPS_TOKEN。
     * 为空 = 模拟发货完全关闭（默认安全）；非空 = 请求头 X-Ops-Token 必须完全匹配。
     */
    @Value("${game.ops-token:}")
    private String opsToken;

    public CommercialController(AuthService auth, CommercialService commercial,
                               CommercialClaimService claims,
                               GmAuthService gmAuth, GmAuditService gmAudit) {
        this.auth = auth;
        this.commercial = commercial;
        this.claims = claims;
        this.gmAuth = gmAuth;
        this.gmAudit = gmAudit;
    }

    /** 商品列表（含限购余量与奖励预览）。 */
    @GetMapping("/products")
    public ApiResponse<Map<String, Object>> products(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", commercial.products(s.playerId()));
    }

    /**
     * 下单。请求体 {@code {rid, productId}}。
     *
     * <p>同一 rid 重放返回同一份结果（同个订单号）；
     * 换 rid 再下一个单会生成新订单（那是两笔真实的下单，不是重试）。
     */
    @PostMapping("/order")
    public ApiResponse<Map<String, Object>> order(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = rid(body);
        int productId = intOf(body, "productId", 0);
        if (productId <= 0) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 productId");
        }
        return ApiResponse.ok(rid, commercial.createOrder(s.playerId(), productId, rid));
    }

    /**
     * 模拟发货（管理 / 运营）。请求体 {@code {rid, orderId, playerId?}}。
     *
     * <p>玩家默认由订单决定；带 {@code playerId} 时按它校验（订单不属于该玩家一律当不存在）。
     * 同一 rid 重放返回同一份结果；换 rid 再发一次<b>不会二次发奖</b>（{@code rewarded} 挡）。
     */
    @PostMapping("/mock-pay")
    public ApiResponse<Map<String, Object>> mockPay(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestBody Map<String, Object> body) {
        long started = System.currentTimeMillis();
        GmAuthService.Principal gm = null;
        AuthService.Session s;
        if (gmAuth.mode() == GmAuthService.Mode.ROLE) {
            // 波 6 起由 GM 角色接管（schema-gm.md §5.3）：MOCK_PAY 权限即门，令牌退休。
            gm = gmAuth.authorize(token, null, GmPermission.MOCK_PAY);
            s = new AuthService.Session(gm.accountId(), gm.playerId(), gm.serverId(), token);
        } else {
            if (opsToken == null || opsToken.isBlank()) {
                // 未配置运营令牌 = 模拟发货完全关闭
                throw new BizException(ErrorCode.FORBIDDEN, "模拟发货接口未开放（服务器未配置运营令牌）");
            }
            if (ops == null || !constantTimeEquals(ops, opsToken)) {
                throw new BizException(ErrorCode.FORBIDDEN, "运营令牌无效");
            }
            s = session(token);
        }
        String rid = rid(body);
        String orderId = required(body, "orderId");
        long playerId = longOf(body, "playerId", 0L);
        // amount = 渠道上报的实付金额（分）。不带就不比对（老调用方兼容）；
        // 带了就必须与订单金额一致，否则拒绝发货。
        long amount = longOf(body, "amount", CommercialService.AMOUNT_UNSPECIFIED);

        Map<String, Object> auditParams = new LinkedHashMap<>();
        auditParams.put("playerId", playerId);
        auditParams.put("orderId", orderId);
        auditParams.put("amount", amount);
        auditParams.put("rid", rid);
        try {
            Map<String, Object> data = playerId > 0
                    ? commercial.mockPay(playerId, orderId, amount, rid)
                    : commercial.mockPay(orderId, amount, rid);
            if (gm != null) {
                gmAudit.record(gm, GmPermission.MOCK_PAY, "ORDER", orderId, auditParams,
                        GmAuditService.OK, null, System.currentTimeMillis() - started);
            }
            return ApiResponse.ok(rid, data);
        } catch (BizException e) {
            if (gm != null) {
                gmAudit.record(gm, GmPermission.MOCK_PAY, "ORDER", orderId, auditParams,
                        GmAuditService.REJECTED, e.getMessage(),
                        System.currentTimeMillis() - started);
            }
            throw e;
        }
    }

    /** 我的订单列表。支付关闭时也允许查——客诉与对账都要能查。 */
    @GetMapping("/orders")
    public ApiResponse<Map<String, Object>> orders(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "limit", required = false) Integer limit,
            @RequestParam(name = "offset", required = false) Integer offset) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", commercial.orders(s.playerId(),
                limit == null ? 50 : limit, offset == null ? 0 : offset));
    }

    /**
     * 我的领取权益清单。
     *
     * <p>每行给 {@code {template, refId, tier, dropId, scope, status, reason}}，
     * {@code status} ∈ {@code CLAIMABLE / CLAIMED / LOCKED}；
     * {@code LOCKED} 一定带中文原因（如「未持有有效月卡」「角色等级不足（需 10 级）」）。
     *
     * <p><b>不受支付总开关限制</b>：开关管的是「买」，不是「领已买的」。
     * 开关关着时月卡玩家照样要能领每日礼包，否则就是收了钱不给货。
     */
    @GetMapping("/benefits")
    public ApiResponse<Map<String, Object>> benefits(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", claims.benefits(s.playerId()));
    }

    /**
     * 领取一份权益。请求体 {@code {template, tier?, refId?, rid}}。
     *
     * <p><b>tier</b>：{@code FUND_TIER} 必填（要领哪一档）；{@code VIP_BENEFIT} 多档时用它指定
     * 需要的那一档（值等于该档的 VIP 等级）；其它模板不需要。
     * <p><b>refId</b>：可选，同一模板有多行时指定是哪一行（例如限时礼包的哪一期）。
     *
     * <p>同一个 rid 重放返回同一份结果（资产只发一次）；
     * 换 rid 再领同一份权益会拿到「已领取」，<b>不会二次发奖</b>。
     */
    @PostMapping("/claim")
    public ApiResponse<Map<String, Object>> claim(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = rid(body);
        String template = required(body, "template");
        int tier = intOf(body, "tier", 0);
        int refId = intOf(body, "refId", 0);
        return ApiResponse.ok(rid, claims.claim(s.playerId(), template, tier, refId, rid));
    }

    // ---------------------------------------------------------------- 内部

    private AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }

    private static String rid(Map<String, Object> body) {
        Object v = body == null ? null : body.get("rid");
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 rid");
        }
        return String.valueOf(v).trim();
    }

    private static String required(Map<String, Object> body, String key) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + key);
        }
        return String.valueOf(v).trim();
    }

    private static int intOf(Map<String, Object> body, String key, int fallback) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            return fallback;
        }
        try {
            return Integer.parseInt(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, key + " 必须是整数，实际 " + v);
        }
    }

    private static long longOf(Map<String, Object> body, String key, long fallback) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            return fallback;
        }
        try {
            return Long.parseLong(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, key + " 必须是整数，实际 " + v);
        }
    }

    /** 常量时间比较，避免按字节短路泄漏令牌长度 / 前缀。 */
    private static boolean constantTimeEquals(String a, String b) {
        if (a.length() != b.length()) {
            return false;
        }
        int diff = 0;
        for (int i = 0; i < a.length(); i++) {
            diff |= a.charAt(i) ^ b.charAt(i);
        }
        return diff == 0;
    }
}
