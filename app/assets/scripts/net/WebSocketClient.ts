import { EventBus, GameEvents } from '../core/EventBus';
import { Codec, Frame, JsonCodec } from './codec/Codec';
import { Cmd, isPush } from './protocol/Cmd';

/**
 * WebSocket 客户端（0b-4 / 0a-7 联调版）。
 *
 * 职责：ticket 握手参数、心跳、指数退避重连、请求队列、seq 配对、推送分发。
 * 业务模块只允许通过 {@link WsClient.request} 发请求；直连 socket 与裸写 XHR 是同类禁手。
 *
 * 设计口径：
 * - 心跳 30s（SYS_PING）；心跳帧同样登记 seq，服务端回帧消费 pending，不打“无主响应”。
 * - 发出心跳后 10s 内未见任何下行帧即主动断开重连。
 * - 重连退避 1/2/4/8/16/30s；连上后退避归零；未响应请求按序重发
 *   （**seq 换新、rid/body 不变**——服务端按 `(player_id, rid)` 幂等）。
 * - 请求超时 8s Promise reject；断线期间 request() 入队，上限 64。
 * - 推送 cmd >= 10000；顶号/过期同时广播既有事件，复用“被顶不自动重登”。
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

export type WsState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'closed';

export class WsClient {
    private ws: WebSocket | null = null;
    private codec: Codec = new JsonCodec();
    private seq = 0;
    private url = '';
    private protocols: string[] = [];
    private protocolProvider: (() => Promise<string[]>) | null = null;
    private backoffIndex = 0;
    private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    private heartbeatTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private manualClose = false;
    private pending = new Map<number, PendingRequest>();
    private queue: { frame: Frame; cmd: number; resolve: (f: Frame) => void; reject: (e: Error) => void }[] = [];
    private pushListeners = new Map<number, Set<(frame: Frame) => void>>();
    private statusListeners = new Set<(connected: boolean) => void>();
    private wsState: WsState = 'idle';
    private stateListeners = new Set<(state: WsState) => void>();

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

    /** UI 可订阅的细粒度状态；状态只向前进入对应阶段，不做隐式推导。 */
    get state(): WsState {
        return this.wsState;
    }

    onState(cb: (state: WsState) => void): () => void {
        this.stateListeners.add(cb);
        cb(this.wsState);
        return () => this.stateListeners.delete(cb);
    }

    private setState(state: WsState): void {
        if (this.wsState === state) {
            return;
        }
        this.wsState = state;
        for (const cb of this.stateListeners) {
            try {
                cb(state);
            } catch (e) {
                console.error('[WsClient] state handler failed', e);
            }
        }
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

    /**
     * 建立连接。
     *
     * `onProtocols` 是重连换票回调：一次性 ticket 第一次握手时已被消费，
     * 断线重连前必须重新 HTTPS 换票。省略时沿用初始 protocols（仅测试用）。
     */
    connect(url: string, protocols: string[] = [], onProtocols?: () => Promise<string[]>): Promise<void> {
        this.url = url;
        this.protocolProvider = onProtocols ?? null;
        this.manualClose = false;
        this.backoffIndex = 0;
        this.setState('connecting');
        this.cancelReconnect();
        this.closeSocket();
        const initial = onProtocols ? onProtocols() : Promise.resolve(protocols);
        return initial.then((resolved) => this.openWithProtocols(resolved));
    }

    close(): void {
        this.manualClose = true;
        this.setState('closed');
        this.cancelReconnect();
        this.closeSocket();
        this.rejectQueue(new Error('连接已手动关闭'));
    }

    /** 发请求并等响应帧。断线时入队，重连后按序重发（rid/body 不变）。 */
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

    /** 初始连接使用传入 protocols；自动重连必须经 provider 换新票。 */
    private openWithProtocols(protocols: string[]): Promise<void> {
        this.protocols = [...protocols];
        this.setState('connecting');
        return this.open();
    }

    private open(): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            let socket: WebSocket;
            try {
                socket = new WebSocket(this.url, this.protocols);
            } catch (e) {
                this.scheduleReconnect();
                reject(e instanceof Error ? e : new Error(String(e)));
                return;
            }
            socket.binaryType = 'arraybuffer';
            let settled = false;
            const settle = (fn: () => void): void => {
                if (settled) {
                    return;
                }
                settled = true;
                fn();
            };

            socket.onopen = () => {
                this.ws = socket;
                this.backoffIndex = 0;
                this.setState('connected');
                for (const cb of this.statusListeners) {
                    cb(true);
                }
                this.startHeartbeat();
                this.flushQueue();
                settle(resolve);
            };

            socket.onmessage = (event: MessageEvent) => {
                const data = event.data;
                if (data instanceof ArrayBuffer) {
                    this.onMessage(data);
                    return;
                }
                if (ArrayBuffer.isView(data)) {
                    const view = data as ArrayBufferView;
                    this.onMessage(new Uint8Array(
                        data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
                    ));
                    void view;
                    return;
                }
                if (typeof Blob !== 'undefined' && data instanceof Blob) {
                    void data.arrayBuffer().then((buf) => this.onMessage(buf));
                    return;
                }
                this.onMessage(new TextEncoder().encode(String(data)).buffer as ArrayBuffer);
            };

            socket.onerror = () => {
                settle(() => reject(new Error('WebSocket 连接失败')));
            };

            socket.onclose = () => {
                const wasCurrent = this.ws === socket;
                if (wasCurrent) {
                    this.ws = null;
                    this.stopHeartbeat();
                    this.rejectPending(new Error('连接已关闭'));
                }
                settle(() => reject(new Error('WebSocket 连接已关闭')));
                if (wasCurrent && !this.manualClose) {
                    this.setState('reconnecting');
                    for (const cb of this.statusListeners) {
                        cb(false);
                    }
                    this.scheduleReconnect();
                }
            };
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
            const seq = ++this.seq;
            const ping = this.codec.encode({ seq, cmd: Cmd.SYS_PING, code: 0, traceId: '', rid: '', body: null });
            try {
                // 心跳响应也走 pending：既消帧，又让请求超时兜底发现半开连接
                void this.dispatch(ping, seq, Cmd.SYS_PING).catch(() => { /* watchdog 会断线 */ });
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
        if (this.manualClose || this.reconnectTimer) {
            return;
        }
        const delay = BACKOFF_STEPS_MS[Math.min(this.backoffIndex, BACKOFF_STEPS_MS.length - 1)];
        this.backoffIndex += 1;
        console.warn(`[WsClient] ${delay}ms 后第 ${this.backoffIndex} 次重连 ${this.url}`);
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            void this.openWithFreshProtocols().catch(() => { /* onclose 会再排下一次 */ });
        }, delay);
    }

    /** 重连前刷新协议参数；ticket 一次性，不能沿用旧子协议。 */
    private async openWithFreshProtocols(): Promise<void> {
        let protocols = this.protocols;
        if (this.protocolProvider) {
            try {
                protocols = await this.protocolProvider();
            } catch (e) {
                console.warn('[WsClient] 重连换票失败，按退避重试', e);
                this.scheduleReconnect();
                return;
            }
        }
        await this.openWithProtocols(protocols);
    }

    private cancelReconnect(): void {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }

    private closeSocket(): void {
        this.stopHeartbeat();
        this.rejectPending(new Error('连接已关闭'));
        if (this.ws) {
            const old = this.ws;
            this.ws = null;
            try {
                old.close();
            } catch {
                // 旧 socket 已死时可忽略
            }
        }
    }

    private rejectPending(err: Error): void {
        for (const [, p] of this.pending) {
            clearTimeout(p.timer);
            p.reject(err);
        }
        this.pending.clear();
    }

    private rejectQueue(err: Error): void {
        for (const item of this.queue) {
            item.reject(err);
        }
        this.queue = [];
    }
}

export const wsClient = new WsClient();
