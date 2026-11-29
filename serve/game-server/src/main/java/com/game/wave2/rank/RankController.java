package com.game.wave2.rank;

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
 * 排行榜接口：榜列表 / 我的名次 / 按服重建。
 *
 * <p><b>cmd 号段 1210~1212</b>（见 {@code WsCmd} 与 {@code doc/reports/0a-5-cmd-分配表.md}）：
 * <ul>
 *   <li>1210 GET  {@code /api/rank/list} —— 前 N 名 + 我的名次</li>
 *   <li>1211 GET  {@code /api/rank/me} —— 只回我的名次与分数</li>
 *   <li>1212 POST {@code /api/rank/rebuild} —— 按服重建（管理）</li>
 * </ul>
 *
 * <p><b>没有 rid 幂等</b>：这三个接口都不动玩家资产。榜单是只读视图，重建也是幂等的
 * （反复重建得到同一个榜），用 rid 挡重放没有意义，反而让客户端多一次失败重试。
 *
 * <p><b>区服</b>：{@code serverId} 不传时取玩家自己所在的服。查别的服也允许——
 * 榜是公开信息，不存在「越权查榜」的问题。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/rank")
public class RankController {

    private final AuthService auth;
    private final RankService ranks;

    public RankController(AuthService auth, RankService ranks) {
        this.auth = auth;
        this.ranks = ranks;
    }

    /**
     * 榜列表：前 N 名 + 我的名次（cmd 1210）。
     *
     * <p>{@code type} 必填：POWER / LEVEL / TOWER / BOSS_DAMAGE。
     * Boss 伤害榜还要带 {@code bossId}（{@code period} 不传按本周期算）。
     */
    @GetMapping("/list")
    public ApiResponse<Map<String, Object>> list(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "type", required = false) String type,
            @RequestParam(name = "serverId", required = false) Integer serverId,
            @RequestParam(name = "bossId", required = false) Integer bossId,
            @RequestParam(name = "period", required = false) String period) {
        AuthService.Session s = requireSession(token);
        RankType t = RankType.of(type);
        int sid = serverId == null ? (int) s.serverId() : serverId;
        return ApiResponse.ok("", ranks.list(t, sid, RankService.extraOf(t, bossId, period), s.playerId()));
    }

    /**
     * 我的名次与分数（cmd 1211）。
     *
     * <p>不在前 100 名时<b>照样回名次与分数</b>——玩家问「我排第几」时最想要的就是这个数。
     */
    @GetMapping("/me")
    public ApiResponse<Map<String, Object>> me(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "type", required = false) String type,
            @RequestParam(name = "serverId", required = false) Integer serverId,
            @RequestParam(name = "bossId", required = false) Integer bossId,
            @RequestParam(name = "period", required = false) String period) {
        AuthService.Session s = requireSession(token);
        RankType t = RankType.of(type);
        int sid = serverId == null ? (int) s.serverId() : serverId;
        return ApiResponse.ok("", ranks.me(t, sid, RankService.extraOf(t, bossId, period), s.playerId()));
    }

    /**
     * 按服重建榜（cmd 1212，管理）。
     *
     * <p>从 MySQL 全量灌回 Redis。Redis 不可用时<b>跳过</b>（读榜自动降级 MySQL），
     * 不清榜、不删数据。
     *
     * <p><b>权限</b>：本仓库目前没有 GM / 运营角色体系，这里只校验「已登录」。
     * 真正的管理鉴权要等 GM 入口落地后补（见交付报告的遗留项）。
     */
    @PostMapping("/rebuild")
    public ApiResponse<Map<String, Object>> rebuild(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody(required = false) Map<String, Object> body) {
        requireSession(token);
        Map<String, Object> b = body == null ? Map.of() : body;
        RankType t = RankType.of(str(b, "type"));
        int sid = intOf(b, "serverId");
        Integer bossId = intOf(b, "bossId");
        String extra = RankService.extraOf(t, bossId, str(b, "period"));
        return ApiResponse.ok("", ranks.rebuild(t, sid, extra));
    }

    // ---------------------------------------------------------------- 内部

    private AuthService.Session requireSession(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }

    private static String str(Map<String, Object> body, String key) {
        Object v = body.get(key);
        return v == null ? null : String.valueOf(v);
    }

    private static Integer intOf(Map<String, Object> body, String key) {
        Object v = body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            return null;
        }
        if (v instanceof Number n) {
            return n.intValue();
        }
        try {
            return Integer.valueOf(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, "参数 " + key + " 必须是整数，实际 " + v);
        }
    }
}
