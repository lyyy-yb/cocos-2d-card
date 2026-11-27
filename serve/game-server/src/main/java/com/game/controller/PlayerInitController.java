package com.game.controller;

import com.game.biz.AuthService;
import com.game.biz.IdempotentService;
import com.game.biz.PlayerInitService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * S1 接口：玩家初始化（选职业 → 建君主卡 + 赠初始人物卡）与卡牌查询。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/player")
public class PlayerInitController {

    private final AuthService auth;
    private final IdempotentService idem;
    private final PlayerInitService init;
    private final IdempotentCodec codec;

    public PlayerInitController(AuthService auth, IdempotentService idem, PlayerInitService init,
                                IdempotentCodec codec) {
        this.auth = auth;
        this.idem = idem;
        this.init = init;
        this.codec = codec;
    }

    /**
     * 初始化玩家。
     *
     * <p>参数走 JSON body 而不是 query string：{@code rid} 与 {@code camp} 都可能带特殊字符，
     * 塞 URL 里被 {@code &} 截断过一次（见 doc/03 踩坑记录）。
     */
    @PostMapping("/init")
    public ApiResponse<Map<String, Object>> initPlayer(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody(required = false) Map<String, Object> body) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        Map<String, Object> req = body == null ? Map.of() : body;

        String rid = ridOf(req.get("rid"));
        String profession = str(req.get("profession"));
        String camp = str(req.get("camp"));

        IdempotentService.Claim claim = idem.claim(rid, "player.init", s.playerId());
        if (!claim.fresh()) {
            // 上次已完成就原样回放；正在处理中则 cachedResponse 为 null，
            // 这种情况让客户端退避重试，不排队等锁。
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = init.init(s.playerId(), profession, camp);
            idem.complete(rid, "player.init", s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            // 业务失败必须 release，否则这个 rid 会被永久占住、客户端再也重试不了
            idem.release(rid, "player.init", s.playerId());
            throw e;
        }
    }

    /** 卡牌列表。 */
    @PostMapping("/cards")
    public ApiResponse<List<Map<String, Object>>> cards(@RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        return ApiResponse.ok("", init.cardsOf(s.playerId()));
    }

    /** 君主卡；等级与职业由链接卡实时带出。 */
    @GetMapping("/lord")
    public ApiResponse<Map<String, Object>> lord(@RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        return ApiResponse.ok("", init.lordOf(s.playerId()));
    }

    private static String str(Object v) {
        if (v == null) {
            return null;
        }
        String s = String.valueOf(v);
        return s.isBlank() ? null : s;
    }

    private static String ridOf(Object v) {
        String rid = str(v);
        if (rid == null) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "rid 不能为空。带状态变动的接口必须带 rid，否则无法保证幂等");
        }
        return rid;
    }
}