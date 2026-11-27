package com.game.ws;

import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * WS 网关配置（{@code game.ws.*}）。
 *
 * <p><b>握手凭据</b>：浏览器不能自定义 WebSocket 握手头，
 * 能带凭据的地方只有 URL / Cookie / 子协议。长效 token 一旦进 URL，
 * 就会进 access log、代理日志、浏览器历史——所以这里换一张
 * 短时效（{@code ticketTtlSeconds}）、一次性的 ticket，
 * 握手时走 {@code Sec-WebSocket-Protocol}，既不进 URL，也不进默认的 nginx 日志。
 *
 * <p><b>Origin 白名单</b>：空 = 不校验（开发期），非空 = 只放行列表里的源。
 * 生产环境请显式配置：跨站页面拿不到 ticket（ticket 接口要 X-Auth-Token 头，
 * 跨站发不了自定义头），但 Origin 校验是第二道防线，别只靠一道。
 */
@ConfigurationProperties(prefix = "game.ws")
public class WsProperties {

    /** 是否开启 WS 网关。 */
    private boolean enabled = true;

    /** WS 端点路径（挂在主端口上，与 REST 同进程）。 */
    private String path = "/ws";

    /** 协商的子协议名（客户端必须带上它，服务端原样回显）。 */
    private String subprotocol = "sanguo-v1";

    /** ticket 有效秒数。短到「握手慢一步」就失效。 */
    private int ticketTtlSeconds = 30;

    /** 允许的 Origin 白名单；空 = 不校验。 */
    private List<String> allowedOrigins = new ArrayList<>();

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public String getPath() {
        return path;
    }

    public void setPath(String path) {
        this.path = path;
    }

    public String getSubprotocol() {
        return subprotocol;
    }

    public void setSubprotocol(String subprotocol) {
        this.subprotocol = subprotocol;
    }

    public int getTicketTtlSeconds() {
        return ticketTtlSeconds;
    }

    public void setTicketTtlSeconds(int ticketTtlSeconds) {
        this.ticketTtlSeconds = ticketTtlSeconds;
    }

    public List<String> getAllowedOrigins() {
        return allowedOrigins;
    }

    public void setAllowedOrigins(List<String> allowedOrigins) {
        this.allowedOrigins = allowedOrigins;
    }

    /** Origin 是否放行。白名单为空时不校验（开发期）。 */
    public boolean isOriginAllowed(String origin) {
        if (allowedOrigins.isEmpty()) {
            return true;
        }
        if (origin == null) {
            return false;
        }
        for (String allowed : allowedOrigins) {
            if (allowed.equalsIgnoreCase(origin)) {
                return true;
            }
            if (allowed.endsWith("*") && origin.startsWith(allowed.substring(0, allowed.length() - 1))) {
                return true;
            }
        }
        return false;
    }
}
