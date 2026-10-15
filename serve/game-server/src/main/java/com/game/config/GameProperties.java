package com.game.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** 服务端自身的配置项。前缀 {@code game.}。 */
@ConfigurationProperties(prefix = "game")
public class GameProperties {

    /** shared-config 目录。相对路径以进程工作目录为基准。 */
    private String configDir = "../shared-config";

    /** 是否严格校验客户端上报的配置版本。测试环境可关掉。 */
    private boolean strictConfigVersion = true;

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