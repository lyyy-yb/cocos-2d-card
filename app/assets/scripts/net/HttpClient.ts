import { ApiError, ApiResponse, ErrorCode } from './ApiEnvelope';
import { EventBus, GameEvents } from '../core/EventBus';

/** 服务端地址。启动时由 Boot 用随包的 client.json（tools/sync-config.cjs 生成）覆盖。 */
export const NetworkConfig = {
    baseUrl: 'http://127.0.0.1:8080',
    /** WS 网关地址（0a-7 就绪后由 Boot 覆盖；空串表示还不允许 connect）。 */
    wsUrl: '',
    // 15s：真实移动网络首连（DNS/_TLS 握手/弱信号）常超 8s——AVD→公网实测首连 15~25s 顶爆旧值；
    // 配合 maxRetry=1，最坏等待 ≈31s，仍在玩家可忍范围
    timeoutMs: 15000,
    // 业务请求最多重试 1 次：服务端幂等保证不重复扣资源，但 10s×3 的最坏等待（≈32s）玩家等不了。
    maxRetry: 1,
    retryDelayMs: 800,
};

/**
 * 登录态令牌。由 GameApi 登录成功后写入；send() 把它放进 X-Auth-Token 请求头。
 *
 * <p>0b 安全改造：token 绝不进 URL/query（会进服务端 access log 与代理日志）。
 * 业务接口统一读请求头；客户端其它网络代码也不允许手工携带 token 字段。
 */
export const AuthToken = {
    token: '',
};

/** UUID v4（优先 crypto.randomUUID；JSB 老内核没有时退回 Math.random 拼装）。 */
export function uuidV4(): string {
    const c = globalThis.crypto as Crypto | undefined;
    if (c && typeof c.randomUUID === 'function') {
        return c.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
        const r = (Math.random() * 16) | 0;
        const v = ch === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

/** 生成请求号：每次新请求一个 UUID v4；重试/断线重发必须复用同一个 rid。 */
export function nextRid(): string {
    return uuidV4();
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 网络层错误（超时、断网、非 200）。只有它会触发重试；业务错误重试无意义。 */
class TransportError extends Error {}

/**
 * 网络层。业务模块**只允许**通过它发请求，不允许自己 new XMLHttpRequest 或 fetch。
 *
 * <p>协议是服务端的 REST 路径；登录态只走 {@code X-Auth-Token} 请求头，
 * 带状态变动的请求在 body 里带 {@code rid}。早先这里按 {@code POST /api {cmd, rid, body}}
 * 写，而服务端从来没有那样的入口——客户端与服务端从未真正接通过。
 *
 * <p>重试：服务端按 rid 幂等，超时后<b>用同一个 rid</b> 重发是安全的——不会重复扣资源、
 * 不会重复发奖励。所以 rid 必须在重试循环之外生成。
 */
export class HttpClient {
    /** 走统一外壳的 POST：返回 data，code 非 0 抛 {@link ApiError}。 */
    static async post<TRes>(path: string, body: Record<string, unknown>, query: Record<string, string> = {}): Promise<TRes> {
        const payload = { rid: nextRid(), ...body };
        return HttpClient.withRetry(async () => HttpClient.unwrap<TRes>(
            await HttpClient.send('POST', HttpClient.url(path, query), payload)));
    }

    /** 走统一外壳的 GET。 */
    static async get<TRes>(path: string, query: Record<string, string> = {}): Promise<TRes> {
        return HttpClient.withRetry(async () => HttpClient.unwrap<TRes>(
            await HttpClient.send('GET', HttpClient.url(path, query))));
    }

    /** 不走外壳的接口（登录 / 区服列表 / 版本）：直接返回服务端 JSON；出错时服务端仍回外壳。 */
    static async raw<TRes>(method: 'GET' | 'POST', path: string, body?: Record<string, unknown>,
                           query: Record<string, string> = {}): Promise<TRes> {
        return HttpClient.withRetry(async () => {
            const json = await HttpClient.send(method, HttpClient.url(path, query), body);
            const env = json as Partial<ApiResponse<unknown>>;
            if (typeof env.code === 'number' && env.code !== ErrorCode.OK && 'traceId' in env) {
                HttpClient.unwrap(json);
            }
            return json as TRes;
        });
    }

    private static async withRetry<T>(call: () => Promise<T>): Promise<T> {
        let lastErr: unknown = null;
        for (let attempt = 0; attempt <= NetworkConfig.maxRetry; attempt++) {
            try {
                return await call();
            } catch (e) {
                lastErr = e;
                if (!(e instanceof TransportError)) {
                    throw e;
                }
                if (attempt < NetworkConfig.maxRetry) {
                    await sleep(NetworkConfig.retryDelayMs * (attempt + 1));
                }
            }
        }
        throw lastErr instanceof Error ? lastErr : new Error('network failed');
    }

    private static unwrap<T>(json: unknown): T {
        const res = json as ApiResponse<T>;
        if (res.code === ErrorCode.OK) {
            return res.data;
        }
        if (res.code === ErrorCode.UNAUTHORIZED) {
            EventBus.emit(GameEvents.AUTH_EXPIRED);
        } else if (res.code === ErrorCode.SESSION_KICKED) {
            EventBus.emit(GameEvents.SESSION_KICKED);
        } else if (res.code === ErrorCode.CONFIG_VERSION_MISMATCH) {
            EventBus.emit(GameEvents.CONFIG_NEED_UPDATE, { serverMessage: res.msg });
        }
        throw new ApiError(res.code, res.msg, res.traceId);
    }

    private static url(path: string, query: Record<string, string>): string {
        const qs = Object.keys(query)
            .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k])}`)
            .join('&');
        return `${NetworkConfig.baseUrl}${path}${qs ? `?${qs}` : ''}`;
    }

    private static send(method: 'GET' | 'POST', url: string, body?: unknown): Promise<unknown> {
        return new Promise<unknown>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open(method, url, true);
            xhr.timeout = NetworkConfig.timeoutMs;
            if (AuthToken.token) {
                xhr.setRequestHeader('X-Auth-Token', AuthToken.token);
            }
            if (method === 'POST') {
                xhr.setRequestHeader('Content-Type', 'application/json');
            }
            xhr.onload = () => {
                try {
                    // 业务错误服务端也回 200 + 外壳；非 200 说明请求没进到业务层
                    if (xhr.status !== 200) {
                        reject(new TransportError(`HTTP ${xhr.status}`));
                        return;
                    }
                    resolve(JSON.parse(xhr.responseText));
                } catch (e) {
                    reject(new TransportError(`响应不是 JSON: ${String(e)}`));
                }
            };
            xhr.onerror = () => reject(new TransportError('network error'));
            xhr.ontimeout = () => reject(new TransportError('timeout'));
            xhr.send(method === 'POST' ? JSON.stringify(body ?? {}) : null);
        });
    }
}
