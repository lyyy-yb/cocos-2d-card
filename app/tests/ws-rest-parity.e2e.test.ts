import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError, ErrorCode } from '../assets/scripts/net/ApiEnvelope';
import { AuthToken, HttpClient, NetworkConfig } from '../assets/scripts/net/HttpClient';
import { Cmd } from '../assets/scripts/net/protocol/Cmd';
import { protoWs } from '../assets/scripts/net/ProtoWsTransport';
import type { ChallengeResult, LoginResult, ServerInfo, StageRow, SweepResult } from '../assets/scripts/net/GameApi';

/**
 * B1 REST / WS 对照（0a-7 + 0b）。
 *
 * 默认跳过：需要本地 game-server（REST 8080 + WS /ws）和 MySQL。
 * 跑法：
 *   WS_E2E=1 npx vitest run tests/ws-rest-parity.e2e.test.ts
 *
 * 对照口径：
 * - 读接口比较业务字段（REST 多出的展示字段不参与契约）；
 * - profile / battle report / sweep rewards 直接深比较；
 * - battle 两次调用用不同 rid，但 seed 不含 rid，所以战报必须逐字节等价；
 * - 未迁移 cmd 必须显式 50100，然后 REST fallback 可用。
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

/** 只挑两端契约里都有的字段；REST 的 recommend/open_at 是展示字段，不在 WS B1 契约中。 */
function serverProjection(rows: ServerInfo[]): Omit<ServerInfo, never>[] {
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

beforeAll(() => {
    NetworkConfig.baseUrl = BASE_URL;
    NetworkConfig.wsUrl = WS_URL;
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FetchXhr as unknown as typeof XMLHttpRequest;
});

afterAll(() => {
    protoWs.close();
});

describe.skipIf(!RUN_E2E)('B1 REST/WS 对照', () => {
    it('登录换票连 WS 后，读接口、战报和扫荡双通道形状一致；未迁移 cmd 回 50100', async () => {
        // 1) 登录并显式连 WS（不走 GameApi.login，避免它 fire-and-forget 的连接竞态）
        const phone = `13${String(Date.now()).slice(-9)}`;
        const login = await HttpClient.raw<LoginResult>('POST', '/api/auth/login', { phone, serverId: 1 });
        expect(login.token).toBeTruthy();
        AuthToken.token = login.token;
        await protoWs.connect();
        expect(protoWs.connected).toBe(true);

        // 新号先建君主 + 默认阵容；挑战链路没有阵容会直接参数/业务失败
        const init = await HttpClient.post<{ linkedCardUid: number }>('/api/player/init', {
            profession: 'WARRIOR',
            camp: 'SHU',
        });
        await HttpClient.post('/api/formation/save', {
            type: 'MAIN',
            slots: [null, init.linkedCardUid, null, null, 'LORD', null, null, null, null],
        });

        // 2) 区服列表：REST 多 recommend/open_at，比较契约字段
        const restServers = await HttpClient.raw<ServerInfo[]>('GET', '/api/server/list');
        const wsServers = await protoWs.request<ServerInfo[]>(Cmd.SERVER_LIST, {});
        expect(wsServers).toEqual(serverProjection(restServers));

        // 3) 档案：WS 适配层直接还原 HTTP 形状
        const restProfile = await HttpClient.get<Record<string, unknown>>('/api/player/profile');
        const wsProfile = await protoWs.request<Record<string, unknown>>(Cmd.PLAYER_PROFILE, {});
        expect(wsProfile).toEqual(restProfile);

        // 4) 关卡列表：比较全部业务字段
        const restStages = await HttpClient.get<{ stages: StageRow[] }>('/api/stage/list');
        const wsStages = await protoWs.request<{ stages: StageRow[] }>(Cmd.STAGE_LIST, {});
        expect(wsStages).toEqual({ stages: stageProjection(restStages.stages) });

        // 5) 挑战：用当前解锁的第一关，不假设 stage id；两次结算的 firstClear/rewards/balances 可能不同，
        //    但 seed 不含 rid，报告必须完全一致；这正是 protobuf 动态事件行不能丢类型的原因。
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
        // battleId 含 rid，两条通道必然不同；checksum 和 events 必须完全一致
        const { battleId: _wsBattleId, ...wsReport } = wsChallenge.report;
        const { battleId: _restBattleId, ...restReport } = restChallenge.report;
        expect(wsReport).toEqual(restReport);

        // 6) 扫荡：只有功能开放且已通关才能扫；新号可能还锁在引导后面。
        //    服务端 WsGatewayIntegrationTest 已覆盖 sweep 幂等；这里在可用时做双通道对照。
        const guide = await HttpClient.get<{ features: { feature: string; open: boolean }[] }>('/api/guide');
        const sweepOpen = guide.features.find((f) => f.feature === 'SWEEP')?.open === true;
        if (sweepOpen) {
            const wsSweep = await protoWs.request<SweepResult>(Cmd.BATTLE_SWEEP, { stageId: target!.stageId, times: 1 });
            const restSweep = await HttpClient.post<SweepResult>('/api/battle/sweep', { stageId: target!.stageId, times: 1 });
            expect(wsSweep.stageId).toBe(restSweep.stageId);
            expect(wsSweep.times).toBe(restSweep.times);
            expect(wsSweep.rewards).toEqual(restSweep.rewards);
            expect(wsSweep.balances).toBeTypeOf('object');
        }

        // 7) B2 契约 ready 但服务端未上线：客户端必须显式看到 50100，然后 REST fallback 可用
        await expect(protoWs.request(Cmd.CARD_LIST, {})).rejects.toSatisfy((e: unknown) => {
            return e instanceof ApiError && e.code === ErrorCode.NOT_MIGRATED;
        });
        const restCards = await HttpClient.get<unknown[]>('/api/card/list');
        expect(Array.isArray(restCards)).toBe(true);
    }, 30000);
});
