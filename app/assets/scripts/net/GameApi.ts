import { AuthToken, HttpClient } from './HttpClient';
import { canUseWs, protoWs } from './ProtoWsTransport';
import { BattlePlayableReport } from '../battle/BattleReport';
import { Cmd } from './protocol/Cmd';

/** 登录返回（不走外壳）。 */
export interface LoginResult {
    accountId: number;
    playerId: number;
    serverId: number;
    token: string;
    expiresIn: number;
}

export interface ServerInfo {
    id: number;
    name: string;
    status: number;
    [k: string]: unknown;
}

export interface VersionInfo {
    configVersion: string;
    clientVersion: string;
    minClientVersion: string;
    sqlVersion: number;
    clientTooOld: boolean;
    requirement: string;
}

export interface CardRow {
    card_uid: number;
    role_id: number;
    level: number;
    star: number;
    chosen_camp: string | null;
    /** 从当前等级升 1 级的银两花费（服务端按 const 表算，客户端不自算） */
    upgradeCost?: number;
}

export interface StageRow {
    stageId: number;
    chapterId: number;
    nameTerm: number;
    stamina: number;
    /** 推荐战力 = 敌方战力（服务端现算），与战斗同一份属性 */
    recommendPower: number;
    clearCount: number;
    cleared: boolean;
    unlocked: boolean;
}

/** 卡池与公示概率（服务端按 gacha.json 权重给出，公示与实际同源）。 */
export interface GachaPool {
    poolId: number;
    nameTerm: number;
    costKey: string;
    costSingle: number;
    costTen: number;
    pityRarity: number;
    pityCount: number;
    tenRarity: number;
    pityRemaining: number;
    items: { roleId: number; rarity: number; weight: number; percent: string }[];
}

export interface GachaResult {
    results: { roleId: number; rarity: number; cardUid: number; guarantee: string | null }[];
    pityRemaining: number;
}

/** 挂机面板（服务端结算，客户端只展示）。 */
export interface IdleInfo {
    rateStageId: number | null;
    perHour: { key: string; count: number }[];
    elapsedSeconds: number;
    capSeconds: number;
    pending: { key: string; count: number }[];
    quickHours: number;
    quickFreeLeft: number;
    quickPaidLeft: number;
    quickCoinCost: number;
    stamina: number;
    maxStamina: number;
    nextInSeconds: number;
}

/** 功能开放状态与待弹引导（服务端按通关进度判定）。 */
export interface GuideFeature {
    guideId: number;
    feature: string;
    open: boolean;
    stageId: number;
    nameTerm: number;
    descTerm: number;
    tab: string;
    acked: boolean;
}

export interface GuideState {
    features: GuideFeature[];
    /** 下一个该弹的引导 id；没有为 null */
    pending: number | null;
}

/** 当前主线任务。进度由服务端按现状算，客户端只展示。 */
export interface MainTask {
    allDone: boolean;
    taskId: number | null;
    order?: number;
    total?: number;
    descTerm?: number;
    progress?: number;
    goal?: number;
    completed?: boolean;
    rewards?: { key: string; count: number }[];
}

export interface SweepResult {
    stageId: number;
    times: number;
    rewards: { key: string; count: number }[];
    balances: Record<string, number>;
}

export interface ChallengeResult {
    stageId: number;
    result: 'WIN' | 'LOSE' | 'DRAW';
    firstClear: boolean;
    rewards: { key: string; count: number }[];
    balances: Record<string, number>;
    /** 双方战力：输了时用来告诉玩家差的是战力还是站位/阵营 */
    playerPower: number;
    /** 失败归因码（服务端判定）：POWER / NEED_MAGIC / NEED_PHYSICAL / LINEUP；胜利时为空 */
    hints: string[];
    enemyPower: number;
    report: BattlePlayableReport;
}

/** 当前会话。只存内存：令牌落盘会被同机其它应用读到。 */
export const Session = {
    token: '',
    playerId: 0,
};

/**
 * 业务接口的唯一出口：路径、参数名、返回结构都集中在这里，界面层不拼 URL。
 * 字段口径以服务端 Controller 为准（04 §6）。
 *
 * WS 迁移规则：只有 {@link canUseWs} 判定“已连接 + 服务端已迁移”才走 WS；
 * 否则必须走 REST。不要只看 `protoWs.connected`——proto 有 message 不代表网关已接。
 */
