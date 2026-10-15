package com.game.common;

/**
 * 请求链路追踪。
 *
 * <p>用 ThreadLocal 而不是 MDC 是刻意的：这个类会被业务代码直接调用
 * （构造响应时取 traceId），MDC 在 Web 线程池切线程后会丢，需要额外配置。
 */
public final class TraceContext {

    private static final ThreadLocal<String> LOCAL = new ThreadLocal<>();

    private TraceContext() {
    }

    public static void set(String traceId) {
        LOCAL.set(traceId);
    }

    public static String currentTraceId() {
        String id = LOCAL.get();
        return id == null ? "-" : id;
    }

    public static void clear() {
        LOCAL.remove();
    }
}