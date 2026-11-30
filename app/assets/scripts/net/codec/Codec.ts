import * as protoRootModule from '../proto/net.js';
import { ApiError, ApiResponse, ErrorCode } from '../ApiEnvelope';
// 只引类型：SocialApi 运行时会引 GameApi→本文件，值依赖会成环
import type { ChatMessage, FriendRequestPush, FriendResultPush } from '../SocialApi';

// Cocos 把 CommonJS 产物包成 facade：根对象在 default 上；Node/Vite 下 namespace 本身就是根对象。
// 这里做一次归一，避免“Node 单测全绿、Cocos 运行时 undefined”的假联调。
type ProtoRoot = typeof protoRootModule;
const protoRoot = ((protoRootModule as unknown as { default?: ProtoRoot }).default ?? protoRootModule) as ProtoRoot;

/** Frame 的运行时形状（与 frame.proto 字段一一对应）。 */
export interface Frame {
    seq: number;
    cmd: number;
    code: number;
    traceId: string;
    rid: string;
    /**
     * JSON Codec 下是解码后的对象；Protobuf Codec 下是业务消息的编码字节。
     * 业务字节由 {@link encodeProtoBody}/{@link decodeProtoBody} 按当前 cmd 编解码。
     */
    body: unknown;
}

export interface Codec {
    encode(frame: Frame): Uint8Array;
    decode(data: Uint8Array | ArrayBuffer): Frame;
}

export class JsonCodec implements Codec {
    encode(frame: Frame): Uint8Array {
        return new TextEncoder().encode(JSON.stringify(frame));
    }

    decode(data: Uint8Array | ArrayBuffer): Frame {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        return JSON.parse(new TextDecoder().decode(bytes)) as Frame;
    }
}

function asBytes(body: unknown): Uint8Array {
    if (body === null || body === undefined) {
        return new Uint8Array(0);
    }
    if (body instanceof Uint8Array) {
        return body;
    }
    if (body instanceof ArrayBuffer) {
        return new Uint8Array(body);
    }
    throw new Error('protobuf Frame.body 必须先按 cmd 编成 bytes（用 encodeProtoBody）');
}

/**
 * protobuf 编解码（0a-5 产物）。只负责 Frame 外壳；业务消息由 encode/decodeProtoBody 按 cmd 编解码。
 *
 * decode 会补齐 proto3 默认值：调用方拿到的 Frame 始终有 code=0 / body=空 bytes，
 * 避免 `undefined` 在网络层判定、重连队列里被当成形状不一致。
 */
export class ProtobufCodec implements Codec {
    encode(frame: Frame): Uint8Array {
        const message = protoRoot.net.Frame.fromObject({
            seq: frame.seq,
            cmd: frame.cmd,
            code: frame.code,
            traceId: frame.traceId,
            rid: frame.rid,
            body: asBytes(frame.body),
        });
        const encoded = protoRoot.net.Frame.encode(message).finish();
        // finish() 可能返回 protobufjs 内部 Buffer/View；WS send 与重连队列都需要普通 View 语义
        return new Uint8Array(encoded);
    }

    decode(data: Uint8Array | ArrayBuffer): Frame {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        const frame = protoRoot.net.Frame.decode(bytes);
        return {
            seq: frame.seq ?? 0,
            cmd: frame.cmd ?? 0,
            code: frame.code ?? 0,
            traceId: frame.traceId ?? '',
            rid: frame.rid ?? '',
            body: new Uint8Array(frame.body ?? []),
        };
    }
}

/** cmd 契约。proto 包名也要登记：battle 的请求/响应在 battle namespace，不在 net。 */
interface MessagePair {
    ns: 'net' | 'battle';
    request: string;
    response: string;
}

