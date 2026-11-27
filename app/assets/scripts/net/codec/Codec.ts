import * as protoRoot from '../proto/net.js';
import { ApiError, ApiResponse, ErrorCode } from '../ApiEnvelope';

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
 * protobuf 编解码（0a-5 产物）。只负责 Frame 外壳；业务消息由 ProtoMessages 按 cmd 编解码。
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

/** cmd -> [请求消息名, 响应消息名]。单一来源仍是 protocol/*.proto + cmd 分配表。 */
const MESSAGE_NAMES: Record<number, [string, string]> = {
    [1001]: ['VersionRequest', 'VersionResponse'],
    [1002]: ['HealthRequest', 'HealthResponse'],
    [1003]: ['PingRequest', 'PingResponse'],
    [1010]: ['ServerListRequest', 'ServerListResponse'],
    [1011]: ['LoginRequest', 'LoginResponse'],
    [1012]: ['RealnameRequest', 'RealnameResponse'],
    [1013]: ['ProfileRequest', 'ProfileResponse'],
    [1014]: ['LogoutRequest', 'LogoutResponse'],
    [1020]: ['TaskMainRequest', 'TaskMainResponse'],
    [1021]: ['TaskClaimRequest', 'TaskClaimResponse'],
    [1030]: ['GachaPoolsRequest', 'GachaPoolsResponse'],
    [1031]: ['GachaDrawRequest', 'GachaDrawResponse'],
    [1040]: ['IdleInfoRequest', 'IdleInfoResponse'],
    [1041]: ['IdleClaimRequest', 'IdleClaimResponse'],
    [1042]: ['IdleQuickRequest', 'IdleQuickResponse'],
    [1050]: ['CardListRequest', 'CardListResponse'],
    [1051]: ['CardUpgradeRequest', 'CardUpgradeResponse'],
    // 1060/1061 等 0a-7 补契约后加入；这里刻意不猜测字段，防止两端漂移
    [1070]: ['StageListRequest', 'StageListResponse'],
    [1080]: ['FormationSaveRequest', 'FormationSaveResponse'],
    [1081]: ['FormationLoadRequest', 'FormationLoadResponse'],
    [1090]: ['GuideStateRequest', 'GuideStateResponse'],
    [1091]: ['GuideStepRequest', 'GuideStepResponse'],
    [1100]: ['TrackRequest', 'TrackResponse'],
    [1101]: ['BagQueryRequest', 'BagQueryResponse'],
    [1102]: ['AssetLogRequest', 'AssetLogResponse'],
    [1103]: ['PlayerInitRequest', 'PlayerInitResponse'],
    [1104]: ['PlayerCardsRequest', 'PlayerCardsResponse'],
    [1105]: ['PlayerLordRequest', 'PlayerLordResponse'],
};

interface StaticMessage {
    fromObject(object: unknown): unknown;
    encode(message: unknown): { finish(): Uint8Array };
    decode(reader: Uint8Array, length?: number): unknown;
}

function message(name: string): StaticMessage {
    const ns = protoRoot.net as unknown as Record<string, StaticMessage | undefined>;
    const m = ns[name];
    if (!m) {
        throw new Error(`proto 消息不存在: net.${name}（先检查 protocol/*.proto 与生成产物）`);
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

/** 按 cmd 把业务对象编成 Frame.body。请求契约缺失时显式失败，不静默退回 JSON。 */
export function encodeProtoBody(cmd: number, body: unknown): Uint8Array {
    const pair = MESSAGE_NAMES[cmd];
    if (!pair) {
        throw new Error(`cmd=${cmd} 的 protobuf 契约未登记（等 0a-7 补齐后加入 MESSAGE_NAMES）`);
    }
    const req = message(pair[0]).fromObject(body ?? {});
    return new Uint8Array(message(pair[0]).encode(req).finish());
}

/** 按 cmd 把 Frame.body 解成业务响应对象。int64 转 Number（游戏数值/ID 当前在 JS 安全整数内）。 */
export function decodeProtoBody(cmd: number, body: unknown): unknown {
    const pair = MESSAGE_NAMES[cmd];
    if (!pair) {
        throw new Error(`cmd=${cmd} 的 protobuf 契约未登记（等 0a-7 补齐后加入 MESSAGE_NAMES）`);
    }
    const decoded = message(pair[1]).decode(bytes(body));
    return message(pair[1]).toObject(decoded, { defaults: true, longs: Number, bytes: Uint8Array });
}

/** WS 响应外壳：code 非 0 抛 ApiError；成功返回按 cmd 解码后的 data。 */
export function unwrapProtoFrame<T>(cmd: number, frame: Frame): T {
    if (frame.code !== ErrorCode.OK) {
        throw new ApiError(frame.code, `WS 业务错误 code=${frame.code}`, frame.traceId);
    }
    return decodeProtoBody(cmd, frame.body) as T;
}

/** 兼容旧 ApiResponse 判定（HTTP 迁 WS 过渡期用）。 */
export function isApiResponse(value: unknown): value is ApiResponse<unknown> {
    const v = value as Partial<ApiResponse<unknown>> | null;
    return !!v && typeof v.code === 'number' && 'traceId' in v;
}
