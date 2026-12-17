/**
 * M1 门禁：三候选酒馆、五档固定资质、重复转化精髓、每日刷新边界。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { config } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';
const START = 1764547200000; // 2025-12-01 00:00 UTC 附近的固定起点

function makeWorld(startNow = START) {
    let now = startNow;
    const storage = createMemoryStorage();
    const persistence = {
        load: () => {
            const raw = storage.get(MAIN_KEY);
            if (!raw) return { ok: false as const, reason: 'empty' as const };
            try {
                return { ok: true as const, state: JSON.parse(raw), source: 'main' as const };
            } catch {
                return { ok: false as const, reason: 'unrecoverable' as const, detail: 'parse' };
            }
        },
        save: (state: unknown) => { storage.set(MAIN_KEY, JSON.stringify(state)); return true; },
    };
    const open = () => createSession({ config, engine: battleEngine, persistence, now: () => now });
    let session = open();
    return {
        get session() { return session; },
        storage,
        advance(ms: number) { now += ms; session = open(); },
        reopen() { session = open(); },
    };
}

describe('M1 · 三候选酒馆与精髓', () => {
    it('新档生成三个独立候选，费用/资质/转化所得落档', () => {
        const { session } = makeWorld();
        const cands = session.state.tavern.candidates;
        expect(cands.length).toBe(3);
        expect(new Set(cands.map((c) => c.candidateId)).size).toBe(3);
        for (const c of cands) {
            expect(c.silverCost).toBeGreaterThan(0);
            expect(c.essenceGain).toBeGreaterThan(0);
            const row = config.heroes.find((h) => h.id === c.heroId)!;
            expect(row.aptitudeTier).toBeGreaterThanOrEqual(1);
        }
    });

    it('前期一级酒馆只出三/二/一流、不耗精髓，且三个候选是不同武将', () => {
        const { session } = makeWorld();
        const cands = session.state.tavern.candidates;
        expect(new Set(cands.map((c) => c.heroId)).size).toBe(3);
        for (const c of cands) {
            const row = config.heroes.find((h) => h.id === c.heroId)!;
            expect(row.aptitudeTier).toBeLessThanOrEqual(3);
            expect(row.requiredTavernLevel).toBe(1);
            expect(c.essenceCost).toBe(0);
        }
    });

    it('点卡预览给出属性/成长/技能/费用，重复候选显示转化所得', () => {
        const { session } = makeWorld();
        const cand = session.state.tavern.candidates[0];
        const preview = session.getCandidatePreview(cand.candidateId);
        expect(preview).not.toBeNull();
        expect(preview!.aptitudeName).toMatch(/^(三流|二流|一流|绝世|封神)$/);
        expect(preview!.base.hp).toBeGreaterThan(0);
        expect(preview!.growth.hp).toBeGreaterThan(0);
        expect(preview!.silverCost).toBe(cand.silverCost);
        expect(preview!.essenceGain).toBe(cand.essenceGain);
        expect(session.getCandidatePreview('not-exist')).toBeNull();
    });

    it('招募未拥有者创建新武将且不改变其他候选；重复点击被拒绝', () => {
        const { session } = makeWorld();
        const cands = session.state.tavern.candidates.slice();
        const target = cands.find((c) => !session.state.heroes[`hero:${c.heroId}`]);
        if (!target) return; // 极端随机：三候选全为已拥有
        const before = Object.keys(session.state.heroes).length;
        // 用直接资源注入模拟足够银两（测试夹具不经济模拟）。
        const raw = JSON.parse(JSON.stringify(session.state));
        raw.resources.silver = 99999;
        raw.essence = 200;
        const w = makeWorldWithState(raw);
        const r = w.session.recruitCandidate(target.candidateId);
        expect(r.ok).toBe(true);
        expect(r.ok && r.value.kind).toBe('newHero');
        expect(Object.keys(w.session.state.heroes).length).toBe(before + 1);
        const again = w.session.recruitCandidate(target.candidateId);
        expect(again.ok).toBe(false);
        // 其他候选仍在，未被清除。
        for (const c of cands) {
            if (c.candidateId === target.candidateId) continue;
            expect(w.session.state.tavern.candidates.some((x) => x.candidateId === c.candidateId)).toBe(true);
        }
    });

    it('重复招募只转精髓，不创建第二实例且资质固定', () => {
        const { session } = makeWorld();
        // 先招募一个未拥有者。
        const target = session.state.tavern.candidates.find((c) => !session.state.heroes[`hero:${c.heroId}`]);
        if (!target) return;
        const raw = JSON.parse(JSON.stringify(session.state));
        raw.resources.silver = 99999;
        raw.essence = 200;
        const w = makeWorldWithState(raw);
        expect(w.session.recruitCandidate(target.candidateId).ok).toBe(true);
        const uid = `hero:${target.heroId}`;
        const tierBefore = w.session.state.heroes[uid].aptitudeTier;
        const balanceBefore = w.session.state.essence;
        const heroCount = Object.keys(w.session.state.heroes).length;

        // 构造一批只含该武将重复候选的存档，验证转化路径。
        const dupState = JSON.parse(JSON.stringify(w.session.state));
        dupState.tavern.candidates = [{
            candidateId: 'cand:dup:0:0', heroId: target.heroId, duplicate: true,
            silverCost: 10, essenceCost: 0, essenceGain: 24,
        }];
        dupState.tavern.recruitedCandidateIds = [];
        const w2 = makeWorldWithState(dupState);
        const r = w2.session.recruitCandidate('cand:dup:0:0');
        expect(r.ok).toBe(true);
        expect(r.ok && r.value.kind).toBe('essenceConverted');
        expect(Object.keys(w2.session.state.heroes).length).toBe(heroCount);
        expect(w2.session.state.heroes[uid].aptitudeTier).toBe(tierBefore);
        // 旧档错价按实际资质重算，不能按伪造的封神收益转化三流候选。
        expect(w2.session.state.essence).toBe(balanceBefore + target.essenceGain);
        const last = w2.session.state.essenceLedger.slice(-1)[0];
        expect(last.reason).toBe('duplicate');
        expect(last.delta).toBe(target.essenceGain);
    });

    it('手动刷新：当日首次免费，之后耗精髓；余额不足拒绝且不改候选', () => {
        const { session } = makeWorld();
        const before = session.state.tavern.candidates.map((c) => c.candidateId);
        const first = session.refreshTavern('manual');
        expect(first.ok).toBe(true);
        expect(first.ok && first.value.cost).toBe(0);
        expect(session.state.tavern.manualRefreshCount).toBe(1);

        // 清空精髓后第二次刷新应失败，候选不变。
        const raw = JSON.parse(JSON.stringify(session.state));
        raw.essence = 0;
        const w = makeWorldWithState(raw);
        const candsBefore = w.session.state.tavern.candidates.map((c) => c.candidateId);
        const fail = w.session.refreshTavern('manual');
        expect(fail.ok).toBe(false);
        expect(w.session.state.tavern.candidates.map((c) => c.candidateId)).toEqual(candsBefore);

        // 有精髓时第二次成功并扣 8。
        raw.essence = 20;
        const w2 = makeWorldWithState(raw);
        const second = w2.session.refreshTavern('manual');
        expect(second.ok).toBe(true);
        expect(second.ok && second.value.cost).toBe(8);
        expect(w2.session.state.essence).toBe(12);
        expect(before.length).toBe(3);
    });

    it('跨天自动刷新：换日后候选组号推进且当日首次手动恢复免费', () => {
        const w = makeWorld();
        const groupBefore = w.session.state.tavern.groupNo;
        w.advance(24 * 60 * 60 * 1000);
        expect(w.session.state.tavern.groupNo).toBe(groupBefore + 1);
        expect(w.session.state.tavern.manualRefreshCount).toBe(0);
        const r = w.session.refreshTavern('manual');
        expect(r.ok && r.value.cost).toBe(0);
    });
});

function makeWorldWithState(state: unknown) {
    let now = START;
    const storage = createMemoryStorage({ [MAIN_KEY]: JSON.stringify(state) });
    const persistence = {
        load: () => ({ ok: true as const, state: state as never, source: 'main' as const }),
        save: (s: unknown) => { storage.set(MAIN_KEY, JSON.stringify(s)); return true; },
    };
    const session = createSession({ config, engine: battleEngine, persistence, now: () => now });
    return { session, storage };
}
