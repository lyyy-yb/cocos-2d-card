import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthToken, HttpClient, NetworkConfig, nextRid } from '../assets/scripts/net/HttpClient';
import { Cmd } from '../assets/scripts/net/protocol/Cmd';
import { protoWs, WS_SUBPROTOCOL } from '../assets/scripts/net/ProtoWsTransport';
import { WsClient } from '../assets/scripts/net/WebSocketClient';
import {
    ProtobufCodec,
    decodePushChatMessage,
    decodePushChatPrivate,
    decodePushFriendRequest,
    decodePushFriendResult,
    encodeProtoBody,
    unwrapProtoFrame,
} from '../assets/scripts/net/codec/Codec';
import { ApiError, ErrorCode } from '../assets/scripts/net/ApiEnvelope';
import type {
    ChatHistory,
    ChatMessage,
    ChatSendResult,
    FriendList,
    FriendRequestList,
} from '../assets/scripts/net/SocialApi';
import type {
    AssetLogRow,
    BagResult,
    CardRow,
    ChallengeResult,
    FormationResult,
    GachaPool,
    GachaResult,
    GuideState,
    IdleInfo,
    IdleResult,
    InitLordResult,
    LordInfo,
    LoginResult,
    MainTask,
    ServerInfo,
    StageRow,
    SweepResult,
    TaskClaimResult,
    TrackResult,
} from '../assets/scripts/net/GameApi';

/**
 * B1~B5 REST / WS 对照（0a-7 + 0b）。
 *
 * 默认跳过：需要本地 game-server（REST 8080 + WS /ws）和 MySQL。
 * 跑法：
 *   WS_E2E=1 npx vitest run tests/ws-rest-parity.e2e.test.ts
 *
 * 对照口径：
 * - 有意留 REST 的 5 个 cmd 不进本表；
 * - 读接口以 REST 真实返回为基准，比较业务字段 / 全字段；
 * - 战报两次调用用不同 rid，但 seed 不含 rid，所以 checksum / units / events 必须等价；
 * - 写接口只做形状对照或结果字段对照，避免同账户两次累计导致 balances 无法比。
 */

const RUN_E2E = process.env.WS_E2E === '1';
const BASE_URL = process.env.WS_E2E_BASE_URL || 'http://127.0.0.1:8080';
const WS_URL = process.env.WS_E2E_WS_URL || 'ws://127.0.0.1:8080/ws';
/**
 * 战闸要求与 /api/version 上报的服务端 configVersion 精确一致（铁律 6）。
 * 这里不写死：beforeAll 以服务端真实值为准（写死的 0.19.0 停在波 2 时代，服务端已 0.20.0）。
 */
let CONFIG_VERSION = '0.19.0';

// HttpClient 只允许走统一 XHR；Node 用 fetch 垫一个最小实现。
class FetchXhr {
    status = 0;
    responseText = '';
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;
    timeout = 0;
    private method = 'GET';
    private url = '';
    private headers: Record<string, string> = {};

    open(method: string, url: string): void {
        this.method = method;
        this.url = url;
    }

    setRequestHeader(key: string, value: string): void {
        this.headers[key] = value;
    }

    async send(body?: unknown): Promise<void> {
        try {
            const res = await fetch(this.url, {
                method: this.method,
                headers: this.headers,
                body: this.method === 'POST'
                    ? (typeof body === 'string' ? body : JSON.stringify(body ?? {}))
                    : undefined,
                signal: AbortSignal.timeout(this.timeout || NetworkConfig.timeoutMs),
            });
            this.status = res.status;
            this.responseText = await res.text();
            this.onload?.();
        } catch {
            this.onerror?.();
        }
    }
}

function serverProjection(rows: ServerInfo[]): { id: number; name: string; status: number; seq: number }[] {
    return rows.map((r) => ({ id: r.id, name: r.name, status: r.status, seq: Number(r.seq ?? 0) }));
}