function viaWsOrRest<T>(cmd: number, body: unknown, rest: () => Promise<T>): Promise<T> {
    if (canUseWs(cmd)) {
        return protoWs.request<T>(cmd, body);
    }
    return rest();
}

export const GameApi = {
    version(clientVersion: string): Promise<VersionInfo> {
        return HttpClient.raw('GET', '/api/version', undefined, { clientVersion });
    },

    serverList(): Promise<ServerInfo[]> {
        // B1：1010 已迁移；登录前 token/ws 不可用，自动 REST。
        return viaWsOrRest(Cmd.SERVER_LIST, {}, () => HttpClient.raw('GET', '/api/server/list'));
    },

    async login(phone: string, serverId: number): Promise<LoginResult> {
        const r = await HttpClient.raw<LoginResult>('POST', '/api/auth/login', { phone, serverId });
        Session.token = r.token;
        Session.playerId = r.playerId;
        // 后续请求只走 X-Auth-Token 请求头；token 不进 query/body。
        // WS 握手票据也依赖这个 token，失败不阻断 HTTP 过渡期。
        AuthToken.token = r.token;
        void protoWs.connect().catch((e) => console.warn('[GameApi] WS 连接失败，继续 HTTP', e));
        return r;
    },

    profile(): Promise<{ wallet?: Record<string, number>; power?: number; [k: string]: unknown }> {
        return viaWsOrRest(Cmd.PLAYER_PROFILE, {}, () => HttpClient.get('/api/player/profile'));
    },

    lord(): Promise<{ camp: string; linked_card_uid: number; linkedProfession: string; linkedLevel: number }> {
        return HttpClient.get('/api/player/lord');
    },

    initLord(profession: string, camp: string): Promise<{ linkedCardUid: number }> {
        return HttpClient.post('/api/player/init', { profession, camp });
    },

    cards(): Promise<CardRow[]> {
        return HttpClient.get('/api/card/list');
    },

    gachaPools(): Promise<GachaPool[]> {
        return HttpClient.get('/api/gacha/pools');
    },

    gachaDraw(poolId: number, count: 1 | 10): Promise<GachaResult> {
        return HttpClient.post('/api/gacha/draw', { poolId, count });
    },

    upgradeCard(cardUid: number): Promise<{ level: number; cost: number; power: number }> {
        return HttpClient.post('/api/card/upgrade', { cardUid });
    },

    formation(): Promise<{ slots: (number | string | null)[] }> {
        return HttpClient.get('/api/formation', { type: 'MAIN' });
    },

    saveFormation(slots: (number | string | null)[]): Promise<{ slots: (number | string | null)[] }> {
        return HttpClient.post('/api/formation/save', { type: 'MAIN', slots });
    },

    guide(): Promise<GuideState> {
        return HttpClient.get('/api/guide');
    },

    guideStep(guideId: number): Promise<GuideState> {
        return HttpClient.post('/api/guide/step', { guideId });
    },

    mainTask(): Promise<MainTask> {
        return HttpClient.get('/api/task/main');
    },

    claimMainTask(): Promise<{ rewards: { key: string; count: number }[]; next: MainTask }> {
        return HttpClient.post('/api/task/main/claim', {});
    },

    idle(): Promise<IdleInfo> {
        return HttpClient.get('/api/idle');
    },

    idleClaim(): Promise<{ rewards: { key: string; count: number }[] }> {
        return HttpClient.post('/api/idle/claim', {});
    },

    idleQuick(): Promise<{ rewards: { key: string; count: number }[]; free: boolean }> {
        return HttpClient.post('/api/idle/quick', {});
    },

    sweep(stageId: number, times: number): Promise<SweepResult> {
        // B1：1061 已迁移；响应适配层把 RewardItem 还原成 key/count。
        return viaWsOrRest(Cmd.BATTLE_SWEEP, { stageId, times }, () =>
            HttpClient.post('/api/battle/sweep', { stageId, times }));
    },

    stages(): Promise<{ stages: StageRow[] }> {
        return viaWsOrRest(Cmd.STAGE_LIST, {}, () => HttpClient.get('/api/stage/list'));
    },

    /** 带 configVersion：服务端版本闸门据此拒绝"旧表打新仗"（铁律 6）。 */
    challenge(stageId: number, configVersion: string): Promise<ChallengeResult> {
        return viaWsOrRest(Cmd.BATTLE_CHALLENGE, { stageId, configVersion }, () =>
            HttpClient.post('/api/battle/challenge', { stageId, configVersion }));
    },
};
