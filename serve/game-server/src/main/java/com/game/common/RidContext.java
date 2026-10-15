package com.game.common;

/**
 * 当前请求的 {@code rid}（客户端生成的请求号，幂等的依据）。
 *
 * <p>与 {@link TraceContext} 分开：traceId 是「这条链路是谁」，rid 是「这次调用要做什么」，
 * 两者语义不同、生命周期也不同（同一会话内会有很多不同 rid，共用一条 trace）。
 */
public final class RidContext {

    private static final ThreadLocal<String> LOCAL = new ThreadLocal<>();

    private RidContext() {
    }

    public static void set(String rid) {
        LOCAL.set(rid);
    }

    public static String current() {
        return LOCAL.get();
    }

    public static void clear() {
        LOCAL.remove();
    }
}