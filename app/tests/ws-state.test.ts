import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WsClient, WsState } from '../assets/scripts/net/WebSocketClient';

/** 最小 WebSocket 测试替身：只验证 WsClient 状态机，不发起真实连接。 */
class FakeWebSocket {
    static instances: FakeWebSocket[] = [];
    static OPEN = 1;
    static CONNECTING = 0;
    static CLOSING = 2;
    static CLOSED = 3;

    readyState = FakeWebSocket.CONNECTING;
    binaryType = '';
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onmessage: ((ev: { data: ArrayBuffer }) => void) | null = null;

    constructor(public url: string, public protocols?: string[]) {
        FakeWebSocket.instances.push(this);
    }

    open(): void {
        this.readyState = FakeWebSocket.OPEN;
        this.onopen?.();
    }

    close(): void {
        this.readyState = FakeWebSocket.CLOSED;
        this.onclose?.();
    }

    send(_data: unknown): void {}
}

const states: WsState[] = [];

beforeEach(() => {
    vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
    FakeWebSocket.instances = [];
    states.length = 0;
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('WsClient 状态机（阶段 1 B1）', () => {
    it('连接成功后进入 connected，断线后进入 reconnecting，手动关闭后进入 closed', async () => {
        const ws = new WsClient();
        ws.onState((s) => states.push(s));
        const connecting = ws.connect('ws://lab.test/ws', [], async () => []);
        await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
        FakeWebSocket.instances[0].open();
        await connecting;
        expect(FakeWebSocket.instances).toHaveLength(1);
        expect(ws.state).toBe('connected');

        FakeWebSocket.instances[0].close();
        // onclose 同步调度 reconnecting；等待一次事件循环让 timer 建立
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(ws.state).toBe('reconnecting');

        ws.close();
        expect(ws.state).toBe('closed');

        // 断线时未响应的入队请求会被明确拒绝
        expect(states).toEqual(['idle', 'connecting', 'connected', 'reconnecting', 'closed']);
    });
});
