import { HttpClient, nextRid } from './HttpClient';
import { viaWsOrRest } from './GameApi';
import { Cmd } from './protocol/Cmd';

/**
 * 波 5/5b 社交接口（schema-chat-friends.md §5）：世界聊天 + 好友。
 *
 * <p>波 6 WS 化：9 个 cmd（1270/1271/1280~1286）走 {@link viaWsOrRest}——WS 优先、REST 兜底；
 * 解除拉黑（1287）/ 搜索（1288）/ 已发申请（1289）服务端未迁，保持纯 REST。
 * 数值/上限/冷却/敏感词全由服务端给，客户端只展示。
 *
 * <p>形状口径以 `protocol/social.proto` 为准：WS 1270/1271 响应**不带 serverId**
 * （REST 带；客户端界面两处都不用），故 {@link ChatMessage.serverId} 是可选字段。
 * 写操作（好友五项）带业务 rid（{@link nextRid}，同一逻辑操作两条通道用同一个 rid）；
 * 发言不带 rid（契约 C5：无幂等需求，REST 传输层注入的 rid 服务端忽略）。
 */

export interface ChatMessage {
    seq: number;
    /** 1270/1271 的 WS 响应无此字段（social.proto 未定义）；REST 与 10030 推送带。 */
    serverId?: number;
    playerId: number;
    playerName: string;
    channel: string;
    content: string;
    createdAt: string;
}

/** 1270 发言响应：消息本体 + delivered（实际送达在线数）。 */
export interface ChatSendResult extends ChatMessage {
    delivered?: number;
}

export interface ChatHistory { items: ChatMessage[]; source: string }

export interface FriendInfo { playerId: number; name: string; level?: number }
export interface FriendList { friends: FriendInfo[]; maxCount: number }
export interface FriendRequestList { items: { playerId: number; name: string }[] }

/** 1280 申请响应。 */
export interface FriendRequestResult { targetId: number; name: string }
/** 1281 同意响应。 */
export interface FriendAgreeResult { playerId: number; name: string }

/** 10032 好友申请推送（推给被申请方）。 */
export interface FriendRequestPush {
    fromPlayerId: number;
    fromPlayerName: string;
    createdAt: string;
}

/** 10033 好友申请结果推送（推给申请人；BLOCKED/REMOVED 有意不推——不暴露拉黑事实）。 */
export interface FriendResultPush {
    playerId: number;
    playerName: string;
    result: string;
    createdAt: string;
}

export const socialApi = {
    /** 1271 历史：WS 优先、REST 兜底。 */
    history: (limit = 50): Promise<ChatHistory> =>
        viaWsOrRest(Cmd.CHAT_HISTORY, { channel: 'WORLD', limit }, () =>
            HttpClient.get<ChatHistory>('/api/chat/history', { channel: 'WORLD', limit: String(limit) })),

    /** 1270 发言（不带业务 rid，契约 C5）。 */
    send: (content: string): Promise<ChatSendResult> =>
        viaWsOrRest(Cmd.CHAT_SEND, { channel: 'WORLD', content }, () =>
            HttpClient.post<ChatSendResult>('/api/chat/send', { channel: 'WORLD', content })),

    /** 1285 好友列表（双向 ACCEPTED）+ 上限。 */
    friendList: (): Promise<FriendList> =>
        viaWsOrRest(Cmd.FRIEND_LIST, {}, () => HttpClient.get<FriendList>('/api/friend/list')),

    /** 1286 收到的申请（服务端按 created_at 倒序）。 */
    friendRequests: (): Promise<FriendRequestList> =>
        viaWsOrRest(Cmd.FRIEND_REQUESTS, {}, () => HttpClient.get<FriendRequestList>('/api/friend/requests')),

    /** 搜索玩家（1288 未迁 WS，保持 REST；名前缀、限同服，服务端排除自己）。 */
    friendSearch: (name: string): Promise<{ items: FriendInfo[] }> =>
        HttpClient.get<{ items: FriendInfo[] }>('/api/friend/search', { name }),

    /** 1280 申请加好友：同 rid 重放不产生第二条申请（幂等键 (player_id, rid)）。 */
    friendRequest: (targetPlayerId: number): Promise<FriendRequestResult> => {
        const rid = nextRid();
        return viaWsOrRest(Cmd.FRIEND_REQUEST, { rid, targetPlayerId }, () =>
            HttpClient.post<FriendRequestResult>('/api/friend/request', { rid, targetPlayerId }));
    },

    /** 1281 同意对方的申请。 */
    friendAgree: (playerId: number): Promise<FriendAgreeResult> => {
        const rid = nextRid();
        return viaWsOrRest(Cmd.FRIEND_AGREE, { rid, playerId }, () =>
            HttpClient.post<FriendAgreeResult>('/api/friend/agree', { rid, playerId }));
    },

    /** 1282 拒绝申请（幂等：删 PENDING 行）。 */
    friendReject: (playerId: number): Promise<unknown> => {
        const rid = nextRid();
        return viaWsOrRest(Cmd.FRIEND_REJECT, { rid, playerId }, () =>
            HttpClient.post('/api/friend/reject', { rid, playerId }));
    },

    /** 1283 删好友：双向 ACCEPTED 都删。 */
    friendRemove: (playerId: number): Promise<unknown> => {
        const rid = nextRid();
        return viaWsOrRest(Cmd.FRIEND_REMOVE, { rid, playerId }, () =>
            HttpClient.post('/api/friend/remove', { rid, playerId }));
    },

    /** 1284 拉黑：删双向 ACCEPTED + 写单向 BLOCKED；双方列表互不可见、广播互相过滤。 */
    friendBlock: (playerId: number): Promise<unknown> => {
        const rid = nextRid();
        return viaWsOrRest(Cmd.FRIEND_BLOCK, { rid, playerId }, () =>
            HttpClient.post('/api/friend/block', { rid, playerId }));
    },

    /** 解除拉黑（1287 未迁 WS，保持 REST）：删 BLOCKED 行，双方回到非好友（要重新申请）。 */
    friendUnblock: (playerId: number): Promise<unknown> =>
        HttpClient.post('/api/friend/unblock', { rid: nextRid(), playerId }),
};
