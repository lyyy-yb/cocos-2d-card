package com.game.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** 服务端自身的配置项。前缀 {@code game.}。 */
@ConfigurationProperties(prefix = "game")
public class GameProperties {

    /** shared-config 目录。相对路径以进程工作目录为基准。 */
    private String configDir = "../shared-config";

    /** 是否严格校验客户端上报的配置版本。测试环境可关掉。 */
    private boolean strictConfigVersion = true;

    /**
     * 允许跨域访问的来源（逗号分隔，支持通配端口如 {@code http://localhost:*}）。
     *
     * <p>只给开发期的 web 预览用（Cocos 预览 / web-mobile 构建与服务端不同端口）。
     * 默认空 = 不开跨域：正式环境是安卓原生包，没有浏览器同源限制，也就不该留这个口子。
     */
    private String corsAllowedOrigins = "";

    public String getCorsAllowedOrigins() {
        return corsAllowedOrigins;
    }

    public void setCorsAllowedOrigins(String corsAllowedOrigins) {
        this.corsAllowedOrigins = corsAllowedOrigins;
    }

    public String getConfigDir() {
        return configDir;
    }

    public void setConfigDir(String configDir) {
        this.configDir = configDir;
    }

    public boolean isStrictConfigVersion() {
        return strictConfigVersion;
    }

    public void setStrictConfigVersion(boolean strictConfigVersion) {
        this.strictConfigVersion = strictConfigVersion;
    }
}