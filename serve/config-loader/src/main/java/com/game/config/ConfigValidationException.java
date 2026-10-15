package com.game.config;

/**
 * 配置校验失败。**任何一张表校验不过就必须抛这个异常让服务起不来。**
 *
 * <p>不允许「打个日志然后降级用默认值」——配置脏了还照常开打，是这类游戏最贵的一类线上事故：
 * 玩家打出来的战斗无法复现，也无法解释。
 */
public class ConfigValidationException extends RuntimeException {

    public ConfigValidationException(String message) {
        super(message);
    }
}