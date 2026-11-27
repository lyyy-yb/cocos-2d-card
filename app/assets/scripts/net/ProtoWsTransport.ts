import { NetworkConfig, nextRid } from './HttpClient';
import { wsClient } from './WebSocketClient';
import { Frame, ProtobufCodec, encodeProtoBody, unwrapProtoFrame } from './codec/Codec';
import { Cmd } from './protocol/Cmd';

/**
 * Proto WS 传输层（0a-7 预接入）。
 *
 * HTTP `GameApi` 仍可独立运行；等 MiniMax 的 WS 网关就绪后，业务调用迁到这里：
 *   protoWs.connect(NetworkConfig.wsUrl);
 *   const data = await protoWs.request<T>(Cmd.SERVER_LIST, {});
 *
 * Frame 外壳用 protobuf；body 先按 cmd 编成 bytes。未登记 cmd 显式失败，
 * 不允许静默退回 JSON 造成“看似连上、字段全丢”的假联调。
 */
export class ProtoWsTransport {
    /** 连接前切到 protobuf codec；WsClient 禁止在途请求时切换。 */
    async connect(url = NetworkConfig.wsUrl): Promise<void> {
        if (!url) {
            throw new Error('缺少 wsUrl（client.json / SG_WS_URL）');
        }
        wsClient.configure(new ProtobufCodec());
        await wsClient.connect(url);
    }

    request<T>(cmd: number, body: unknown): Promise<T> {
        return wsClient.request(cmd, encodeProtoBody(cmd, body), nextRid())
            .then((frame) => unwrapProtoFrame<T>(cmd, frame));
    }

    subscribePush(cmd: number, cb: (frame: Frame) => void): () => void {
        return wsClient.subscribe(cmd, cb);
    }

    onStatus(cb: (connected: boolean) => void): () => void {
        return wsClient.onStatus(cb);
    }

    close(): void {
        wsClient.close();
    }

    get connected(): boolean {
        return wsClient.connected;
    }
}

/** 全局单例；业务不要直接持有 WebSocket。 */
export const protoWs = new ProtoWsTransport();

/** 心跳帧仍走完整 Frame；PingRequest body 为空 bytes。 */
export const HEARTBEAT_CMD = Cmd.SYS_PING;
