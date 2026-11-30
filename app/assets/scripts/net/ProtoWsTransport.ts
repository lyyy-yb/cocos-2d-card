import { HttpClient, NetworkConfig, nextRid } from './HttpClient';
import { wsClient } from './WebSocketClient';
import {
    decodePushBalance,
    decodePushChatMessage,
    decodePushChatPrivate,
    decodePushFriendRequest,
    decodePushFriendResult,
    Frame,
    ProtobufCodec,
    encodeProtoBody,
    unwrapProtoFrame,
} from './codec/Codec';
import type { WsState } from './WebSocketClient';
import type { ChatMessage, FriendRequestPush, FriendResultPush } from './SocialApi';
import { Cmd } from './protocol/Cmd';

/** 服务端协商的子协议名（WsProperties.subprotocol）。 */
export const WS_SUBPROTOCOL = 'sanguo-v1';

/** 服务端票据子协议前缀（WsTicketService.SUBPROTOCOL_PREFIX）。 */
const TICKET_PREFIX = 'ticket.';

/**
 * WS 迁移批次。这里是**客户端路由表**，不是“proto 里有没有 message”。
 * 服务端 0a-7 已完成除 5 个有意留 REST 外的全部业务 cmd；每批都可以翻 live。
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
        status: 'live',
        cmds: [Cmd.CARD_LIST, Cmd.CARD_UPGRADE, Cmd.GACHA_POOLS, Cmd.GACHA_DRAW],
    },
    {
        id: 3,
        name: '任务 + 挂机 + 引导',
        status: 'live',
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
        status: 'live',
        cmds: [Cmd.PLAYER_INIT, Cmd.PLAYER_LORD, Cmd.FORMATION_SAVE, Cmd.FORMATION_GET, Cmd.PLAYER_CARDS],
    },
    {
        id: 5,
        name: '背包 + 流水 + 埋点',
        status: 'live',
        cmds: [Cmd.TRACK, Cmd.BAG_QUERY, Cmd.ASSET_LOG],
    },
    {
        id: 6,
        name: '波 1 玩法（副本/塔/Boss/每日/成就/签到）',
        status: 'live',
        cmds: [
            Cmd.DUNGEON_LIST, Cmd.DUNGEON_CHALLENGE, Cmd.DUNGEON_SWEEP,
            Cmd.TOWER_INFO, Cmd.TOWER_CHALLENGE,
            Cmd.WORLD_BOSS_LIST, Cmd.WORLD_BOSS_CHALLENGE,
            Cmd.DAILY_TASK_LIST, Cmd.DAILY_TASK_CLAIM,
            Cmd.ACHIEVEMENT_LIST, Cmd.ACHIEVEMENT_CLAIM,
            Cmd.SIGNIN_STATE, Cmd.SIGNIN_CLAIM, Cmd.SIGNIN_MAKEUP,
            Cmd.ACTIVITY_BOX_LIST, Cmd.ACTIVITY_BOX_CLAIM,
        ],
    },
    {
        id: 7,
        name: '波 2 玩法（擂台/排行榜/邮件，REST 优先待迁移）',
        status: 'ready',
        cmds: [
            Cmd.ARENA_INFO, Cmd.ARENA_OPPONENTS, Cmd.ARENA_CHALLENGE,
            Cmd.ARENA_RECORDS, Cmd.ARENA_RANK,
            Cmd.RANK_LIST,
        ],
    },
    {
        id: 8,
        name: '波 5b 社交（聊天/好友，schema-chat-friends.md §5.3）',
        status: 'live',
        cmds: [
            Cmd.CHAT_SEND, Cmd.CHAT_HISTORY,
            Cmd.FRIEND_REQUEST, Cmd.FRIEND_AGREE, Cmd.FRIEND_REJECT,
            Cmd.FRIEND_REMOVE, Cmd.FRIEND_BLOCK, Cmd.FRIEND_LIST, Cmd.FRIEND_REQUESTS,
        ],
    },
];

/** 有意留 REST 的 5 个：1001 版本 / 1002 健康 / 1011 登录 / 1012 实名 / 1014 登出。 */
export const REST_ONLY_CMDS = [1001, 1002, 1011, 1012, 1014] as const;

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
    /** 每次建连/重连都换新票；重复调用会关闭旧连接。 */
    async connect(url = NetworkConfig.wsUrl): Promise<void> {
        if (!url) {
            throw new Error('缺少 wsUrl（client.json / SG_WS_URL）');
        }
        wsClient.configure(new ProtobufCodec());
        await wsClient.connect(url, [], async () => this.protocolsWithTicket());
    }

    /** 不换票直连，仅测试/调试使用；生产/联调入口用 {@link connect}。 */
    async connectWithTicket(url: string, ticket: string): Promise<void> {
        wsClient.configure(new ProtobufCodec());
        await wsClient.connect(url, await this.protocolsWithTicket(ticket));
    }

    request<T>(cmd: number, body: unknown): Promise<T> {
        return wsClient.request(cmd, encodeProtoBody(cmd, body), nextRid())
            .then((frame) => unwrapProtoFrame<T>(cmd, frame));
    }

    subscribePush(cmd: number, cb: (frame: Frame) => void): () => void {
        return wsClient.subscribe(cmd, cb);
    }

    /** 订阅余额推送；body 是 protobuf，先还原成旧 REST 的 wallet 对象形状。 */
    subscribeBalances(cb: (balances: Record<string, number>) => void): () => void {
        return this.subscribePush(Cmd.PUSH_BALANCE_CHANGED, (frame) => {
            cb(decodePushBalance(frame.body));
        });
    }

    // ---------------------------------------------------------------- 波 5b 社交推送订阅（10030~10033）
    //
    // 生命周期约定：页面 render() 建一次订阅、dispose() 统一退订；WsClient 的
    // pushListeners 不随 socket 重建，断线期间订阅保持、重连后服务端会继续推——
    // 所以业务只订阅一次，**不要在 onStatus 回调里反复 subscribe**（会堆积回调）。

    /** 10030 世界聊天推送 → ChatMessage（与 1271 history 行同形状）。 */
    subscribeChatMessages(cb: (msg: ChatMessage) => void): () => void {
        return this.subscribePush(Cmd.PUSH_CHAT_MESSAGE, (frame) => {
            cb(decodePushChatMessage(frame.body));
        });
    }

    /** 10031 私聊推送 → ChatMessage + 会话对端。 */
    subscribeChatPrivate(cb: (msg: ChatMessage & { targetId: number; targetName: string }) => void): () => void {
        return this.subscribePush(Cmd.PUSH_CHAT_PRIVATE, (frame) => {
            cb(decodePushChatPrivate(frame.body));
        });
    }

    /** 10032 好友申请推送。 */
    subscribeFriendRequests(cb: (push: FriendRequestPush) => void): () => void {
        return this.subscribePush(Cmd.PUSH_FRIEND_REQUEST, (frame) => {
            cb(decodePushFriendRequest(frame.body));
        });
    }

    /** 10033 好友申请结果推送（ACCEPTED / REJECTED）。 */
    subscribeFriendResults(cb: (push: FriendResultPush) => void): () => void {
        return this.subscribePush(Cmd.PUSH_FRIEND_RESULT, (frame) => {
            cb(decodePushFriendResult(frame.body));
        });
    }

    onStatus(cb: (connected: boolean) => void): () => void {
        return wsClient.onStatus(cb);
    }

    onState(cb: (state: WsState) => void): () => void {
        return wsClient.onState(cb);
    }

    close(): void {
        wsClient.close();
    }

    get connected(): boolean {
        return wsClient.connected;
    }

    /** 初始握手与每次重连都用新的子协议参数。 */
    private async protocolsWithTicket(explicitTicket?: string): Promise<string[]> {
        const ticket = explicitTicket ?? await this.ticket();
        return [WS_SUBPROTOCOL, TICKET_PREFIX + ticket];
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
