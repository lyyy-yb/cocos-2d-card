import { describe, expect, it } from 'vitest';
import * as protoNet from '../assets/scripts/net/proto/net';
import { JsonCodec, ProtobufCodec, encodeProtoBody, decodeProtoBody } from '../assets/scripts/net/codec/Codec';
import { Cmd, isPush } from '../assets/scripts/net/protocol/Cmd';

describe('JsonCodec', () => {
    it('encode/decode round-trip 保留全部字段（含 body 对象）', () => {
        const codec = new JsonCodec();
        const frame = {
            seq: 42,
            cmd: Cmd.BATTLE_CHALLENGE,
            code: 0,
            traceId: 'abc',
            rid: 'r123-uuid',
            body: { stageId: 1001, configVersion: '0.19.0' },
        };
        const decoded = codec.decode(codec.encode(frame));
        expect(decoded).toEqual(frame);
    });

    it('decode 接受 ArrayBuffer 输入', () => {
        const codec = new JsonCodec();
        const bytes = codec.encode({ seq: 1, cmd: 2, code: 3, traceId: 't', rid: 'r', body: null });
        const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        expect(codec.decode(buf as ArrayBuffer).cmd).toBe(2);
    });
});

describe('cmd 分配', () => {
    it('推送段 >= 10000 且 isPush 判定正确', () => {
        expect(isPush(Cmd.PUSH_SESSION_KICKED)).toBe(true);
        expect(isPush(Cmd.PUSH_BALANCE_CHANGED)).toBe(true);
        expect(isPush(Cmd.BATTLE_CHALLENGE)).toBe(false);
        expect(isPush(9999)).toBe(false);
        expect(isPush(10000)).toBe(true);
    });

    it('业务号段不与推送段重叠', () => {
        const business = Object.entries(Cmd)
            .filter(([k]) => !k.startsWith('PUSH'))
            .map(([, v]) => v as number);
        expect(Math.max(...business)).toBeLessThan(10000);
    });
});

describe('ProtobufCodec（0a-5 产物）', () => {
    it('Frame 外壳 round-trip；proto3 默认值显式补齐', () => {
        const codec = new ProtobufCodec();
        const business = encodeProtoBody(Cmd.SYS_PING, { echo: 'pong' });
        const frame = { seq: 42, cmd: Cmd.SYS_PING, code: 0, traceId: 't', rid: 'r', body: business };
        const bytes = codec.encode(frame);
        const decoded = codec.decode(bytes);
        expect(decoded.seq).toBe(42);
        expect(decoded.cmd).toBe(Cmd.SYS_PING);
        expect(decoded.code).toBe(0);
        expect(decoded.traceId).toBe('t');
        expect(decoded.rid).toBe('r');
        expect(Array.from(decoded.body as Uint8Array)).toEqual(Array.from(business));
    });

    it('body 必须按 cmd 预编码；未登记的 1060 显式失败，不退回 JSON', () => {
        const codec = new ProtobufCodec();
        expect(() => codec.encode({ seq: 1, cmd: 1, code: 0, traceId: '', rid: '', body: { echo: 'x' } }))
            .toThrow(/必须先按 cmd 编成 bytes/);
        expect(() => encodeProtoBody(Cmd.BATTLE_CHALLENGE, {})).toThrow(/protobuf 契约未登记/);
    });

    it('业务消息按 cmd 编解码（Ping Request/Response）', () => {
        const req = encodeProtoBody(Cmd.SYS_PING, { echo: 'hello' });
        const raw = decodeProtoBody(Cmd.SYS_PING, req) as { echo: string; serverTimeMs?: number };
        expect(raw.echo).toBe('hello');

        const codec = new ProtobufCodec();
        const respMessage = protoNet.net.PingResponse.fromObject({ echo: 'hello', serverTimeMs: 123 });
        const respBody = new Uint8Array(protoNet.net.PingResponse.encode(respMessage).finish());
        const respFrame = codec.decode(codec.encode({
            seq: 1,
            cmd: Cmd.SYS_PING,
            code: 0,
            traceId: 't',
            rid: 'r',
            body: respBody,
        }));
        const resp = decodeProtoBody(Cmd.SYS_PING, respFrame.body) as { echo: string; serverTimeMs?: number };
        expect(resp.echo).toBe('hello');
        expect(resp.serverTimeMs ?? 0).toBe(123);
    });
});
