package com.game.common;

/**
 * 业务异常。业务代码只抛这个，由 {@link GlobalExceptionHandler} 统一转成响应。
 *
 * <p>不要用异常传参，也不要把「业务上可能失败」用返回值表达——
 * 返回值意味着每个调用点都要记得检查，而漏检一次就是一次线上事故。
 */
public class BizException extends RuntimeException {

    private final ErrorCode code;

    public BizException(ErrorCode code) {
        super(code.message());
        this.code = code;
    }

    public BizException(ErrorCode code, String message) {
        super(message);
        this.code = code;
    }

    public ErrorCode code() {
        return code;
    }
}