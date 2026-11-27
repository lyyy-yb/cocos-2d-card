/** 与服务端 `com.game.common.ErrorCode` 一一对应，改任一端都要改另一端。 */
export enum ErrorCode {
    OK = 0,
    PARAM_INVALID = 40001,
    UNAUTHORIZED = 40100,
    /** 被顶号：与 UNAUTHORIZED 分开处理，不能反复弹登录框（见服务端 ErrorCode 注释） */
    SESSION_KICKED = 40101,
    /** 功能未开放（guide.json）：message 是"通关「X」后开放" */
    FEATURE_LOCKED = 40300,
    NOT_FOUND = 40400,
    BIZ_ERROR = 50000,
    /** cmd 的 REST 已有、WS 网关尚未迁移；客户端应走 REST fallback（0a-7）。 */
    NOT_MIGRATED = 50100,
    /** 数值表与服务端不一致：热更配置 */
    CONFIG_VERSION_MISMATCH = 50010,
    /** 客户端包过旧：整包重下（与 50010 处置不同） */
    CLIENT_VERSION_TOO_OLD = 50011,
    SQL_VERSION_MISMATCH = 50012,
    INTERNAL_ERROR = 99999,
}

/** 统一响应外壳。登录、区服列表、版本接口不走外壳（服务端直接返回数据），见 GameApi。 */
export interface ApiResponse<T> {
    rid: string;
    code: number;
    msg: string;
    data: T;
    traceId: string;
}

export class ApiError extends Error {
    constructor(
        public readonly code: number,
        message: string,
        public readonly traceId: string,
    ) {
        super(message);
    }

    /** 配置版本不一致：必须先热更，不允许带病继续。 */
    get isConfigMismatch(): boolean {
        return this.code === ErrorCode.CONFIG_VERSION_MISMATCH;
    }
}
