import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as protoNet from '../assets/scripts/net/proto/net';
import {
    ProtobufCodec,
    decodeProtoBody,
    decodePushChatMessage,
    decodePushChatPrivate,
    decodePushFriendRequest,
    decodePushFriendResult,
    encodeProtoBody,
    unwrapProtoFrame,
} from '../assets/scripts/net/codec/Codec';
import { ApiError, ErrorCode } from '../assets/scripts/net/ApiEnvelope';
import { Cmd } from '../assets/scripts/net/protocol/Cmd';
import { protoWs, WS_SUBPROTOCOL } from '../assets/scripts/net/ProtoWsTransport';

/**
 * 波 5b 社交契约注册与推送解码（单测，不依赖真实服务端）。
 *
 * - 9 个 cmd（1270/1271/1280~1286）必须在 Codec.MESSAGE_NAMES 登记且消息名与
 *   social.proto 一致：漏登一条，encodeProtoBody 就会显式抛「契约未登记」。
 * - 4 条推送（10030~10033）解码成与 SocialApi REST/WS 相同的 camelCase 形状。
 * - 订阅转发 / 退订用 FakeWebSocket 注入整条链路（Frame 外壳 → protobuf body → 回调形状）。
 */

interface StaticMsg {
    fromObject(o: unknown): unknown;
    encode(m: unknown): { finish(): Uint8Array };
}

function msg(name: string): StaticMsg {
    // 与 Codec.ts 同款归一：Cocos facade 下根对象在 default 上，Node 下就是模块本身
    const mod = protoNet as unknown as { default?: { net: Record<string, StaticMsg> }; net?: Record<string, StaticMsg> };
    const root = mod.default ?? (mod as { net: Record<string, StaticMsg> });
    const m = root.net[name];
    if (!m) {
        throw new Error(`proto 消息不存在: net.${name}`);
    }
    return m;
}

function encodeMsg(name: string, obj: Record<string, unknown>): Uint8Array {
    const m = msg(name);
    return new Uint8Array(m.encode(m.fromObject(obj)).finish());
}

