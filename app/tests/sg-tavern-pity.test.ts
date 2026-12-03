/**
 * 酒馆保底与跨天门禁（基线 §8.1）。
 *
 * <p>原文要求：
 * - 「一流/绝世保底在边界组数准确触发，高优先级规则可复现」；
 * - 「23:59:59→00:00:00、跨天后台恢复、离线跨天、日期回拨均有测试」。
 *
 * <p>保底是「提高绝世/封神权重」而不是「必出」：触发时走 highs 里再抽一次，
 * 不触发时按原始 roll 索引候选池。所以断言方式是
 * 「同一颗种子下，计数到 5 与计数到 10 选出的武将不同」——
 * 差异来自阈值本身，而不是巧合。
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAIN_KEY } from '../assets/scripts/standalone/save';
import { config, newWorld, reopen } from './sg-testkit';

/** 与领域层同款的线性同余随机：rng = (rng * 1664525 + 1013904223) >>> 0。 */
function nextRand(state: { rng: number }): number {
    state.rng = (Math.imul(state.rng, 1664525) + 1013904223) >>> 0;
    return state.rng / 0x100000000;
}

/** 找一个种子：第一次 roll 落在 [lo, hi)，第二次 roll 满足 extra。 */
function findSeed(lo: number, hi: number, extra?: (first: number, second: number) => boolean): number {
    for (let seed = 1; seed < 2000000; seed += 1) {
        const st = { rng: seed };
        const first = nextRand(st);
        if (first < lo || first >= hi) continue;
        const second = nextRand(st);
        if (extra && !extra(first, second)) continue;
        return seed;
    }
    throw new Error('找不到满足条件的随机种子');
}

/** 当前酒馆等级下的候选池（顺序与领域层一致）。 */
function tavernPool(tavernLevel: number): string[] {
    return config.heroes
        .filter((h) => h.acquire === 'tavern' && tavernLevel >= h.requiredTavernLevel)
        .map((h) => h.id);
}

/** 改存档：酒馆等级、保底计数、随机状态。 */
function setTavernState(
    world: ReturnType<typeof newWorld>,
    patch: { level?: number; pityCount?: number; rngState?: number },
): void {
    const envelope = JSON.parse(world.storage.get(DEFAULT_MAIN_KEY)!);
    if (patch.level !== undefined) {
        envelope.state.buildings.tavern = patch.level;
    }
    if (patch.pityCount !== undefined) {
        envelope.state.tavern.pityCount = patch.pityCount;
    }
    if (patch.rngState !== undefined) {
        envelope.state.tavern.rngState = patch.rngState;
    }
    world.storage.set(DEFAULT_MAIN_KEY, JSON.stringify(envelope));
}

/** 手动刷新一次，返回三名候选的武将 id。 */
function rollWith(session: ReturnType<typeof reopen>): string[] {
    // 用 daily 通道：它同样走 rollCandidates，但不消耗精髓（手动通道第二次要 8 精髓）。
    const r = session.refreshTavern('daily');
    expect(r.ok).toBe(true);
    if (!r.ok) return [];
    return r.value.candidates.map((c) => c.heroId);
}

describe('酒馆 · 保底计数推进', () => {
    it('保底计数随资质推进：抽到绝世/封神清零，抽到三流/二流/一流累加', () => {
        const world = newWorld();
        setTavernState(world, { level: 5, pityCount: 0 });
        const session = reopen(world);
        const before = session.state.tavern.pityCount;
        const r = session.refreshTavern('manual');
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const tiers = r.value.candidates.map((c) => {
            const row = config.heroes.find((h) => h.id === c.heroId)!;
            return row.aptitudeTier ?? 1;
        });
        // 计数在每抽一个候选时推进：抽到绝世/封神清零，否则 +1。
        // 所以末位之后的连续低资质候选各加一次。
        let trailing = 0;
        for (let i = tiers.length - 1; i >= 0 && tiers[i] < 4; i -= 1) {
            trailing += 1;
        }
        if (trailing === 0) {
            expect(session.state.tavern.pityCount).toBe(0);
        } else {
            expect(session.state.tavern.pityCount).toBe(before + trailing);
        }
    });
});

