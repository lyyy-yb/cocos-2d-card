import { describe, expect, it } from 'vitest';
import { JsonCodec } from '../assets/scripts/net/codec/Codec';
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
