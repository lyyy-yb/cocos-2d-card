import { EventBus, GameEvents } from '../core/EventBus';
import { Codec, Frame, JsonCodec } from './codec/Codec';
import { Cmd, isPush } from './protocol/Cmd';

/**
 * WebSocket 客户端（0b-4）。
 *
 * 职责：连接/心跳/指数退避重连/请求队列/seq 配对/推送分发。业务模块只允许通过
 * {@link WsClient.request} 发请求——直接持 socket 写帧与"自己 new XMLHttpRequest"是同类禁手。
 *
 * 设计口径：
 * - 心跳 30s（SYS_PING）；发出后 HEARTBEAT_TIMEOUT 内未见任何下行帧即主动断开重连。
 * - 重连退避 1/2/4/8/16/30（封顶 30s），连上后退避归零；重连成功后按序重发未响应请求
 *   （**seq 换新、rid 不变**——服务端按 rid 幂等去重，所以重发不会重复扣资源）。
 * - 请求超时 8s：Promise reject，不自动重试业务请求，由调用方决定。
 * - 推送：cmd >= 10000，按 cmd 派发；SESSION_KICKED/EXPIRED 同时广播既有事件，
 *   复用"被顶不自动重登"口径。
 * - 断线期间 request() 入队（保留完整 Frame，重发不丢 rid/body），上限 64。
 */

const HEARTBEAT_MS = 30000;
const HEARTBEAT_TIMEOUT_MS = 10000;
const REQUEST_TIMEOUT_MS = 8000;
const BACKOFF_STEPS_MS = [1000, 2000, 4000, 8000, 16000, 30000];
const PENDING_QUEUE_LIMIT = 64;

interface PendingRequest {
    resolve: (frame: Frame) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

export class WsClient {
    private ws: WebSocket | null = null;
    private codec: Codec = new JsonCodec();
    private seq = 0;
    private url = '';
    private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    private heartbeatTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private manualClose = false;
    private pending = new Map<number, PendingRequest>();
    private queue: { frame: Frame; cmd: number; resolve: (f: Frame) => void; reject: (e: Error) => void }[] = [];
    private pushListeners = new Map<number, Set<(frame: Frame) => void>>();
    private statusListeners = new Set<(connected: boolean) => void>();

    configure(codec: Codec): void {
        if (this.pending.size > 0 || this.queue.length > 0) {
            throw new Error('configure 只允许在无在途请求时调用');
        }
        this.codec = codec;
    }

    /** 当前连接状态。 */
    get connected(): boolean {
        return this.ws?.readyState === WebSocket.OPEN;
    }

    onStatus(cb: (connected: boolean) => void): () => void {
        this.statusListeners.add(cb);
        return () => this.statusListeners.delete(cb);
    }

    /** 订阅服务端推送（cmd >= 10000）。返回退订函数。 */
    subscribe(cmd: number, cb: (frame: Frame) => void): () => void {
        let set = this.pushListeners.get(cmd);
        if (!set) {
            set = new Set();
            this.pushListeners.set(cmd, set);
        }
        set.add(cb);
        return () => {
            set!.delete(cb);
        };
    }

    connect(url: string): Promise<void> {
        this.url = url;
        this.manualClose = false;
        return this.open();
    }

    close(): void {
        this.manualClose = true;
        this.cleanup();
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
    }

    /** 发请求并等响应帧。断线时入队，重连后按序重发（rid 不变，服务端幂等）。 */
    request(cmd: number, body: unknown, rid: string): Promise<Frame> {
        const seq = ++this.seq;
        const frame: Frame = { seq, cmd, code: 0, traceId: '', rid, body };
        const encoded = this.codec.encode(frame);
        if (this.connected) {
            return this.dispatch(encoded, seq, cmd);
        }
        if (this.queue.length >= PENDING_QUEUE_LIMIT) {
            return Promise.reject(new Error(`断线请求队列已满(${PENDING_QUEUE_LIMIT})，拒绝入队`));
        }
        return new Promise<Frame>((resolve, reject) => {
            this.queue.push({ frame, cmd, resolve, reject });
        });
    }

