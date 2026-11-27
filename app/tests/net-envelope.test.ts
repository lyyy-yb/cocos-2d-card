import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ErrorCode } from '../assets/scripts/net/ApiEnvelope';
import { AuthToken, HttpClient, NetworkConfig, nextRid, uuidV4 } from '../assets/scripts/net/HttpClient';

/** 测试编排：后续请求依次执行的响应动作。 */
const pendingActions: ((x: FakeXhr) => void)[] = [];

/** 测试用 XHR：记录 URL/header/body，可编程连续响应。 */
class FakeXhr {
    static all: FakeXhr[] = [];
    private actions: ((x: FakeXhr) => void)[] = [...pendingActions.splice(0)];
    url = '';
    method = '';
    headers: Record<string, string> = {};
    body: unknown = null;
    responseText = JSON.stringify({ code: 0, msg: '', traceId: 't', data: {} });
    status = 200;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    ontimeout: (() => void) | null = null;

    constructor() {
        FakeXhr.all.push(this);
    }

    open(method: string, url: string): void {
        this.method = method;
        this.url = url;
    }

    setRequestHeader(key: string, value: string): void {
        this.headers[key] = value;
    }

    /** 每次队列弹一个动作；没配置则默认成功。 */
    send(body?: unknown): void {
        this.body = body;
        const action = this.actions.shift();
        setTimeout(() => {
            if (action) {
                action(this);
            } else if (this.onload) {
                this.onload();
            }
        }, 0);
    }

    static next(action: (x: FakeXhr) => void): void {
        pendingActions.push(action);
    }
}


describe('ApiError / ErrorCode', () => {
    it('isConfigMismatch 只对 50010 为真', () => {
        expect(new ApiError(ErrorCode.CONFIG_VERSION_MISMATCH, '版本不一致', 't1').isConfigMismatch).toBe(true);
        expect(new ApiError(ErrorCode.CLIENT_VERSION_TOO_OLD, '包过旧', 't2').isConfigMismatch).toBe(false);
        expect(new ApiError(ErrorCode.BIZ_ERROR, '业务错误', 't3').isConfigMismatch).toBe(false);
    });

    it('错误码分段与 50010/50011 分离（铁律 6 的处置差异）', () => {
        expect(ErrorCode.CONFIG_VERSION_MISMATCH).toBe(50010);
        expect(ErrorCode.CLIENT_VERSION_TOO_OLD).toBe(50011);
        expect(ErrorCode.SESSION_KICKED).toBe(40101);
    });

    it('ApiError 携带 code/msg/traceId 供上报', () => {
        const e = new ApiError(ErrorCode.FEATURE_LOCKED, '通关「三英战吕布」后开放', 'trace-9');
        expect(e.code).toBe(40300);
        expect(e.message).toContain('三英战吕布');
        expect(e.traceId).toBe('trace-9');
    });
});

describe('rid / uuid', () => {
    it('nextRid 是 UUID v4，两次调用不相同（幂等键唯一）', () => {
        const a = nextRid();
        const b = nextRid();
        expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(b).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(a).not.toBe(b);
    });

    it('uuidV4 形状正确且唯一', () => {
        const x = uuidV4();
        expect(x).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(uuidV4()).not.toBe(x);
    });

    it('AuthToken 默认为空（未登录不带头）', () => {
        expect(AuthToken.token).toBe('');
    });
});

describe('HTTP token/rid 契约（0a-2 强制对齐）', () => {
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

    beforeEach(() => {
        FakeXhr.all = [];
        NetworkConfig.retryDelayMs = 0;
        AuthToken.token = 'token-a';
        vi.stubGlobal('XMLHttpRequest', FakeXhr);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        AuthToken.token = '';
    });

    it('token 只进 X-Auth-Token 头；每次新请求生成新 UUID rid', async () => {
        const p1 = HttpClient.post('/api/player/init', { profession: 'WARRIOR' });
        const p2 = HttpClient.post('/api/card/upgrade', { cardUid: 1 });
        await Promise.all([p1, p2]);

        expect(FakeXhr.all).toHaveLength(2);
        for (const req of FakeXhr.all) {
            expect(req.url).not.toContain('token=');
            expect(req.headers['X-Auth-Token']).toBe('token-a');
        }
        const body1 = JSON.parse(String(FakeXhr.all[0]?.body));
        const body2 = JSON.parse(String(FakeXhr.all[1]?.body));
        expect(body1.token).toBeUndefined();
        expect(body1.rid).toMatch(UUID);
        expect(body2.rid).toMatch(UUID);
        expect(body1.rid).not.toBe(body2.rid);
    });

    it('同一次请求的超时重试复用同一个 rid（服务端幂等回放）', async () => {
        FakeXhr.next((x) => {
            x.status = 0;
            x.ontimeout?.();
        });
        const pending = HttpClient.post('/api/battle/challenge', { stageId: 1001, configVersion: '0.19.0' });
        const result = await pending;
        expect(result).toEqual({});

        expect(FakeXhr.all).toHaveLength(2);
        const body1 = JSON.parse(String(FakeXhr.all[0]?.body));
        const body2 = JSON.parse(String(FakeXhr.all[1]?.body));
        expect(body1.rid).toBe(body2.rid);
        expect(body1.rid).toMatch(UUID);
    });
});
