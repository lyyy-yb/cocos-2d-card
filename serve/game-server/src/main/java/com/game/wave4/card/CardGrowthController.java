package com.game.wave4.card;

import com.game.biz.AuthService;
import com.game.biz.IdempotentService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 卡牌养成接口：成长预览 / 升星 / 突破 / 碎片合成 / 分解 / 锁定。
 *
 * <p>契约见 {@code doc/contracts/schema-card-growth.md}。
 *
 * <p><b>幂等写法与 {@code CardController.upgrade} 同款</b>：
 * rid 由客户端带，{@link IdempotentService} 在外层占位，业务成功后缓存响应体，
 * 失败时释放 rid 让客户端能重试。
 */
@Profile("!local")
@RestController
public class CardGrowthController {

    private static final String EP_STAR = "card.star";
    private static final String EP_BREAKTHROUGH = "card.breakthrough";
    private static final String EP_COMPOSE = "card.compose";
    private static final String EP_DECOMPOSE = "card.decompose";
    private static final String EP_LOCK = "card.lock";

    private final AuthService auth;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final CardGrowthService cards;

    public CardGrowthController(AuthService auth, IdempotentService idem, IdempotentCodec codec,
                                CardGrowthService cards) {
        this.auth = auth;
        this.idem = idem;
        this.codec = codec;
        this.cards = cards;
    }

    /** 成长预览：当前星级/阶数、下一档消耗、碎片持有、分解产出。 */
    @GetMapping("/api/card/growth")
    public ApiResponse<Map<String, Object>> growth(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam("cardUid") long cardUid) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", cards.preview(s.playerId(), cardUid));
    }

    /** 升 1 星。请求体 {rid, cardUid}。 */
    @PostMapping("/api/card/star")
    public ApiResponse<Map<String, Object>> star(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = requireRid(body);
        long cardUid = requireCardUid(body);
        return write(s, rid, EP_STAR, () -> cards.star(s.playerId(), cardUid, rid));
    }

    /** 突破 1 阶。请求体 {rid, cardUid}。 */
    @PostMapping("/api/card/breakthrough")
    public ApiResponse<Map<String, Object>> breakthrough(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = requireRid(body);
        long cardUid = requireCardUid(body);
        return write(s, rid, EP_BREAKTHROUGH, () -> cards.breakthrough(s.playerId(), cardUid, rid));
    }

    /** 碎片合成 1 张新卡。请求体 {rid, roleId}。 */
    @PostMapping("/api/card/compose")
    public ApiResponse<Map<String, Object>> compose(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = requireRid(body);
        Object roleId = body == null ? null : body.get("roleId");
        if (!(roleId instanceof Number)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "需要 rid 与数字 roleId");
        }
        return write(s, rid, EP_COMPOSE, () -> cards.compose(s.playerId(), ((Number) roleId).intValue(), rid));
    }

    /** 分解 1 张卡。请求体 {rid, cardUid}。 */
    @PostMapping("/api/card/decompose")
    public ApiResponse<Map<String, Object>> decompose(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = requireRid(body);
        long cardUid = requireCardUid(body);
        return write(s, rid, EP_DECOMPOSE, () -> cards.decompose(s.playerId(), cardUid, rid));
    }

    /** 锁定 / 解锁。请求体 {rid, cardUid, locked}。 */
    @PostMapping("/api/card/lock")
    public ApiResponse<Map<String, Object>> lock(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = requireRid(body);
        long cardUid = requireCardUid(body);
        Object locked = body == null ? null : body.get("locked");
        if (!(locked instanceof Boolean)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "需要 rid、cardUid 与布尔 locked");
        }
        return write(s, rid, EP_LOCK, () -> cards.lock(s.playerId(), cardUid, (Boolean) locked, rid));
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 统一的写接口包装：占 rid → 执行业务 → 缓存响应；失败释放 rid。
     *
     * <p>抽成一个方法而不是每个接口抄一遍：幂等这套写法一旦有一处漏掉 release，
     * 那个 rid 会被永久占住，客户端再也重试不了——而症状是「偶发某操作只能做一次」。
     */
    private ApiResponse<Map<String, Object>> write(AuthService.Session s, String rid, String endpoint,
                                                   Supplier<Map<String, Object>> action) {
        IdempotentService.Claim claim = idem.claim(rid, endpoint, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = action.get();
            idem.complete(rid, endpoint, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, endpoint, s.playerId());
            throw e;
        }
    }

    private String requireRid(Map<String, Object> body) {
        Object rid = body == null ? null : body.get("rid");
        if (rid == null || String.valueOf(rid).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "需要 rid（带资产变动的接口必须带 rid）");
        }
        return String.valueOf(rid);
    }

    private long requireCardUid(Map<String, Object> body) {
        Object uid = body == null ? null : body.get("cardUid");
        if (!(uid instanceof Number)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "需要数字 cardUid");
        }
        return ((Number) uid).longValue();
    }

    private AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }
}