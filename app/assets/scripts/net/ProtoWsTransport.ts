import { HttpClient, NetworkConfig, nextRid } from './HttpClient';
import { wsClient } from './WebSocketClient';
import { Frame, ProtobufCodec, encodeProtoBody, unwrapProtoFrame } from './codec/Codec';
import { Cmd } from './protocol/Cmd';

/** 服务端协商的子协议名（WsProperties.subprotocol）。 */
export const WS_SUBPROTOCOL = 'sanguo-v1';

/** 服务端票据子协议前缀（WsTicketService.SUBPROTOCOL_PREFIX）。 */
const TICKET_PREFIX = 'ticket.';

/**
 * WS 迁移批次。这里是**客户端路由表**，不是“proto 里有没有 message”。
 * 只有服务端网关真正接入的 cmd 才允许走 WS；否则 proto 可编解码但会收到 50100。
 *
 * - B1（live）：0a-7 已上线的读接口 + 战斗链路。
 * - B2~B5：契约已备，等 0a 网关逐批上线；上线后把状态改成 live，再把 GameApi
 *   对应方法的 fallback 换成 viaWsOrRest（或直接通过 helper 自动启用）。
 */
export interface WsMigrationBatch {
    id: number;
    name: string;
    status: 'live' | 'ready' | 'pending';
    cmds: number[];
}

export const WS_MIGRATION_BATCHES: WsMigrationBatch[] = [
    {
        id: 1,
        name: '核心读 + 战斗',
        status: 'live',
        cmds: [
            Cmd.SERVER_LIST,
            Cmd.PLAYER_PROFILE,
            Cmd.STAGE_LIST,
            Cmd.BATTLE_CHALLENGE,
            Cmd.BATTLE_SWEEP,
        ],
    },
    {
        id: 2,
        name: '卡牌 + 招募',
        status: 'ready',
        cmds: [Cmd.CARD_LIST, Cmd.CARD_UPGRADE, Cmd.GACHA_POOLS, Cmd.GACHA_DRAW],
    },
    {
        id: 3,
        name: '任务 + 挂机 + 引导',
        status: 'ready',
        cmds: [
            Cmd.TASK_MAIN,
            Cmd.TASK_MAIN_CLAIM,
            Cmd.IDLE_INFO,
            Cmd.IDLE_CLAIM,
            Cmd.IDLE_QUICK,
            Cmd.GUIDE_STATE,
            Cmd.GUIDE_STEP,
        ],
    },
    {
        id: 4,
        name: '建号 + 君主 + 阵容',
        status: 'ready',
        cmds: [Cmd.PLAYER_INIT, Cmd.PLAYER_LORD, Cmd.FORMATION_SAVE, Cmd.FORMATION_GET],
    },
    {
        id: 5,
        name: '背包 + 流水 + 埋点',
        status: 'pending',
        cmds: [Cmd.TRACK, Cmd.BAG_QUERY, Cmd.ASSET_LOG],
    },
];

const LIVE_WS_CMDS = new Set<number>(
    WS_MIGRATION_BATCHES.filter((b) => b.status === 'live').flatMap((b) => b.cmds),
);

/** 当前连接上且服务端已迁移的 cmd 才可走 WS；其余调用方必须走 REST。 */
export function canUseWs(cmd: number): boolean {
    return wsClient.connected && LIVE_WS_CMDS.has(cmd);
}

/** 批次状态查询（联调报告/调试面板用）。 */
export function wsMigrationStatus(cmd: number): { batch: number; status: WsMigrationBatch['status'] } | null {
    const batch = WS_MIGRATION_BATCHES.find((b) => b.cmds.includes(cmd));
    return batch ? { batch: batch.id, status: batch.status } : null;
}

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
