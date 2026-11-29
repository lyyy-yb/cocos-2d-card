package com.game.wave1.signin;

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
import org.springframework.web.bind.annotation.RestController;

/** 签到接口：签到状态 / 领取签到奖励 / 补签昨天。 */
@Profile("!local")
@RestController
public class SigninController {

    private final AuthService auth;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final SigninService signin;

    public SigninController(AuthService auth, IdempotentService idem, IdempotentCodec codec, SigninService signin) {
        this.auth = auth;
        this.idem = idem;
        this.codec = codec;
        this.signin = signin;
    }

    @GetMapping("/api/signin/state")
    public ApiResponse<Map<String, Object>> state(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        return ApiResponse.ok("", signin.state(session(token).playerId()));
    }

    /** 领取签到奖励。请求体 {@code {rid}}；同 rid 重放返回同一份结果，不会签两次。 */
    @PostMapping("/api/signin/claim")
    public ApiResponse<Map<String, Object>> claim(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        return idempotent(body, "signin.claim", s, () -> signin.claim(s.playerId(), rid(body)));
    }

    /**
     * 补签昨天（漏签的那天）。请求体 {@code {rid}}；同 rid 重放返回同一份结果，不会补两次。
     *
     * <p>服务端口径见 {@link SigninService#makeup(long, String)}：
     * 只能补昨天、每日限 1 次、消耗 coin、计入连续签到。
     */
    @PostMapping("/api/signin/makeup")
    public ApiResponse<Map<String, Object>> makeup(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        return idempotent(body, "signin.makeup", s, () -> signin.makeup(s.playerId(), rid(body)));
    }

    private ApiResponse<Map<String, Object>> idempotent(Map<String, Object> body, String endpoint,
                                                        AuthService.Session s,
                                                        Supplier<Map<String, Object>> work) {
        String rid = rid(body);
        IdempotentService.Claim claim = idem.claim(rid, endpoint, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = work.get();
            idem.complete(rid, endpoint, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, endpoint, s.playerId());
            throw e;
        }
    }

    private static String rid(Map<String, Object> body) {
        Object v = body == null ? null : body.get("rid");
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 rid");
        }
        return String.valueOf(v);
    }

    private AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }
}