const MESSAGE_NAMES: Record<number, MessagePair> = {
    [1001]: { ns: 'net', request: 'VersionRequest', response: 'VersionResponse' },
    [1002]: { ns: 'net', request: 'HealthRequest', response: 'HealthResponse' },
    [1003]: { ns: 'net', request: 'PingRequest', response: 'PingResponse' },
    [1010]: { ns: 'net', request: 'ServerListRequest', response: 'ServerListResponse' },
    [1011]: { ns: 'net', request: 'LoginRequest', response: 'LoginResponse' },
    [1012]: { ns: 'net', request: 'RealnameRequest', response: 'RealnameResponse' },
    [1013]: { ns: 'net', request: 'ProfileRequest', response: 'ProfileResponse' },
    [1014]: { ns: 'net', request: 'LogoutRequest', response: 'LogoutResponse' },
    [1020]: { ns: 'net', request: 'TaskMainRequest', response: 'TaskMainResponse' },
    [1021]: { ns: 'net', request: 'TaskClaimRequest', response: 'TaskClaimResponse' },
    [1030]: { ns: 'net', request: 'GachaPoolsRequest', response: 'GachaPoolsResponse' },
    [1031]: { ns: 'net', request: 'GachaDrawRequest', response: 'GachaDrawResponse' },
    [1040]: { ns: 'net', request: 'IdleInfoRequest', response: 'IdleInfoResponse' },
    [1041]: { ns: 'net', request: 'IdleClaimRequest', response: 'IdleClaimResponse' },
    [1042]: { ns: 'net', request: 'IdleQuickRequest', response: 'IdleQuickResponse' },
    [1050]: { ns: 'net', request: 'CardListRequest', response: 'CardListResponse' },
    [1051]: { ns: 'net', request: 'CardUpgradeRequest', response: 'CardUpgradeResponse' },
    [1060]: { ns: 'battle', request: 'BattleChallengeRequest', response: 'BattleChallengeResponse' },
    [1061]: { ns: 'battle', request: 'BattleSweepRequest', response: 'BattleSweepResponse' },
    [1070]: { ns: 'net', request: 'StageListRequest', response: 'StageListResponse' },
    [1071]: { ns: 'battle', request: 'BattleReplayRequest', response: 'BattleReplayResponse' },
    [1072]: { ns: 'battle', request: 'BattleRecentRequest', response: 'BattleRecentResponse' },
    [1080]: { ns: 'net', request: 'FormationSaveRequest', response: 'FormationSaveResponse' },
    [1081]: { ns: 'net', request: 'FormationLoadRequest', response: 'FormationLoadResponse' },
    [1090]: { ns: 'net', request: 'GuideStateRequest', response: 'GuideStateResponse' },
    [1091]: { ns: 'net', request: 'GuideStepRequest', response: 'GuideStepResponse' },
    [1100]: { ns: 'net', request: 'TrackRequest', response: 'TrackResponse' },
    [1101]: { ns: 'net', request: 'BagQueryRequest', response: 'BagQueryResponse' },
    [1102]: { ns: 'net', request: 'AssetLogRequest', response: 'AssetLogResponse' },
    [1103]: { ns: 'net', request: 'PlayerInitRequest', response: 'PlayerInitResponse' },
    [1104]: { ns: 'net', request: 'PlayerCardsRequest', response: 'PlayerCardsResponse' },
    [1105]: { ns: 'net', request: 'PlayerLordRequest', response: 'PlayerLordResponse' },
    // 波 5b 社交（social.proto）：pbjs 把 `package net` 下所有文件的消息平铺进 net 命名空间
    // （Java 侧嵌套在 net.Social 外层类，JS 侧没有这个外层，所以直接写 net.ChatSendRequest）。
    [1270]: { ns: 'net', request: 'ChatSendRequest', response: 'ChatSendResponse' },
    [1271]: { ns: 'net', request: 'ChatHistoryRequest', response: 'ChatHistoryResponse' },
    [1280]: { ns: 'net', request: 'FriendRequestRequest', response: 'FriendRequestResponse' },
    [1281]: { ns: 'net', request: 'FriendAgreeRequest', response: 'FriendAgreeResponse' },
    [1282]: { ns: 'net', request: 'FriendRejectRequest', response: 'FriendRejectResponse' },
    [1283]: { ns: 'net', request: 'FriendRemoveRequest', response: 'FriendRemoveResponse' },
    [1284]: { ns: 'net', request: 'FriendBlockRequest', response: 'FriendBlockResponse' },
    [1285]: { ns: 'net', request: 'FriendListRequest', response: 'FriendListResponse' },
    [1286]: { ns: 'net', request: 'FriendRequestsRequest', response: 'FriendRequestsResponse' },
};