describe('酒馆 · 保底阈值边界', () => {
    it('计数到 10 才会用 0.35 的权重，计数到 5 用 0.12，阈值以下完全不触发', () => {
        const world = newWorld();
        // 绝世/封神在总表里是酒馆 4～5 级才开放，所以保底测试用满级酒馆。
        const pool = tavernPool(5);
        expect(pool.length).toBeGreaterThan(3);
        const highs = pool.filter((id) => (config.heroes.find((h) => h.id === id)?.aptitudeTier ?? 1) >= 4);
        expect(highs.length).toBeGreaterThan(0);

        // 找一颗种子：第一次 roll 落在 [0.12, 0.35)。
        // 这个区间里 0.12 的权重不触发、0.35 的权重触发——正好卡在两个阈值之间。
        const seed = findSeed(0.12, 0.35, (first, second) => {
            const idx = pool[Math.floor(first * pool.length) % pool.length];
            const high = highs[Math.floor(second * highs.length) % highs.length];
            // 两条路径必须给出不同结果，断言才有区分力。
            return idx !== high;
        });
        const st = { rng: seed };
        const first = nextRand(st);
        const second = nextRand(st);
        const indexPick = pool[Math.floor(first * pool.length) % pool.length];
        const pityPick = highs[Math.floor(second * highs.length) % highs.length];
        // 前提：这颗种子下两条路径给出不同结果，断言才有区分力。
        expect(indexPick).not.toBe(pityPick);

        // 计数 5：boost = 0.12，first >= 0.12 → 不触发 → 走索引路径。
        setTavernState(world, { level: 5, pityCount: 5, rngState: seed });
        const atFive = rollWith(reopen(world));
        expect(atFive[0]).toBe(indexPick);

        // 计数 10：boost = 0.35，first < 0.35 → 触发 → 走保底路径。
        setTavernState(world, { level: 5, pityCount: 10, rngState: seed });
        const atTen = rollWith(reopen(world));
        expect(atTen[0]).toBe(pityPick);
        expect(atTen[0]).not.toBe(indexPick);
    });

    it('计数低于 5 时完全不触发保底', () => {
        const world = newWorld();
        const pool = tavernPool(5);
        const seed = findSeed(0.01, 0.12);
        const st = { rng: seed };
        const first = nextRand(st);
        const indexPick = pool[Math.floor(first * pool.length) % pool.length];
        setTavernState(world, { level: 5, pityCount: 0, rngState: seed });
        expect(rollWith(reopen(world))[0]).toBe(indexPick);
    });

    it('同一颗种子 + 同一计数 → 同一组候选（高优先级规则可复现）', () => {
        const first = newWorld();
        setTavernState(first, { level: 5, pityCount: 7, rngState: 123456 });
        const a = rollWith(reopen(first));

        const second = newWorld();
        setTavernState(second, { level: 5, pityCount: 7, rngState: 123456 });
        const b = rollWith(reopen(second));

        expect(a).toEqual(b);
    });
});

describe('酒馆 · 跨天与时钟边界', () => {
    it('23:59:59 → 00:00:00 跨过一次零点只刷新一组', () => {
        const world = newWorld({ startNow: new Date(2026, 2, 10, 23, 59, 59).getTime() });
        const session = reopen(world);
        const groupBefore = session.state.tavern.groupNo;
        // 同一分钟内重开：不刷新。
        expect(reopen(world).state.tavern.groupNo).toBe(groupBefore);
        // 跨过零点：刷新一组。
        world.advanceClock(2000);
        expect(reopen(world).state.tavern.groupNo).toBe(groupBefore + 1);
        // 再重开：仍然是这一组，不重复刷。
        expect(reopen(world).state.tavern.groupNo).toBe(groupBefore + 1);
    });

    it('离线跨多天只刷新一组，不按天数连刷', () => {
        const world = newWorld({ startNow: new Date(2026, 2, 10, 10, 0, 0).getTime() });
        const before = reopen(world).state.tavern.groupNo;
        world.advanceClock(3 * 24 * 3600 * 1000);
        const after = reopen(world).state.tavern.groupNo;
        expect(after).toBe(before + 1);
    });

    it('日期回拨不会崩、不会丢候选，也不会让组号倒退', () => {
        const world = newWorld({ startNow: new Date(2026, 2, 10, 10, 0, 0).getTime() });
        const before = reopen(world).state.tavern.groupNo;
        // 把时钟拨回前一天：仍然是合法日期，候选组号只会前进。
        world.advanceClock(-24 * 3600 * 1000);
        const session = reopen(world);
        expect(session.state.tavern.groupNo).toBeGreaterThanOrEqual(before);
        expect(session.state.tavern.candidates.length).toBe(3);
    });

    it('读档不重 roll：同一天重开档，候选一模一样', () => {
        const world = newWorld();
        const session = reopen(world);
        const before = session.state.tavern.candidates.map((c) => c.heroId);
        const after = reopen(world).state.tavern.candidates.map((c) => c.heroId);
        expect(after).toEqual(before);
    });
});
