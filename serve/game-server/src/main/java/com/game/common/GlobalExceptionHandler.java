package com.game.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * 全局异常处理。
 *
 * <p>有一条刻意保留的行为：非 {@link BizException} 的异常对外只回笼统文案，
 * 细节只进服务端日志。把堆栈或 SQL 返给客户端等于给攻击者送地图。
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(BizException.class)
    public ApiResponse<Void> onBiz(BizException e) {
        String rid = currentRid();
        log.warn("业务异常 code={} msg={}", e.code().code(), e.getMessage());
        return ApiResponse.fail(rid, e.code(), e.getMessage());
    }

    @ExceptionHandler(NoHandlerFoundException.class)
    public ApiResponse<Void> onNoHandler(NoHandlerFoundException e) {
        // 必须单独处理：没有这行，路由未匹配会被下面的兜底 handler 接住，
        // 对外报成「服务器内部错误」。客户端拼错 cmd 时看到 99999 只会怀疑服务器有问题，
        // 而实际上问题在自己这边——这种误导性错误码比报错本身更费时间。
        log.warn("路由未匹配 method={} path={}", e.getHttpMethod(), e.getRequestURL());
        return ApiResponse.fail(currentRid(), ErrorCode.NOT_FOUND);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ApiResponse<Void> onNoResource(NoResourceFoundException e) {
        log.warn("资源不存在 path={}", e.getResourcePath());
        return ApiResponse.fail(currentRid(), ErrorCode.NOT_FOUND);
    }

    /**
     * 请求体格式不对（Content-Type 不匹配、JSON 解析失败等）。
     *
     * <p>必须单独处理，否则会掉进下面的兜底 handler 对外报 99999「服务器内部错误」。
     * 实际这是**客户端把请求发错了**——比如用表单格式打 JSON 接口。
     * 报成服务端故障会让人排查错方向：去看服务器日志、看数据库连接，
     * 而真正的问题只是请求头少写了一个 Content-Type。
     */
    /**
     * 必填参数没传（漏了 token / serverId 这类）。
     *
     * <p>同样属于客户端发错请求，报成 99999 会让人往服务端排查。顺带把
     * {@code ServletRequestBindingException} 一并接住：方法签名或参数绑定上的其它问题
     * 也归到同一个错误码，客户端只需要处理 40001 这一种。
     */
    @ExceptionHandler(ServletRequestBindingException.class)
    public ApiResponse<Void> onMissingParam(ServletRequestBindingException e) {
        log.warn("请求参数缺失: {}", e.getMessage());
        return ApiResponse.fail(currentRid(), ErrorCode.PARAM_INVALID,
                "缺少必填参数：" + rootMessage(e));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ApiResponse<Void> onUnreadableBody(HttpMessageNotReadableException e) {
        log.warn("请求体无法解析（检查 Content-Type 与 JSON 格式）: {}", rootMessage(e));
        return ApiResponse.fail(currentRid(), ErrorCode.PARAM_INVALID,
                "请求体格式错误：请以 application/json 提交合法的 JSON");
    }

    @ExceptionHandler(HttpMediaTypeNotSupportedException.class)
    public ApiResponse<Void> onMediaType(HttpMediaTypeNotSupportedException e) {
        log.warn("不支持的 Content-Type: {}", e.getContentType());
        return ApiResponse.fail(currentRid(), ErrorCode.PARAM_INVALID,
                "不支持的 Content-Type，本接口要求 application/json");
    }

    @ExceptionHandler(Exception.class)
    public ApiResponse<Void> onOther(Exception e) {
        String rid = currentRid();
        log.error("未预期异常 rid={}", rid, e);
        return ApiResponse.fail(rid, ErrorCode.INTERNAL_ERROR);
    }

    /** 异常套娃时真正有用的是最里面那条，外层的包装类型只会占地方。 */
    private static String rootMessage(Throwable e) {
        Throwable t = e;
        while (t.getCause() != null && t.getCause() != t) {
            t = t.getCause();
        }
        return t.getMessage();
    }

    private static String currentRid() {
        String rid = RidContext.current();
        return rid == null ? "" : rid;
    }
}