interface StaticMessage {
    fromObject(object: unknown): unknown;
    encode(message: unknown): { finish(): Uint8Array };
    decode(reader: Uint8Array, length?: number): unknown;
    toObject(message: unknown, options?: Record<string, unknown>): Record<string, unknown>;
}

function namespace(name: MessagePair['ns']): Record<string, StaticMessage | undefined> {
    const root = protoRoot as unknown as Record<'net' | 'battle', Record<string, StaticMessage | undefined>>;
    const ns = root[name];
    if (!ns) {
        throw new Error(`proto namespace 不存在: ${name}`);
    }
    return ns;
}

function message(pair: MessagePair, kind: 'request' | 'response'): StaticMessage {
    const m = namespace(pair.ns)[kind === 'request' ? pair.request : pair.response];
    if (!m) {
        throw new Error(`proto 消息不存在: ${pair.ns}.${kind === 'request' ? pair.request : pair.response}`);
    }
    return m;
}

function bytes(value: unknown): Uint8Array {
    if (value instanceof Uint8Array) {
        return value;
    }
    if (value instanceof ArrayBuffer) {
        return new Uint8Array(value);
    }
    return new Uint8Array(0);
}

/** 按 cmd 把业务对象编成 Frame.body。契约缺失时显式失败，不静默退回 JSON。 */
export function encodeProtoBody(cmd: number, body: unknown): Uint8Array {
    const pair = MESSAGE_NAMES[cmd];
    if (!pair) {
        throw new Error(`cmd=${cmd} 的 protobuf 契约未登记`);
    }
    const m = message(pair, 'request');
    return new Uint8Array(m.encode(m.fromObject(adaptProtoRequest(cmd, body ?? {}))).finish());
}

/** 请求侧形状转换：九宫格在 proto 里是 repeated string，空位必须用 ''，不能用 null/number。 */
function adaptProtoRequest(cmd: number, body: Record<string, unknown>): Record<string, unknown> {
    if (cmd === 1080) {
        const slots = Array.isArray(body.slots) ? body.slots : [];
        return { ...body, slots: slots.map((slot) => (slot === null || slot === undefined ? '' : String(slot))) };
    }
    return body;
}

const TO_OBJECT_OPTIONS = { defaults: true, longs: Number, bytes: Uint8Array };

/** 按 cmd 把 Frame.body 解成业务响应对象。 */
export function decodeProtoBody(cmd: number, body: unknown): unknown {
    const pair = MESSAGE_NAMES[cmd];
    if (!pair) {
        throw new Error(`cmd=${cmd} 的 protobuf 契约未登记`);
    }
    const m = message(pair, 'response');
    return m.toObject(m.decode(bytes(body)), TO_OBJECT_OPTIONS);
}

/** 解码 10010 余额推送；推送不是 request/response 契约，单独从 net.Push 取。 */
export function decodePushBalance(body: unknown): Record<string, number> {
    const m = namespace('net').PushBalanceChanged;
    if (!m) {
        throw new Error('proto 消息不存在: net.PushBalanceChanged');
    }
    const raw = m.toObject(m.decode(bytes(body)), TO_OBJECT_OPTIONS) as { balances?: { key: string; value: number }[] };
    const out: Record<string, number> = {};
    for (const item of raw.balances ?? []) {
        out[item.key] = item.value;
    }
    return out;
}

// ---------------------------------------------------------------- 波 5b 社交推送解码（10030~10033）
//
// 推送不是 request/response 契约，单独从 net 命名空间取消息（与 decodePushBalance 同法）。
// 返回形状与 SocialApi 的 REST/WS 响应一致：View 拿到的是同一套字段名。