describe('社交 9 cmd 契约登记（1270/1271/1280~1286）', () => {
    const CASES: { cmd: number; request: string; response: string; body: Record<string, unknown> }[] = [
        { cmd: Cmd.CHAT_SEND, request: 'ChatSendRequest', response: 'ChatSendResponse', body: { channel: 'WORLD', content: '你好' } },
        { cmd: Cmd.CHAT_HISTORY, request: 'ChatHistoryRequest', response: 'ChatHistoryResponse', body: { channel: 'WORLD', limit: 30 } },
        { cmd: Cmd.FRIEND_REQUEST, request: 'FriendRequestRequest', response: 'FriendRequestResponse', body: { rid: 'r-1', targetPlayerId: 42 } },
        { cmd: Cmd.FRIEND_AGREE, request: 'FriendAgreeRequest', response: 'FriendAgreeResponse', body: { rid: 'r-2', playerId: 42 } },
        { cmd: Cmd.FRIEND_REJECT, request: 'FriendRejectRequest', response: 'FriendRejectResponse', body: { rid: 'r-3', playerId: 42 } },
        { cmd: Cmd.FRIEND_REMOVE, request: 'FriendRemoveRequest', response: 'FriendRemoveResponse', body: { rid: 'r-4', playerId: 42 } },
        { cmd: Cmd.FRIEND_BLOCK, request: 'FriendBlockRequest', response: 'FriendBlockResponse', body: { rid: 'r-5', playerId: 42 } },
        { cmd: Cmd.FRIEND_LIST, request: 'FriendListRequest', response: 'FriendListResponse', body: {} },
        { cmd: Cmd.FRIEND_REQUESTS, request: 'FriendRequestsRequest', response: 'FriendRequestsResponse', body: {} },
    ];

    it('请求侧：encodeProtoBody 按 proto 编码（snake_case 字段自动映射）', () => {
        for (const c of CASES) {
            // 未登记 / 消息名写错都会在 encodeProtoBody 里显式抛错
            const bytes = encodeProtoBody(c.cmd, c.body);
            expect(bytes.length).toBeGreaterThanOrEqual(0);
        }
    });

    it('响应侧：decodeProtoBody 还原成 camelCase 形状（与 REST 字段名一致）', () => {
        expect(decodeProtoBody(Cmd.CHAT_SEND, encodeMsg('ChatSendResponse', {
            seq: 7, playerId: 42, playerName: '少主', channel: 'WORLD', content: '你好',
            createdAt: '2026-11-30 12:00:00', delivered: 3,
        }))).toEqual({
            seq: 7, playerId: 42, playerName: '少主', channel: 'WORLD', content: '你好',
            createdAt: '2026-11-30 12:00:00', delivered: 3,
        });

        expect(decodeProtoBody(Cmd.CHAT_HISTORY, encodeMsg('ChatHistoryResponse', {
            items: [{ seq: 1, playerId: 42, playerName: '少主', channel: 'WORLD', content: '嗨', createdAt: 't1' }],
            source: 'redis',
        }))).toEqual({
            items: [{ seq: 1, playerId: 42, playerName: '少主', channel: 'WORLD', content: '嗨', createdAt: 't1' }],
            source: 'redis',
        });

        expect(decodeProtoBody(Cmd.FRIEND_LIST, encodeMsg('FriendListResponse', {
            friends: [{ playerId: 42, name: '少主' }], maxCount: 100,
        }))).toEqual({ friends: [{ playerId: 42, name: '少主' }], maxCount: 100 });

        expect(decodeProtoBody(Cmd.FRIEND_REQUESTS, encodeMsg('FriendRequestsResponse', {
            items: [{ playerId: 43, name: '路人' }],
        }))).toEqual({ items: [{ playerId: 43, name: '路人' }] });
    });

    it('错误帧：unwrapProtoFrame 抛 ApiError（错误 body 是 UTF-8 文本）', () => {
        const body = new TextEncoder().encode('功能未开放');
        try {
            unwrapProtoFrame(Cmd.CHAT_HISTORY, { seq: 1, cmd: Cmd.CHAT_HISTORY, code: ErrorCode.FEATURE_LOCKED, traceId: 't', rid: 'r', body });
            expect.unreachable('必须抛错');
        } catch (e) {
            expect(e).toBeInstanceOf(ApiError);
            expect((e as ApiError).code).toBe(ErrorCode.FEATURE_LOCKED);
            expect((e as ApiError).message).toBe('功能未开放');
        }
    });
});

describe('社交推送解码（10030~10033）', () => {
    it('10030 世界聊天推送 → ChatMessage（与 1271 历史行同形状，附 serverId）', () => {
        const decoded = decodePushChatMessage(encodeMsg('PushChatMessage', {
            seq: 9, serverId: 1, playerId: 42, playerName: '少主',
            channel: 'WORLD', content: '大家好', createdAt: '2026-11-30 12:00:00',
        }));
        expect(decoded).toEqual({
            seq: 9, serverId: 1, playerId: 42, playerName: '少主',
            channel: 'WORLD', content: '大家好', createdAt: '2026-11-30 12:00:00',
        });
    });

    it('10031 私聊推送 → ChatMessage + 会话对端；channel 客户端定死 PRIVATE', () => {
        const decoded = decodePushChatPrivate(encodeMsg('PushChatPrivate', {
            seq: 10, serverId: 1, playerId: 43, playerName: '好友甲',
            content: '悄悄话', createdAt: '2026-11-30 12:01:00', targetId: 42, targetName: '少主',
        }));
        expect(decoded).toEqual({
            seq: 10, serverId: 1, playerId: 43, playerName: '好友甲',
            channel: 'PRIVATE', content: '悄悄话', createdAt: '2026-11-30 12:01:00',
            targetId: 42, targetName: '少主',
        });
    });

    it('10032 好友申请推送', () => {
        expect(decodePushFriendRequest(encodeMsg('PushFriendRequest', {
            fromPlayerId: 43, fromPlayerName: '路人', createdAt: '2026-11-30 12:02:00',
        }))).toEqual({ fromPlayerId: 43, fromPlayerName: '路人', createdAt: '2026-11-30 12:02:00' });
    });

    it('10033 好友申请结果推送（ACCEPTED / REJECTED）', () => {
        expect(decodePushFriendResult(encodeMsg('PushFriendResult', {
            playerId: 43, playerName: '路人', result: 'ACCEPTED', createdAt: '2026-11-30 12:03:00',
        }))).toEqual({ playerId: 43, playerName: '路人', result: 'ACCEPTED', createdAt: '2026-11-30 12:03:00' });
    });
});

