/**
 * M4 探索交互门禁（领域层）：格子状态机、路径预览一致性、扎营四动作、
 * 主目标/全探索进度，以及预览只读与连点去重。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { parseCellKey } from '../assets/scripts/standalone/domain/grid';
import { config } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';

function makeWorld() {
    let now = 1764547200000;
    const storage = createMemoryStorage({});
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
        raw: () => JSON.parse(storage.get(MAIN_KEY)!) as Record<string, any>,
        setRaw(s: unknown) { storage.set(MAIN_KEY, JSON.stringify(s)); session = open(); return session; },
    };
}

function startRun() {
    const w = makeWorld();
    const raw = w.raw();
    raw.resources.food = 500;
    const session = w.setRaw(raw);
    expect(session.startExpedition('map-01').ok).toBe(true);
    return { w, session };
}

describe('M4 · 探索交互契约', () => {
    it('出征后给出格子状态、可翻开格与双目标进度', () => {
        const { session } = startRun();
        const view = session.gridView()!;
        expect(view).toBeTruthy();
        expect(view.cellStates.length).toBeGreaterThan(0);
        expect(view.cellStates.some((c) => c.state === 'current')).toBe(true);
        expect(view.openable.length).toBeGreaterThan(0);
        expect(view.openable.every((key) => {
            const p = parseCellKey(key)!;
            return Math.abs(p.x - view.pos.x) + Math.abs(p.y - view.pos.y) === 1;
        })).toBe(true);
        expect(view.objective).toBeTruthy();
        expect(view.objective!.main.done).toBe(false);
        expect(view.objective!.full.percent).toBeGreaterThan(0);
        expect(view.objective!.full.percent).toBeLessThan(100);
    });

    it('预览只读且与实际移动同口径；确认后才提交', () => {
        const { session } = startRun();
        const view = session.gridView()!;
        const target = view.cellStates.find((c) => c.state === 'visible' && c.type === 'empty')
            ?? view.cellStates.find((c) => c.state === 'visible')!;
        const before = JSON.stringify(session.state.expedition);
        const preview = session.previewPath(target.x, target.y)!;
        expect(preview).toBeTruthy();
        expect(preview.steps).toBe(preview.path.length);
        expect(preview.rationCost).toBe(preview.path.length);
        expect(JSON.stringify(session.state.expedition)).toBe(before);
        const moved = session.moveTo(target.x, target.y);
        expect(moved.ok).toBe(true);
        expect(moved.ok && moved.value.path?.length).toBe(preview.path.length);
        expect(session.gridView()!.pos).toEqual({ x: target.x, y: target.y });
    });

    it('远格路径标出途中风险与停下原因', () => {
        const { session } = startRun();
        const view = session.gridView()!;
        const combat = view.cellStates.find((c) => c.type === 'battle' || c.type === 'elite' || c.type === 'boss');
        expect(combat).toBeTruthy();
        const preview = session.previewPath(combat!.x, combat!.y);
        if (preview) {
            expect(preview.risks.length).toBeGreaterThan(0);
            expect(preview.stopReason).toContain('停下');
        }
    });

    it('扎营四动作：烹饪、休整、侦察、整备各自语义清晰且次数受帐篷限制', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.resources.food = 500;
        let session = w.setRaw(raw);
        expect(session.startExpedition('map-01').ok).toBe(true);
        const prep = session.campAction('prepare');
        expect(prep.ok).toBe(true);
        expect(prep.ok && prep.value.message).toContain('装备');

        const supplied = w.raw();
        supplied.expedition.carried = { ingredient: 4 };
        supplied.expedition.load = 4;
        supplied.expedition.rations = 5;
        (Object.values(supplied.heroes)[0] as Record<string, any>).injured = 2;
        session = w.setRaw(supplied);

        const before = session.state.expedition!.rations!;
        const cook = session.campAction('cook');
        expect(cook.ok).toBe(true);
        expect(cook.ok && cook.value.rations).toBeGreaterThan(before);
        expect(session.state.expedition!.camps).toBe(1);

        const rest = session.campAction('rest');
        expect(rest.ok).toBe(true);
        expect(rest.ok && rest.value.recovered).toBe(1);
        expect((Object.values(session.state.heroes)[0] as any).injured).toBe(1);

        const scout = session.campAction('scout');
        expect(scout.ok).toBe(true);
        expect((session.state.expedition!.scoutedCells || []).length).toBeGreaterThan(0);
        expect(session.campAction('cook').ok).toBe(false);
    });

    it('无重伤时不浪费休整次数', () => {
        const { session } = startRun();
        const rest = session.campAction('rest');
        expect(rest.ok).toBe(true);
        expect(rest.ok && rest.value.recovered).toBe(0);
        expect(session.state.expedition!.camps || 0).toBe(0);
    });

    it('待处理事件/战斗时预览与移动都被拒绝，防止连点重复结算', () => {
        const { session } = startRun();
        const view = session.gridView()!;
        const target = view.cellStates.find((c) => c.type === 'event')
            ?? view.cellStates.find((c) => c.type === 'battle' || c.type === 'boss');
        if (!target) return;
        expect(session.moveTo(target.x, target.y).ok).toBe(true);
        expect(session.previewPath(view.pos.x, view.pos.y)).toBeNull();
        expect(session.moveTo(view.pos.x, view.pos.y).ok).toBe(false);
    });
});