/** 10030 世界聊天推送 → ChatMessage（与 1271 历史行同形状；推送附 serverId）。 */
export function decodePushChatMessage(body: unknown): ChatMessage {
    const raw = decodePushByName('PushChatMessage', body) as unknown as ProtoPushChat;
    return {
        seq: raw.seq,
        serverId: raw.serverId,
        playerId: raw.playerId,
        playerName: raw.playerName,
        channel: raw.channel,
        content: raw.content,
        createdAt: raw.createdAt,
    };
}

/** 10031 私聊推送 → ChatMessage + 会话对端（targetId/targetName）。 */
export function decodePushChatPrivate(body: unknown): ChatMessage & { targetId: number; targetName: string } {
    const raw = decodePushByName('PushChatPrivate', body) as unknown as ProtoPushChat;
    return {
        seq: raw.seq,
        serverId: raw.serverId,
        playerId: raw.playerId,
        playerName: raw.playerName,
        channel: 'PRIVATE',
        content: raw.content,
        createdAt: raw.createdAt,
        targetId: (raw as ProtoPushChatPrivate).targetId,
        targetName: (raw as ProtoPushChatPrivate).targetName,
    };
}

/** 10032 好友申请推送。 */
export function decodePushFriendRequest(body: unknown): FriendRequestPush {
    const raw = decodePushByName('PushFriendRequest', body) as unknown as ProtoPushFriendRequest;
    return {
        fromPlayerId: raw.fromPlayerId,
        fromPlayerName: raw.fromPlayerName,
        createdAt: raw.createdAt,
    };
}

/** 10033 好友申请结果推送（ACCEPTED / REJECTED；BLOCKED/REMOVED 有意不推，契约 R7）。 */
export function decodePushFriendResult(body: unknown): FriendResultPush {
    const raw = decodePushByName('PushFriendResult', body) as unknown as ProtoPushFriendResult;
    return {
        playerId: raw.playerId,
        playerName: raw.playerName,
        result: raw.result,
        createdAt: raw.createdAt,
    };
}

/** 按 proto 消息名解码推送 body；消息缺失显式抛错，不静默回空对象。 */
function decodePushByName(name: string, body: unknown): Record<string, unknown> {
    const m = namespace('net')[name];
    if (!m) {
        throw new Error(`proto 消息不存在: net.${name}`);
    }
    return m.toObject(m.decode(bytes(body)), TO_OBJECT_OPTIONS);
}

/** WS 响应外壳：code 非 0 抛 ApiError；成功按 cmd 解码并适配现有界面数据形状。 */
export function unwrapProtoFrame<T>(cmd: number, frame: Frame): T {
    if (frame.code !== ErrorCode.OK) {
        // 错误帧的 body 是 UTF-8 文本，不是 response message；保留服务端定位信息
        let msg = `WS 业务错误 code=${frame.code}`;
        try {
            const text = new TextDecoder().decode(bytes(frame.body));
            if (text) {
                msg = text;
            }
        } catch {
            // 保留默认文案
        }
        throw new ApiError(frame.code, msg, frame.traceId);
    }
    return adaptProtoResponse(cmd, decodeProtoBody(cmd, frame.body)) as T;
}

/**
 * 把 proto 响应适配成现有 HTTP `GameApi` 返回形状，让界面迁移 WS 时少改一次。
 * 只做“形状换算”，不做任何数值/资产/战斗计算。
 */