    private dispatch(encoded: Uint8Array, seq: number, cmd: number): Promise<Frame> {
        return new Promise<Frame>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(seq);
                reject(new Error(`请求超时(${REQUEST_TIMEOUT_MS}ms) cmd=${cmd}`));
            }, REQUEST_TIMEOUT_MS);
            this.pending.set(seq, { resolve, reject, timer });
            try {
                this.ws!.send(encoded);
            } catch (e) {
                this.pending.delete(seq);
                clearTimeout(timer);
                reject(e instanceof Error ? e : new Error(String(e)));
            }
        });
    }

    private onMessage(data: ArrayBuffer): void {
        // 任何下行帧都证明链路活着：复位心跳看门狗
        if (this.heartbeatTimeoutTimer) {
            clearTimeout(this.heartbeatTimeoutTimer);
            this.heartbeatTimeoutTimer = null;
        }
        let frame: Frame;
        try {
            frame = this.codec.decode(data);
        } catch (e) {
            console.error('[WsClient] 帧解码失败', e);
            return;
        }
        if (isPush(frame.cmd)) {
            if (frame.cmd === Cmd.PUSH_SESSION_KICKED) {
                EventBus.emit(GameEvents.SESSION_KICKED, frame.body);
            } else if (frame.cmd === Cmd.PUSH_SESSION_EXPIRED) {
                EventBus.emit(GameEvents.AUTH_EXPIRED, frame.body);
            }
            const set = this.pushListeners.get(frame.cmd);
            if (set) {
                for (const cb of set) {
                    try {
                        cb(frame);
                    } catch (e) {
                        console.error(`[WsClient] push handler failed cmd=${frame.cmd}`, e);
                    }
                }
            }
            return;
        }
        const p = this.pending.get(frame.seq);
        if (!p) {
            console.warn(`[WsClient] 收到无主响应 seq=${frame.seq} cmd=${frame.cmd}`);
            return;
        }
        this.pending.delete(frame.seq);
        clearTimeout(p.timer);
        p.resolve(frame);
    }

    /** 重连后按序重发队列。seq 换新，rid/body 原样保留。 */
    private flushQueue(): void {
        const items = this.queue.splice(0, this.queue.length);
        for (const item of items) {
            const seq = ++this.seq;
            const encoded = this.codec.encode({ ...item.frame, seq });
            void this.dispatch(encoded, seq, item.cmd)
                .then(item.resolve)
                .catch(item.reject);
        }
    }

    private startHeartbeat(): void {
        this.stopHeartbeat();
        this.heartbeatTimer = setInterval(() => {
            if (!this.connected) {
                return;
            }
            const ping = this.codec.encode({ seq: ++this.seq, cmd: Cmd.SYS_PING, code: 0, traceId: '', rid: '', body: null });
            try {
                this.ws!.send(ping);
            } catch {
                return;
            }
            if (this.heartbeatTimeoutTimer) {
                clearTimeout(this.heartbeatTimeoutTimer);
            }
            this.heartbeatTimeoutTimer = setTimeout(() => {
                console.warn('[WsClient] 心跳超时，主动断线重连');
                this.ws?.close();
            }, HEARTBEAT_TIMEOUT_MS);
        }, HEARTBEAT_MS);
    }

    private stopHeartbeat(): void {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
        if (this.heartbeatTimeoutTimer) {
            clearTimeout(this.heartbeatTimeoutTimer);
            this.heartbeatTimeoutTimer = null;
        }
    }

    private scheduleReconnect(): void {
        this.stopHeartbeat();
        for (const cb of this.statusListeners) {
            cb(false);
        }
        if (this.manualClose) {
            return;
        }
        if (this.reconnectTimer) {
            return;
        }
        const delay = BACKOFF_STEPS_MS[Math.min(this.backoffIndex, BACKOFF_STEPS_MS.length - 1)];
        this.backoffIndex += 1;
        console.warn(`[WsClient] ${delay}ms 后第 ${this.backoffIndex} 次重连 ${this.url}`);
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.open().catch(() => { /* onclose 会再排下一次 */ });
        }, delay);
    }

    private cleanup(): void {
        this.stopHeartbeat();
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        for (const [, p] of this.pending) {
            clearTimeout(p.timer);
            p.reject(new Error('连接已关闭'));
        }
        this.pending.clear();
        for (const item of this.queue) {
            item.reject(new Error('连接已关闭'));
        }
        this.queue = [];
    }
}

export const wsClient = new WsClient();
