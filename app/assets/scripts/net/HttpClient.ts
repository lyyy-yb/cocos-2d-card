import { ApiError, ApiResponse, ErrorCode } from './ApiEnvelope';
import { EventBus, GameEvents } from '../core/EventBus';

/** 配置与服务端地址。发布前由构建脚本替换成正式环境地址。 */
export const NetworkConfig = {
    baseUrl: 'http://127.0.0.1:8080',
    timeoutMs: 10000,
    maxRetry: 2,
    retryDelayMs: 800,
};

let ridSeq = 0;

/** 生成请求号。服务端按 rid 做幂等，所以同一次请求重发是安全的。 */
function nextRid(): string {
    ridSeq = (ridSeq + 1) % 1000000;
    return `r${Date.now().toString(36)}${ridSeq.toString(36).padStart(4, '0')}`;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 网络层。
 *
 * <p>业务模块**只允许**通过它发请求，不允许自己 new XMLHttpRequest 或 fetch。
 *
 * <p>关于重试：因为服务端按 {@code rid} 做幂等，超时后重发同一个 rid 是安全的——
 * 不会重复扣资源、不会重复发奖励。这是「网络抖动导致玩家重复点击」这类问题的根治办法，
 * 也是 rid 这个设计真正的价值所在（而不仅仅是去重日志）。
 */
export class HttpClient {
    static async post<TReq, TRes>(cmd: string, body?: TReq, rid?: string): Promise<TRes> {
        const useRid = rid ?? nextRid();
        let lastErr: unknown = null;

        for (let attempt = 0; attempt <= NetworkConfig.maxRetry; attempt++) {
            try {
                const res = await HttpClient.send<TReq, TRes>(cmd, body, useRid);
                if (res.code === ErrorCode.OK) {
                    return res.data;
                }
                const err = new ApiError(res.code, res.msg, res.traceId);
                if (res.code === ErrorCode.UNAUTHORIZED) {
                    EventBus.emit('auth:expired');
                } else if (res.code === ErrorCode.CONFIG_VERSION_MISMATCH) {
                    // 不重试：重发多少次都是同一个版本，重试只会放大问题。
                    EventBus.emit(GameEvents.CONFIG_NEED_UPDATE, {
                        serverVersion: res.msg,
                    });
                }
                throw err;
            } catch (e) {
                lastErr = e;
                if (e instanceof ApiError) {
                    throw e; // 业务错误重试无意义
                }
                // 网络层错误才重试
                if (attempt < NetworkConfig.maxRetry) {
                    await sleep(NetworkConfig.retryDelayMs * (attempt + 1));
                }
            }
        }
        throw lastErr instanceof Error ? lastErr : new Error('network failed');
    }

    private static send<TReq, TRes>(cmd: string, body: TReq | undefined, rid: string): Promise<ApiResponse<TRes>> {
        return new Promise<ApiResponse<TRes>>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', `${NetworkConfig.baseUrl}/api`, true);
            xhr.setRequestHeader('Content-Type', 'application/json');
            xhr.timeout = NetworkConfig.timeoutMs;

            xhr.onload = () => {
                if (xhr.status !== 200) {
                    reject(new Error(`HTTP ${xhr.status}`));
                    return;
                }
                try {
                    resolve(JSON.parse(xhr.responseText) as ApiResponse<TRes>);
                } catch (e) {
                    reject(e);
                }
            };
            xhr.onerror = () => reject(new Error('network error'));
            xhr.ontimeout = () => reject(new Error('timeout'));

            xhr.send(JSON.stringify({ cmd, rid, body: body ?? {} }));
        });
    }
}