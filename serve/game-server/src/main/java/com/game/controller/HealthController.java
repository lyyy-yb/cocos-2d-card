package com.game.controller;

import com.game.config.SharedConfig;
import java.lang.management.ManagementFactory;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 健康检查。
 *
 * <p>刻意不套统一响应外壳：它是运维接口，不是游戏接口，客户端不解析它，
 * 监控脚本也不该为了拿个 up/down 去解一层业务协议。
 */
@RestController
public class HealthController {

    private final SharedConfig config;
    private final long startedAt = ManagementFactory.getRuntimeMXBean().getStartTime();

    public HealthController(SharedConfig config) {
        this.config = config;
    }

    @GetMapping("/health")
    public HealthView health() {
        return new HealthView(
                "UP",
                config.configVersion(),
                config.version().clientVersion(),
                config.version().sqlVersion(),
                config.roles().size(),
                config.skills().size(),
                config.buffs().size(),
                config.terms().size(),
                System.currentTimeMillis() - startedAt);
    }

    public record HealthView(String status, String configVersion, String clientVersion,
                             int sqlVersion, int roles, int skills,
                             int buffs, int terms, long uptimeMs) {
    }
}