function adaptProtoResponse(cmd: number, data: unknown): unknown {
    switch (cmd) {
        case 1010:
            return (data as { servers?: unknown[] }).servers ?? [];
        case 1013: {
            const p = data as { wallet?: Record<string, number> };
            return { ...p, wallet: p.wallet ?? {} };
        }
        case 1020:
            return adaptMainTask(data as ProtoTaskMain);
        case 1021: {
            const r = data as ProtoTaskClaim;
            return {
                taskId: r.taskId,
                rewards: protoRewards(r.rewards),
                balances: protoBalances(r.balances),
                next: adaptMainTask(r.next),
            };
        }
        case 1030:
            return (data as { pools?: ProtoGachaPool[] }).pools?.map(adaptGachaPool) ?? [];
        case 1031: {
            const r = data as ProtoGachaDraw;
            return {
                poolId: r.poolId,
                results: r.results.map((row) => ({
                    roleId: row.roleId,
                    rarity: row.rarity,
                    cardUid: row.cardUid,
                    guarantee: row.guarantee === '' ? null : row.guarantee,
                })),
                balances: protoBalances(r.balances),
                pityCounter: r.pityCounter,
                pityRemaining: r.pityRemaining,
            };
        }
        case 1040:
            return adaptIdleInfo(data as ProtoIdleInfo);
        case 1041:
        case 1042: {
            const r = data as ProtoIdleResult;
            return {
                free: r.free,
                seconds: r.seconds,
                rewards: protoRewards(r.rewards),
                balances: protoBalances(r.balances),
            };
        }
        case 1050:
            return (data as { cards?: ProtoCard[] }).cards?.map((row) => adaptCard(row, true)) ?? [];
        case 1051: {
            const r = data as ProtoCardUpgrade;
            return {
                cardUid: r.cardUid,
                level: r.level,
                cost: r.cost,
                nextCost: r.nextCost === -1 ? null : r.nextCost,
                balances: protoBalances(r.balances),
                power: r.power,
            };
        }
        case 1060:
            return adaptChallenge(data as ProtoChallengeResponse);
        case 1061: {
            const s = data as ProtoSweepResponse;
            return {
                stageId: s.stageId,
                times: s.times,
                rewards: protoRewards(s.rewards),
                balances: protoBalances(s.balances),
            };
        }
        case 1070: {
            const r = data as { stages?: ProtoStageRow[] };
            return { stages: r.stages ?? [] };
        }
        case 1071:
            return adaptReport((data as { report?: ProtoChallengeResponse['report'] }).report
                ?? ({} as ProtoChallengeResponse['report']));
        case 1072:
            return {
                items: ((data as { items?: ProtoBattleReportMeta[] }).items ?? []).map((row) => ({
                    battleId: row.battleId,
                    stageId: row.stageId,
                    battleMode: row.battleMode,
                    result: row.result,
                    createdAt: row.createdAt,
                    checksum: row.checksum,
                    seed: row.seed,
                    configVersion: row.configVersion,
                    rounds: row.rounds,
                    elapsedTicks: row.elapsedTicks,
                })),
            };
        case 1080:
        case 1081: {
            const r = data as ProtoFormation;
            return { type: r.type, slots: r.slots.map(protoSlot), power: r.power };
        }
        case 1090: {
            const r = data as ProtoGuideState;
            return { features: r.features, pending: firstGuideId(r.pending) };
        }
        case 1091: {
            const r = data as ProtoGuideState;
            return { features: r.features, pending: firstGuideId(r.pending) };
        }
        case 1100:
            return { accepted: (data as { accepted: number }).accepted };
        case 1101: {
            const r = data as ProtoBag;
            return {
                wallet: protoWallet(r.wallet),
                items: (r.items ?? []).map((row) => ({ item_key: row.itemKey, count: row.count })),
            };
        }
        case 1102:
            return (data as { rows?: ProtoAssetLogRow[] }).rows?.map((row) => ({
                item_key: row.itemKey,
                delta: row.delta,
                balance_before: row.balanceBefore,
                balance: row.balance,
                reason: row.reason,
                rid: row.rid === '' ? null : row.rid,
                created_at: millisToLocalIso(row.createdAt),
            })) ?? [];
        case 1103: {
            const r = data as Record<string, number | string>;
            return { ...r };
        }
        case 1104:
            return (data as { cards?: ProtoCard[] }).cards?.map((row) => adaptCard(row, false)) ?? [];
        case 1105:
            return adaptLord(data as ProtoLord);
        default:
            return data;
    }
}

type AnyRec = Record<string, any>;

