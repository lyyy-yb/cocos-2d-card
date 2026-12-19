/**
 * M3 门禁：庄园工人分配、任务图鉴一次性状态、v4 设置立即落档。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { config } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';

function makeWorld(startNow = 1764547200000) {
    let now = startNow;
    const storage = createMemoryStorage();
    const persistence = {
        load: () => {
            const raw = storage.get(MAIN_KEY);
            if (!raw) return { ok: false as const, reason: 'empty' as const };
            return { ok: true as const, state: JSON.parse(raw), source: 'main' as const };
        },
        save: (s: unknown) => { storage.set(MAIN_KEY, JSON.stringify(s)); return true; },
    };
    const open = () => createSession({ config, engine: battleEngine, persistence, now: () => now });
    let session = open();
    return {
        get session() { return session; },
        storage,
        advance(ms: number) { now += ms; session = open(); },
        reopen() { session = open(); return session; },
    };
}

describe('M3 · 庄园、任务、设置', () => {
    it('工人分配上限随庄园等级变化；超额拒绝且不改状态', () => {
        const w = makeWorld();
        // 初始庄园 1 级最多 2 名工人。
        expect(w.session.assignManorWorkers({ food: 2, silver: 1 }).ok).toBe(false);
        const ok = w.session.assignManorWorkers({ food: 1, silver: 1, wood: 0, iron: 0 });
        expect(ok.ok).toBe(true);
        expect(w.session.state.manor.workers).toEqual({ food: 1, silver: 1, wood: 0, iron: 0 });
        const reopened = w.reopen();
        expect(reopened.state.manor.workers.food).toBe(1);
    });

    it('变更分配先结算旧产出，不因反复切换重复发奖', () => {
        const w = makeWorld();
        w.advance(3600 * 1000); // 推进 1 小时
        const before = w.session.state.resources.food;
        const r = w.session.assignManorWorkers({ food: 0, silver: 2 });
        expect(r.ok).toBe(true);
        expect(r.ok && Object.keys(r.value.gained).length).toBeGreaterThan(0);
        expect(w.session.state.resources.food).toBeGreaterThanOrEqual(before);
        // 立刻再改一次，不应再产出整点收益。
        const second = w.session.assignManorWorkers({ food: 2, silver: 0 });
        expect(second.ok).toBe(true);
        expect(second.ok && (second.value.gained.food ?? 0)).toBe(0);
    });

    it('任务完成与奖励领取幂等，可补领但不重复；未知任务不能凭空完成', () => {
        const w = makeWorld();
        // P1-2：任务 ID 白名单 + 真实事件门槛——未完成时不能凭空完成，也不能领奖。
        expect(w.session.claimQuest('quest-boss').ok).toBe(false);
        expect(w.session.completeQuest('quest-boss').ok).toBe(false);
        expect(w.session.completeQuest('quest-nope').ok).toBe(false);
        // 用真实事件（击败张角 = map-01 首通）满足任务后：重复完成幂等、领取一次、重复领取拒绝。
        // 先做一次会落盘的命令，保证主档已存在可注入（本夹具直接存 state，无信封包裹）。
        expect(w.session.discoverCollection('hero', 'h10001').ok).toBe(true);
        const state = JSON.parse(w.storage.get('sgcity.save.main')!) as {
            maps: Record<string, { firstCleared?: boolean }>;
        };
        state.maps['map-01'].firstCleared = true;
        w.storage.set('sgcity.save.main', JSON.stringify(state));
        w.reopen();
        expect(w.session.completeQuest('quest-boss').ok).toBe(true);
        expect(w.session.completeQuest('quest-boss').ok).toBe(true); // 重复完成返回 false 但不报错
        const silverBefore = w.session.state.resources.silver;
        const claim = w.session.claimQuest('quest-boss');
        expect(claim.ok).toBe(true);
        expect(w.session.state.resources.silver).toBeGreaterThan(silverBefore);
        expect(w.session.claimQuest('quest-boss').ok).toBe(false);
        expect(w.session.state.quests.claimed).toContain('quest-boss');
    });

    it('五类图鉴发现写入稳定键，重复发现不重复记录', () => {
        const w = makeWorld();
        expect(w.session.discoverCollection('hero', 'h10001').ok).toBe(true);
        expect(w.session.discoverCollection('hero', 'h10001').ok).toBe(true);
        expect(w.session.discoverCollection('map', 'map-01').ok).toBe(true);
        expect(w.session.state.collection.discovered).toEqual(['hero:h10001', 'map:map-01']);
    });

    it('v4 设置布尔与数值项立即落档，非法值被拒绝', () => {
        const w = makeWorld();
        expect(w.session.setSetting('largeFont', true).ok).toBe(true);
        expect(w.session.setSetting('bgm', false).ok).toBe(true);
        expect(w.session.setNumericSetting('defaultBattleSpeed', 4).ok).toBe(true);
        expect(w.session.setNumericSetting('defaultBattleSpeed', 3).ok).toBe(false);
        expect(w.session.setNumericSetting('bgmVolume', 150).ok).toBe(false);
        const reopened = w.reopen();
        expect(reopened.state.settings.largeFont).toBe(true);
        expect(reopened.state.settings.bgm).toBe(false);
        expect(reopened.state.settings.defaultBattleSpeed).toBe(4);
    });
});
