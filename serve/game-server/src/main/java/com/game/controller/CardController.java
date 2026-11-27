package com.game.controller;

import com.game.biz.AuthService;
import com.game.biz.CardService;
import com.game.biz.IdempotentService;
import com.game.biz.PlayerInitService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/**
 * 卡牌养成接口：卡牌列表（带下一级花费）/ 升级。
 *
 * <p>花费由服务端给出：养成数值客户端一律不自算（M2 验收"无一处客户端自算"）。
 */
@Profile("!local")
@RestController
public class CardController {

    private static final String EP_UPGRADE = "card.upgrade";

    private final AuthService auth;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final CardService cards;
    private final PlayerInitService players;

    public CardController(AuthService auth, IdempotentService idem, IdempotentCodec codec,
                          CardService cards, PlayerInitService players) {
        this.auth = auth;
        this.idem = idem;
        this.codec = codec;
        this.cards = cards;
        this.players = players;
    }

    @GetMapping("/api/card/list")
    public ApiResponse<List<Map<String, Object>>> list(@RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = session(token);
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> row : players.cardsOf(s.playerId())) {
            Map<String, Object> m = new LinkedHashMap<>(row);
            m.put("upgradeCost", cards.upgradeCost(((Number) row.get("level")).intValue()));
            out.add(m);
        }
        return ApiResponse.ok("", out);
    }

    /** 升 1 级。请求体 {@code {rid, cardUid}}；同 rid 重放返回同一结果，不会重复扣银两。 */
    @PostMapping("/api/card/upgrade")
    public ApiResponse<Map<String, Object>> upgrade(@RequestHeader(name = "X-Auth-Token", required = false) String token,
                                                   @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        Object rid = body == null ? null : body.get("rid");
        Object uid = body == null ? null : body.get("cardUid");
        if (rid == null || String.valueOf(rid).isBlank() || !(uid instanceof Number)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "需要 rid 与数字 cardUid");
        }
        String r = String.valueOf(rid);
        IdempotentService.Claim claim = idem.claim(r, EP_UPGRADE, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(r, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = cards.upgrade(s.playerId(), ((Number) uid).longValue(), r);
            idem.complete(r, EP_UPGRADE, s.playerId(), codec.write(data));
            return ApiResponse.ok(r, data);
        } catch (RuntimeException e) {
            idem.release(r, EP_UPGRADE, s.playerId());
            throw e;
        }
    }

    private AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }
}