/** 最小 WebSocket 测试替身（同 ws-state.test）：open()/close() 手动驱动，onmessage 模拟服务端下行。 */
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

describe('社交推送订阅（经 protoWs 的整条链路）', () => {
    beforeEach(() => {
        vi.stubGlobal('WebSocket', FakeWebSocket as unknown as typeof WebSocket);
        FakeWebSocket.instances = [];
    });

    afterEach(() => {
        protoWs.close();
        vi.unstubAllGlobals();
    });

    /** 连上 FakeWebSocket 并注入一条 protobuf 推送帧。 */
    async function connectedAndPush(cmd: number, msgName: string, payload: Record<string, unknown>): Promise<void> {
        const connecting = protoWs.connectWithTicket('ws://lab.test/ws', 'ticket-stub');
        await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
        FakeWebSocket.instances[0].open();
        await connecting;
        const frameBytes = new ProtobufCodec().encode({
            seq: 0, cmd, code: 0, traceId: '', rid: '', body: encodeMsg(msgName, payload),
        });
        FakeWebSocket.instances[0].onmessage?.({ data: frameBytes.slice().buffer as ArrayBuffer });
    }

    it('subscribeChatMessages 收到 10030 后回调 ChatMessage 形状', async () => {
        const got: unknown[] = [];
        const unsub = protoWs.subscribeChatMessages((m) => got.push(m));
        try {
            await connectedAndPush(Cmd.PUSH_CHAT_MESSAGE, 'PushChatMessage', {
                seq: 9, serverId: 1, playerId: 42, playerName: '少主',
                channel: 'WORLD', content: '推送链路', createdAt: '2026-11-30 12:00:00',
            });
            await vi.waitFor(() => expect(got).toHaveLength(1));
            expect(got[0]).toMatchObject({ seq: 9, playerId: 42, content: '推送链路', channel: 'WORLD' });
        } finally {
            unsub();
        }
    });

    it('退订后不再收到推送（页面 dispose 的契约）', async () => {
        const got: unknown[] = [];
        const unsub = protoWs.subscribeFriendRequests((p) => got.push(p));
        unsub();
        await connectedAndPush(Cmd.PUSH_FRIEND_REQUEST, 'PushFriendRequest', {
            fromPlayerId: 43, fromPlayerName: '路人', createdAt: '2026-11-30 12:02:00',
        });
        // 推送已注入：无监听时不应有任何回调（WsClient 会打「无主推送」也不回调）
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(got).toHaveLength(0);
    });

    it('握手子协议仍带 sanguo-v1（连接参数不受社交迁移影响）', async () => {
        const connecting = protoWs.connectWithTicket('ws://lab.test/ws', 'ticket-stub');
        await vi.waitFor(() => expect(FakeWebSocket.instances).toHaveLength(1));
        expect(FakeWebSocket.instances[0].protocols).toEqual([WS_SUBPROTOCOL, 'ticket.ticket-stub']);
        FakeWebSocket.instances[0].open();
        await connecting;
    });
});
