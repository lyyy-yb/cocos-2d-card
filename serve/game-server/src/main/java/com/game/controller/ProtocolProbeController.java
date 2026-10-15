package com.game.controller;

import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.RidContext;
import com.game.config.ConfigVersionGuard;
import java.util.Map;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 统一协议的探针接口。
 *
 * <p>存在的意义不是「ping」本身，而是把统一协议这条链路端到端跑通并可验证：
 * 外壳、rid 回显、traceId 透传、配置版本闸门。四样东西以后每个业务接口都要用，
 * 先在这里钉死，后面就不用每个接口各写各的。
 */
@RestController
@RequestMapping("/api")
public class ProtocolProbeController {

    private final ConfigVersionGuard versionGuard;

    public ProtocolProbeController(ConfigVersionGuard versionGuard) {
        this.versionGuard = versionGuard;
    }

    @PostMapping("/ping")
    public ApiResponse<Map<String, Object>> ping(
            @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> req = body == null ? Map.of() : body;

        String rid = str(req.get("rid"));
        RidContext.set(rid);

        // 任何要产出战斗结果或数值展示的请求，第一件事都是过版本闸门。
        // 这里放在 ping 上演示：客户端版本不对，就该在进任何业务逻辑前被挡下来。
        versionGuard.check(str(req.get("configVersion")));

        // 资源包版本过旧同样挡下来。与 configVersion 分开报，因为两者的处置方式不同：
        // 前者是数值表要热更，后者是整个客户端包要重下。
        String clientVersion = str(req.get("clientVersion"));
        if (versionGuard.clientTooOld(clientVersion)) {
            throw new BizException(ErrorCode.CLIENT_VERSION_TOO_OLD,
                    versionGuard.describeClientRequirement()
                            + "，客户端上报 " + (clientVersion == null ? "(未上报)" : clientVersion));
        }

        return ApiResponse.ok(rid, Map.of(
                "serverConfigVersion", versionGuard.serverVersion(),
                "serverClientVersion", versionGuard.clientVersion(),
                "echo", req.getOrDefault("echo", "")));
    }

    private static String str(Object v) {
        return v == null ? null : String.valueOf(v);
    }
}