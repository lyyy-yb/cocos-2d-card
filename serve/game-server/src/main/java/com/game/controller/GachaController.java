package com.game.controller;

import com.game.biz.AuthService;
import com.game.biz.GachaService;
import com.game.biz.IdempotentService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/** 抽卡接口：卡池与公示概率 / 单抽十连。 */
@Profile("!local")
@RestController
public class GachaController {

    private static final String EP_DRAW = "gacha.draw";

    private final AuthService auth;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final GachaService gacha;

    public GachaController(AuthService auth, IdempotentService idem, IdempotentCodec codec, GachaService gacha) {
        this.auth = auth;
        this.idem = idem;
        this.codec = codec;
        this.gacha = gacha;
    }

    @GetMapping("/api/gacha/pools")
    public ApiResponse<List<Map<String, Object>>> pools(@RequestHeader(name = "X-Auth-Token", required = false) String token) {
        return ApiResponse.ok("", gacha.pools(session(token).playerId()));
    }

    /**
     * 抽卡。请求体 {@code {rid, poolId, count}}，count 为 1 或 10。
     * 同 rid 重放返回同一批结果——网络超时重发不会再扣一次元宝、再抽一次。
     */
    @PostMapping("/api/gacha/draw")
    public ApiResponse<Map<String, Object>> draw(@RequestHeader(name = "X-Auth-Token", required = false) String token,
                                                @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        Object rid = body == null ? null : body.get("rid");
        Object pool = body == null ? null : body.get("poolId");
        Object count = body == null ? null : body.get("count");
        if (rid == null || String.valueOf(rid).isBlank() || !(pool instanceof Number) || !(count instanceof Number)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "需要 rid、数字 poolId 与 count");
        }
        String r = String.valueOf(rid);
        IdempotentService.Claim claim = idem.claim(r, EP_DRAW, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(r, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = gacha.draw(s.playerId(), ((Number) pool).intValue(),
                    ((Number) count).intValue(), r);
            idem.complete(r, EP_DRAW, s.playerId(), codec.write(data));
            return ApiResponse.ok(r, data);
        } catch (RuntimeException e) {
            idem.release(r, EP_DRAW, s.playerId());
            throw e;
        }
    }

    private AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }
}
