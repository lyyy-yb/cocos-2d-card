/**
 * WS 帧编解码。
 *
 * 最终形态是 protobuf（Frame{seq, cmd, code, traceId, rid, body}，proto 由服务端 0a-5 产出）。
 * 在 proto 产物落地前，用 JSON 编解码的 JsonCodec 打底——接口不变，替换实现不改调用方。
 *
 * 禁 map 的原因（设计稿 §8.3）：战报 checksum 按 proto 字段号序拼 canonical 字符串，
 * Java protobuf map 序列化顺序不确定会打红对拍；本 Codec 同样不依赖键序做任何契约。
 */

/** Frame 的运行时形状（与任务书 0a-5 的 frame.proto 字段一一对应）。 */
export interface Frame {
    seq: number;
    cmd: number;
    code: number;
    traceId: string;
    rid: string;
    /** JSON Codec 下是解码后的对象；Protobuf Codec 下是 Uint8Array。 */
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

/**
 * ProtobufCodec 占位：0a-5 的 pbjs/pbts 产物生成后实现。
 * 字段号顺序在 proto 定义里固定，decode 后按字段号序重建 canonical 供 checksum 使用。
 */
export class ProtobufCodec implements Codec {
    encode(): Uint8Array {
        throw new Error('ProtobufCodec 待 0a-5 proto 产物落地后实现（scripts/net/proto/）');
    }

    decode(): Frame {
        throw new Error('ProtobufCodec 待 0a-5 proto 产物落地后实现（scripts/net/proto/）');
    }
}
