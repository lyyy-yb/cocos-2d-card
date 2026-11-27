import * as protoRootModule from '../proto/net.js';
import { ApiError, ApiResponse, ErrorCode } from '../ApiEnvelope';

// Cocos 把 CommonJS 产物包成 facade：根对象在 default 上；Node/Vite 下 namespace 本身就是根对象。
// 这里做一次归一，避免“Node 单测全绿、Cocos 运行时 undefined”的假联调。
type ProtoRoot = typeof protoRootModule;
const protoRoot = ((protoRootModule as unknown as { default?: ProtoRoot }).default ?? protoRootModule) as ProtoRoot;

/** Frame 的运行时形状（与 frame.proto 字段一一对应）。 */
export interface Frame {
    seq: number;
    cmd: number;
    code: number;
    traceId: string;
    rid: string;
    /**
     * JSON Codec 下是解码后的对象；Protobuf Codec 下是业务消息的编码字节。
     * 业务字节由 {@link encodeProtoBody}/{@link decodeProtoBody} 按当前 cmd 编解码。
     */
    body: unknown;
}

export interface Codec {
    encode(frame: Frame): Uint8Array;
    decode(data: Uint8Array | ArrayBuffer): Frame;
}

export class JsonCodec implements Codec {
    encode(frame: Frame): Uint8Array {
        return new TextEncoder().encode(JSON.stringify(frame));
    }

    decode(data: Uint8Array | ArrayBuffer): Frame {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        return JSON.parse(new TextDecoder().decode(bytes)) as Frame;
    }
}

function asBytes(body: unknown): Uint8Array {
    if (body === null || body === undefined) {
        return new Uint8Array(0);
    }
    if (body instanceof Uint8Array) {
        return body;
    }
    if (body instanceof ArrayBuffer) {
        return new Uint8Array(body);
    }
    throw new Error('protobuf Frame.body 必须先按 cmd 编成 bytes（用 encodeProtoBody）');
}

/**
 * protobuf 编解码（0a-5 产物）。只负责 Frame 外壳；业务消息由 encode/decodeProtoBody 按 cmd 编解码。
 *
 * decode 会补齐 proto3 默认值：调用方拿到的 Frame 始终有 code=0 / body=空 bytes，
 * 避免 `undefined` 在网络层判定、重连队列里被当成形状不一致。
 */
export class ProtobufCodec implements Codec {
    encode(frame: Frame): Uint8Array {
        const message = protoRoot.net.Frame.fromObject({
            seq: frame.seq,
            cmd: frame.cmd,
            code: frame.code,
            traceId: frame.traceId,
            rid: frame.rid,
            body: asBytes(frame.body),
        });
        const encoded = protoRoot.net.Frame.encode(message).finish();
        // finish() 可能返回 protobufjs 内部 Buffer/View；WS send 与重连队列都需要普通 View 语义
        return new Uint8Array(encoded);
    }

    decode(data: Uint8Array | ArrayBuffer): Frame {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        const frame = protoRoot.net.Frame.decode(bytes);
        return {
            seq: frame.seq ?? 0,
            cmd: frame.cmd ?? 0,
            code: frame.code ?? 0,
            traceId: frame.traceId ?? '',
            rid: frame.rid ?? '',
            body: new Uint8Array(frame.body ?? []),
        };
    }
}

/** cmd 契约。proto 包名也要登记：battle 的请求/响应在 battle namespace，不在 net。 */
interface MessagePair {
    ns: 'net' | 'battle';
    request: string;
    response: string;
}

