package com.game.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * 开发期跨域：只在 {@code game.cors-allowed-origins} 配了值时生效（见 {@link GameProperties}）。
 */
@Configuration
public class CorsConfiguration implements WebMvcConfigurer {

    private final GameProperties props;

    public CorsConfiguration(GameProperties props) {
        this.props = props;
    }

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        String raw = props.getCorsAllowedOrigins();
        if (raw == null || raw.isBlank()) {
            return;
        }
        registry.addMapping("/api/**")
                .allowedOriginPatterns(raw.split("\s*,\s*"))
                .allowedMethods("GET", "POST", "OPTIONS")
                .allowedHeaders("*");
    }
}
