/**
 * 新手引导门禁（基线 §6 / M3-5）。
 *
 * <p>三条纪律各有断言：
 * 1. 引导进度落档（重开档不重头教）；
 * 2. 每一步只在对应局面下出现（试炼塔提示要等主线通关、超仓提示要等仓库满）；
 * 3. 重复标记幂等，不重复扣费不重复发奖。
 */
import { describe, expect, it } from 'vitest';
import {
    createGuideState,
    GUIDE_STEPS,
    guideStepForRoute,
    isGuideDone,
    isGuideState,
    markGuideDone,
} from '../assets/scripts/standalone/domain/guide';
import { newWorld, reopen } from './sg-testkit';

describe('引导 · 步骤表与状态', () => {
    it('十二步都有标题、正文与页面归属', () => {
        const ids = Object.keys(GUIDE_STEPS);
        expect(ids.length).toBeGreaterThanOrEqual(12);
        for (const id of ids) {
            const step = GUIDE_STEPS[id as keyof typeof GUIDE_STEPS];
            expect(step.title.length).toBeGreaterThan(0);
            expect(step.text.length).toBeGreaterThan(8);
            expect(step.route.length).toBeGreaterThan(0);
        }
    });

    it('新档一步都没做，标记后幂等', () => {
        const state = createGuideState();
        expect(state.done).toEqual([]);
        expect(markGuideDone(state, 'tavern')).toBe(true);
        expect(markGuideDone(state, 'tavern')).toBe(false);
        expect(state.done).toEqual(['tavern']);
        expect(isGuideDone(state, 'tavern')).toBe(true);
        expect(isGuideDone(state, 'formation')).toBe(false);
    });

    it('按页面取步骤：同页多步按定义顺序取第一步', () => {
        const state = createGuideState();
        const first = guideStepForRoute(state, 'formation');
        expect(first?.id).toBe('formation');
        markGuideDone(state, 'formation');
        expect(guideStepForRoute(state, 'formation')?.id).toBe('secondSquad');
    });

    it('条件不满足时不提示（试炼塔要等主线通关、超仓要等仓库满）', () => {
        const state = createGuideState();
        // 「试炼塔已开放」挂在试炼塔页：城池页自己搭骨架，挂不出引导条（那条以前永远不显示）。
        expect(guideStepForRoute(state, 'tower')).toBeNull();
        expect(guideStepForRoute(state, 'tower', { mainCleared: true })?.id).toBe('tower');
        expect(guideStepForRoute(state, 'city')).toBeNull();
        expect(guideStepForRoute(state, 'warehouse')).toBeNull();
        expect(guideStepForRoute(state, 'warehouse', { warehouseOverflow: true })?.id).toBe('warehouseFull');
        // 工坊页有两步：先「打造与套装」，走完才是「套装进度」。
        expect(guideStepForRoute(state, 'workshop', { setPieces3: true })?.id).toBe('workshop');
        markGuideDone(state, 'workshop');
        expect(guideStepForRoute(state, 'workshop', { setPieces3: true })?.id).toBe('setProgress');
    });

    it('存档里的引导状态形状不对时判为坏档', () => {
        expect(isGuideState({ done: ['tavern'] })).toBe(true);
        expect(isGuideState({ done: ['不存在的步骤'] })).toBe(false);
        expect(isGuideState({ done: 'tavern' })).toBe(false);
        expect(isGuideState(null)).toBe(false);
    });
});

describe('引导 · 会话接线', () => {
    it('ackGuide 落档，重开档后仍然记得已完成的步骤', () => {
        const world = newWorld();
        expect(world.session.state.guide?.done).toEqual([]);
        const r = world.session.ackGuide('tavern');
        expect(r.ok).toBe(true);
        expect(world.session.state.guide?.done).toContain('tavern');

        const reopened = reopen(world);
        expect(reopened.state.guide?.done).toContain('tavern');
    });

    it('未知步骤被拒绝，不改状态', () => {
        const world = newWorld();
        const r = world.session.ackGuide('根本没有这一步');
        expect(r.ok).toBe(false);
        expect(world.session.state.guide?.done).toEqual([]);
    });

    it('重置引导只清进度，不动养成内容', () => {
        const world = newWorld();
        world.session.ackGuide('tavern');
        world.session.ackGuide('formation');
        const heroCount = Object.keys(world.session.state.heroes).length;
        const r = world.session.resetGuide();
        expect(r.ok).toBe(true);
        expect(world.session.state.guide?.done).toEqual([]);
        expect(Object.keys(world.session.state.heroes).length).toBe(heroCount);
    });

    it('引导进度读模型给出已完成步数与待触发步骤', () => {
        const world = newWorld();
        const before = world.session.getGuideProgress();
        expect(before.done).toBe(0);
        expect(before.total).toBe(Object.keys(GUIDE_STEPS).length);
        expect(before.pending.length).toBe(before.total);
        world.session.ackGuide('tavern');
        const after = world.session.getGuideProgress();
        expect(after.done).toBe(1);
        expect(after.pending).not.toContain('先看再招');
    });

    it('旧档缺少引导字段时对账补齐，不影响其它进度', () => {
        const world = newWorld();
        const KEY = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(KEY)!);
        delete envelope.state.guide;
        world.storage.set(KEY, JSON.stringify(envelope));
        const reopened = reopen(world);
        expect(reopened.state.guide).toEqual({ done: [] });
        expect(Object.keys(reopened.state.heroes).length).toBeGreaterThan(0);
    });
});
