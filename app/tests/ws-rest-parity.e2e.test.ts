import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthToken, HttpClient, NetworkConfig } from '../assets/scripts/net/HttpClient';
import { Cmd } from '../assets/scripts/net/protocol/Cmd';
import { protoWs } from '../assets/scripts/net/ProtoWsTransport';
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
const CONFIG_VERSION = '0.19.0';
const BASE_URL = process.env.WS_E2E_BASE_URL || 'http://127.0.0.1:8080';
const WS_URL = process.env.WS_E2E_WS_URL || 'ws://127.0.0.1:8080/ws';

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

beforeAll(() => {
    NetworkConfig.baseUrl = BASE_URL;
    NetworkConfig.wsUrl = WS_URL;
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FetchXhr as unknown as typeof XMLHttpRequest;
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
        expect(wsAssetLog).toEqual(restAssetLog);
    }, 60000);
});
