package com.game.wave1.worldboss;

import com.game.biz.AuthService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.ConfigVersionGuard;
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
 * 世界 Boss 接口：列表 + 排行 / 挑战。
 *
 * <p>幂等放在服务层（{@link WorldBossService#challenge}），
 * 这里只负责鉴权、参数校验与响应外壳——理由见服务类注释：
 * 幂等要挡住所有调用方，不能只挡住走这个控制器的调用方。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/worldboss")
public class WorldBossController {

    private final AuthService auth;
    private final WorldBossService worldBoss;
    private final ConfigVersionGuard versionGuard;

    public WorldBossController(AuthService auth, WorldBossService worldBoss,
                               ConfigVersionGuard versionGuard) {
        this.auth = auth;
        this.worldBoss = worldBoss;
        this.versionGuard = versionGuard;
    }

    /**
     * 世界 Boss 列表：每个 Boss 的本周剩余次数与本周累计伤害，加全服伤害排行前 20。
     *
     * <p>可选参数 {@code bossId}：传了就只看这个 Boss（排行也只算这个 Boss），
     * 不传就是全部 Boss 合计的全服排行。
     */
    @GetMapping("/list")
    public ApiResponse<Map<String, Object>> list(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "bossId", required = false) Integer bossId) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        return ApiResponse.ok("", worldBoss.list(s.playerId(), bossId));
    }

    /**
     * 挑战世界 Boss。请求体：{@code {rid, bossId, configVersion}}。
     *
     * <p>带 rid 走幂等：弱网重发拿到的是<b>同一份战报与结算</b>，
     * 不会重复累计伤害、不会重复发奖。
     */
    @PostMapping("/challenge")
    public ApiResponse<Map<String, Object>> challenge(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody(required = false) Map<String, Object> body) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        // 铁律 6：配置版本不一致就不开打。客户端拿旧表播新战报，飘字与技能名会对不上，
        // 而 checksum 仍然能过（它只校验事件流）——这一关必须在服务端挡
        versionGuard.check(body == null || body.get("configVersion") == null
                ? null : String.valueOf(body.get("configVersion")));
        String rid = requireString(body, "rid");
        int bossId = requireInt(body, "bossId");
        return ApiResponse.ok(rid, worldBoss.challenge(s.playerId(), rid, bossId));
    }

    private static String requireString(Map<String, Object> body, String key) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + key);
        }
        return String.valueOf(v);
    }

    private static int requireInt(Map<String, Object> body, String key) {
        String v = requireString(body, key);
        try {
            return Integer.parseInt(v);
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, "参数 " + key + " 必须是整数，实际 " + v);
        }
    }
}
