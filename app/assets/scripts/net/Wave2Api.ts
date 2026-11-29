import { HttpClient } from './HttpClient';

/**
 * 波 2 玩法接口（擂台 / 排行榜 / 邮件）。形状按 2a-wave2 本地服务端（Arena/Rank/Mail Service）。
 * REST 通道；WS cmd 1200~1229 已分配（Cmd.ts），迁移后切 viaWsOrRest。
 */

export interface ArenaOpponent {
    playerId: number; name: string; power: number; score: number;
    defenderId?: number; defenderIsBot?: boolean; botTier?: number;
    camp?: string; level?: number;
}
export interface ArenaInfo {
    seasonId: number; score: number; myRank: number | null; ranked: boolean;
    wins: number; losses: number; dailyUses: number; dailyCount: number;
    remainingUses: number; matchRangePct: number; winScore: number; loseScore: number;
    frozen: boolean; opponents: ArenaOpponent[];
}
export interface ArenaChallenge {
    battleId: string; battleMode: number; stageId: number; result: string; won: boolean;
    scoreDelta: number; score: number; rewards: { key: string; count: number }[];
    balances: Record<string, number>; defenderId?: number; defenderName?: string;
    defenderIsBot?: boolean; report?: unknown;
}
export interface ArenaRecord {
    battleId: string; defenderName: string; defenderIsBot: boolean;
    result: string; scoreDelta: number; createdAt: string;
}
export interface ArenaRecords { records: ArenaRecord[]; total: number }

export interface RankEntry { playerId: number; score: number; rank: number }
export interface RankList {
    type: string; topN: number; total: number; ranked: boolean;
    myRank: number | null; myScore: number | null;
    entries: RankEntry[]; source?: string; skipped?: boolean; message?: string;
}

export interface MailItem {
    mailId: string; titleTerm: number; bodyTerm?: number; dropId?: number;
    isRead: boolean; claimed: boolean; unread?: number;
    createdAt: string; expireAt?: string; items?: { key: string; count: number }[];
    rewards?: { key: string; count: number }[];
}
export interface MailList { total: number; unread: number; mails: MailItem[]; broadcast?: number }
export interface MailClaim {
    mailId: string; rewards: { key: string; count: number }[];
    balances: Record<string, number>; duplicated?: boolean; replayed?: boolean;
}

/** rid 统一走 HttpClient 之外的 nextRid（与 Wave1Api 同款）。 */
import { nextRid } from './HttpClient';

export const wave2Api = {
    arenaInfo: (): Promise<ArenaInfo> => HttpClient.get<ArenaInfo>('/api/arena/info'),
    arenaOpponents: (): Promise<{ opponents: ArenaOpponent[] }> =>
        HttpClient.get<{ opponents: ArenaOpponent[] }>('/api/arena/opponents'),
    arenaChallenge: (defenderId: number): Promise<ArenaChallenge> =>
        HttpClient.post<ArenaChallenge>('/api/arena/challenge', { rid: nextRid(), defenderId }),
    arenaRecords: (): Promise<ArenaRecords> => HttpClient.get<ArenaRecords>('/api/arena/records'),
    rankList: (type: string, topN = 10): Promise<RankList> =>
        HttpClient.get<RankList>('/api/rank/list', { type, topN: String(topN) }),
    mailList: (): Promise<MailList> => HttpClient.get<MailList>('/api/mail'),
    mailClaim: (mailId: string): Promise<MailClaim> =>
        HttpClient.post<MailClaim>('/api/mail/claim', { rid: nextRid(), mailId }),
    mailRead: (mailId: string): Promise<{ mailId: string }> =>
        HttpClient.post<MailClaim>(`/api/mail/read`, { rid: nextRid(), mailId }) as unknown as Promise<{ mailId: string }>,
};
