/** 与服务端 `com.game.common.ErrorCode` 一一对应，改任一端都要改另一端。 */
export enum ErrorCode {
    OK = 0,
    PARAM_INVALID = 40001,
    UNAUTHORIZED = 40100,
    NOT_FOUND = 40400,
    CONFIG_VERSION_MISMATCH = 50010,
    BIZ_ERROR = 50000,
    INTERNAL_ERROR = 99999,
}

/** 统一响应体。 */
export interface ApiResponse<T> {
    rid: string;
    code: number;
    msg: string;
    data: T;
    traceId: string;
}

/** 统一请求体。 */
export interface ApiRequest<T> {
    cmd: string;
    rid: string;
    body: T;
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