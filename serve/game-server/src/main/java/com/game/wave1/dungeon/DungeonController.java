package com.game.wave1.dungeon;

import com.game.biz.AuthService;
import com.game.biz.IdempotentService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 日常副本接口（经验 / 金币 / 装备）。
 *
 * <p>幂等口径与主线一致：带资产变动的接口必须带 {@code rid}，
 * 同一 rid 重放拿到的是<b>同一份战报与结算</b>，不会因为弱网重发而多扣一次体力、
 * 多发一次首通奖励；业务失败时必须 release，否则这个 rid 会被永久占住、客户端再也重试不了。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/dungeon")
public class DungeonController {

    /** 幂等记录里的接口标识（排障时能看出这笔 rid 当时打的哪个接口）。 */
    private static final String EP_CHALLENGE = "dungeon.challenge";
    private static final String EP_SWEEP = "dungeon.sweep";

    private final AuthService auth;
    private final IdempotentService idem;
    private final DungeonService dungeon;
    private final IdempotentCodec codec;

    public DungeonController(AuthService auth, IdempotentService idem, DungeonService dungeon,
                             IdempotentCodec codec) {
        this.auth = auth;
        this.idem = idem;
        this.dungeon = dungeon;
        this.codec = codec;
    }

    /**
     * 副本面板：三种副本 + 今日已用次数 / 上限 + 每层是否已首通 + 是否已解锁。
     */
    @GetMapping("/list")
    public ApiResponse<Map<String, Object>> list(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = requireSession(token);
        return ApiResponse.ok("", dungeon.list(s.playerId()));
    }

    /**
     * 挑战一档。请求体：{@code {rid, modeId, level}}。
     *
     * <p>{@code modeId}：11 = 经验、12 = 金币、13 = 装备（内容线冻结口径）；
     * {@code level} 是该副本内的档位号（从 1 开始，对应 dungeon.json 里同 type 的第 N 行）。
     * 失败（打不过）同样返回 code=0，结果在 {@code data.result} 里——
     * 「打输了」不是请求失败，只有参数非法与业务拒绝才是。
     *
     * <p>等级不够（{@code unlockLevel}）返回 {@code 40300 FEATURE_LOCKED}：
     * 客户端据此把按钮置灰，而不是当成一次普通的挑战失败。
     */
    @PostMapping("/challenge")
    public ApiResponse<Map<String, Object>> challenge(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = requireSession(token);
        String rid = requireString(body, "rid");
        int modeId = requireInt(body, "modeId");
        int level = requireInt(body, "level");

        IdempotentService.Claim claim = idem.claim(rid, EP_CHALLENGE, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = dungeon.challenge(s.playerId(), modeId, level, rid);
            idem.complete(rid, EP_CHALLENGE, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, EP_CHALLENGE, s.playerId());
            throw e;
        }
    }

    /**
     * 扫荡一档。请求体：{@code {rid, dungeonId, times}}。
     *
     * <p>{@code dungeonId} 是权威表里的行 id（101 / 201 / 301 …），不是 modeId + 档号：
     * 客户端列表里拿到什么就传什么，少一次"档号 → 行 id"的换算，就少一处对不上的可能。
     *
     * <p>前置与代价：这一档必须已通关（没通关过会被拒，提示先去打一次）；
     * 体力一次扣齐 {@code times × stamina}，掉落一次发齐（只发常规奖励，首通奖励不发）。
     * 不产生战报，但今日次数照扣——扫荡绕不过每日次数上限。
     *
     * <p>幂等口径与挑战一致：同一 rid 重放拿到同一份结算，不会重复扣体力、重复发奖。
     */
    @PostMapping("/sweep")
    public ApiResponse<Map<String, Object>> sweep(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = requireSession(token);
        String rid = requireString(body, "rid");
        int dungeonId = requireInt(body, "dungeonId");
        int times = requireInt(body, "times");

        IdempotentService.Claim claim = idem.claim(rid, EP_SWEEP, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = dungeon.sweep(s.playerId(), dungeonId, times, rid);
            idem.complete(rid, EP_SWEEP, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, EP_SWEEP, s.playerId());
            throw e;
        }
    }

    private AuthService.Session requireSession(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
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
