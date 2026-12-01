/**
 * sg4a-2 力速比与行动间隔基准的性质测试。
 *
 * 判据都是性质：速度与间隔的关系、取整边界、力量的无关性、同刻排序的稳定性。
 * 公式口径见 doc/contracts/sgcity-battle.md 第 14.3 节。
 */
import { describe, expect, it } from 'vitest';
import type { BattleInit } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { basicAttack, makeStats, makeUnit } from './sg-battle-fixtures';

/** 单场只打一轮的场景：让双方都活着，用来数行动次数。 */
function trainingDummy(spd: number, atk = 100): BattleInit {
    const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, atk, 0, spd), [basicAttack('pa', 500)]);
    const dummy = makeUnit('dummy', 'enemy', 0, '木桩', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
    return { seed: 5, maxTicks: 600, allies: [hero], enemies: [dummy] };
}

function attackCount(init: BattleInit): number {
    return battleEngine.simulate(init, []).events.filter((e) => e.type === 'attack').length;
}

function readHeroView(init: BattleInit) {
    const session = battleEngine.createSession(init);
    const unit = session.view().units.find((u) => u.uid === 'hero')!;
    return unit;
}

describe('sg4a-2 出手节奏', () => {
    it('速度加倍时出手间隔减半（在取整误差内）', () => {
        for (const spd of [10, 25, 45, 70, 100, 130, 200, 333]) {
            const slow = readHeroView(trainingDummy(spd));
            const fast = readHeroView(trainingDummy(spd * 2));
            // floor 的误差最多 1 tick，所以慢速间隔与「快速间隔 × 2」相差不超过 2
            expect(Math.abs(slow.attackIntervalTicks! - fast.attackIntervalTicks! * 2)).toBeLessThanOrEqual(2);
            expect(fast.attackIntervalTicks!).toBeLessThan(slow.attackIntervalTicks!);
        }
    });

    it('间隔恒为正整数，速度再高也不会到 0', () => {
        for (let spd = 1; spd <= 2000; spd++) {
            const interval = readHeroView(trainingDummy(spd)).attackIntervalTicks!;
            expect(Number.isInteger(interval)).toBe(true);
            expect(interval).toBeGreaterThanOrEqual(1);
        }
    });

    it('基准间隔按 BattleInit 生效，出手次数随之变化', () => {
        // 技能自己声明了 intervalTicks 时以技能为准，所以这里用不声明间隔的普攻
        const cadence = {
            id: 'pa',
            name: 'pa',
            manual: false,
            auto: 'basicAttack' as const,
            target: 'frontEnemy' as const,
            effects: [{ type: 'damage' as const, power: 500 }],
        };
        const build = (base: number | undefined): BattleInit => {
            const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [cadence]);
            const dummy = makeUnit('dummy', 'enemy', 0, '木桩', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
            const init: BattleInit = { seed: 5, maxTicks: 600, allies: [hero], enemies: [dummy] };
            if (base !== undefined) init.baseActionIntervalTicks = base;
            return init;
        };
        expect(readHeroView(build(undefined)).attackIntervalTicks).toBe(30);
        expect(readHeroView(build(60)).attackIntervalTicks).toBe(60);
        // 间隔翻倍，同样时长内的行动次数应当明显减少（不是精确一半，因为首个 tick 立刻行动）
        expect(attackCount(build(60))).toBeLessThan(attackCount(build(30)));
    });

    it('力量变化不改变出手间隔，也不改变行动次数', () => {
        const weak = trainingDummy(100, 50);
        const strong = trainingDummy(100, 500);
        expect(readHeroView(weak).attackIntervalTicks).toBe(readHeroView(strong).attackIntervalTicks);
        expect(attackCount(weak)).toBe(attackCount(strong));
        // 但力速比读数会变——它只是读数
        expect(readHeroView(strong).powerSpeedRatioPermille).toBeGreaterThan(
            readHeroView(weak).powerSpeedRatioPermille!,
        );
    });

    it('三个读数的口径自洽', () => {
        const init = trainingDummy(150, 80);
        const unit = readHeroView(init);
        const interval = unit.attackIntervalTicks!;
        // floor(30 * 100 / 150) = 20
        expect(interval).toBe(20);
        // 每秒出手次数（千分比）= 1000 * tickRate / 间隔，tickRate 缺省 30
        expect(unit.attacksPerSecondPermille).toBe(Math.floor((1000 * 30) / interval));
        // 力速比（千分比）= 力量 * 1000 / 速度
        expect(unit.powerSpeedRatioPermille).toBe(Math.floor((80 * 1000) / 150));
    });

    it('同刻行动按 uid 升序稳定排序，与配置里谁先写无关', () => {
        const zed = makeUnit('zed', 'ally', 0, 'Z', makeStats(100000, 50, 0, 100), [basicAttack('pa', 100)]);
        const ami = makeUnit('ami', 'ally', 1, 'A', makeStats(100000, 50, 0, 100), [basicAttack('pa', 100)]);
        const dummy = makeUnit('dummy', 'enemy', 0, '木桩', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
        const run = battleEngine.simulate({ seed: 5, maxTicks: 30, allies: [zed, ami], enemies: [dummy] }, []);
        const firstTickActors = run.events
            .filter((e) => e.tick === 0 && e.type === 'attack')
            .map((e) => (e.data as { actor: string }).actor);
        // 同速的两人按 uid 升序（ami 在 zed 之前），慢速的木桩排在后面
        expect(firstTickActors).toEqual(['ami', 'zed', 'dummy']);
    });

    it('播放倍速不改变结果：分段推进与一次算完的事件流一致', () => {
        const init = trainingDummy(137, 120);
        const oneShot = battleEngine.simulate(init, []);
        const session = battleEngine.createSession(init);
        const collected: unknown[] = [];
        while (!session.over) {
            // 模拟 ×1 / ×2 / ×4 三种播放节奏的推进粒度差异
            for (const event of session.advance(1)) collected.push(event);
            if (session.over) break;
            for (const event of session.advance(3)) collected.push(event);
        }
        expect(collected.length).toBe(oneShot.events.length);
        expect(session.summary!.checksum).toBe(oneShot.summary.checksum);
    });
});
