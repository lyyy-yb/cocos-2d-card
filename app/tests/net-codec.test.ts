import { describe, expect, it } from 'vitest';
import * as protoNet from '../assets/scripts/net/proto/net';
import { JsonCodec, ProtobufCodec, decodePushBalance, encodeProtoBody, decodeProtoBody, unwrapProtoFrame } from '../assets/scripts/net/codec/Codec';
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

    it('body 必须按 cmd 预编码；未登记 cmd 显式失败，不退回 JSON', () => {
        const codec = new ProtobufCodec();
        expect(() => codec.encode({ seq: 1, cmd: 1, code: 0, traceId: '', rid: '', body: { echo: 'x' } }))
            .toThrow(/必须先按 cmd 编成 bytes/);
        expect(() => encodeProtoBody(9999, {})).toThrow(/protobuf 契约未登记/);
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

    it('battle 响应适配回 HTTP 界面形状；事件字段顺序与类型保留', () => {
        const reportMessage = protoNet.battle.BattleReportV1.fromObject({
            battleId: 'BR_x',
            seed: '123',
            configVersion: '0.19.0',
            result: 'WIN',
            rounds: 2,
            elapsedTicks: 1800,
            units: [{
                unitId: 'p0', cardId: 10001, side: 1, slot: 0, isLord: true,
                hp: 120, maxHp: 130, atk: 21, pdef: 10, mdef: 8, spd: 100,
                camp: 'SHU', skills: [20011], icon: 'role_10001',
            }],
            events: [
                { t: 0, type: 'BATTLE_START', fields: [{ key: 'seed', kind: 2, value: '123', num: 0, nums: [] }] },
                { t: 10, type: 'DAMAGE', fields: [
                    { key: 'src', kind: 2, value: 'p0', num: 0, nums: [] },
                    { key: 'dst', kind: 2, value: 'e0', num: 0, nums: [] },
                    { key: 'value', kind: 1, num: 7, value: '', nums: [] },
                    { key: 'hpAfter', kind: 1, num: 113, value: '', nums: [] },
                    { key: 'crit', kind: 3, value: 'false', num: 0, nums: [] },
                ] },
            ],
            checksum: 'abc',
        });
        const respBody = new Uint8Array(protoNet.battle.BattleChallengeResponse.encode(
            protoNet.battle.BattleChallengeResponse.fromObject({
                stageId: 1001,
                result: 'WIN',
                firstClear: true,
                rewards: [{ itemKey: 'coin', amount: 3 }],
                balances: [{ key: 'coin', value: 103 }],
                playerPower: 10,
                enemyPower: 9,
                hints: [],
                report: reportMessage,
            }),
        ).finish());

        const codec = new ProtobufCodec();
        const frame = codec.decode(codec.encode({
            seq: 1, cmd: Cmd.BATTLE_CHALLENGE, code: 0, traceId: 't', rid: 'r', body: respBody,
        }));
        const result = unwrapProtoFrame<any>(Cmd.BATTLE_CHALLENGE, frame);
        expect(result.rewards).toEqual([{ key: 'coin', count: 3 }]);
        expect(result.balances).toEqual({ coin: 103 });
        expect(result.report.durationMs).toBe(1800);
        expect(result.report.units[0].camp).toBe('SHU');
        expect(result.report.events[1]).toEqual({
            t: 10, type: 'DAMAGE', src: 'p0', dst: 'e0', value: 7, hpAfter: 113, crit: false,
        });
    });

    it('10010 余额推送解码成旧 wallet 形状', () => {
        const message = protoNet.net.PushBalanceChanged.fromObject({
            balances: [
                { key: 'coin', value: 120 },
                { key: 'stamina', value: 98 },
            ],
        });
        const body = new Uint8Array(protoNet.net.PushBalanceChanged.encode(message).finish());
        expect(decodePushBalance(body)).toEqual({ coin: 120, stamina: 98 });
    });

    it('1071/1072 战报回放与列表适配为旧 HTTP 形状', () => {
        const codec = new ProtobufCodec();
        const reportMessage = protoNet.battle.BattleReportV1.fromObject({
            battleId: 'BR_REPLAY',
            seed: '123',
            configVersion: '0.19.0',
            result: 'WIN',
            rounds: 2,
            elapsedTicks: 900,
            units: [{
                unitId: 'p0', cardId: 10001, side: 1, slot: 0, isLord: true,
                hp: 100, maxHp: 100, atk: 20, pdef: 10, mdef: 8, spd: 100,
                camp: 'SHU', skills: [20011], icon: 'role_10001',
            }],
            events: [
                { t: 0, type: 'BATTLE_START', fields: [{ key: 'seed', kind: 2, value: '123', num: 0, nums: [] }] },
            ],
            checksum: 'abc',
        });
        const replayBody = new Uint8Array(protoNet.battle.BattleReplayResponse.encode(
            protoNet.battle.BattleReplayResponse.fromObject({ report: reportMessage, found: true }),
        ).finish());
        const replayFrame = codec.decode(codec.encode({
            seq: 1, cmd: Cmd.BATTLE_REPLAY, code: 0, traceId: 't', rid: 'r', body: replayBody,
        }));
        const replay = unwrapProtoFrame<any>(Cmd.BATTLE_REPLAY, replayFrame);
        expect(replay.battleId).toBe('BR_REPLAY');
        expect(replay.durationMs).toBe(900);
        expect(replay.events[0].seed).toBe('123');

        const recentBody = new Uint8Array(protoNet.battle.BattleRecentResponse.encode(
            protoNet.battle.BattleRecentResponse.fromObject({
                items: [{
                    battleId: 'BR_REPLAY', stageId: 101, battleMode: 1, result: 'WIN',
                    createdAt: 123456789, checksum: 'abc', seed: '123',
                    configVersion: '0.19.0', rounds: 2, elapsedTicks: 900,
                }],
            }),
        ).finish());
        const recentFrame = codec.decode(codec.encode({
            seq: 2, cmd: Cmd.BATTLE_RECENT, code: 0, traceId: 't', rid: 'r', body: recentBody,
        }));
        const recent = unwrapProtoFrame<any>(Cmd.BATTLE_RECENT, recentFrame);
        expect(recent.items).toEqual([{
            battleId: 'BR_REPLAY', stageId: 101, battleMode: 1, result: 'WIN',
            createdAt: 123456789, checksum: 'abc', seed: '123',
            configVersion: '0.19.0', rounds: 2, elapsedTicks: 900,
        }]);
    });
});
