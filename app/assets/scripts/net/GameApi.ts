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
    balances: Record<string, number>;
    pityCounter: number;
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

export interface UpgradeCardResult {
    cardUid: number;
    level: number;
    cost: number;
    nextCost: number | null;
    balances: Record<string, number>;
    power: number;
}

export interface LordInfo {
    look_id: number;
    linked_card_uid: number;
    camp: string;
    reset_count: number;
    linkedProfession: string | null;
    linkedLevel: number | null;
    linkedRoleId?: number;
}

export interface InitLordResult {
    lordRoleId: number;
    lordProfession: string;
    camp: string;
    linkedCardUid: number;
    initialCardRoleId: number;
}

export interface FormationResult {
    type?: string;
    slots: (number | string | null)[];
    power?: number;
}

export interface TaskClaimResult {
    taskId: number;
    rewards: { key: string; count: number }[];
    balances: Record<string, number>;
    next: MainTask;
}

export interface IdleResult {
    free: boolean;
    seconds: number;
    rewards: { key: string; count: number }[];
    balances: Record<string, number>;
}

export interface TrackEvent {
    name: string;
    payload?: string;
}

export interface TrackResult {
    accepted: number;
}

export interface BagResult {
    wallet: Record<string, number>;
    items: { item_key: string; count: number }[];
}

export interface AssetLogRow {
    item_key: string;
    delta: number;
    balance_before: number;
    balance: number;
    reason: string;
    rid: string;
    created_at: number;
}

export interface BattleReportMeta {
    battleId: string;
    stageId: number;
    battleMode: number;
    result: 'WIN' | 'LOSE' | 'DRAW';
    createdAt: number;
    checksum: string;
    seed: string;
    configVersion: string;
    rounds: number;
    elapsedTicks: number;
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
export function viaWsOrRest<T>(cmd: number, body: unknown, rest: () => Promise<T>): Promise<T> {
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

    lord(): Promise<LordInfo> {
        return viaWsOrRest(Cmd.PLAYER_LORD, {}, () => HttpClient.get('/api/player/lord'));
    },

    initLord(profession: string, camp: string): Promise<InitLordResult> {
        return viaWsOrRest(Cmd.PLAYER_INIT, { profession, camp }, () =>
            HttpClient.post('/api/player/init', { profession, camp }));
    },

    cards(): Promise<CardRow[]> {
        return viaWsOrRest(Cmd.CARD_LIST, {}, () => HttpClient.get('/api/card/list'));
    },

    /** 1104 卡包：只给持有实例，不带升级花费。 */
    playerCards(): Promise<CardRow[]> {
        return viaWsOrRest(Cmd.PLAYER_CARDS, {}, () => HttpClient.post('/api/player/cards', {}));
    },

    gachaPools(): Promise<GachaPool[]> {
        return viaWsOrRest(Cmd.GACHA_POOLS, {}, () => HttpClient.get('/api/gacha/pools'));
    },

    gachaDraw(poolId: number, count: 1 | 10): Promise<GachaResult> {
        return viaWsOrRest(Cmd.GACHA_DRAW, { poolId, count }, () =>
            HttpClient.post('/api/gacha/draw', { poolId, count }));
    },

    upgradeCard(cardUid: number): Promise<UpgradeCardResult> {
        return viaWsOrRest(Cmd.CARD_UPGRADE, { cardUid }, () =>
            HttpClient.post('/api/card/upgrade', { cardUid }));
    },

    formation(): Promise<FormationResult> {
        return viaWsOrRest(Cmd.FORMATION_GET, { type: 'MAIN' }, () =>
            HttpClient.get('/api/formation', { type: 'MAIN' }));
    },

    saveFormation(slots: (number | string | null)[]): Promise<FormationResult> {
        return viaWsOrRest(Cmd.FORMATION_SAVE, { type: 'MAIN', slots }, () =>
            HttpClient.post('/api/formation/save', { type: 'MAIN', slots }));
    },

    guide(): Promise<GuideState> {
        return viaWsOrRest(Cmd.GUIDE_STATE, {}, () => HttpClient.get('/api/guide'));
    },

    guideStep(guideId: number): Promise<GuideState> {
        return viaWsOrRest(Cmd.GUIDE_STEP, { guideId }, () =>
            HttpClient.post('/api/guide/step', { guideId }));
    },

    mainTask(): Promise<MainTask> {
        return viaWsOrRest(Cmd.TASK_MAIN, {}, () => HttpClient.get('/api/task/main'));
    },

    claimMainTask(): Promise<TaskClaimResult> {
        return viaWsOrRest(Cmd.TASK_MAIN_CLAIM, {}, () =>
            HttpClient.post('/api/task/main/claim', {}));
    },

    idle(): Promise<IdleInfo> {
        return viaWsOrRest(Cmd.IDLE_INFO, {}, () => HttpClient.get('/api/idle'));
    },

    idleClaim(): Promise<IdleResult> {
        return viaWsOrRest(Cmd.IDLE_CLAIM, {}, () => HttpClient.post('/api/idle/claim', {}));
    },

    idleQuick(): Promise<IdleResult> {
        return viaWsOrRest(Cmd.IDLE_QUICK, {}, () => HttpClient.post('/api/idle/quick', {}));
    },

    /** 1100 埋点：WS 从握手属性补 player/server；REST 仍按旧契约显式带 token。 */
    track(events: TrackEvent[], clientVersion: string): Promise<TrackResult> {
        return viaWsOrRest(Cmd.TRACK, { events, clientVersion }, () =>
            HttpClient.post('/api/track', { events, clientVersion, token: Session.token }));
    },

    /** 1101 背包：货币 + 道具。 */
    bag(): Promise<BagResult> {
        return viaWsOrRest(Cmd.BAG_QUERY, {}, () => HttpClient.post('/api/bag/query', {}));
    },

    /** 1102 资产流水：客诉排查入口。 */
    assetLog(itemKey: string, limit = 50): Promise<AssetLogRow[]> {
        return viaWsOrRest(Cmd.ASSET_LOG, { itemKey, limit }, () =>
            HttpClient.post('/api/asset/log', {}, { itemKey, limit }));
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

    /** 1072：最近战报元信息；用于回放列表。 */
    battleReports(limit = 10): Promise<BattleReportMeta[]> {
        return viaWsOrRest(Cmd.BATTLE_RECENT, { limit }, async () => {
            const r = await HttpClient.get<{ items: BattleReportMeta[] }>('/api/battle/reports', {
                limit: String(limit),
            });
            return r.items ?? [];
        });
    },

    /** 1071：按 battleId 拉回完整可播放战报；checksum 由播放器复核。 */
    battleReport(battleId: string): Promise<BattlePlayableReport> {
        return viaWsOrRest(Cmd.BATTLE_REPLAY, { battleId }, async () => {
            const r = await HttpClient.get<{ report: BattlePlayableReport }>('/api/battle/report', {
                battleId,
            });
            return r.report;
        });
    },
};
