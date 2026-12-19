/**
 * E3 塔层自选目标：选择/取消、胜利结算判定（零倒地/满血）、改选重置、旧档兼容。
 * 判定用合成战报驱动结算（消除 bot 结果不确定性）；战报形状沿用 P5 收口门禁的合法样本。
 */
import { describe, expect, it } from 'vitest';
import type { BattleSummary } from '../assets/scripts/standalone/contract/battle';
import { config, expectOk, newWorld, reopen } from './sg-testkit';

const KEY = 'sgcity.save.main';

/** 解锁到指定层并把续战层拨过去（塔页按 10 层分组展示）。 */
function unlockToFloor(world: ReturnType<typeof newWorld>, floor: number): void {
    const envelope = JSON.parse(world.storage.get(KEY)!);
    envelope.state.tower.maxUnlocked = floor;
    envelope.state.tower.maxCleared = floor - 1;
    envelope.state.tower.resumeFloor = floor;
    world.storage.set(KEY, JSON.stringify(envelope));
    world.session = reopen(world);
}

/** 合成合法战报：win、剩余生命、我方逐人倒地次数均可控，用于驱动结算判定。 */
function craftSummary(opts: { win: boolean; hpPermille?: number; downs?: number }): BattleSummary {
    const downs = opts.downs ?? 0;
    return {
        outcome: opts.win ? 'win' : 'lose',
        ticks: 60,
        allyAlive: 6 - downs,
        allyHpPermille: opts.hpPermille ?? 700,
        rounds: 2,
        checksum: 12345,
        allyHpPermilleByUid: {},
        allyEnergyByUid: {},
        allyCooldownsByUid: {},
        downedCounts: {},
        downedAtEnd: [],
        unitStats: ['hero:a', 'hero:b', 'hero:c', 'hero:d', 'hero:e', 'hero:f'].map((uid, i) => ({
            uid, side: 'ally' as const, actions: 1, damageDealt: 0, healingDone: 0, damageTaken: 0,
            downedCount: i < downs ? 1 : 0, ailmentApplied: 0, ailmentResisted: 0, lastDownedBy: null,
        })),
    };
}

/** 挑战守层决斗并用合成战报结算。 */
function settleWith(world: ReturnType<typeof newWorld>, floor: number, summary: BattleSummary) {
    const key = expectOk(world.session.challengeTowerFloor(floor), '进塔 ' + floor);
    return expectOk(world.session.settleTowerBattle(key, summary, []), '结算 ' + floor);
}

describe('E3 塔层自选目标', () => {
    it('选择/取消与校验：目标必须在配置内，改选重置达成', () => {
        const world = newWorld();
        expect(world.session.setTowerGoal(1, 'no-downs').ok).toBe(false);
        expect(world.session.setTowerGoal(650, 'no-such-goal').ok).toBe(false);
        unlockToFloor(world, 650);
        expectOk(world.session.setTowerGoal(650, 'no-downs'), '选择零倒地');
        expect(world.session.state.tower.floors[650]?.goalId).toBe('no-downs');
        expect(world.session.state.tower.floors[650]?.goalMet ?? false).toBe(false);
        expectOk(world.session.setTowerGoal(650, 'full-hp'), '改选满血');
        expect(world.session.state.tower.floors[650]?.goalId).toBe('full-hp');
        expectOk(world.session.setTowerGoal(650, null), '取消选择');
        expect(world.session.state.tower.floors[650]?.goalId ?? null).toBeNull();
    });

    it('零倒地目标：全存达成、有倒地不达成、达成只记一次', () => {
        const world = newWorld();
        unlockToFloor(world, 1150);
        expectOk(world.session.setTowerGoal(1150, 'no-downs'), '选零倒地');
        // 首战零倒地胜利 → 达成。
        const result = settleWith(world, 1150, craftSummary({ win: true, downs: 0 }));
        expect(result.win).toBe(true);
        expect(world.session.state.tower.floors[1150]!.goalMet).toBe(true);
        // 再战出现倒地 → 已达成的标记不回退。
        settleWith(world, 1150, craftSummary({ win: true, downs: 2 }));
        expect(world.session.state.tower.floors[1150]!.goalMet).toBe(true);
    });

    it('满血目标按团队剩余生命判定；塔页视图带目标与选择状态', () => {
        const world = newWorld();
        unlockToFloor(world, 650);
        // 视图：塔页分组包含该层时，目标与选择状态随行给出（旧档无字段视为未选）。
        const row = world.session.getTowerView().floors.find(f => f.floor === 650);
        expect(row?.goals?.map(g => g.id)).toEqual(['no-downs', 'full-hp']);
        expect(row?.goals?.every(g => !g.selected && !g.met)).toBe(true);
        expectOk(world.session.setTowerGoal(650, 'full-hp'), '选满血');
        // 带战损胜利（700‰）→ 无伤不达成。
        settleWith(world, 650, craftSummary({ win: true, hpPermille: 700 }));
        expect(world.session.state.tower.floors[650]!.goalMet ?? false).toBe(false);
        // 无伤胜利（1000‰）→ 达成。
        settleWith(world, 650, craftSummary({ win: true, hpPermille: 1000 }));
        expect(world.session.state.tower.floors[650]!.goalMet).toBe(true);
        // 达成状态进入塔页视图（胜利结算把续战层推到 651，先拨回分组窗口再读）。
        const envelope = JSON.parse(world.storage.get(KEY)!);
        envelope.state.tower.resumeFloor = 650;
        world.storage.set(KEY, JSON.stringify(envelope));
        world.session = reopen(world);
        const rowAfter = world.session.getTowerView().floors.find(f => f.floor === 650);
        expect(rowAfter?.goals?.find(g => g.id === 'full-hp')?.met).toBe(true);
    });
});
