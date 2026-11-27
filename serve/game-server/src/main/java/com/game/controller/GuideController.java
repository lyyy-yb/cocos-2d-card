package com.game.controller;

import com.game.biz.AuthService;
import com.game.biz.GuideService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/** 引导接口：功能开放状态与待弹引导 / 标记引导已弹过。 */
@Profile("!local")
@RestController
public class GuideController {

    private final AuthService auth;
    private final GuideService guide;

    public GuideController(AuthService auth, GuideService guide) {
        this.auth = auth;
        this.guide = guide;
    }

    @GetMapping("/api/guide")
    public ApiResponse<Map<String, Object>> state(@RequestHeader(name = "X-Auth-Token", required = false) String token) {
        return ApiResponse.ok("", guide.state(session(token).playerId()));
    }

    /** 标记引导已弹过。请求体 {@code {guideId}}；本身幂等（重复标记无副作用），不需要 rid。 */
    @PostMapping("/api/guide/step")
    public ApiResponse<Map<String, Object>> step(@RequestHeader(name = "X-Auth-Token", required = false) String token,
                                                @RequestBody Map<String, Object> body) {
        Object id = body == null ? null : body.get("guideId");
        if (!(id instanceof Number)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 guideId");
        }
        return ApiResponse.ok("", guide.ack(session(token).playerId(), ((Number) id).intValue()));
    }

    private AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }
}