function protoRewards(rows: ProtoReward[] = []): { key: string; count: number }[] {
    return rows.map((row) => ({ key: row.itemKey, count: row.amount }));
}

function protoBalances(rows: ProtoBalance[] = []): Record<string, number> {
    const out: Record<string, number> = {};
    for (const row of rows) {
        out[row.key] = row.value;
    }
    return out;
}

function protoWallet(row?: ProtoWallet): Record<string, number> {
    return row ? { coin: row.coin, silver: row.silver, stamina: row.stamina, diamond: row.diamond } : {};
}

function adaptMainTask(raw: ProtoTaskMain): unknown {
    return {
        allDone: raw.allDone,
        // proto 用 -1 表示 allDone；REST 的 allDone=true 时 taskId 是 null
        taskId: raw.allDone || raw.taskId === -1 ? null : raw.taskId,
        order: raw.order,
        total: raw.total,
        descTerm: raw.descTerm,
        cond: raw.cond,
        target: raw.target,
        progress: raw.progress,
        goal: raw.goal,
        completed: raw.completed,
        rewards: protoRewards(raw.rewards),
    };
}

function adaptGachaPool(raw: ProtoGachaPool): unknown {
    return {
        poolId: raw.poolId,
        nameTerm: raw.nameTerm,
        costKey: raw.costKey,
        costSingle: raw.costSingle,
        costTen: raw.costTen,
        pityRarity: raw.pityRarity,
        pityCount: raw.pityCount,
        tenRarity: raw.tenRarity,
        pityRemaining: raw.pityRemaining,
        items: raw.items,
    };
}

function adaptIdleInfo(raw: ProtoIdleInfo): unknown {
    return {
        rateStageId: raw.rateStageId === -1 ? null : raw.rateStageId,
        perHour: protoRewards(raw.perHour),
        elapsedSeconds: raw.elapsedSeconds,
        capSeconds: raw.capSeconds,
        pending: protoRewards(raw.pending),
        quickHours: raw.quickHours,
        quickFreeLeft: raw.quickFreeLeft,
        quickPaidLeft: raw.quickPaidLeft,
        quickCoinCost: raw.quickCoinCost,
        stamina: raw.stamina,
        maxStamina: raw.maxStamina,
        nextInSeconds: raw.nextInSeconds,
    };
}

/** 卡包不给 upgrade_cost（proto 默认 0）；卡列表 REST/WS 都会给。 */
function adaptCard(raw: ProtoCard, withUpgradeCost: boolean): unknown {
    const out: AnyRec = {
        card_uid: raw.cardUid,
        role_id: raw.roleId,
        level: raw.level,
        star: raw.star,
        chosen_camp: raw.chosenCamp === '' ? null : raw.chosenCamp,
    };
    if (withUpgradeCost) {
        out.upgradeCost = raw.upgradeCost;
    }
    return out;
}

/** proto 阵容格子只能是 string：''=空位、'LORD'=君主、其它是 cardUid 文本。 */
function protoSlot(value: string): number | string | null {
    if (value === '') {
        return null;
    }
    if (value === 'LORD') {
        return value;
    }
    const uid = Number(value);
    return Number.isSafeInteger(uid) ? uid : value;
}

function firstGuideId(rows: ProtoGuideFeature[] = []): number | null {
    return rows.length > 0 ? rows[0].guideId : null;
}

function adaptLord(raw: ProtoLord): unknown {
    return {
        look_id: raw.lookId,
        linked_card_uid: raw.linkedCardUid,
        camp: raw.camp,
        reset_count: raw.resetCount,
        linkedProfession: raw.linkedProfession === '' ? null : raw.linkedProfession,
        linkedLevel: raw.linkedLevel === -1 ? null : raw.linkedLevel,
    };
}

interface ProtoReward {
    itemKey: string;
    amount: number;
}

interface ProtoBalance {
    key: string;
    value: number;
}

interface ProtoWallet {
    coin: number;
    silver: number;
    stamina: number;
    diamond: number;
}

