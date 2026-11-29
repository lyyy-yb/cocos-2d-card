package com.game.wave1.tower;

import com.game.biz.AuthService;
import com.game.biz.IdempotentService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 试炼塔接口：塔信息 / 挑战当前层。
 *
 * <p>挑战接口带 rid 走幂等：网络重试拿到的是<b>同一份战报与结算</b>，
 * 不会因为重发而多扣一次次数、多发一份奖励。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/tower")
public class TowerController {

    private static final String EP_CHALLENGE = "tower.challenge";

    private final AuthService auth;
    private final IdempotentService idem;
    private final TowerService tower;
    private final IdempotentCodec codec;

    public TowerController(AuthService auth, IdempotentService idem, TowerService tower, IdempotentCodec codec) {
        this.auth = auth;
        this.idem = idem;
        this.tower = tower;
        this.codec = codec;
    }

    /**
     * 塔信息：当前层、历史最高层、今日次数与上限、当前层敌方战力、已通关层数。
     */
    @GetMapping("/info")
    public ApiResponse<Map<String, Object>> info(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        Map<String, Object> data = new LinkedHashMap<>(tower.info(s.playerId()));
        return ApiResponse.ok("", data);
    }

    /**
     * 挑战当前层。请求体：{@code {rid, floor}}。
     *
     * <p>失败必须 release rid：否则这次失败（比如次数用完、阵容没上阵）会把这个 rid
     * 永久占住，客户端重试永远拿不到结果。
     */
    @PostMapping("/challenge")
    public ApiResponse<Map<String, Object>> challenge(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        String rid = requireString(body, "rid");
        int floor = requireInt(body, "floor");

        IdempotentService.Claim claim = idem.claim(rid, EP_CHALLENGE, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = tower.challenge(s.playerId(), floor, rid);
            idem.complete(rid, EP_CHALLENGE, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, EP_CHALLENGE, s.playerId());
            throw e;
        }
    }

    private static String requireString(Map<String, Object> body, String key) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + key);
        }
        return String.valueOf(v);
    }

    /** floor 可能来自 JSON 数字也可能来自字符串，两种都收。 */
    private static int requireInt(Map<String, Object> body, String key) {
        String v = requireString(body, key);
        try {
            return Integer.parseInt(v);
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, "参数 " + key + " 必须是整数，实际 " + v);
        }
    }
}