const MESSAGE_NAMES: Record<number, MessagePair> = {
    [1001]: { ns: 'net', request: 'VersionRequest', response: 'VersionResponse' },
    [1002]: { ns: 'net', request: 'HealthRequest', response: 'HealthResponse' },
    [1003]: { ns: 'net', request: 'PingRequest', response: 'PingResponse' },
    [1010]: { ns: 'net', request: 'ServerListRequest', response: 'ServerListResponse' },
    [1011]: { ns: 'net', request: 'LoginRequest', response: 'LoginResponse' },
    [1012]: { ns: 'net', request: 'RealnameRequest', response: 'RealnameResponse' },
    [1013]: { ns: 'net', request: 'ProfileRequest', response: 'ProfileResponse' },
    [1014]: { ns: 'net', request: 'LogoutRequest', response: 'LogoutResponse' },
    [1020]: { ns: 'net', request: 'TaskMainRequest', response: 'TaskMainResponse' },
    [1021]: { ns: 'net', request: 'TaskClaimRequest', response: 'TaskClaimResponse' },
    [1030]: { ns: 'net', request: 'GachaPoolsRequest', response: 'GachaPoolsResponse' },
    [1031]: { ns: 'net', request: 'GachaDrawRequest', response: 'GachaDrawResponse' },
    [1040]: { ns: 'net', request: 'IdleInfoRequest', response: 'IdleInfoResponse' },
    [1041]: { ns: 'net', request: 'IdleClaimRequest', response: 'IdleClaimResponse' },
    [1042]: { ns: 'net', request: 'IdleQuickRequest', response: 'IdleQuickResponse' },
    [1050]: { ns: 'net', request: 'CardListRequest', response: 'CardListResponse' },
    [1051]: { ns: 'net', request: 'CardUpgradeRequest', response: 'CardUpgradeResponse' },
    [1060]: { ns: 'battle', request: 'BattleChallengeRequest', response: 'BattleChallengeResponse' },
    [1061]: { ns: 'battle', request: 'BattleSweepRequest', response: 'BattleSweepResponse' },
    [1070]: { ns: 'net', request: 'StageListRequest', response: 'StageListResponse' },
    [1080]: { ns: 'net', request: 'FormationSaveRequest', response: 'FormationSaveResponse' },
    [1081]: { ns: 'net', request: 'FormationLoadRequest', response: 'FormationLoadResponse' },
    [1090]: { ns: 'net', request: 'GuideStateRequest', response: 'GuideStateResponse' },
    [1091]: { ns: 'net', request: 'GuideStepRequest', response: 'GuideStepResponse' },
    [1100]: { ns: 'net', request: 'TrackRequest', response: 'TrackResponse' },
    [1101]: { ns: 'net', request: 'BagQueryRequest', response: 'BagQueryResponse' },
    [1102]: { ns: 'net', request: 'AssetLogRequest', response: 'AssetLogResponse' },
    [1103]: { ns: 'net', request: 'PlayerInitRequest', response: 'PlayerInitResponse' },
    [1104]: { ns: 'net', request: 'PlayerCardsRequest', response: 'PlayerCardsResponse' },
    [1105]: { ns: 'net', request: 'PlayerLordRequest', response: 'PlayerLordResponse' },
};

interface StaticMessage {
    fromObject(object: unknown): unknown;
    encode(message: unknown): { finish(): Uint8Array };
    decode(reader: Uint8Array, length?: number): unknown;
    toObject(message: unknown, options?: Record<string, unknown>): Record<string, unknown>;
}

function namespace(name: MessagePair['ns']): Record<string, StaticMessage | undefined> {
    const root = protoRoot as unknown as Record<'net' | 'battle', Record<string, StaticMessage | undefined>>;
    const ns = root[name];
    if (!ns) {
        throw new Error(`proto namespace 不存在: ${name}`);
    }
    return ns;
}

function message(pair: MessagePair, kind: 'request' | 'response'): StaticMessage {
    const m = namespace(pair.ns)[kind === 'request' ? pair.request : pair.response];
    if (!m) {
        throw new Error(`proto 消息不存在: ${pair.ns}.${kind === 'request' ? pair.request : pair.response}`);
    }
    return m;
}

function bytes(value: unknown): Uint8Array {
    if (value instanceof Uint8Array) {
        return value;
    }
    if (value instanceof ArrayBuffer) {
        return new Uint8Array(value);
    }
    return new Uint8Array(0);
}

/** 按 cmd 把业务对象编成 Frame.body。契约缺失时显式失败，不静默退回 JSON。 */
export function encodeProtoBody(cmd: number, body: unknown): Uint8Array {
    const pair = MESSAGE_NAMES[cmd];
    if (!pair) {
        throw new Error(`cmd=${cmd} 的 protobuf 契约未登记`);
    }
    const m = message(pair, 'request');
    return new Uint8Array(m.encode(m.fromObject(body ?? {})).finish());
}

const TO_OBJECT_OPTIONS = { defaults: true, longs: Number, bytes: Uint8Array };

/** 按 cmd 把 Frame.body 解成业务响应对象。 */
export function decodeProtoBody(cmd: number, body: unknown): unknown {
    const pair = MESSAGE_NAMES[cmd];
    if (!pair) {
        throw new Error(`cmd=${cmd} 的 protobuf 契约未登记`);
    }
    const m = message(pair, 'response');
    return m.toObject(m.decode(bytes(body)), TO_OBJECT_OPTIONS);
}

