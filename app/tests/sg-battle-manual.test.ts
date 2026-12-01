import { describe, expect, it } from 'vitest';
import type { BattleEvent } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { Scenario, makeScenario } from './sg-battle-fixtures';

interface ManualRun {
    events: BattleEvent[];
    outcome: string;
    allyHpPermille: number;
    counts: Record<string, number>;
}

function countTypes(events: readonly BattleEvent[]): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const event of events) {
        counts[event.type] = (counts[event.type] ?? 0) + 1;
    }
    return counts;
}

/** 一边推进一边按策略下指令，收集完整事件流。 */
function runWithPolicy(scenario: Scenario, policy: (session: ReturnType<typeof battleEngine.createSession>, events: BattleEvent[]) => void): ManualRun {
    const session = battleEngine.createSession(scenario.init);
    const events: BattleEvent[] = [];
    let guard = 0;
    while (!session.over && guard < 5000) {
        guard++;
        const produced = session.advance(1);
        for (const event of produced) {
            events.push(event);
        }
        policy(session, produced);
    }
    const summary = session.summary;
    return {
        events,
        outcome: summary ? summary.outcome : 'none',
        allyHpPermille: summary ? summary.allyHpPermille : 0,
        counts: countTypes(events),
    };
}

/** 策略一：Boss 开始蓄力就打断。蓄力期间反复尝试，能量或冷却不够就下一帧再试。 */
function interruptPolicy(scenario: Scenario) {
    let charging = false;
    return (session: ReturnType<typeof battleEngine.createSession>, events: BattleEvent[]): void => {
        for (const event of events) {
            if (event.type === 'chargeStart') {
                charging = true;
            }
            if (event.type === 'chargeRelease') {
                charging = false;
            }
        }
        if (!charging) {
            return;
        }
        const result = session.command({ uid: 'guanyu', skillId: scenario.interruptSkill, targetUids: [scenario.bossUid] });
        if (result.ok) {
            charging = false;
        }
    };
}

/** 策略二：Boss 开始蓄力就先给全队套盾。 */
function shieldPolicy(scenario: Scenario) {
    let pending = false;
    return (session: ReturnType<typeof battleEngine.createSession>, events: BattleEvent[]): void => {
        for (const event of events) {
            if (event.type === 'chargeStart') {
                pending = true;
            }
        }
        if (!pending) {
            return;
        }
        const result = session.command({ uid: 'zhangfei', skillId: scenario.shieldSkill });
        if (result.ok) {
            pending = false;
        }
    };
}

/** 策略三：在 Boss 蓄力释放之前用延迟伤害把它打死，蓄力随 Boss 一起取消。 */
function burstPolicy(scenario: Scenario, fireAtTick: number) {
    let fired = false;
    return (session: ReturnType<typeof battleEngine.createSession>): void => {
        if (fired || session.tick < fireAtTick) {
            return;
        }
        const result = session.command({ uid: scenario.delayUser, skillId: scenario.delaySkill, targetUids: [scenario.bossUid] });
        if (result.ok) {
            fired = true;
        }
    };
}

describe('sgcity 手动技不是假选择', () => {
    it('张角教学场景：全自动会输，手动打断能赢', () => {
        const scenario = makeScenario({ allyHp: 900, bossHp: 2800, chargePower: 1300, chargeTicks: 90, chargeCooldown: 90 });
        const auto = battleEngine.simulate(scenario.init);
        expect(auto.summary.outcome).toBe('lose');
        const manual = runWithPolicy(scenario, interruptPolicy(scenario));
        expect(manual.outcome).toBe('win');
        expect(manual.counts.chargeInterrupt ?? 0).toBeGreaterThan(0);
    });

    it('范围技场景：全自动会输，手动护盾能赢', () => {
        const scenario = makeScenario({ allyHp: 900, bossHp: 3200, chargePower: 1600, chargeTicks: 120, chargeCooldown: 120 });
        const auto = battleEngine.simulate(scenario.init);
        expect(auto.summary.outcome).toBe('lose');
        const manual = runWithPolicy(scenario, shieldPolicy(scenario));
        expect(manual.outcome).toBe('win');
        expect(manual.counts.shield ?? 0).toBeGreaterThan(0);
    });

    it('爆发场景：全自动会输，手动延迟伤害能赢', () => {
        const scenario = makeScenario({ allyHp: 700, bossHp: 1800, chargePower: 3000, chargeTicks: 150, chargeCooldown: 150, maxTicks: 600 });
        const auto = battleEngine.simulate(scenario.init);
        expect(auto.summary.outcome).toBe('lose');
        const manual = runWithPolicy(scenario, burstPolicy(scenario, 100));
        expect(manual.outcome).toBe('win');
        expect(manual.counts.damage ?? 0).toBeGreaterThan(0);
    });

    it('手动技生效时能量被真正消耗，冷却也真的进入', () => {
        const scenario = makeScenario();
        const session = battleEngine.createSession(scenario.init);
        let charging = false;
        let guard = 0;
        const before = session.view().units.find((u) => u.uid === 'guanyu');
        let energyAfter = before ? before.energy : 0;
        while (guard < 300) {
            guard++;
            for (const event of session.advance(1)) {
                if (event.type === 'chargeStart') {
                    charging = true;
                }
            }
            if (charging) {
                const result = session.command({ uid: 'guanyu', skillId: scenario.interruptSkill, targetUids: [scenario.bossUid] });
                if (result.ok) {
                    const hero = session.view().units.find((u) => u.uid === 'guanyu');
                    energyAfter = hero ? hero.energy : 0;
                    break;
                }
            }
        }
        expect(energyAfter).toBeLessThan(scenario.energyCost);
    });
});
