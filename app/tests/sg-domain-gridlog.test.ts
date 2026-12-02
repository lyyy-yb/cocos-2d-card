/**
 * sg4c-7 本地验收记录测试。
 *
 * 判据：每次抉择都有记录；封顶；序列化可读；只存本地。
 */
import { describe, expect, it } from 'vitest';
import type { BattleEngine } from '../assets/scripts/standalone/contract/battle';
import type { GameState } from '../assets/scripts/standalone/domain';
import { appendLog, countDecisions, serializeGridLog, serializeGridLogReport } from '../assets/scripts/standalone/domain/gridlog';
import { createSession } from '../assets/scripts/standalone/domain/session';
import { config } from './sg-testkit';

function gridConfig() {
    return {
        ...config,
        balance: { ...config.balance, carryCapacity: 6 },
        maps: config.maps.map((m, i) => i === 0 ? {
            ...m,
            grid: {
                width: 9, height: 12,
                cells: [
                    { x: 0, y: 11, type: 'entry' as const, reward: {}, blueprintIds: [], exp: 0 },
                    { x: 8, y: 0, type: 'boss' as const, nodeId: 'n07', reward: {}, blueprintIds: [], exp: 0 },
                    { x: 4, y: 6, type: 'gate' as const, gate: { stat: 'str' as const, required: 1 }, reward: {}, blueprintIds: [], exp: 0 },
                ],
                shufflePool: { empty: 1000 } as Record<string, number>,
                eventPool: [],
            },
        } : m),
    };
}

function sessionWithState() {
    const ref: { value: GameState | null } = { value: null };
    const fakeEngine: BattleEngine = {
        createSession: () => { throw new Error('不播放战斗'); },
        simulate: () => { throw new Error('不播放战斗'); },
    };
    const session = createSession({
        config: gridConfig(), engine: fakeEngine,
        persistence: {
            load: () => ({ ok: false as const, reason: 'empty' as const }),
            save: (s) => { ref.value = JSON.parse(JSON.stringify(s)); return true; },
        },
        now: () => 0,
    });
    return session;
}

function ok<T>(r: { ok: true; value: T } | { ok: false; code: string; message: string }): T {
    if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
    return r.value;
}

describe('sg4c-7 · 本地验收记录', () => {
    it('追加记录单调递增，超过上限丢最旧的', () => {
        let log = appendLog(undefined, 'move', '第一步', 3);
        log = appendLog(log, 'move', '第二步', 3);
        log = appendLog(log, 'config', '第三步', 3);
        log = appendLog(log, 'battle', '第四步', 3);
        expect(log).toHaveLength(3);
        expect(log.map((e) => e.text)).toEqual(['第二步', '第三步', '第四步']);
        expect(log[0].seq).toBe(2);
    });

    it('序列化逐行可读，空记录有提示', () => {
        const log = appendLog(undefined, 'resource', '扎营', 10, { key: 'ingredient', delta: -2 });
        const text = serializeGridLog(log);
        expect(text).toContain('1. [resource] 扎营');
        expect(text).toContain('key=ingredient');
        expect(serializeGridLog(undefined)).toContain('暂无');
        const report = serializeGridLogReport(log);
        expect(report).toContain('抉择次数：1（路径/续航/配置）');
        expect(report).toContain('记录条数：1');
        expect(report).toContain('1. [resource] 扎营');
    });

    it('走完切片流程后记录里至少有 3 次抉择', () => {
        const session = sessionWithState();
        ok(session.startExpedition('map-01'));
        ok(session.moveTo(1, 11));
        ok(session.moveTo(2, 11));
        ok(session.moveTo(2, 10));
        const text = session.serializeGridLog();
        const lines = text.split('\n').filter((l) => l.includes('[move]') || l.includes('[resource]') || l.includes('[config]'));
        expect(lines.length).toBeGreaterThanOrEqual(3);
        expect(countDecisions(session.state.gridLog)).toBeGreaterThanOrEqual(3);
        expect(session.serializeGridLogReport()).toContain('抉择次数：3');
    });
});
