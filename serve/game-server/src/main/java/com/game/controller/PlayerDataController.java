package com.game.controller;

import com.game.biz.AuthService;
import com.game.biz.SettleService;
import com.game.biz.TrackService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * S1 接口：埋点上报、玩家背包查询。
 *
 * <p>放在同一个 Controller 里是因为它们都是"轻查询/轻上报"，
 * 等背包、抽卡、养成接口多了再按领域拆包。
 */
@Profile("!local")
@RestController
@RequestMapping("/api")
public class PlayerDataController {

    private final TrackService track;
    private final AuthService auth;
    private final SettleService settle;

    public PlayerDataController(TrackService track, AuthService auth, SettleService settle) {
        this.track = track;
        this.auth = auth;
        this.settle = settle;
    }

    /**
     * 客户端埋点上报。
     *
     * <p>不带 token 也能上报：应用启动、闪退这类事件发生在登录之前。
     * 带了 token 就解析出玩家，带不了就当匿名事件存。
     *
     * <p>没有用 {@code @RequestParam} 传 token——它是可选的，塞 body 里更省事。
     */
    @PostMapping("/track")
    public ApiResponse<Map<String, Object>> track(
            @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> req = body == null ? Map.of() : body;

        String token = str(req.get("token"));
        Long playerId = null;
        Long serverId = null;
        if (token != null) {
            var session = auth.authenticate(token);
            if (session.isPresent()) {
                playerId = session.get().playerId();
                serverId = session.get().serverId();
            }
        }

        List<TrackService.Event> events = new ArrayList<>();
        Object raw = req.get("events");
        if (raw instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) {
                    String name = str(m.get("name"));
                    if (name == null || name.isBlank()) {
                        continue;
                    }
                    Object payload = m.get("payload");
                    events.add(new TrackService.Event(name,
                            payload == null ? null : String.valueOf(payload)));
                }
            }
        }

        String clientVersion = str(req.get("clientVersion"));
        int written = track.track(playerId, serverId, clientVersion, events);

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("accepted", written);
        return ApiResponse.ok("", data);
    }

    /** 玩家背包：货币 + 道具。 */
    @PostMapping("/bag/query")
    public ApiResponse<Map<String, Object>> bag(@RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("wallet", settle.walletOf(s.playerId()));
        data.put("items", settle.itemsOf(s.playerId()));
        return ApiResponse.ok("", data);
    }

    /** 资产流水：客诉排查入口，倒序返回。 */
    @PostMapping("/asset/log")
    public ApiResponse<List<Map<String, Object>>> assetLog(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "itemKey") String itemKey,
            @RequestParam(name = "limit", defaultValue = "50") int limit) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
        return ApiResponse.ok("", settle.logsOf(s.playerId(), itemKey, limit));
    }

    private static String str(Object v) {
        if (v == null) {
            return null;
        }
        String s = String.valueOf(v);
        return s.isBlank() ? null : s;
    }
}
