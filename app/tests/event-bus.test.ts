import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventBus, GameEvents } from '../assets/scripts/core/EventBus';

afterEach(() => {
    EventBus.clear();
});

describe('EventBus', () => {
    it('on + emit 收到 payload', () => {
        const got: unknown[] = [];
        EventBus.on(GameEvents.LOGIN_SUCCESS, (p) => got.push(p));
        EventBus.emit(GameEvents.LOGIN_SUCCESS, { playerId: 7 });
        expect(got).toEqual([{ playerId: 7 }]);
    });

    it('off 之后不再收到', () => {
        const got: unknown[] = [];
        const fn = (p?: unknown): void => { got.push(p); };
        EventBus.on(GameEvents.BATTLE_FINISHED, fn);
        EventBus.off(GameEvents.BATTLE_FINISHED, fn);
        EventBus.emit(GameEvents.BATTLE_FINISHED, { battleId: 'b1' });
        expect(got).toEqual([]);
    });

    it('一个订阅者抛异常不打断其它订阅者（隔离）', () => {
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => { /* 静音 */ });
        const got: string[] = [];
        EventBus.on(GameEvents.BATTLE_FINISHED, () => { throw new Error('boom'); });
        EventBus.on(GameEvents.BATTLE_FINISHED, () => { got.push('second'); });
        EventBus.emit(GameEvents.BATTLE_FINISHED, { battleId: 'b2' });
        expect(got).toEqual(['second']);
        expect(errSpy).toHaveBeenCalled();
        errSpy.mockRestore();
    });

    it('emit 中 off 自己不会打乱遍历（slice 后遍历）', () => {
        const got: string[] = [];
        const first = (): void => {
            got.push('first');
            EventBus.off(GameEvents.SESSION_KICKED, first);
        };
        EventBus.on(GameEvents.SESSION_KICKED, first);
        EventBus.on(GameEvents.SESSION_KICKED, () => { got.push('second'); });
        EventBus.emit(GameEvents.SESSION_KICKED);
        expect(got).toEqual(['first', 'second']);
    });

    it('clear 清空全部订阅', () => {
        let n = 0;
        EventBus.on(GameEvents.AUTH_EXPIRED, () => { n += 1; });
        EventBus.clear();
        EventBus.emit(GameEvents.AUTH_EXPIRED);
        expect(n).toBe(0);
    });
});
