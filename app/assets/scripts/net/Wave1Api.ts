import { HttpClient, nextRid } from './HttpClient';
import { viaWsOrRest } from './GameApi';
import { Cmd } from './protocol/Cmd';

/**
 * 波 1 玩法接口（副本 / 试炼塔 / 世界 Boss / 每日任务 / 成就 / 签到）。
 *
 * <p>当前服务端只开了 REST（WS cmd 待分配），所以这里直接走 HttpClient；
 * 响应形状按本地真实服务端采样（2026-11-29，sqlVersion 17）。
 * 所有进度 / 次数 / 奖励以服务端为准，客户端只展示。
 */

export interface Reward { key: string; count: number }

export interface DungeonLevel {
    id: number; level: number; nameTerm: number; descTerm: number;
    unlockLevel: number; staminaCost: number; maxRounds: number;
    enemyPower: number; enemyPowerCalc: number;
    monsters: { slot: number; roleId: number; level: number }[];
    firstClear: boolean; dropId: number; firstDropId: number;
    rewards: Reward[]; firstRewards: Reward[];
}
export interface DungeonMode {
    modeId: number; type: 'EXP' | 'COIN' | 'EQUIP' | string;
    dailyLimit: number; attempts: number; clears: number; remaining: number;
    levels: DungeonLevel[];
}
export interface DungeonList { period: string; modes: DungeonMode[] }
export interface DungeonChallenge {
    dungeonId: number; level: number; result: string; firstClear: boolean;
    rewards: Reward[]; firstRewards: Reward[];
    balances: Record<string, number>; report: unknown; stageId: number;
}

export interface TowerInfo {
    modeId: number; maxFloor: number; currentFloor: number; bestFloor: number;
    clearedFloors: number; dailyAttemptLimit: number; todayAttempts: number;
    todayCleared: number; allCleared: boolean; maxRounds: number;
    enemies: { slot: number; roleId: number; level: number }[];
    enemyPower: number; enemyPowerInTable: number; playerPower: number;
}
export interface TowerChallenge {
    floor: number; result: string; won: boolean; firstClear: boolean;
    rewards: Reward[]; balances: Record<string, number>;
    report: unknown; stageId: number; battleMode: number;
}

export interface WorldBoss {
    bossId: number; nameTerm: number; descTerm: number; roleId: number; level: number;
    hp: number; atk: number; def: number; openDays: number[]; open: boolean;
    modeId: number; maxRounds: number; weeklyAttempts: number; attempts: number;
    remainingAttempts: number; totalDamage?: number; bestDamage?: number; rank?: number | null;
    rewards: Reward[]; rankRewards: Reward[]; bossPhases: { hpPctBelow: number; buffId: number }[];
    participateDropId: number;
}
export interface WorldBossList { period: string; bosses: WorldBoss[]; ranking: { playerId: number; damage: number; rank: number }[] }
export interface WorldBossChallenge {
    bossId: number; result: string; damage: number; totalDamage: number; bestDamage: number;
    rank: number | null; rewards: Reward[]; balances: Record<string, number>;
    report: unknown; attempts: number;
}

export interface TaskLike {
    id: number; descTerm: number; nameTerm?: number; cond: string;
    target: number; goal: number; progress: number;
    completed: boolean; claimed: boolean; claimable: boolean;
    dropId: number; rewards: Reward[];
    activity?: number; category?: string;
}
export interface DailyTaskList { period: string; activity: number; tasks: TaskLike[] }
export interface ClaimResult { taskId?: number; achievementId?: number; rewards: Reward[]; balances: Record<string, number> }

export interface SigninState {
    period: string; signDays: number; streak: number; signedToday: boolean; canSign: boolean;
    cycleDays: number; cycleDay: number; cycleProgress: number; cycleRound: number;
    nameTerm: number; makeupCost: number; todayRewards: Reward[]; lastDay: string;
}
export interface SigninResult { day: number; signDays: number; streak: number; rewards: Reward[]; balances: Record<string, number> }

// HttpClient.get/post 已做信封解包与业务错误抛出（ApiError），这里只补类型与 rid。
const rid = (): string => nextRid();

export const wave1Api = {
    dungeonList: (): Promise<DungeonList> => viaWsOrRest<DungeonList>(Cmd.DUNGEON_LIST, {}, () => HttpClient.get<DungeonList>('/api/dungeon/list')),
    /** 副本挑战按 {modeId, level}（服务端 requireInt 口径；不是 dungeonId——本地 E2E 核对）。 */
    dungeonChallenge: (modeId: number, level: number): Promise<DungeonChallenge> =>
        viaWsOrRest<DungeonChallenge>(Cmd.DUNGEON_CHALLENGE, { rid: rid(), modeId, level }, () => HttpClient.post<DungeonChallenge>('/api/dungeon/challenge', { rid: rid(), modeId, level })),
    towerInfo: (): Promise<TowerInfo> => viaWsOrRest<TowerInfo>(Cmd.TOWER_INFO, {}, () => HttpClient.get<TowerInfo>('/api/tower/info')),
    /** 塔挑战必须带 floor（服务端 requireInt(body,"floor")——本地真实 E2E 抓到的契约缺口）。 */
    towerChallenge: (floor: number): Promise<TowerChallenge> =>
        viaWsOrRest<TowerChallenge>(Cmd.TOWER_CHALLENGE, { rid: rid(), floor }, () => HttpClient.post<TowerChallenge>('/api/tower/challenge', { rid: rid(), floor })),
    worldBossList: (): Promise<WorldBossList> => viaWsOrRest<WorldBossList>(Cmd.WORLD_BOSS_LIST, {}, () => HttpClient.get<WorldBossList>('/api/worldboss/list')),
    worldBossChallenge: (bossId: number): Promise<WorldBossChallenge> =>
        viaWsOrRest<WorldBossChallenge>(Cmd.WORLD_BOSS_CHALLENGE, { rid: rid(), bossId }, () => HttpClient.post<WorldBossChallenge>('/api/worldboss/challenge', { rid: rid(), bossId })),
    dailyTaskList: (): Promise<DailyTaskList> => viaWsOrRest<DailyTaskList>(Cmd.DAILY_TASK_LIST, {}, () => HttpClient.get<DailyTaskList>('/api/daily-task/list')),
    dailyTaskClaim: (taskId: number): Promise<ClaimResult> =>
        viaWsOrRest<ClaimResult>(Cmd.DAILY_TASK_CLAIM, { rid: rid(), taskId }, () => HttpClient.post<ClaimResult>('/api/daily-task/claim', { rid: rid(), taskId })),
    achievementList: (): Promise<{ achievements: TaskLike[] }> =>
        viaWsOrRest<{ achievements: TaskLike[] }>(Cmd.ACHIEVEMENT_LIST, {}, () => HttpClient.get<{ achievements: TaskLike[] }>('/api/achievement/list')),
    achievementClaim: (achievementId: number): Promise<ClaimResult> =>
        viaWsOrRest<ClaimResult>(Cmd.ACHIEVEMENT_CLAIM, { rid: rid(), achievementId }, () => HttpClient.post<ClaimResult>('/api/achievement/claim', { rid: rid(), achievementId })),
    signinState: (): Promise<SigninState> => viaWsOrRest<SigninState>(Cmd.SIGNIN_STATE, {}, () => HttpClient.get<SigninState>('/api/signin/state')),
    signinClaim: (): Promise<SigninResult> =>
        viaWsOrRest<SigninResult>(Cmd.SIGNIN_CLAIM, { rid: rid() }, () => HttpClient.post<SigninResult>('/api/signin/claim', { rid: rid() })),
};
