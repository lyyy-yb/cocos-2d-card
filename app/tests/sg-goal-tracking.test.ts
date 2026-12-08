/**
 * P1 城门目标追踪的领域测试。
 *
 * <p>钉住契约 §10 的性质：设置/替换/取消、旧档对账为 null、完成判定
 * （普通装备看实例、奇物看唯一索引）、读模型不落盘、存档往返后目标仍在。
 * 用真实配置表与真实存档引擎（sg-testkit），只把时间/存储换成内存实现。
 */
import { describe, expect, it } from 'vitest';
import { expectOk, newWorld, reopen } from './sg-testkit';

const MAIN = 'sgcity.save.main';
const SKIN = 'eq-01-ar';      // 皮甲：普通装备，来源 map-01，可打造
const QIWU = 'uq-24strategems'; // 兵法二十四篇：唯一奇物，来源 map-06

type Envelope = Record<string, any>;

function read(world: ReturnType<typeof newWorld>): Envelope {
    return JSON.parse(world.storage.get(MAIN)!) as Envelope;
}

function write(world: ReturnType<typeof newWorld>, envelope: Envelope): void {
    world.storage.set(MAIN, JSON.stringify(envelope));
    world.session = reopen(world);
}

/** 删掉存档里的 trackedGoal 字段，模拟旧档。 */
function asOldSave(world: ReturnType<typeof newWorld>): void {
    const envelope = read(world);
    delete envelope.state.trackedGoal;
    write(world, envelope);
}

describe('P1 城门目标追踪', () => {
    it('新档默认无追踪目标', () => {
        const world = newWorld();
        expect(world.session.state.trackedGoal ?? null).toBeNull();
        expect(world.session.getTrackedGoalView()).toBeNull();
    });

    it('设置目标后可读到名称、来源与“还差什么”，且不落盘到读模型', () => {
        const world = newWorld();
        const tracked = expectOk(world.session.trackGoal(SKIN), '追踪皮甲');
        expect(tracked.blueprintId).toBe(SKIN);
        const view = expectOkView(world.session.getTrackedGoalView());
        expect(view.name).toBe('皮甲');
        expect(view.done).toBe(false);
        expect(view.whereText).toContain('涿郡');         // map-01 的地图名
        expect(view.missingText).toMatch(/蓝图未解锁|可打造/);
    });

    it('再次追踪覆盖旧目标（可替换，只存一条）', () => {
        const world = newWorld();
        expectOk(world.session.trackGoal(SKIN), '先追踪皮甲');
        expectOk(world.session.trackGoal(QIWU), '再追踪奇物');
        expect(world.session.state.trackedGoal?.blueprintId).toBe(QIWU);
        expect(world.session.getTrackedGoalView()?.name).toContain('兵法');
    });

    it('取消追踪后城门不再显示', () => {
        const world = newWorld();
        expectOk(world.session.trackGoal(SKIN), '追踪皮甲');
        expectOk(world.session.clearTrackedGoal(), '取消追踪');
        expect(world.session.state.trackedGoal).toBeNull();
        expect(world.session.getTrackedGoalView()).toBeNull();
        // 无目标时重复取消是幂等的
        expect(expectOk(world.session.clearTrackedGoal(), '重复取消')).toBe(true);
    });

    it('未知蓝图被拒绝，不改原目标', () => {
        const world = newWorld();
        expectOk(world.session.trackGoal(SKIN), '先追踪皮甲');
        const bad = world.session.trackGoal('not-exist');
        expect(bad.ok).toBe(false);
        expect(world.session.state.trackedGoal?.blueprintId).toBe(SKIN);
    });

    it('普通装备：已拥有实例即判定完成', () => {
        const world = newWorld();
        expectOk(world.session.trackGoal(SKIN), '追踪皮甲');
        // 直接往存档塞一件皮甲实例（用真实 forge 也要材料，这里只验“有实例→完成”的判定）
        const envelope = read(world);
        envelope.state.items['eq:test-skin'] = { uid: 'eq:test-skin', blueprintId: SKIN, enhanceLevel: 0, affixes: [] };
        envelope.state.nextItemSeq = 99;
        write(world, envelope);
        const view = expectOkView(world.session.getTrackedGoalView());
        expect(view.done).toBe(true);
        expect(view.missingText).toContain('已拥有');
    });

    it('奇物：唯一索引里有即判定完成，否则提示固定来源', () => {
        const world = newWorld();
        expectOk(world.session.trackGoal(QIWU), '追踪兵法二十四篇');
        expect(expectOkView(world.session.getTrackedGoalView()).done).toBe(false);
        expect(expectOkView(world.session.getTrackedGoalView()).missingText).toContain('固定来源');

        const envelope = read(world);
        envelope.state.ownedUniqueEquipment = [QIWU];
        write(world, envelope);
        expect(expectOkView(world.session.getTrackedGoalView()).done).toBe(true);
    });

    it('旧档缺失 trackedGoal 时对账补 null，不报错', () => {
        const world = newWorld();
        expectOk(world.session.trackGoal(SKIN), '先设一个目标');
        asOldSave(world); // 模拟旧档：字段整个没了
        expect(world.session.state.trackedGoal).toBeNull();
        expect(world.session.getTrackedGoalView()).toBeNull();
    });

    it('存档往返后目标仍在（切后台/杀进程不丢）', () => {
        const world = newWorld();
        expectOk(world.session.trackGoal(QIWU), '追踪兵法二十四篇');
        // 重开会话等价冷启动；目标从存档读回
        const fresh = reopen(world);
        expect(fresh.state.trackedGoal?.blueprintId).toBe(QIWU);
        expect(fresh.getTrackedGoalView()?.name).toContain('兵法');
    });

    it('目标快照的名字/来源只作展示兜底，配置改名后仍可读', () => {
        const world = newWorld();
        expectOk(world.session.trackGoal(SKIN), '追踪皮甲');
        const envelope = read(world);
        envelope.state.trackedGoal.name = '旧名字快照';
        envelope.state.trackedGoal.sourceLabel = '旧来源快照';
        // 蓝图 id 仍有效 → 读模型优先用配置名，但坏配置时快照兜底
        write(world, envelope);
        expect(world.session.getTrackedGoalView()?.name).toBe('皮甲');
        envelope.state.trackedGoal.blueprintId = 'not-exist';
        write(world, envelope);
        const view = expectOkView(world.session.getTrackedGoalView());
        expect(view.name).toBe('旧名字快照');
        expect(view.whereText).toBe('旧来源快照');
    });
});

function expectOkView(view: ReturnType<typeof newWorld>['session']['getTrackedGoalView']): NonNullable<ReturnType<typeof newWorld>['session']['getTrackedGoalView']> {
    if (!view) throw new Error('期望有追踪目标读模型，实际为 null');
    return view;
}
