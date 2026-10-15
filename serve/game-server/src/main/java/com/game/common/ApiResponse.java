package com.game.common;

/**
 * 统一响应体。
 *
 * <p>所有接口共用一个外壳，客户端只需一套解析逻辑。
 * {@code traceId} 会随每个响应返回：玩家反馈「抽卡不对」时能直接定位到那一次请求的服务端日志，
 * 这是排查线上问题最省时间的一个字段。
 */
public class ApiResponse<T> {

    private String rid;
    private int code;
    private String msg;
    private T data;
    private String traceId;

    public ApiResponse() {
    }

    private ApiResponse(String rid, int code, String msg, T data) {
        this.rid = rid;
        this.code = code;
        this.msg = msg;
        this.data = data;
        this.traceId = TraceContext.currentTraceId();
    }

    public static <T> ApiResponse<T> ok(String rid, T data) {
        return new ApiResponse<>(rid, ErrorCode.OK.code(), ErrorCode.OK.message(), data);
    }

    public static <T> ApiResponse<T> fail(String rid, ErrorCode code) {
        return new ApiResponse<>(rid, code.code(), code.message(), null);
    }

    public static <T> ApiResponse<T> fail(String rid, ErrorCode code, String msg) {
        return new ApiResponse<>(rid, code.code(), msg, null);
    }

    public String getRid() {
        return rid;
    }

    public void setRid(String rid) {
        this.rid = rid;
    }

    public int getCode() {
        return code;
    }

    public void setCode(int code) {
        this.code = code;
    }

    public String getMsg() {
        return msg;
    }

    public void setMsg(String msg) {
        this.msg = msg;
    }

    public T getData() {
        return data;
    }

    public void setData(T data) {
        this.data = data;
    }

    public String getTraceId() {
        return traceId;
    }

    public void setTraceId(String traceId) {
        this.traceId = traceId;
    }
}