/** WS 响应外壳：code 非 0 抛 ApiError；成功按 cmd 解码并适配现有界面数据形状。 */
export function unwrapProtoFrame<T>(cmd: number, frame: Frame): T {
    if (frame.code !== ErrorCode.OK) {
        // 错误帧的 body 是 UTF-8 文本，不是 response message；保留服务端定位信息
        let msg = `WS 业务错误 code=${frame.code}`;
        try {
            const text = new TextDecoder().decode(bytes(frame.body));
            if (text) {
                msg = text;
            }
        } catch {
            // 保留默认文案
        }
        throw new ApiError(frame.code, msg, frame.traceId);
    }
    return adaptProtoResponse(cmd, decodeProtoBody(cmd, frame.body)) as T;
}

/**
 * 把 proto 响应适配成现有 HTTP `GameApi` 返回形状，让界面迁移 WS 时少改一次。
 * 只做“形状换算”，不做任何数值/资产/战斗计算。
 */
function adaptProtoResponse(cmd: number, data: unknown): unknown {
    if (cmd === 1010) {
        return (data as { servers?: unknown[] }).servers ?? [];
    }
    if (cmd === 1013) {
        const p = data as { wallet?: Record<string, number> };
        return { ...p, wallet: p.wallet ?? {} };
    }
    if (cmd === 1060) {
        return adaptChallenge(data as ProtoChallengeResponse);
    }
    if (cmd === 1061) {
        const s = data as ProtoSweepResponse;
        const balances: Record<string, number> = {};
        for (const item of s.balances) {
            balances[item.key] = item.value;
        }
        return {
            stageId: s.stageId,
            times: s.times,
            rewards: s.rewards.map((r) => ({ key: r.itemKey, count: r.amount })),
            balances,
        };
    }
    return data;
}

interface ProtoReward {
    itemKey: string;
    amount: number;
}

interface ProtoBalance {
    key: string;
    value: number;
}

/** MiniMax 0a-7 的阶段 0 战报 proto 形状（动态字段行，保序）。 */
interface ProtoChallengeResponse {
    stageId: number;
    result: string;
    firstClear: boolean;
    rewards: ProtoReward[];
    balances: ProtoBalance[];
    playerPower: number;
    enemyPower: number;
    hints: string[];
    report: {
        battleId: string;
        seed: string;
        configVersion: string;
        result: string;
        rounds: number;
        /** proto 里叫 elapsedTicks；实际服务端放进来的旧 JSON 口径是 durationMs */
        elapsedTicks: number;
        units: {
            unitId: string;
            cardId: number;
            side: number;
            slot: number;
            isLord: boolean;
            hp: number;
            maxHp: number;
            atk: number;
            pdef: number;
            mdef: number;
            spd: number;
            camp: string;
            skills: number[];
            icon: string;
        }[];
        events: {
            t: number;
            type: string;
            fields: { key: string; kind: number; num: number; value: string; nums: number[] }[];
        }[];
        checksum: string;
    };
}

function adaptChallenge(raw: ProtoChallengeResponse): unknown {
    const balances: Record<string, number> = {};
    for (const item of raw.balances) {
        balances[item.key] = item.value;
    }
    return {
        stageId: raw.stageId,
        result: raw.result,
        firstClear: raw.firstClear,
        rewards: raw.rewards.map((r) => ({ key: r.itemKey, count: r.amount })),
        balances,
        playerPower: raw.playerPower,
        enemyPower: raw.enemyPower,
        hints: raw.hints,
        report: adaptReport(raw.report),
    };
}

/** 动态字段行 -> 旧 HTTP 战报的扁平事件行；field 顺序就是 repeated 顺序，不能排序。 */
function adaptReport(raw: ProtoChallengeResponse['report']): unknown {
    return {
        battleId: raw.battleId,
        seed: raw.seed,
        configVersion: raw.configVersion,
        result: raw.result,
        rounds: raw.rounds,
        durationMs: raw.elapsedTicks,
        units: raw.units,
        events: raw.events.map((row) => {
            const event: Record<string, unknown> = { t: row.t, type: row.type };
            for (const field of row.fields) {
                event[field.key] = protoEventValue(field);
            }
            return event;
        }),
        checksum: raw.checksum,
    };
}

function protoEventValue(field: { kind: number; num: number; value: string; nums: number[] }): unknown {
    // 与服务端 WsCommandRouter.eventValue 的 kind 一致：1 数值 / 2 文本 / 3 布尔 / 4 数值数组
    if (field.kind === 1) {
        return field.num;
    }
    if (field.kind === 3) {
        return field.value === 'true';
    }
    if (field.kind === 4) {
        return field.nums;
    }
    return field.value;
}

/** 兼容旧 ApiResponse 判定（HTTP 迁 WS 过渡期用）。 */
export function isApiResponse(value: unknown): value is ApiResponse<unknown> {
    const v = value as Partial<ApiResponse<unknown>> | null;
    return !!v && typeof v.code === 'number' && 'traceId' in v;
}
