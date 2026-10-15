package com.game.controller;

import com.game.config.ConfigVersionGuard;
import com.game.config.SharedConfig;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 版本接口：客户端启动时打一次，据此决定要不要热更。
 *
 * <p>刻意<b>不套</b>统一响应外壳，也<b>不经过</b>配置版本闸门——
 * 它恰恰是「闸门拦下客户端之后，客户端唯一还能问到的接口」。把它也拦掉，
 * 客户端就只能靠猜或写死版本号，二进制都发不出去。
 *
 * <p>无鉴权：这里返回的三个版本号都不是机密，鉴权只会让排障时更难拿数据。
 */
@RestController
@RequestMapping("/api")
public class VersionController {

    private final SharedConfig config;
    private final ConfigVersionGuard guard;

    public VersionController(SharedConfig config, ConfigVersionGuard guard) {
        this.config = config;
        this.guard = guard;
    }

    /**
     * @param clientVersion 客户端自报版本，可不传（不传视为需要热更）。
     *                      参数名必须显式写出来：构建没开 {@code -parameters}，
     *                      靠反射取名会在运行期抛 IllegalArgumentException。
     */
    @GetMapping("/version")
    public Map<String, Object> version(
            @RequestParam(name = "clientVersion", required = false) String clientVersion) {
        boolean tooOld = guard.clientTooOld(clientVersion);
        return Map.of(
                "configVersion", config.configVersion(),
                "clientVersion", guard.clientVersion(),
                "minClientVersion", guard.minClientVersion(),
                "sqlVersion", config.version().sqlVersion(),
                "clientTooOld", tooOld,
                "requirement", guard.describeClientRequirement());
    }
}
