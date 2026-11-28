package com.game.controller;

import com.game.biz.AuthService;
import com.game.biz.BattleReportService;
import com.game.biz.BattleService;
import com.game.biz.IdempotentService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import com.game.config.ConfigVersionGuard;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 主线推关接口：挑战关卡（返回完整战报）/ 关卡列表与进度。
 */
@Profile("!local")
@RestController
public class BattleController {

    private static final String EP_CHALLENGE = "battle.challenge";
    private static final String EP_SWEEP = "battle.sweep";

    private final AuthService auth;
    private final IdempotentService idem;
    private final BattleService battle;
    private final BattleReportService battleReports;
    private final IdempotentCodec codec;
    private final ConfigVersionGuard versionGuard;

    public BattleController(AuthService auth, IdempotentService idem, BattleService battle,
                            BattleReportService battleReports,
                            IdempotentCodec codec, ConfigVersionGuard versionGuard) {
        this.auth = auth;
        this.idem = idem;
        this.battle = battle;
        this.battleReports = battleReports;
        this.codec = codec;
        this.versionGuard = versionGuard;
    }

    /**
     * 挑战关卡。请求体：{@code {rid, stageId, configVersion}}。带 rid 走幂等：网络重试拿到的是<b>同一份战报与结算</b>，
     * 不会因为重发而多扣一次体力、多发一次首通奖励。
     */
    @PostMapping("/api/battle/challenge")
    public ApiResponse<Map<String, Object>> challenge(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        // 铁律 6：配置版本不一致就不开打。客户端拿旧表播新战报，飘字与技能名会对不上，
        // 而 checksum 仍然能过（它只校验事件流）——这一关必须在服务端挡
        versionGuard.check(body == null || body.get("configVersion") == null
                ? null : String.valueOf(body.get("configVersion")));
        String rid = requireString(body, "rid");
        int stageId = requireInt(body, "stageId");

        IdempotentService.Claim claim = idem.claim(rid, EP_CHALLENGE, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = battle.challenge(s.playerId(), stageId, rid);
            idem.complete(rid, EP_CHALLENGE, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, EP_CHALLENGE, s.playerId());
            throw e;
        }
    }

    /** 扫荡。请求体 {@code {rid, stageId, times}}；同 rid 重放返回同一结果，不会重复扣体力、重复发奖。 */
    @PostMapping("/api/battle/sweep")
    public ApiResponse<Map<String, Object>> sweep(@RequestHeader(name = "X-Auth-Token", required = false) String token,
                                                 @RequestBody Map<String, Object> body) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        String rid = requireString(body, "rid");
        int stageId = requireInt(body, "stageId");
        int times = requireInt(body, "times");
        IdempotentService.Claim claim = idem.claim(rid, EP_SWEEP, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = battle.sweep(s.playerId(), stageId, times, rid);
            idem.complete(rid, EP_SWEEP, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, EP_SWEEP, s.playerId());
            throw e;
        }
    }

    /**
     * 按 battle_id 取回完整战报（REST 版；WS 走 cmd 1071）。
     *
     * <p>回的是**扁平**战报：它是 checksum 的计算源，客户端复算与回放都以它为准。
     * 只能查自己的战报——查别人的与查不存在的返回同一个错误码，
     * 不让攻击者用错误码区分「存在但不属于我」和「根本不存在」。
     */
    @GetMapping("/api/battle/report")
    public ApiResponse<Map<String, Object>> replay(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "battleId", required = false) String battleId) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        if (battleId == null || battleId.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 battleId");
        }
        Map<String, Object> report = battleReports.find(s.playerId(), battleId);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("report", report);
        return ApiResponse.ok("", data);
    }

    /** 本玩家最近 N 场战斗的元信息列表（REST 版；WS 走 cmd 1072）。不含完整战报。 */
    @GetMapping("/api/battle/reports")
    public ApiResponse<Map<String, Object>> recent(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "limit", required = false, defaultValue = "10") int limit) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("items", battleReports.recent(s.playerId(), limit));
        return ApiResponse.ok("", data);
    }

    /** 关卡列表：推关顺序 + 已通关 / 可挑战。 */
    @GetMapping("/api/stage/list")
    public ApiResponse<Map<String, Object>> stages(@RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        List<Map<String, Object>> list = battle.stageList(s.playerId());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("stages", list);
        return ApiResponse.ok("", data);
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
