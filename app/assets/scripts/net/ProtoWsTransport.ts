import { HttpClient, NetworkConfig, nextRid } from './HttpClient';
import { wsClient } from './WebSocketClient';
import { Frame, ProtobufCodec, encodeProtoBody, unwrapProtoFrame } from './codec/Codec';
import { Cmd } from './protocol/Cmd';

/** 服务端协商的子协议名（WsProperties.subprotocol）。 */
export const WS_SUBPROTOCOL = 'sanguo-v1';

/** 服务端票据子协议前缀（WsTicketService.SUBPROTOCOL_PREFIX）。 */
const TICKET_PREFIX = 'ticket.';

interface WsTicketEnvelope {
    code: number;
    msg?: string;
    traceId?: string;
    data?: { ticket?: string; expiresIn?: number };
}

/**
 * Proto WS 传输层（0a-7 联调）。
 *
 * 流程：HTTPS token 换 30 秒一次性 ticket → WebSocket 子协议握手 → protobuf Frame。
 * 长效 token 不进 URL；ticket 用后即焚。未迁移 cmd 由服务端回 50100，客户端显式抛错。
 */
export class ProtoWsTransport {
    /** 换票并建立连接；重复调用会关闭旧连接。 */
    async connect(url = NetworkConfig.wsUrl): Promise<void> {
        if (!url) {
            throw new Error('缺少 wsUrl（client.json / SG_WS_URL）');
        }
        const ticket = await this.ticket();
        wsClient.configure(new ProtobufCodec());
        await wsClient.connect(url, [WS_SUBPROTOCOL, TICKET_PREFIX + ticket]);
    }

    /** 不换票直连，仅测试/调试使用；生产/联调入口用 {@link connect}。 */
    async connectWithTicket(url: string, ticket: string): Promise<void> {
        wsClient.configure(new ProtobufCodec());
        await wsClient.connect(url, [WS_SUBPROTOCOL, TICKET_PREFIX + ticket]);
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

    /** HTTPS 换一次性票据；必须已通过 GameApi.login 写入 AuthToken。 */
    private async ticket(): Promise<string> {
        const raw = await HttpClient.raw<WsTicketEnvelope>('POST', '/api/ws/ticket');
        if (raw.code !== 0) {
            // raw() 已把非 0 外壳抛出；这里是防御，避免服务端形状变化时拿到空 ticket
            throw new Error(raw.msg || `换票失败 code=${raw.code}`);
        }
        const ticket = raw.data?.ticket;
        if (!ticket) {
            throw new Error('换票响应缺少 ticket');
        }
        return ticket;
    }
}

/** 全局单例；业务不要直接持有 WebSocket。 */
export const protoWs = new ProtoWsTransport();

/** 心跳 cmd；WsClient 内部会把回帧登记到 pending，避免“无主响应”日志。 */
export const HEARTBEAT_CMD = Cmd.SYS_PING;