function stageProjection(rows: StageRow[]): StageRow[] {
    return rows.map((r) => ({
        stageId: r.stageId,
        chapterId: r.chapterId,
        nameTerm: r.nameTerm,
        stamina: r.stamina,
        recommendPower: r.recommendPower,
        clearCount: r.clearCount,
        cleared: r.cleared,
        unlocked: r.unlocked,
    }));
}

function cardProjection(rows: CardRow[], withUpgradeCost = true): CardRow[] {
    return rows.map((r) => {
        const out: CardRow = {
            card_uid: r.card_uid,
            role_id: r.role_id,
            level: r.level,
            star: r.star,
            chosen_camp: r.chosen_camp,
        };
        if (withUpgradeCost) {
            out.upgradeCost = r.upgradeCost ?? 0;
        }
        return out;
    });
}

function lordProjection(row: LordInfo): LordInfo {
    return {
        look_id: row.look_id,
        linked_card_uid: row.linked_card_uid,
        camp: row.camp,
        reset_count: row.reset_count,
        linkedProfession: row.linkedProfession,
        linkedLevel: row.linkedLevel,
    };
}

// ---------------------------------------------------------------- 波 6：社交对拍辅助（1270/1271/1280~1286 + 10030~10033）
//
// CHAT/FRIEND 门槛 = 通关 201（guide.json）。测试号通过 API 真打 101→201 解锁：
// 体力只在胜利时扣（BattleService.challenge），战斗 seed 派生自 playerId——
// 同号同关卡同阵容的胜负是确定的，打不赢就换一个新号（新 playerId 新 seed）。
// 全都推不过的极端情况下，用未推关新号做「错误路径对拍」：
// 未开放时 WS 与 REST 必须回同一个 40300 FEATURE_LOCKED 与同一文案。

interface SocialAccount {
    token: string;
    playerId: number;
}

