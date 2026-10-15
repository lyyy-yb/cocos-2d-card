package com.game.config;

import java.time.Clock;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 业务时钟。挂机收益、体力恢复、每日次数都按"现在"结算，统一从这个 {@link Clock} 取时间，
 * 不在业务代码里直接调 {@code LocalDateTime.now()}——那样测试只能真等，或者改系统时间。
 */
@Configuration
public class ClockConfiguration {

    @Bean
    @ConditionalOnMissingBean
    public Clock clock() {
        return Clock.systemDefaultZone();
    }
}
