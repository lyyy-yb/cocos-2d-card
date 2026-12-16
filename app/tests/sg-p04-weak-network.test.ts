/**
 * P0-4 弱网取图：慢请求 / 404 / 首次无缓存断网 / 重连 四种运行时取图模拟。
 *
 * <p>取图是运行时行为，页面像素层在 Node 里渲染不了；但取图状态机在
 * core/RemotePortraits.ts（不依赖 cc），这里用真实状态机 + 注入的 fetcher
 * 模拟四种网络，断言「先有文字读模型、图后补、失败可重试、不永久降级」。
 * 画卷翻页 guard 见 sg-p04-gallery.test.ts；编队见 sg-p04-formation.test.ts。
 */
import { describe, expect, it } from 'vitest';
import { presentPortrait, remoteFrameRequest, remoteFrameWithFallback } from '../assets/scripts/core/RemotePortraits';
import { config, newWorld } from './sg-testkit';
import { emptyRosterFilter, filterRosterHeroes } from '../assets/scripts/standalone/ui/heroRoster';

type Frame = string;
const newCache = () => new Map<string, Promise<Frame | null>>();
const noTimer = { setTimer: () => 1, clearTimer: () => {} };

/** 手动控制的 Promise：模拟「服务器还没回」而不是靠 setTimeout 猜时间。 */
function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => { resolve = r; });
    return { promise, resolve };
}

async function flush() {
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
}

describe('P0-4 · 弱网取图四种情况（自动化模拟）', () => {
    it('① 慢请求：超时先画基础图，迟到高清落缓存，再次进页补挂且不重复下载', async () => {
        const cache = newCache();
        const late = deferred<Frame | null>();
        let calls = 0;
        const fetchFrame = () => { calls += 1; return late.promise; };
        let fire!: () => void;
        const setTimer = (fn: () => void) => { fire = fn; return 1; };

        const shown: Array<Frame | null> = [];
        const request = remoteFrameWithFallback(cache, 'slow', fetchFrame, 50, setTimer, noTimer.clearTimer);
        presentPortrait(Promise.resolve<Frame | null>('base'), request, (f) => shown.push(f));

        fire!();
        expect(await request).toBeNull();
        await flush();
        expect(shown, '慢请求时先显示包内基础画像').toEqual(['base']);

        late.resolve('hd');
        expect(await cache.get('slow'), '迟到的高清进入缓存，不永久降级').toBe('hd');

        const shown2: Array<Frame | null> = [];
        presentPortrait(
            Promise.resolve<Frame | null>('base'),
            remoteFrameWithFallback(cache, 'slow', fetchFrame, 50, setTimer, noTimer.clearTimer),
            (f) => shown2.push(f),
        );
        await flush();
        expect(shown2, '再次进页仍先画基础图，高清随后补挂').toEqual(['base', 'hd']);
        expect(calls, '高清已缓存，不该重复下载').toBe(1);
    });

    it('② 404：取图返回空不冻结会话，落回基础图，服务恢复后重试成功', async () => {
        const cache = newCache();
        let online = false;
        let calls = 0;
        const fetchFrame = async () => { calls += 1; return online ? 'hd' : null; };

        const shown: Array<Frame | null> = [];
        presentPortrait(
            Promise.resolve<Frame | null>('base'),
            remoteFrameWithFallback(cache, 'u404', fetchFrame, 50, noTimer.setTimer, noTimer.clearTimer),
            (f) => shown.push(f),
        );
        await flush();
        expect(shown).toEqual(['base']);
        expect(await remoteFrameWithFallback(cache, 'u404', fetchFrame, 50, noTimer.setTimer, noTimer.clearTimer)).toBeNull();
        expect(cache.has('u404'), '404 失败不留缓存').toBe(false);

        online = true;
        expect(await remoteFrameWithFallback(cache, 'u404', fetchFrame, 50, noTimer.setTimer, noTimer.clearTimer)).toBe('hd');
        expect(calls, '404 两次 + 恢复一次').toBe(3);
        expect(await remoteFrameWithFallback(cache, 'u404', fetchFrame, 50, noTimer.setTimer, noTimer.clearTimer)).toBe('hd');
        expect(calls, '成功后留缓存').toBe(3);
    });

    it('③ 首次无缓存断网：两张图都取不到仍回调 null，且文字读模型完整可用', async () => {
        const cache = newCache();
        const shown: Array<Frame | null> = [];
        presentPortrait(Promise.resolve<Frame | null>(null), remoteFrameRequest(cache, 'offline', async () => null), (f) => shown.push(f));
        await flush();
        expect(shown, '两张图都没有时回调 null，页面才能从展卷中改为「暂时无法显示」').toEqual([null]);

        const world = newWorld();
        const session = world.session;
        const preview = session.getSquadPreview('squad-1')!;
        expect(preview.heroNames.filter(Boolean).length).toBeGreaterThan(0);
        expect(preview.slots.filter(Boolean).length).toBe(config.balance.initialHeroIds.length);
        const detail = session.getHeroDetail(session.state.formation[0]!)!;
        expect(detail.name).toBeTruthy();
        expect(detail.classId).toBeTruthy();
        expect(detail.stats.hp).toBeGreaterThan(0);
        expect(detail.tactics).toBeDefined();
        expect(detail.squadUsage.length).toBeGreaterThan(0);
        const entries = filterRosterHeroes(config, session.state, emptyRosterFilter());
        expect(entries).toHaveLength(config.balance.initialHeroIds.length);
        expect(entries.every((e) => e.name && Number.isInteger(e.level) && typeof e.onField === 'boolean')).toBe(true);
        expect(session.setHeroAutoMode(session.state.formation[0]!, false, 'squad-1').ok).toBe(true);
    });

    it('④ 重连：断网失败后重试成功，高清升级且迟到的基础图不倒退', async () => {
        const cache = newCache();
        let online = false;
        const fetchFrame = async () => (online ? 'hd' : null);

        const offlineShown: Array<Frame | null> = [];
        presentPortrait(
            Promise.resolve<Frame | null>('base'),
            remoteFrameRequest(cache, 'reconnect', fetchFrame),
            (f) => offlineShown.push(f),
        );
        await flush();
        expect(offlineShown).toEqual(['base']);

        online = true;
        const retryShown: Array<Frame | null> = [];
        presentPortrait(
            Promise.resolve<Frame | null>('base'),
            remoteFrameRequest(cache, 'reconnect', fetchFrame),
            (f) => retryShown.push(f),
        );
        await flush();
        expect(retryShown, '重连后重试先画基础图再升级到高清').toEqual(['base', 'hd']);

        const lateBase: Array<Frame | null> = [];
        presentPortrait(
            new Promise<Frame | null>((r) => setTimeout(() => r('base'), 0)),
            Promise.resolve<Frame | null>('hd'),
            (f) => lateBase.push(f),
        );
        await flush();
        expect(lateBase).toEqual(['hd']);
    });
});