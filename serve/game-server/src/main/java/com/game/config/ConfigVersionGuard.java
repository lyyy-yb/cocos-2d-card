package com.game.config;

import com.game.common.BizException;
import com.game.common.ErrorCode;

/**
 * 配置版本闸门。
 *
 * <p>客户端与服务端拿着不同版本的数值表打同一场仗，是这类游戏最难复现的线上事故：
 * 玩家说「我这边伤害 4200，你那边 3800」，两边谁都没 bug，只是表不一致。
 *
 * <p>三个版本号各管一段（04 §2.2）：
 * <ul>
 *   <li>{@code configVersion}——每个会产出战斗结果或数值展示的请求都过这一关，
 *       不一致就拒绝，让客户端热更。<b>不允许静默降级开打。</b></li>
 *   <li>{@code clientVersion}——客户端启动时上报，过旧直接要求热更，不进业务逻辑。</li>
 *   <li>{@code sqlVersion}——数据库结构版本，由启动期的 {@code SqlVersionChecker} 与
 *       Flyway 校验和比对，不一致拒绝启动（接入数据库后启用）。</li>
 * </ul>
 */
public class ConfigVersionGuard {

    private final String serverVersion;
    private final String clientVersion;
    private final String minClientVersion;
    private final boolean strict;

    public ConfigVersionGuard(String serverVersion, String clientVersion,
                              String minClientVersion, boolean strict) {
        this.serverVersion = serverVersion;
        this.clientVersion = clientVersion;
        this.minClientVersion = minClientVersion;
        this.strict = strict;
    }

    public String serverVersion() {
        return serverVersion;
    }

    public String clientVersion() {
        return clientVersion;
    }

    public String minClientVersion() {
        return minClientVersion;
    }

    public boolean strict() {
        return strict;
    }

    public boolean matches(String reportedConfigVersion) {
        return serverVersion.equals(reportedConfigVersion);
    }

    /** 不一致就抛异常；一致则放行。 */
    public void check(String reportedConfigVersion) {
        if (!strict) {
            return;
        }
        if (reportedConfigVersion == null || reportedConfigVersion.isBlank()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "客户端未上报配置版本，服务端为 " + serverVersion);
        }
        if (!matches(reportedConfigVersion)) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "客户端配置版本 " + reportedConfigVersion + "，服务端 " + serverVersion + "，请热更后再试");
        }
    }

    /**
     * 客户端资源包版本是否过旧。
     *
     * <p>与 {@link #check} 的区别：configVersion 不一致说明「数值表不同」，
     * 会影响战斗结果；clientVersion 过旧说明「客户端代码/资源跟不上」，
     * 影响的是能不能正确发请求。两者分开报，不要混成一个错误码。
     */
    public boolean clientTooOld(String reportedClientVersion) {
        if (!strict || minClientVersion == null || minClientVersion.isBlank()) {
            return false;
        }
        if (reportedClientVersion == null || reportedClientVersion.isBlank()) {
            return true;
        }
        return ConfigValidator.compareVersions(reportedClientVersion, minClientVersion) < 0;
    }

    public String describeClientRequirement() {
        return "服务端要求客户端版本 >= " + minClientVersion + "，当前服务端资源包版本 " + clientVersion;
    }
}
