package com.game.controller;

import com.game.biz.AuthService;
import com.game.biz.FormationService;
import com.game.biz.IdempotentService;
import com.game.biz.LineupService;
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
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 阵容接口：保存 / 查询九宫格。
 */
@Profile("!local")
@RestController
@RequestMapping("/api/formation")
public class FormationController {

    private final AuthService auth;
    private final IdempotentService idem;
    private final FormationService formation;
    private final IdempotentCodec codec;
    private final LineupService lineups;

    public FormationController(AuthService auth, IdempotentService idem,
                               FormationService formation, IdempotentCodec codec, LineupService lineups) {
        this.auth = auth;
        this.idem = idem;
        this.formation = formation;
        this.codec = codec;
        this.lineups = lineups;
    }

    /** 保存阵容：整段覆盖 9 格。带 rid 走幂等。 */
    @PostMapping("/save")
    public ApiResponse<Map<String, Object>> save(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));

        String rid = requireString(body, "rid");
        String type = requireString(body, "type");
        List<?> raw = body.get("slots") instanceof List<?> l ? l : null;

        IdempotentService.Claim claim = idem.claim(rid, "formation.save", s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            List<Object> slots = formation.save(s.playerId(), type, normalize(raw));
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("type", type);
            data.put("slots", slots);
            // 换阵容会改变阵营人头与上阵单位，战力跟着变；顺带回给客户端，省一次请求
            data.put("power", lineups.refreshPlayerPower(s.playerId()));
            idem.complete(rid, "formation.save", s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            // 业务失败必须 release，否则这个 rid 会被永久占住、客户端再也重试不了
            idem.release(rid, "formation.save", s.playerId());
            throw e;
        }
    }

    /** 查询阵容；没存过返回全空九宫格。 */
    @GetMapping
    public ApiResponse<Map<String, Object>> load(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "type", defaultValue = FormationService.TYPE_MAIN) String type) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("type", type);
        data.put("slots", formation.load(s.playerId(), type));
        return ApiResponse.ok("", data);
    }

    // ---------------------------------------------------------------- 内部

    /**
     * JSON 反序列化出来数字默认是 Integer，这里统一成 Long。
     *
     * <p>不统一的话 cell 类型会在 Integer/Long 之间飘，存进 DB 的类型不可控，
     * 后面排查「为什么这格的 card_uid 存成了另一种数字」会很莫名其妙。
     */
    private static List<Object> normalize(List<?> raw) {
        List<Object> out = new ArrayList<>();
        if (raw != null) {
            for (Object o : raw) {
                if (o instanceof Number n) {
                    out.add(n.longValue());
                } else if (o == null) {
                    out.add(null);
                } else {
                    out.add(String.valueOf(o));
                }
            }
        }
        return out;
    }

    private static String requireString(Map<String, Object> body, String key) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + key);
        }
        return String.valueOf(v);
    }
}