const randomPhone = (): string => `13${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

/** HttpClient 的 X-Auth-Token 读全局 AuthToken：操作 B 号时临时切换，用完还原。 */
async function withToken<T>(token: string, fn: () => Promise<T>): Promise<T> {
    const prev = AuthToken.token;
    AuthToken.token = token;
    try {
        return await fn();
    } finally {
        AuthToken.token = prev;
    }
}

/** 建号 + 布阵 + 真打 101→201（解锁 CHAT/FRIEND）；推不过换号重试，全败返回 null。 */
async function createPushedAccount(configVersion: string, maxTries = 5): Promise<SocialAccount | null> {
    for (let i = 0; i < maxTries; i++) {
        const login = await HttpClient.raw<LoginResult>('POST', '/api/auth/login', {
            phone: randomPhone(),
            serverId: 1,
        });
        await withToken(login.token, async () => {
            const init = await HttpClient.post<InitLordResult>('/api/player/init', {
                profession: 'WARRIOR',
                camp: 'SHU',
            });
            await HttpClient.post('/api/formation/save', {
                type: 'MAIN',
                slots: [null, init.linkedCardUid, null, null, 'LORD', null, null, null, null],
            });
        });
        let pushed = true;
        await withToken(login.token, async () => {
            for (const stageId of [101, 102, 103, 201]) {
                const r = await HttpClient.post<{ result: string }>('/api/battle/challenge', {
                    stageId,
                    configVersion,
                });
                if (r.result !== 'WIN') {
                    pushed = false;
                    return;
                }
            }
        });
        if (pushed) {
            return { token: login.token, playerId: login.playerId };
        }
    }
    return null;
}

/** A 号（protoWs 单例）之外的第二条 WS（B 号）：换票也走 B 的 token。 */
async function connectSecondWs(token: string, wsUrl: string): Promise<WsClient> {
    const ticket = await wsTicket(token);
    const client = new WsClient();
    client.configure(new ProtobufCodec());
    // 测试不重连：不传 onProtocols，断线后沿用初始票据（用后即焚，仅本用例存活期内有效）
    await client.connect(wsUrl, [WS_SUBPROTOCOL, `ticket.${ticket}`]);
    return client;
}

/** 裸 WsClient 上的业务请求：encode/unwrap 与 protoWs 同一套。 */
function wsRequest<T>(client: WsClient, cmd: number, body: unknown): Promise<T> {
    return client.request(cmd, encodeProtoBody(cmd, body), nextRid())
        .then((frame) => unwrapProtoFrame<T>(cmd, frame));
}

/** 换票响应是外壳：data 里才是 ticket（与 ProtoWsTransport.ticket 同读法）。 */
async function wsTicket(token: string): Promise<string> {
    const raw = await withToken(token, () => HttpClient.raw<{ data?: { ticket?: string } }>('POST', '/api/ws/ticket'));
    const ticket = raw.data?.ticket;
    if (!ticket) {
        throw new Error('换票失败：响应缺少 ticket');
    }
    return ticket;
}

/** 等一条推送；超时显式失败——推送不达不能让对拍静默通过。 */
function waitForPush<T>(src: WsClient | typeof protoWs, cmd: number, decode: (body: unknown) => T,
                        ms = 5000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
            unsub();
            reject(new Error(`等待 cmd=${cmd} 推送超时(${ms}ms)`));
        }, ms);
        const onFrame = (frame: { body: unknown }): void => {
            clearTimeout(timer);
            unsub();
            resolve(decode(frame.body));
        };
        // protoWs 是 ProtoWsTransport（subscribePush），裸 WsClient 是 subscribe
        const unsub = 'subscribePush' in src
            ? (src as typeof protoWs).subscribePush(cmd, onFrame)
            : (src as WsClient).subscribe(cmd, onFrame);
    });
}

/** 捕获业务错误（两条通道的 40300 对拍用）。 */
async function bizError(p: Promise<unknown>): Promise<ApiError> {
    try {
        await p;
        throw new Error('期望业务失败，但成功了');
    } catch (e) {
        return e as ApiError;
    }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
    NetworkConfig.baseUrl = BASE_URL;
    NetworkConfig.wsUrl = WS_URL;
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FetchXhr as unknown as typeof XMLHttpRequest;
    if (RUN_E2E) {
        try {
            const ver = await HttpClient.raw<{ configVersion: string }>('GET', '/api/version', undefined, {
                clientVersion: '0.19.0',
            });
            if (ver.configVersion) {
                CONFIG_VERSION = ver.configVersion;
            }
        } catch {
            // 版本接口不可用时保留兜底值；战斗用例会显式报版本不一致，不至于静默错判
        }
    }
});

afterAll(() => {
    protoWs.close();
});

describe.skipIf(!RUN_E2E)('B1~B5 REST/WS 对照', () => {
    it('登录换票连 WS 后，全部迁移批次的业务形状一致', async () => {
        // 登录并显式连 WS（不走 GameApi.login，避免 fire-and-forget 连接竞态）
        const phone = `13${String(Date.now()).slice(-9)}`;
        const login = await HttpClient.raw<LoginResult>('POST', '/api/auth/login', { phone, serverId: 1 });
        expect(login.token).toBeTruthy();
        AuthToken.token = login.token;
        await protoWs.connect();
        expect(protoWs.connected).toBe(true);

        // 新号先建君主 + 默认阵容；后续 lord / formation / battle 都依赖它。
        // 初始化仍走 REST：控制种子状态，然后两条通道都对照同一份数据。
        const init = await HttpClient.post<InitLordResult>('/api/player/init', {
            profession: 'WARRIOR',
            camp: 'SHU',
        });
        expect(init.linkedCardUid).toBeGreaterThan(0);
        expect(init.initialCardRoleId).toBeGreaterThan(0);
        await HttpClient.post('/api/formation/save', {
            type: 'MAIN',
            slots: [null, init.linkedCardUid, null, null, 'LORD', null, null, null, null],
        });

        // ── B1：读与战斗 ──
        const restServers = await HttpClient.raw<ServerInfo[]>('GET', '/api/server/list');
        const wsServers = await protoWs.request<ServerInfo[]>(Cmd.SERVER_LIST, {});
        expect(wsServers).toEqual(serverProjection(restServers));

        const restProfile = await HttpClient.get<Record<string, unknown>>('/api/player/profile');
        const wsProfile = await protoWs.request<Record<string, unknown>>(Cmd.PLAYER_PROFILE, {});
        expect(wsProfile).toEqual(restProfile);

        const restStages = await HttpClient.get<{ stages: StageRow[] }>('/api/stage/list');
        const wsStages = await protoWs.request<{ stages: StageRow[] }>(Cmd.STAGE_LIST, {});
        expect(wsStages).toEqual({ stages: stageProjection(restStages.stages) });

        const restLord = await HttpClient.get<LordInfo>('/api/player/lord');
        const wsLord = await protoWs.request<LordInfo>(Cmd.PLAYER_LORD, {});
        expect(wsLord).toEqual(lordProjection(restLord));

        const target = restStages.stages.find((s) => s.unlocked);
        expect(target).toBeTruthy();
        const wsChallenge = await protoWs.request<ChallengeResult>(Cmd.BATTLE_CHALLENGE, {
            stageId: target!.stageId,
            configVersion: CONFIG_VERSION,
        });
        const restChallenge = await HttpClient.post<ChallengeResult>('/api/battle/challenge', {
            stageId: target!.stageId,
            configVersion: CONFIG_VERSION,
        });
        expect(wsChallenge.result).toBe(restChallenge.result);
        expect(wsChallenge.playerPower).toBe(restChallenge.playerPower);
        expect(wsChallenge.enemyPower).toBe(restChallenge.enemyPower);
        expect(wsChallenge.hints).toEqual(restChallenge.hints);
        const { battleId: _wsBattleId, ...wsReport } = wsChallenge.report;
        const { battleId: _restBattleId, ...restReport } = restChallenge.report;
        expect(wsReport).toEqual(restReport);

        const guideNow = await HttpClient.get<{ features: { feature: string; open: boolean }[] }>('/api/guide');
        if (guideNow.features.find((f) => f.feature === 'SWEEP')?.open === true) {
            const wsSweep = await protoWs.request<SweepResult>(Cmd.BATTLE_SWEEP, {
                stageId: target!.stageId,
                times: 1,
            });
            const restSweep = await HttpClient.post<SweepResult>('/api/battle/sweep', {
                stageId: target!.stageId,
                times: 1,
            });
            expect(wsSweep.stageId).toBe(restSweep.stageId);
            expect(wsSweep.times).toBe(restSweep.times);
            expect(wsSweep.rewards).toEqual(restSweep.rewards);
        }

        // ── B2：卡牌 + 招募 ──
        const restCards = await HttpClient.get<CardRow[]>('/api/card/list');
        const wsCards = await protoWs.request<CardRow[]>(Cmd.CARD_LIST, {});
        expect(wsCards).toEqual(cardProjection(restCards));

        const restPlayerCards = await HttpClient.post<CardRow[]>('/api/player/cards', {});
        const wsPlayerCards = await protoWs.request<CardRow[]>(Cmd.PLAYER_CARDS, {});
        expect(wsPlayerCards).toEqual(cardProjection(restPlayerCards, false));

        const restPools = await HttpClient.get<GachaPool[]>('/api/gacha/pools');
        const wsPools = await protoWs.request<GachaPool[]>(Cmd.GACHA_POOLS, {});
        expect(wsPools).toEqual(restPools);

        // 抽卡受开放/资源约束：条件满足才对照；同池两次抽取余额不同，只比结果结构。
        if (guideNow.features.find((f) => f.feature === 'GACHA')?.open === true && restPools.length > 0) {
            const pool = restPools[0];
            const wsDraw = await protoWs.request<GachaResult>(Cmd.GACHA_DRAW, { poolId: pool.poolId, count: 1 });
            const restDraw = await HttpClient.post<GachaResult>('/api/gacha/draw', {
                poolId: pool.poolId,
                count: 1,
            });
            expect(wsDraw.results).toHaveLength(restDraw.results.length);
            expect(wsDraw.pityCounter).toBe(restDraw.pityCounter);
            expect(wsDraw.pityRemaining).toBe(restDraw.pityRemaining);
            expect(Object.keys(wsDraw.balances)).toEqual(Object.keys(restDraw.balances));
        }

        // ── B3：任务 + 挂机 + 引导 ──
        const restTask = await HttpClient.get<MainTask>('/api/task/main');
        const wsTask = await protoWs.request<MainTask>(Cmd.TASK_MAIN, {});
        expect(wsTask).toEqual(restTask);

        // 领奖是状态变动，不重复触发；用 REST 当前完成态和 WS 请求错误路径确认路由可用即可。
        // （TaskClaim 的完整幂等链路由 MiniMax WsGatewayIntegrationTest 覆盖。）
        const restIdle = await HttpClient.get<IdleInfo>('/api/idle');
        const wsIdle = await protoWs.request<IdleInfo>(Cmd.IDLE_INFO, {});
        // elapsedSeconds/nextInSeconds 是时间敏感字段，两次真实请求之间会变化；只深比稳定字段。
        const { elapsedSeconds: _restElapsed, nextInSeconds: _restNext, ...restIdleStable } = restIdle;
        const { elapsedSeconds: _wsElapsed, nextInSeconds: _wsNext, ...wsIdleStable } = wsIdle;
        expect(wsIdleStable).toEqual(restIdleStable);
        expect(wsIdle.elapsedSeconds).toBeGreaterThanOrEqual(0);
        expect(wsIdle.nextInSeconds).toBeGreaterThanOrEqual(0);

        const restGuide = await HttpClient.get<GuideState>('/api/guide');
        const wsGuide = await protoWs.request<GuideState>(Cmd.GUIDE_STATE, {});
        expect(wsGuide).toEqual(restGuide);

        if (restGuide.pending !== null) {
            const wsGuideStep = await protoWs.request<GuideState>(Cmd.GUIDE_STEP, { guideId: restGuide.pending });
            const restGuideStep = await HttpClient.post<GuideState>('/api/guide/step', { guideId: restGuide.pending });
            expect(wsGuideStep).toEqual(restGuideStep);
        }

        // ── B4：阵容 ──
        const restFormation = await HttpClient.get<FormationResult>('/api/formation', { type: 'MAIN' });
        const wsFormation = await protoWs.request<FormationResult>(Cmd.FORMATION_GET, { type: 'MAIN' });
        expect(wsFormation).toEqual(restFormation);

        const savedSlots: (number | string | null)[] = [
            null, init.linkedCardUid, null,
            null, 'LORD', null,
            null, null, null,
        ];
        const wsFormationSave = await protoWs.request<FormationResult>(Cmd.FORMATION_SAVE, {
            type: 'MAIN',
            slots: savedSlots,
        });
        const restFormationSave = await HttpClient.post<FormationResult>('/api/formation/save', {
            type: 'MAIN',
            slots: savedSlots,
        });
        expect(wsFormationSave.slots).toEqual(restFormationSave.slots);
        expect(wsFormationSave.power).toBe(restFormationSave.power);

        // ── B5：埋点 / 背包 / 流水 ──
        const restTrack = await HttpClient.post<TrackResult>('/api/track', {
            events: [{ name: 'ws_parity', payload: JSON.stringify({ channel: 'rest' }) }],
            clientVersion: CONFIG_VERSION,
            token: AuthToken.token,
        });
        const wsTrack = await protoWs.request<TrackResult>(Cmd.TRACK, {
            events: [{ name: 'ws_parity', payload: JSON.stringify({ channel: 'ws' }) }],
            clientVersion: CONFIG_VERSION,
        });
        expect(wsTrack.accepted).toBe(restTrack.accepted);

        const restBag = await HttpClient.post<BagResult>('/api/bag/query', {});
        const wsBag = await protoWs.request<BagResult>(Cmd.BAG_QUERY, {});
        expect(wsBag).toEqual(restBag);

        const walletKey = Object.keys(restBag.wallet)[0] ?? 'silver';
        const restAssetLog = await HttpClient.post<AssetLogRow[]>('/api/asset/log', {}, { itemKey: walletKey, limit: 10 });
        const wsAssetLog = await protoWs.request<AssetLogRow[]>(Cmd.ASSET_LOG, { itemKey: walletKey, limit: 10 });
        // created_at 是同一 instant 的两种文本：REST 行走 Jackson 的 JVM 本地时区，
        // WS 行走 Codec.millisToLocalIso 的 UTC 文本（迁移期口径，见该函数注释）。
        // 本机 JVM 与 Node 同时区：按同一 instant 归一后比业务字段。
        const restLogInstant = restAssetLog.map((r) => ({ ...r, created_at: Date.parse(r.created_at) }));
        const wsLogInstant = wsAssetLog.map((r) => ({ ...r, created_at: Date.parse(`${r.created_at}Z`) }));
        expect(wsLogInstant).toEqual(restLogInstant);
    }, 60000);

    it('波 6 社交 9 cmd：WS/REST 对拍 + 10030~10033 推送', async () => {
        // configVersion 由 beforeAll 按 /api/version 取真值（战闸要求精确一致）
        const cfg = CONFIG_VERSION;

        const a = await createPushedAccount(cfg);
        const b = await createPushedAccount(cfg);
        if (!a || !b) {
            // 兜底：两个号都没推过 201（战斗种子极端不利）→ 用未推关新号做错误路径对拍
            const fresh = await HttpClient.raw<LoginResult>('POST', '/api/auth/login', {
                phone: randomPhone(),
                serverId: 1,
            });
            AuthToken.token = fresh.token;
            await protoWs.connect();
            const restChatErr = await bizError(HttpClient.post('/api/chat/send', { channel: 'WORLD', content: 'x' }));
            const wsChatErr = await bizError(protoWs.request(Cmd.CHAT_SEND, { channel: 'WORLD', content: 'x' }));
            expect(restChatErr.code).toBe(ErrorCode.FEATURE_LOCKED);
            expect(wsChatErr.code).toBe(restChatErr.code);
            expect(wsChatErr.message).toBe(restChatErr.message);
            const restFriendErr = await bizError(HttpClient.post('/api/friend/request', {
                rid: nextRid(),
                targetPlayerId: 999999999,
            }));
            const wsFriendErr = await bizError(protoWs.request(Cmd.FRIEND_REQUEST, {
                rid: nextRid(),
                targetPlayerId: 999999999,
            }));
            expect(restFriendErr.code).toBe(ErrorCode.FEATURE_LOCKED);
            expect(wsFriendErr.code).toBe(restFriendErr.code);
            expect(wsFriendErr.message).toBe(restFriendErr.message);
            return;
        }

        AuthToken.token = a.token;
        await protoWs.connect();
        const wsB = await connectSecondWs(b.token, WS_URL);
        try {
            // 聊天投影：REST 历史行带 serverId、WS 响应不带（social.proto 未定义）→ 按 proto 口径投影后比
            const chatProj = (m: ChatMessage) => ({
                seq: m.seq,
                playerId: m.playerId,
                playerName: m.playerName,
                channel: m.channel,
                content: m.content,
                createdAt: m.createdAt,
            });

            // ── 1271 世界历史：两条通道同形（空历史即可）──
            const restHist = await withToken(a.token, () =>
                HttpClient.get<ChatHistory>('/api/chat/history', { channel: 'WORLD', limit: '30' }));
            const wsHist = await protoWs.request<ChatHistory>(Cmd.CHAT_HISTORY, { channel: 'WORLD', limit: 30 });
            expect(wsHist.source).toBe(restHist.source);
            expect((wsHist.items ?? []).map(chatProj)).toEqual((restHist.items ?? []).map(chatProj));

            // ── R1 申请：A(WS 1280) → B 收 10032 → B 1286 对拍 → B(REST 1282) 拒绝 → A 收 10033 REJECTED ──
            const pushReq = waitForPush(wsB, Cmd.PUSH_FRIEND_REQUEST, (body) => decodePushFriendRequest(body));
            const wsReq = await protoWs.request<{ targetId: number; name: string }>(Cmd.FRIEND_REQUEST, {
                rid: nextRid(),
                targetPlayerId: b.playerId,
            });
            expect(wsReq.targetId).toBe(b.playerId);
            const gotReq = await pushReq;
            expect(gotReq.fromPlayerId).toBe(a.playerId);
            expect(gotReq.fromPlayerName.length).toBeGreaterThan(0);

            const restReqsB = await withToken(b.token, () =>
                HttpClient.get<FriendRequestList>('/api/friend/requests'));
            const wsReqsB = await wsRequest<FriendRequestList>(wsB, Cmd.FRIEND_REQUESTS, {});
            expect(wsReqsB).toEqual(restReqsB);
            expect(wsReqsB.items.map((r) => r.playerId)).toContain(a.playerId);

            const pushRej = waitForPush(protoWs, Cmd.PUSH_FRIEND_RESULT, (body) => decodePushFriendResult(body));
            await withToken(b.token, () =>
                HttpClient.post('/api/friend/reject', { rid: nextRid(), playerId: a.playerId }));
            const gotRej = await pushRej;
            expect(gotRej.playerId).toBe(b.playerId);
            expect(gotRej.result).toBe('REJECTED');

            // ── R2 再申请：A(REST 1280) → B(WS 1281) 同意 → A 收 10033 ACCEPTED ──
            const restReq = await withToken(a.token, () =>
                HttpClient.post<{ targetId: number; name: string }>('/api/friend/request', {
                    rid: nextRid(),
                    targetPlayerId: b.playerId,
                }));
            expect(restReq.targetId).toBe(b.playerId);
            const pushAcc = waitForPush(protoWs, Cmd.PUSH_FRIEND_RESULT, (body) => decodePushFriendResult(body));
            const wsAgree = await wsRequest<{ playerId: number; name: string }>(wsB, Cmd.FRIEND_AGREE, {
                rid: nextRid(),
                playerId: a.playerId,
            });
            expect(wsAgree.playerId).toBe(a.playerId);
            const gotAcc = await pushAcc;
            expect(gotAcc.playerId).toBe(b.playerId);
            expect(gotAcc.result).toBe('ACCEPTED');

            // ── 私聊：A(WS 1270 PRIVATE) → B 收 10031 → B 私聊历史两条通道对拍 ──
            // 发言冷却按玩家计（含私聊），与后面的世界发言隔开 ≥3.2s
            await sleep(3300);
            const pushPriv = waitForPush(wsB, Cmd.PUSH_CHAT_PRIVATE, (body) => decodePushChatPrivate(body));
            const wsPriv = await protoWs.request<ChatSendResult>(Cmd.CHAT_SEND, {
                channel: 'PRIVATE',
                content: '波6私聊对拍',
                targetPlayerId: b.playerId,
            });
            expect(wsPriv.seq).toBeGreaterThan(0);
            expect(wsPriv.content).toBe('波6私聊对拍');
            const gotPriv = await pushPriv;
            expect(gotPriv.playerId).toBe(a.playerId);
            expect(gotPriv.channel).toBe('PRIVATE');
            expect(gotPriv.content).toBe('波6私聊对拍');
            const restPrivHist = await withToken(b.token, () =>
                HttpClient.get<ChatHistory>('/api/chat/private', { targetPlayerId: String(a.playerId), limit: '30' }));
            const wsPrivHist = await wsRequest<ChatHistory>(wsB, Cmd.CHAT_HISTORY, {
                channel: 'PRIVATE',
                limit: 30,
                targetPlayerId: a.playerId,
            });
            expect(wsPrivHist.source).toBe(restPrivHist.source);
            expect((wsPrivHist.items ?? []).map(chatProj)).toEqual((restPrivHist.items ?? []).map(chatProj));

            // ── 世界发言 1270：WS 与 REST 各一条（冷却 3s，隔开）；10030 只推给他人（B 在线收得到）──
            await sleep(3300);
            const pushWorldB1 = waitForPush(wsB, Cmd.PUSH_CHAT_MESSAGE, (body) => decodePushChatMessage(body));
            const wsWorld = await protoWs.request<ChatSendResult>(Cmd.CHAT_SEND, {
                channel: 'WORLD',
                content: '波6世界对拍-WS',
            });
            expect(wsWorld.seq).toBeGreaterThan(0);
            expect(wsWorld.delivered).toBeGreaterThanOrEqual(0);
            const gotWorld1 = await pushWorldB1;
            expect(gotWorld1.playerId).toBe(a.playerId);
            expect(gotWorld1.channel).toBe('WORLD');
            expect(gotWorld1.content).toBe('波6世界对拍-WS');

            await sleep(3300);
            const pushWorldB2 = waitForPush(wsB, Cmd.PUSH_CHAT_MESSAGE, (body) => decodePushChatMessage(body));
            const restWorld = await withToken(a.token, () =>
                HttpClient.post<ChatSendResult>('/api/chat/send', {
                    channel: 'WORLD',
                    content: '波6世界对拍-REST',
                }));
            expect(restWorld.seq).toBeGreaterThan(0);
            const gotWorld2 = await pushWorldB2;
            expect(gotWorld2.content).toBe('波6世界对拍-REST');

            // ── 1285 好友列表：A、B 两条通道互相都看得到对方 ──
            const restListA = await withToken(a.token, () => HttpClient.get<FriendList>('/api/friend/list'));
            const wsListA = await protoWs.request<FriendList>(Cmd.FRIEND_LIST, {});
            expect(wsListA).toEqual(restListA);
            expect(wsListA.friends.map((f) => f.playerId)).toContain(b.playerId);
            const restListB = await withToken(b.token, () => HttpClient.get<FriendList>('/api/friend/list'));
            const wsListB = await wsRequest<FriendList>(wsB, Cmd.FRIEND_LIST, {});
            expect(wsListB).toEqual(restListB);
            expect(wsListB.friends.map((f) => f.playerId)).toContain(a.playerId);

            // ── 1283 删好友：A(WS) 删除 → 双方列表一致消失 ──
            await protoWs.request(Cmd.FRIEND_REMOVE, { rid: nextRid(), playerId: b.playerId });
            const wsListA2 = await protoWs.request<FriendList>(Cmd.FRIEND_LIST, {});
            expect(wsListA2.friends.map((f) => f.playerId)).not.toContain(b.playerId);
            const restListB2 = await withToken(b.token, () => HttpClient.get<FriendList>('/api/friend/list'));
            expect(restListB2.friends.map((f) => f.playerId)).not.toContain(a.playerId);

            // ── 复交：B(REST 1280) → A(REST 1281) ──
            await withToken(b.token, () =>
                HttpClient.post('/api/friend/request', { rid: nextRid(), targetPlayerId: a.playerId }));
            await withToken(a.token, () =>
                HttpClient.post('/api/friend/agree', { rid: nextRid(), playerId: b.playerId }));

            // ── 1283 REST 路径：A(REST) 删除 ──
            await withToken(a.token, () =>
                HttpClient.post('/api/friend/remove', { rid: nextRid(), playerId: b.playerId }));
            const restListB3 = await withToken(b.token, () => HttpClient.get<FriendList>('/api/friend/list'));
            expect(restListB3.friends.map((f) => f.playerId)).not.toContain(a.playerId);

            // ── 1284 拉黑：REST 一次 + WS 幂等重复一次（BLOCKED 行 ON DUPLICATE 保持）──
            await withToken(a.token, () =>
                HttpClient.post('/api/friend/block', { rid: nextRid(), playerId: b.playerId }));
            const wsBlock = await protoWs.request<{ playerId: number }>(Cmd.FRIEND_BLOCK, {
                rid: nextRid(),
                playerId: b.playerId,
            });
            expect(wsBlock.playerId).toBe(b.playerId);
        } finally {
            wsB.close();
        }
    }, 120000);
});
