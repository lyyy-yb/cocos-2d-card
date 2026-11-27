import { describe, expect, it, vi } from 'vitest';
import { RedDotTree } from '../assets/scripts/reddot/RedDotTree';

/** 同步调度器：flush 立即执行，便于断言。 */
const sync = (fn: () => void): void => fn();

describe('RedDotTree', () => {
    it('叶子 set → 父 = 子节点求和', () => {
        const t = new RedDotTree(sync);
        t.set('main.hero.upgrade', 3);
        t.set('main.hero.star', 2);
        expect(t.value('main.hero.upgrade')).toBe(3);
        expect(t.value('main.hero')).toBe(5);
        expect(t.value('main')).toBe(5);
    });

    it('值不变不产生新通知，值变化才通知（脏标记语义）', () => {
        const pending: (() => void)[] = [];
        const t = new RedDotTree((fn) => pending.push(fn));
        const spy = vi.fn();
        t.attach('main.mail', spy);
        pending.length = 0; // 排干 attach 回放（无调度）

        t.set('main.mail', 2);
        expect(t.dirtyCount).toBeGreaterThan(0); // 攒脏，未 flush
        t.set('main.mail', 2); // 同值再设：不新增通知对象
        expect(pending.length).toBe(1); // 只调度过一次
        pending[0]!();
        expect(spy).toHaveBeenCalledTimes(2); // 绑定回放 + 一次变更通知

        t.set('main.mail', 2); // 又一次同值
        expect(t.dirtyCount).toBe(0); // 无变更 → 无脏
        expect(pending.length).toBe(1); // 无新调度
    });

    it('异步调度：变更先攒脏、flush 才通知（防一帧多次遍历）', () => {
        const pending: (() => void)[] = [];
        const t = new RedDotTree((fn) => pending.push(fn));
        const spy = vi.fn();
        t.attach('main', spy);
        expect(spy).toHaveBeenCalledWith('main', 0); // 绑定即刻回放当前值

        t.set('main.mail', 1);
        expect(spy).toHaveBeenCalledTimes(1); // flush 还没执行
        expect(t.dirtyCount).toBeGreaterThan(0);

        t.set('main.friend', 1); // 同一帧内第二次变更
        expect(spy).toHaveBeenCalledTimes(1);

        expect(pending.length).toBe(1); // 只调度一次
        pending[0]();
        expect(spy).toHaveBeenCalledTimes(2);
        expect(spy).toHaveBeenCalledWith('main', 2);
    });

    it('清除子节点 → 父聚合同步下降', () => {
        const t = new RedDotTree(sync);
        t.set('main.mail', 2);
        t.set('main.mail', 0);
        expect(t.value('main')).toBe(0);
    });

    it('本地覆盖 vs 服务端权威：服务端快照到达清掉本地态', () => {
        const t = new RedDotTree(sync);
        t.set('main.hero', 0); // 玩家打开了武将页，本地即时消红点
        expect(t.value('main')).toBe(0);

        t.applyServerState({ 'main.hero': 4 }); // 服务端说其实还有 4 个可领
        expect(t.value('main')).toBe(4);
    });

    it('服务端没下发过的路径，本地 set 仍然生效', () => {
        const t = new RedDotTree(sync);
        t.set('activity.signin', 1); // serverValue undefined，叶子取 localOverride
        expect(t.value('activity')).toBe(1);
    });

    it('applyServerState 布尔值归一化为 0/1', () => {
        const t = new RedDotTree(sync);
        t.applyServerState({ 'main.mail': true, 'main.friend': false });
        expect(t.value('main.mail')).toBe(1);
        expect(t.value('main.friend')).toBe(0);
    });

    it('attach 退订后不再收到 flush', () => {
        const t = new RedDotTree(sync);
        const spy = vi.fn();
        const off = t.attach('main', spy);
        off();
        t.set('main.mail', 1);
        expect(spy).toHaveBeenCalledTimes(1); // 只有绑定时的回放
    });

    it('listener 里再 set：本轮不消费，下轮 flush 处理（遍历安全）', () => {
        const pending: (() => void)[] = [];
        const t = new RedDotTree((fn) => pending.push(fn));
        const second = vi.fn();
        t.attach('main.other', second);
        pending.length = 0;

        // 带副作用的 listener：只在值 > 0 时触发 set（避免 attach 回放时抢跑调度）
        const first = vi.fn((_path: string, v: number) => {
            if (v > 0) {
                t.set('main.other', 5);
            }
        });
        t.attach('main.first', first);
        pending.length = 0;

        t.set('main.first', 1);
        expect(pending.length).toBe(1);
        pending.shift()!(); // 第一轮：first 收到 1，同时触发 other 的 set → 新一轮调度
        expect(first).toHaveBeenCalledTimes(2); // attach 回放(0) + P1 通知(1)
        expect(second).toHaveBeenCalledTimes(1); // attach 回放
        expect(t.dirtyCount).toBeGreaterThan(0); // other 的变更加进了下一轮
        expect(pending.length).toBe(1);
        pending.shift()!();
        expect(second).toHaveBeenCalledTimes(2);
        expect(second).toHaveBeenCalledWith('main.other', 5);
    });

    it('clearLocal 只清本地覆盖不动服务端值', () => {
        const t = new RedDotTree(sync);
        t.applyServerState({ 'main.mail': 3 });
        t.set('main.mail', 0); // 本地消
        expect(t.value('main.mail')).toBe(0);
        t.clearLocal('main.mail');
        expect(t.value('main.mail')).toBe(3); // 服务端值回来
    });
});
