package com.game.wave4.equip;

import com.game.biz.AuthService;
import com.game.biz.IdempotentService;
import com.game.biz.LineupService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 装备接口：列表 / 穿戴 / 卸下 / 强化 / 单卡预览。
 *
 * <p>契约见 {@code doc/contracts/schema-equipment.md}。
 *
 * <p><b>战力刷新放在这里而不是 Service 里</b>：
 * {@code LineupService} 要读装备加成算属性，{@code EquipmentService} 若再反过来调
 * {@code LineupService} 刷新战力，就成了循环依赖。
 * 所以 Service 只管数据，刷新战力由 Controller 收口（它两个都能拿）。
 */
@Profile("!local")
@RestController
public class EquipmentController {

    private static final String EP_EQUIP = "equip.equip";
    private static final String EP_UNEQUIP = "equip.unequip";
    private static final String EP_ENHANCE = "equip.enhance";

    private final AuthService auth;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final EquipmentService equips;
    private final LineupService lineups;

    public EquipmentController(AuthService auth, IdempotentService idem, IdempotentCodec codec,
                               EquipmentService equips, LineupService lineups) {
        this.auth = auth;
        this.idem = idem;
        this.codec = codec;
        this.equips = equips;
        this.lineups = lineups;
    }

    /** 我的装备实例列表。 */
    @GetMapping("/api/equip/list")
    public ApiResponse<List<Map<String, Object>>> list(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", equips.listOf(s.playerId()));
    }

    /** 某张卡的装备预览。 */
    @GetMapping("/api/equip/card")
    public ApiResponse<Map<String, Object>> card(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam("cardUid") long cardUid) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", equips.preview(s.playerId(), cardUid));
    }

    /** 穿戴。请求体 {rid, equipUid, cardUid}。 */
    @PostMapping("/api/equip/equip")
    public ApiResponse<Map<String, Object>> equip(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = requireRid(body);
        long equipUid = requireLong(body, "equipUid");
        long cardUid = requireLong(body, "cardUid");
        return write(s, rid, EP_EQUIP, () -> {
            Map<String, Object> data = equips.equip(s.playerId(), equipUid, cardUid, rid);
            data.put("power", lineups.refreshPlayerPower(s.playerId()));
            return data;
        });
    }

    /** 卸下。请求体 {rid, equipUid}。 */
    @PostMapping("/api/equip/unequip")
    public ApiResponse<Map<String, Object>> unequip(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = requireRid(body);
        long equipUid = requireLong(body, "equipUid");
        return write(s, rid, EP_UNEQUIP, () -> {
            Map<String, Object> data = equips.unequip(s.playerId(), equipUid, rid);
            data.put("power", lineups.refreshPlayerPower(s.playerId()));
            return data;
        });
    }

    /** 强化 +1 级。请求体 {rid, equipUid}。 */
    @PostMapping("/api/equip/enhance")
    public ApiResponse<Map<String, Object>> enhance(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = requireRid(body);
        long equipUid = requireLong(body, "equipUid");
        return write(s, rid, EP_ENHANCE, () -> {
            Map<String, Object> data = equips.enhance(s.playerId(), equipUid, rid);
            data.put("power", lineups.refreshPlayerPower(s.playerId()));
            return data;
        });
    }

    // ---------------------------------------------------------------- 内部

    /** 统一的写接口包装：占 rid → 执行业务 → 缓存响应；失败释放 rid。 */
    private ApiResponse<Map<String, Object>> write(AuthService.Session s, String rid, String endpoint,
                                                   Supplier<Map<String, Object>> action) {
        IdempotentService.Claim claim = idem.claim(rid, endpoint, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = action.get();
            idem.complete(rid, endpoint, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, endpoint, s.playerId());
            throw e;
        }
    }

    private String requireRid(Map<String, Object> body) {
        Object rid = body == null ? null : body.get("rid");
        if (rid == null || String.valueOf(rid).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "需要 rid（带资产变动的接口必须带 rid）");
        }
        return String.valueOf(rid);
    }

    private long requireLong(Map<String, Object> body, String field) {
        Object v = body == null ? null : body.get(field);
        if (!(v instanceof Number)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "需要数字 " + field);
        }
        return ((Number) v).longValue();
    }

    private AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }
}