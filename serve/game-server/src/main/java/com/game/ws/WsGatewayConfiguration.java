package com.game.ws;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;

/**
 * WS 网关装配。
 *
 * <p>端点挂在**主端口**的 {@code game.ws.path}（默认 /ws）：
 * 同一个进程里业务 service 直接可用，鉴权与幂等不用重做一遍。
 * 将来要独立扩缩容，再把这个端点挪到 8081（安全组已放行），
 * 协议与客户端不用改。
 *
 * <p>跨域：Spring 默认只允许同源 WS，这里放开给拦截器自己判——
 * 真正的 Origin 白名单在 {@link WsHandshakeInterceptor} 里按 {@code game.ws.allowed-origins} 判。
 */
@Configuration
@EnableWebSocket
@EnableConfigurationProperties(WsProperties.class)
public class WsGatewayConfiguration implements WebSocketConfigurer {

    private static final Logger log = LoggerFactory.getLogger(WsGatewayConfiguration.class);

    private final WsFrameHandler handler;
    private final WsHandshakeInterceptor interceptor;
    private final WsProperties props;

    public WsGatewayConfiguration(WsFrameHandler handler, WsHandshakeInterceptor interceptor,
                                 WsProperties props) {
        this.handler = handler;
        this.interceptor = interceptor;
        this.props = props;
        if (props.getAllowedOrigins().isEmpty()) {
            log.warn("WS Origin 白名单为空：不校验来源。生产环境请配置 game.ws.allowed-origins");
        }
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, props.getPath())
                .addInterceptors(interceptor)
                .setAllowedOriginPatterns("*");
        log.info("WS 网关就绪 path={} subprotocol={} ticketTtl={}s",
                props.getPath(), props.getSubprotocol(), props.getTicketTtlSeconds());
    }
}
