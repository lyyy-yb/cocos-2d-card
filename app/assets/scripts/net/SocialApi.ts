import { HttpClient, nextRid } from './HttpClient';

/**
 * 波 5 社交接口（schema-chat-friends.md）：世界聊天 + 好友。
 * 发言不带 rid（无幂等需求）；好友写操作全带 rid。数值/上限全由服务端给。
 */

export interface ChatMessage {
    seq: number; serverId: number; playerId: number; playerName: string;
    channel: string; content: string; createdAt: string;
}
export interface ChatHistory { items: ChatMessage[]; source: string }

export interface FriendInfo { playerId: number; name: string; level?: number }
export interface FriendList { friends: FriendInfo[]; maxCount: number }
export interface FriendRequestList { items: { playerId: number; name: string }[] }

export const socialApi = {
    history: (limit = 50): Promise<ChatHistory> =>
        HttpClient.get<ChatHistory>('/api/chat/history', { channel: 'WORLD', limit: String(limit) }),
    send: (content: string): Promise<ChatMessage> =>
        HttpClient.post<ChatMessage>('/api/chat/send', { channel: 'WORLD', content }),
    friendList: (): Promise<FriendList> =>
        HttpClient.get<FriendList>('/api/friend/list'),
    friendRequests: (): Promise<FriendRequestList> =>
        HttpClient.get<FriendRequestList>('/api/friend/requests'),
    friendSearch: (name: string): Promise<{ items: FriendInfo[] }> =>
        HttpClient.get<{ items: FriendInfo[] }>('/api/friend/search', { name }),
    friendRequest: (targetPlayerId: number): Promise<unknown> =>
        HttpClient.post('/api/friend/request', { rid: nextRid(), targetPlayerId }),
    friendAgree: (playerId: number): Promise<unknown> =>
        HttpClient.post('/api/friend/agree', { rid: nextRid(), playerId }),
    friendReject: (playerId: number): Promise<unknown> =>
        HttpClient.post('/api/friend/reject', { rid: nextRid(), playerId }),
    friendRemove: (playerId: number): Promise<unknown> =>
        HttpClient.post('/api/friend/remove', { rid: nextRid(), playerId }),
};
