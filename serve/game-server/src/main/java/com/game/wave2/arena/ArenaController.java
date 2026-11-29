package com.game.wave2.arena;

import com.game.biz.AuthService;
import com.game.biz.IdempotentService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 擂台接口：擂台信息 / 候选对手 / 挑战 / 挑战记录 / 赛季积分榜。
 *
 * <p>挑战接口带 rid 走幂等（端点标签 {@code arena.challenge}）：网络重试拿到的是
 * <b>同一份战报与结算</b>，不会因为重发而多扣一次次数、多发一份奖励。
 *
 * <p>业务失败必须 release rid：否则这次失败（次数用完、对手没布阵）会把这个 rid
 * 永久占住，客户端重试永远拿不到结果。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/arena")
public class ArenaController {

    /** 幂等端点标签。 */
    private static final String EP_CHALLENGE = "arena.challenge";

    private final AuthService auth;
    private final IdempotentService idem;
    private final ArenaService arena;
    private final ArenaSeasonService seasons;
    private final IdempotentCodec codec;

    /**
     * 赛季结算开关（默认关）。
     *
     * <p>结算会**给全服玩家发名次奖励**，谁都能调就等于谁都能发奖——
     * 所以它默认是关的，要显式打开才会生效（与波 3「支付开关默认关」同一个思路）。
     */
    @Value("${game.ops.arena-settle-enabled:false}")
    private boolean settleEnabled;

    public ArenaController(AuthService auth, IdempotentService idem,
                           ArenaService arena, ArenaSeasonService seasons,
                           IdempotentCodec codec) {
        this.auth = auth;
        this.idem = idem;
        this.arena = arena;
        this.seasons = seasons;
        this.codec = codec;
    }

    /**
     * 擂台信息：当前赛季、我的积分与名次、今天还剩几次。
     */
    @GetMapping("/info")
    public ApiResponse<Map<String, Object>> info(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        return ApiResponse.ok("", arena.info(s.playerId()));
    }

    /**
     * 候选对手：同服战力在区间内的真人 + 机器人填充。
     */
    @GetMapping("/opponents")
    public ApiResponse<Map<String, Object>> opponents(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        return ApiResponse.ok("", arena.opponents(s.playerId()));
    }

    /**
     * 挑战。请求体：{@code {rid, defenderId}}。
     *
     * <p>{@code defenderId} 为负数表示机器人（{@code -(档号 + 1)}），正数是玩家 id。
     */
    @PostMapping("/challenge")
    public ApiResponse<Map<String, Object>> challenge(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        String rid = requireString(body, "rid");
        long defenderId = requireLong(body, "defenderId");

        IdempotentService.Claim claim = idem.claim(rid, EP_CHALLENGE, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = arena.challenge(s.playerId(), defenderId, rid);
            idem.complete(rid, EP_CHALLENGE, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, EP_CHALLENGE, s.playerId());
            throw e;
        }
    }

    /**
     * 我的挑战记录。
     */
    @GetMapping("/records")
    public ApiResponse<Map<String, Object>> records(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        return ApiResponse.ok("", arena.records(s.playerId(), 20));
    }

    /**
     * 赛季积分榜：前 N 名 + 我的名次。
     */
    @GetMapping("/rank")
    public ApiResponse<Map<String, Object>> rank(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        return ApiResponse.ok("", arena.rank(s.playerId(), 100));
    }

    /**
     * 赛季结算（cmd 1205）：按积分名次发赛季奖励。
     *
     * <p><b>默认关闭</b>（{@code game.ops.arena-settle-enabled=false}）：
     * 结算会给全服玩家发奖，谁都能调就等于谁都能发奖。打开前请先定运营鉴权口径。
     *
     * <p>结算本身是幂等的：同一个赛季结算过一次就不会再发（抢 state 状态位 + 同事务发奖）。
     */
    @PostMapping("/settle")
    public ApiResponse<Map<String, Object>> settle(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody(required = false) Map<String, Object> body) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        if (!settleEnabled) {
            throw new BizException(ErrorCode.FEATURE_LOCKED,
                    "赛季结算未开启（game.ops.arena-settle-enabled=false）");
        }
        Map<String, Object> req = body == null ? Map.of() : body;
        Integer seasonId = req.get("seasonId") instanceof Number n ? n.intValue() : null;
        Map<String, Object> out = seasonId == null
                ? seasons.settleCurrentSeason(s.serverId())
                : seasons.settleSeason(s.serverId(), seasonId);
        return ApiResponse.ok("", out);
    }

    private static String requireString(Map<String, Object> body, String key) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + key);
        }
        return String.valueOf(v);
    }

    /**
     * 数字参数。机器人 id 是负数，所以不能用「非负」校验，只拦非数字。
     */
    private static long requireLong(Map<String, Object> body, String key) {
        String v = requireString(body, key);
        try {
            return Long.parseLong(v);
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, "参数 " + key + " 必须是整数，实际 " + v);
        }
    }
}