interface ProtoTaskMain {
    allDone: boolean;
    taskId: number;
    order: number;
    total: number;
    descTerm: number;
    cond: string;
    target: number;
    progress: number;
    goal: number;
    completed: boolean;
    rewards: ProtoReward[];
}

interface ProtoTaskClaim {
    taskId: number;
    rewards: ProtoReward[];
    balances: ProtoBalance[];
    next: ProtoTaskMain;
}

interface ProtoGachaPoolItem {
    roleId: number;
    rarity: number;
    weight: number;
    percent: string;
}

interface ProtoGachaPool {
    poolId: number;
    nameTerm: number;
    costKey: string;
    costSingle: number;
    costTen: number;
    pityRarity: number;
    pityCount: number;
    tenRarity: number;
    pityRemaining: number;
    items: ProtoGachaPoolItem[];
}

interface ProtoGachaDraw {
    poolId: number;
    results: {
        roleId: number;
        rarity: number;
        cardUid: number;
        guarantee: string;
    }[];
    balances: ProtoBalance[];
    pityCounter: number;
    pityRemaining: number;
}

interface ProtoIdleReward {
    itemKey: string;
    amount: number;
}

interface ProtoIdleInfo {
    stamina: number;
    maxStamina: number;
    nextInSeconds: number;
    rateStageId: number;
    perHour: ProtoIdleReward[];
    elapsedSeconds: number;
    capSeconds: number;
    pending: ProtoIdleReward[];
    quickHours: number;
    quickFreeLeft: number;
    quickPaidLeft: number;
    quickCoinCost: number;
}

interface ProtoIdleResult {
    free: boolean;
    seconds: number;
    rewards: ProtoReward[];
    balances: ProtoBalance[];
}

interface ProtoCard {
    cardUid: number;
    roleId: number;
    level: number;
    star: number;
    chosenCamp: string;
    upgradeCost: number;
}

interface ProtoCardUpgrade {
    cardUid: number;
    level: number;
    cost: number;
    nextCost: number;
    balances: ProtoBalance[];
    power: number;
}

interface ProtoFormation {
    type: string;
    slots: string[];
    power?: number;
}

interface ProtoGuideFeature {
    guideId: number;
    feature: string;
    open: boolean;
    stageId: number;
    nameTerm: number;
    descTerm: number;
    tab: string;
    acked: boolean;
}

interface ProtoGuideState {
    features: ProtoGuideFeature[];
    pending: ProtoGuideFeature[];
}

interface ProtoBag {
    wallet: ProtoWallet;
    items: { itemKey: string; count: number }[];
}

interface ProtoAssetLogRow {
    itemKey: string;
    delta: number;
    balanceBefore: number;
    balance: number;
    reason: string;
    rid: string;
    createdAt: number;
}

interface ProtoBattleReportMeta {
    battleId: string;
    stageId: number;
    battleMode: number;
    result: string;
    createdAt: number;
    checksum: string;
    seed: string;
    configVersion: string;
    rounds: number;
    elapsedTicks: number;
}

interface ProtoStageRow {
    stageId: number;
    chapterId: number;
    nameTerm: number;
    stamina: number;
    recommendPower: number;
    clearCount: number;
    cleared: boolean;
    unlocked: boolean;
}

interface ProtoLord {
    lookId: number;
    linkedCardUid: number;
    camp: string;
    breakthrough: number;
    resetCount: number;
    linkedProfession: string;
    linkedLevel: number;
}

/** push.proto 的 toObject 原始形状（camelCase，longs:Number）。 */
interface ProtoPushChat {
    seq: number;
    serverId: number;
    playerId: number;
    playerName: string;
    channel: string;
    content: string;
    createdAt: string;
}

/** 10031 比 10030 多会话对端两个字段；channel 服务端不推，客户端定死 PRIVATE。 */
interface ProtoPushChatPrivate extends ProtoPushChat {
    targetId: number;
    targetName: string;
}

interface ProtoPushFriendRequest {
    fromPlayerId: number;
    fromPlayerName: string;
    createdAt: string;
}

