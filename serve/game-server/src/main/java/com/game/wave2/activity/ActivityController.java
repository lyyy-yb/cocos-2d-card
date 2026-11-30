package com.game.wave2.activity;

import com.game.biz.AuthService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 活动接口：活动列表（cmd 1240）/ 活动领奖（cmd 1241）。
 *
 * <p><b>幂等位置</b>：领奖的 rid 层在 {@link ActivityService#claim} 里面
 * （业务失败由服务层 release），控制器不再包一层——两层包 rid 会互相踩。
 *
 * <p><b>列表要能回答客户端的三件事</b>：当前第几天、每档还差多少（progress / goal）、
 * 哪一档现在能领（claimable）——红点就是按 claimable 算的。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/activity")
public class ActivityController {

    private final AuthService auth;
    private final ActivityService activity;

    public ActivityController(AuthService auth, ActivityService activity) {
        this.auth = auth;
        this.activity = activity;
    }

    /** 进行中的活动 + 我的进度。 */
    @GetMapping("/list")
    public ApiResponse<Map<String, Object>> list(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", activity.list(s.playerId()));
    }

    /**
     * 单个类型的活动展示数据（活动页按 type 打开页面）。
     *
     * <p>签到合并后活动页的 SIGNIN 走这里：{@code describe?type=SIGNIN} 的数据源是
     * 波 1 {@code SigninService.state()}（唯一权威），与签到面板同一份状态。
     * 没有进行中的该类型活动报 NOT_FOUND。
     */
    @GetMapping("/describe")
    public ApiResponse<Map<String, Object>> describe(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "type") String type) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", activity.describeByType(s.playerId(), type));
    }

    /**
     * 领奖。请求体 {@code {rid, activityId, target?}}。
     *
     * <p>{@code target} 是第几档（七日 = 第几天）。不传时领「当前可领的那一档」。
     * 同一 rid 重放返回同一份结果；换 rid 再领一次已领过的档位<b>不会二次发奖</b>。
     */
    @PostMapping("/claim")
    public ApiResponse<Map<String, Object>> claim(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = rid(body);
        String activityId = required(body, "activityId");
        Map<String, Object> data = body != null && body.get("target") != null
                ? activity.claim(s.playerId(), activityId, intOf(body, "target", 1), rid)
                : activity.claim(s.playerId(), activityId, rid);
        return ApiResponse.ok(rid, data);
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
}
