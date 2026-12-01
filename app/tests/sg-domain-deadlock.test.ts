/**
 * sg4c-4 资源闭环与防死档验收测试。
 *
 * 核心验收：从「全队重伤 + 草药 0 + 食物 0 + 无健康替补」存档出发，
 * 不付费、不删档，仅通过游戏内最低保障（应急救助 + 基础草药线 + 收菜）恢复到可出征。
 */
import { describe, expect, it } from 'vitest';
import type { BattleEngine } from '../assets/scripts/standalone/contract/battle';
import type { StatePersistence } from '../assets/scripts/standalone/contract/persistence';
import type { GameState } from '../assets/scripts/standalone/domain';
import { createSession } from '../assets/scripts/standalone/domain/session';
import { config } from './sg-testkit';

function sessionFrom(state: GameState, clock: { t: number }) {
    const ref: { value: GameState | null } = { value: state };
    const persistence: StatePersistence<GameState> = {
        load: () => ({ ok: true, state: state, source: 'main' }),
        save: (s) => { ref.value = JSON.parse(JSON.stringify(s)); return true; },
    };
    const fakeEngine: BattleEngine = {
        createSession: () => { throw new Error('不播放战斗'); },
        simulate: () => { throw new Error('不播放战斗'); },
    };
    const session = createSession({ config, engine: fakeEngine, persistence, now: () => clock.t });
    return { session, ref };
}

function freshState(): GameState {
    const ref: { value: GameState | null } = { value: null };
    const fakeEngine: BattleEngine = {
        createSession: () => { throw new Error('不播放战斗'); },
        simulate: () => { throw new Error('不播放战斗'); },
    };
    createSession({
        config, engine: fakeEngine,
        persistence: {
            load: () => ({ ok: false, reason: 'empty' }),
            save: (s) => { ref.value = JSON.parse(JSON.stringify(s)); return true; },
        },
        now: () => 0,
    });
    return ref.value!;
}

function ok<T>(r: { ok: true; value: T } | { ok: false; code: string; message: string }): T {
    if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
    return r.value;
}

describe('sg4c-4 · 防死档验收', () => {
    it('全队重伤 + 草药 0 + 食物 0：经应急救助与基础草药线恢复到可出征', () => {
        const state = freshState();
        // 构造极端存档
        for (const hero of Object.values(state.heroes)) hero.injured = 1;
        state.resources.herb = 0;
        state.resources.food = 0;
        const clock = { t: 1000000 };
        const { session } = sessionFrom(state, clock);

        // 1) 全员重伤，无法出征
        expect(session.startExpedition('map-01').ok).toBe(false);
        // 2) 应急救助：只补 1 名英雄所需的草药
        const relief = ok(session.emergencyRelief());
        expect(relief.herbGranted).toBe(1);
        expect(session.state.resources.herb).toBe(1);
        ok(session.recoverHero(relief.heroUid));
        expect(session.state.heroes[relief.heroUid].injured).toBe(0);
        // 3) 此时有 1 名健康英雄，可出征（队伍仍满编、其他英雄重伤不影响 startExpedition 的新逻辑）
        expect(session.startExpedition('map-01').ok).toBe(true);
    });

    it('应急救助不产生可囤积余量：只给刚好够恢复 1 人的量', () => {
        const state = freshState();
        for (const hero of Object.values(state.heroes)) hero.injured = 2;
        state.resources.herb = 0;
        state.resources.food = 0;
        const { session } = sessionFrom(state, { t: 1000000 });
        const relief = ok(session.emergencyRelief());
        expect(relief.herbGranted).toBe(2);
        expect(session.state.resources.herb).toBe(2);
        // 恢复一名英雄后草药归零
        ok(session.recoverHero(relief.heroUid));
        expect(session.state.resources.herb).toBe(0);
    });

    it('基础草药线：收菜能产出草药，且不受食物为零影响', () => {
        const state = freshState();
        state.resources.food = 0;
        state.resources.herb = 0;
        const clock = { t: 1000000 };
        const { session } = sessionFrom(state, clock);
        clock.t += 3600 * 1000; // 推进 1 小时
        const result = ok(session.collectProduction());
        expect(result.gained.herb || 0).toBeGreaterThan(0);
        expect(session.state.resources.herb).toBeGreaterThan(0);
    });

    it('无健康英雄时应急救助可用；有健康英雄时拒绝', () => {
        const state = freshState();
        const { session } = sessionFrom(state, { t: 1000000 });
        // 全员健康时拒绝
        expect(session.emergencyRelief().ok).toBe(false);
        // 全员重伤时可用
        for (const hero of Object.values(state.heroes)) hero.injured = 1;
        state.resources.herb = 0;
        const s2 = sessionFrom(state, { t: 1000000 });
        expect(s2.session.emergencyRelief().ok).toBe(true);
    });
});
