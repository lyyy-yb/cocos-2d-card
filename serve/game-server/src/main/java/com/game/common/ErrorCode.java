package com.game.common;

/** 统一错误码。0 为成功，其余按域分段，便于客户端按段做统一处理。 */
public enum ErrorCode {

    OK(0, "成功"),

    PARAM_INVALID(40001, "参数错误"),
    UNAUTHORIZED(40100, "未登录或会话已失效"),

    /**
     * 会话被新登录顶掉（顶号策略：新登录踢旧）。
     *
     * <p>与 {@link #UNAUTHORIZED} 分开是刻意的：过期该让玩家重新登录，
     * 被顶号则说明同一个号正在另一台设备上玩——如果都报"登录已失效"，
     * 旧设备会陷入反复弹登录框的循环。
     */
    SESSION_KICKED(40101, "账号已在其它设备登录"),

    /** 功能未开放（guide.json）：客户端据此显示"通关 X 后开放"，而不是当成一般失败。 */
    FEATURE_LOCKED(40300, "功能未开放"),

    NOT_FOUND(40400, "资源不存在"),

    /**
     * 战报不属于当前玩家（1a-server-battle M2）。
     *
     * <p>与 {@link #BATTLE_REPORT_NOT_FOUND} <b>分开</b>是为了让「存在但不属于我」
     * 与「根本不存在」返回不同码：客户端据此提示「这场不是你的战报」，
     * 比笼统的「查不到」更容易排查。
     */
    BATTLE_REPORT_FORBIDDEN(40301, "战报不属于当前玩家"),

    /**
     * 运营级接口鉴权失败（如发信缺/错 X-Ops-Token）。
     *
     * <p><b>号是 40302 而不是 40300</b>：40300 已经是 {@link #FEATURE_LOCKED}（功能未开放），
     * 撞号会让客户端分不出「这个功能没开」和「你的令牌不对」——
     * 前者该提示去解锁玩法，后者该提示找运营，两个引导完全不同。
     * 40301 已被 {@link #BATTLE_REPORT_FORBIDDEN} 占用。
     */
    FORBIDDEN(40302, "无权限执行此操作"),

    /** 战报不存在（or 不属于当前玩家）。 */
    BATTLE_REPORT_NOT_FOUND(40401, "战报不存在"),

    /** 配置版本与服务端不一致，客户端必须先热更对齐，不允许静默降级开打。 */
    CONFIG_VERSION_MISMATCH(50010, "配置版本不一致，请更新后再试"),

    /** 客户端资源包版本低于服务端最低要求，整个包要重下（与 50010 分开：处置方式不同）。 */
    CLIENT_VERSION_TOO_OLD(50011, "客户端版本过旧，请重新下载"),

    /** 数据库结构版本与 sqlVersion 不一致，拒绝启动 / 拒绝服务。 */
    SQL_VERSION_MISMATCH(50012, "数据库结构版本不一致，请执行迁移"),

    BIZ_ERROR(50000, "业务处理失败"),

    /** 该 cmd 还没迁到 WS：客户端应改走 REST（迁移是逐个 cmd 推进的）。 */
    NOT_MIGRATED(50100, "接口尚未迁移到 WS，请走 REST"),
    INTERNAL_ERROR(99999, "服务器内部错误");

    private final int code;
    private final String message;

    ErrorCode(int code, String message) {
        this.code = code;
        this.message = message;
    }

    public int code() {
        return code;
    }

    public String message() {
        return message;
    }
}