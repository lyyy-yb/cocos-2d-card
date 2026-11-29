package com.game.wave2.commercial;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.DefaultResourceLoader;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * provisional 兜底守卫的专项测试。
 *
 * <p>其它集成测试经 surefire 统一放开 {@code game.config.allow-provisional=true}
 * （有些表在内容线落位前就是不存在，见 serve/pom.xml），守卫本身在这里验证：
 * 权威表缺文件 + 开关关 = 启动失败；开关开 = 照旧兜底。两条路都要有测试——
 * 一个永远能兜底的开关和没有开关一样危险。
 */
class ProvisionalGuardTest {

    @TempDir
    Path emptyDir;

    private CommercialBenefitConfig load(boolean allowProvisional) {
        return new CommercialBenefitConfig(emptyDir.toString(), "",
                allowProvisional, new DefaultResourceLoader(), new ObjectMapper());
    }

    @Test
    @DisplayName("权威表缺文件 + 开关关：直接失败，报错要说清怎么放开")
    void missingTableFailsFastByDefault() {
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> load(false), "缺表必须 fail-fast");
        assertTrue(e.getMessage().contains("缺表"), "报错要点名缺了哪张表：" + e.getMessage());
        assertTrue(e.getMessage().contains("allow-provisional"), "报错要告诉人怎么放开：" + e.getMessage());
    }

    @Test
    @DisplayName("权威表缺文件 + 开关开：回退 jar 内 provisional，来源标 jar-provisional")
    void fallbackAllowedWhenExplicitlyEnabled() {
        CommercialBenefitConfig cfg = load(true);
        assertEquals("jar-provisional", cfg.source(), "来源必须是 jar-provisional，不能冒充权威表");
    }
}