interface ProtoPushFriendResult {
    playerId: number;
    playerName: string;
    result: string;
    createdAt: string;
}

/**
 * proto 传毫秒；REST/Jackson 的 LocalDateTime 是无时区 ISO 字符串。
 * 公网服务端 JVM 输出为 UTC（操作系统是 Asia/Shanghai，Java 时区并非同值），
 * 迁移期间保持同一 instant 的 UTC 文本；UI 正式展示再转设备本地时区。
 */
function millisToLocalIso(ms: number): string {
    return new Date(ms).toISOString().slice(0, 19);
}

/** 波 1 扫荡响应（1061）：原代码 as ProtoSweepResponse 但接口一直没登记，这里补上。 */
interface ProtoSweepResponse {
    stageId: number;
    times: number;
    rewards: ProtoReward[];
    balances: ProtoBalance[];
}

/** MiniMax 0a-7 的阶段 0 战报 proto 形状（动态字段行，保序）。 */
interface ProtoChallengeResponse {
    stageId: number;
    result: string;
    firstClear: boolean;
    rewards: ProtoReward[];
    balances: ProtoBalance[];
    playerPower: number;
    enemyPower: number;
    hints: string[];
    report: {
        battleId: string;
        seed: string;
        configVersion: string;
        result: string;
        rounds: number;
        /** proto 里叫 elapsedTicks；实际服务端放进来的旧 JSON 口径是 durationMs */
        elapsedTicks: number;
        units: {
            unitId: string;
            cardId: number;
            side: number;
            slot: number;
            isLord: boolean;
            hp: number;
            maxHp: number;
            atk: number;
            pdef: number;
            mdef: number;
            spd: number;
            camp: string;
            skills: number[];
            icon: string;
        }[];
        events: {
            t: number;
            type: string;
            fields: { key: string; kind: number; num: number; value: string; nums: number[] }[];
        }[];
        checksum: string;
    };
}

function adaptChallenge(raw: ProtoChallengeResponse): unknown {
    const balances: Record<string, number> = {};
    for (const item of raw.balances) {
        balances[item.key] = item.value;
    }
    return {
        stageId: raw.stageId,
        result: raw.result,
        firstClear: raw.firstClear,
        rewards: raw.rewards.map((r) => ({ key: r.itemKey, count: r.amount })),
        balances,
        playerPower: raw.playerPower,
        enemyPower: raw.enemyPower,
        hints: raw.hints,
        report: adaptReport(raw.report),
    };
}

/** 动态字段行 -> 旧 HTTP 战报的扁平事件行；field 顺序就是 repeated 顺序，不能排序。 */
function adaptReport(raw: ProtoChallengeResponse['report']): unknown {
    return {
        battleId: raw.battleId,
        seed: raw.seed,
        configVersion: raw.configVersion,
        result: raw.result,
        rounds: raw.rounds,
        durationMs: raw.elapsedTicks,
        units: (raw.units ?? []) as typeof raw.units,
        events: (raw.events ?? []).map((row) => {
            const event: Record<string, unknown> = { t: row.t, type: row.type };
            for (const field of row.fields) {
                event[field.key] = protoEventValue(field);
            }
            return event;
        }),
        checksum: raw.checksum,
    };
}

function protoEventValue(field: { kind: number; num: number; value: string; nums: number[] }): unknown {
    // 与服务端 WsCommandRouter.eventValue 的 kind 一致：1 数值 / 2 文本 / 3 布尔 / 4 数值数组
    if (field.kind === 1) {
        return field.num;
    }
    if (field.kind === 3) {
        return field.value === 'true';
    }
    if (field.kind === 4) {
        return field.nums;
    }
    return field.value;
}

/** 兼容旧 ApiResponse 判定（HTTP 迁 WS 过渡期用）。 */
export function isApiResponse(value: unknown): value is ApiResponse<unknown> {
    const v = value as Partial<ApiResponse<unknown>> | null;
    return !!v && typeof v.code === 'number' && 'traceId' in v;
}
