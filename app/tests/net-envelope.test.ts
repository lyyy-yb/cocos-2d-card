import { describe, expect, it } from 'vitest';
import { ApiError, ErrorCode } from '../assets/scripts/net/ApiEnvelope';
import { AuthToken, nextRid, uuidV4 } from '../assets/scripts/net/HttpClient';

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
    it('nextRid 两次调用不相同（幂等键唯一）', () => {
        expect(nextRid()).not.toBe(nextRid());
    });

    it('nextRid 含随机熵（纯时间戳+自增可被猜测，旧实现的跨玩家回放风险）', () => {
        const a = nextRid();
        const b = nextRid();
        // 形如 r<base36时间><seq>-<uuid>；两条即使同毫秒生成也因 uuid 段不同而不同
        expect(a).toMatch(/^r[0-9a-z]+-[0-9a-f-]{36}$/);
        expect(a.split('-').slice(1).join('-')).not.toBe(b.split('-').slice(1).join('-'));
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
