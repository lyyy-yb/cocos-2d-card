/**
 * sg4a-3 异常状态与抗性的性质测试。
 *
 * 口径见 doc/contracts/sgcity-battle.md 第 15 节。判据写性质：必触发/必不触发、单调、
 * 到期停止、瘟疫只压治疗。概率判定一律用固定种子。
 */
import { describe, expect, it } from 'vitest';
import type { BattleAilmentKind, BattleInit, BattleResist, BattleSkillSpec } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { basicAttack, makeStats, makeUnit } from './sg-battle-fixtures';

/** 挂异常的自动技。power 是施法者攻击的千分比，作为每跳基准。 */
function ailmentSkill(kind: BattleAilmentKind, power = 500, durationTicks = 120, intervalTicks = 10): BattleSkillSpec {
    return {
        id: 'sting',
        name: '侵',
        manual: false,
        auto: 'autoCast',
        target: 'frontEnemy',
        cooldownTicks: 0,
        effects: [{ type: 'ailment', ailment: kind, power, durationTicks, intervalTicks }],
    };
}

function plagueSkill(value: number, durationTicks = 300): BattleSkillSpec {
    return {
        id: 'plague',
        name: '疫',
        manual: false,
        auto: 'autoCast',
        target: 'frontEnemy',
        effects: [{ type: 'ailment', ailment: 'plague', value, durationTicks }],
    };
}

/** 只有异常、没有直伤的对照场景：伤血全部来自异常跳数。 */
function ailmentInit(resist: BattleResist, kind: BattleAilmentKind = 'bleed', seed = 11): BattleInit {
    const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [
        basicAttack('pa', 0),
        ailmentSkill(kind),
    ]);
    const foe: BattleInit['enemies'][number] = {
        ...makeUnit('foe', 'enemy', 0, '乙', makeStats(100000, 0, 0, 1), [basicAttack('pa', 0)]),
        resist,
    };
    // 开重伤模式只是为了拿到 unitStats（异常计数在摘要里），与本文件的判据无关
    return { seed, maxTicks: 300, lethalRule: 'downed', allies: [hero], enemies: [foe] };
}

function dotDamageTotal(run: { events: { type: string; data?: unknown }[] }): number {
    let total = 0;
    for (const e of run.events) {
        if (e.type !== 'damage') continue;
        const data = e.data as { kind: string; amount: number };
        if (data.kind === 'dot') total += data.amount;
    }
    return total;
}

describe('sg4a-3 异常与抗性', () => {
    it('抗性 0 必然触发，抗性 1000 必然不触发', () => {
        const none = battleEngine.simulate(ailmentInit({ bleed: 0 }), []);
        expect(dotDamageTotal(none)).toBeGreaterThan(0);
        expect(none.events.some((e) => e.type === 'state' && (e.data as { state: string }).state === 'bleed')).toBe(true);
        const applied = none.summary.unitStats?.find((s) => s.uid === 'hero');
        expect(applied?.ailmentApplied).toBeGreaterThan(0);

        const immune = battleEngine.simulate(ailmentInit({ bleed: 1000 }), []);
        expect(dotDamageTotal(immune)).toBe(0);
        expect(immune.events.some((e) => e.type === 'state' && (e.data as { state: string }).state === 'bleed')).toBe(false);
        const blocked = immune.summary.unitStats?.find((s) => s.uid === 'hero');
        expect(blocked?.ailmentResisted).toBeGreaterThan(0);
        expect(blocked?.ailmentApplied).toBe(0);
    });

    it('抗性对效果强度单调：抗性越高，异常总伤害不增', () => {
        const tones = [0, 250, 500, 750, 1000];
        const totals = tones.map((resist) => dotDamageTotal(battleEngine.simulate(ailmentInit({ bleed: resist }), [])));
        for (let i = 1; i < totals.length; i++) {
            expect(totals[i]).toBeLessThanOrEqual(totals[i - 1]);
        }
        // 中间档确实削了强度，不是只有 0 / 1000 两个极端
        expect(totals[2]).toBeLessThan(totals[0]);
        expect(totals[2]).toBeGreaterThan(0);
    });

    it('三种持续伤害异常都能结算，瘟疫不跳伤害', () => {
        for (const kind of ['bleed', 'poison', 'burn'] as BattleAilmentKind[]) {
            const run = battleEngine.simulate(ailmentInit({}, kind), []);
            expect(dotDamageTotal(run), kind).toBeGreaterThan(0);
        }
        const plague = battleEngine.simulate(ailmentInit({}, 'plague' as BattleAilmentKind), []);
        expect(dotDamageTotal(plague)).toBe(0);
    });

    it('到期之后不再跳伤', () => {
        // 只放一次（冷却足够长，不会重复挂），持续时间 25、间隔 10：跳数落在 10、20，之后必须停
        const once = ailmentSkill('poison', 500, 25, 10);
        once.cooldownTicks = 100000;
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [basicAttack('pa', 0), once]);
        const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(100000, 0, 0, 1), [basicAttack('pa', 0)]);
        const run = battleEngine.simulate({ seed: 11, maxTicks: 300, allies: [hero], enemies: [foe] }, []);
        const ticks = run.events
            .filter((e) => e.type === 'damage' && (e.data as { kind: string }).kind === 'dot')
            .map((e) => e.tick);
        expect(ticks.length).toBeGreaterThan(0);
        expect(ticks).toEqual([10, 20]);
        // 到期事件必须出现，且此后没有任何跳伤
        const expired = run.events.find(
            (e) => e.type === 'state' && (e.data as { action: string }).action === 'expire',
        );
        expect(expired?.tick).toBe(25);
        expect(ticks.filter((t) => t >= 25)).toEqual([]);
    });

    it('瘟疫只削减治疗，不减免伤害', () => {
        // 瘟疫必须由另一个敌人来挂：施法者一旦同时带普攻，旧的选择逻辑会让它一直放瘟疫、
        // 反而打不出伤害，对照实验就失去意义。
        const build = (withPlague: boolean): BattleInit => {
            const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(1000, 10, 0, 100), [basicAttack('pa', 10)]);
            const healer = makeUnit('healer', 'ally', 1, '医', makeStats(100000, 100, 0, 90), [
                { id: 'heal', name: '治疗', manual: false, auto: 'autoCast', target: 'lowestHpAlly', effects: [{ type: 'heal', power: 2000 }] },
            ]);
            const attacker = makeUnit('foe', 'enemy', 0, '敌', makeStats(100000, 300, 0, 120), [basicAttack('pa', 1000)]);
            const enemies: BattleInit['enemies'] = [attacker];
            if (withPlague) {
                enemies.push(makeUnit('caster', 'enemy', 1, '疫', makeStats(100000, 100, 0, 110), [plagueSkill(500)]));
            }
            return { seed: 7, maxTicks: 120, allies: [victim, healer], enemies };
        };
        const clean = battleEngine.simulate(build(false), []);
        const plagued = battleEngine.simulate(build(true), []);

        const healAmount = (run: { events: { type: string; data?: unknown }[] }) => {
            const heal = run.events.find((e) => e.type === 'heal');
            return heal ? (heal.data as { amount: number }).amount : 0;
        };
        expect(healAmount(clean)).toBe(200);
        // 瘟疫 500‰ → 治疗只剩一半
        expect(healAmount(plagued)).toBe(100);

        // 伤害不受瘟疫影响：同样的敌方攻击，第一次伤害数值相同
        const firstDamage = (run: { events: { type: string; data?: unknown }[] }) => {
            const hit = run.events.find((e) => e.type === 'damage');
            return hit ? (hit.data as { amount: number }).amount : 0;
        };
        expect(firstDamage(plagued)).toBe(firstDamage(clean));
    });

    it('重伤期间持续伤害暂停跳数', () => {
        // 敌方一次技能同时挂流血与打倒脆皮；脆皮倒地后流血不该继续扣血
        const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(500, 10, 0, 100), [basicAttack('pa', 10)]);
        const tank = makeUnit('tank', 'ally', 1, '盾', makeStats(100000, 10, 0, 50), [basicAttack('pa', 10)]);
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(100000, 500, 0, 120), [
            basicAttack('pa', 1000),
            {
                id: 'rend',
                name: '裂',
                manual: false,
                auto: 'autoCast',
                target: 'frontEnemy',
                effects: [
                    { type: 'ailment', ailment: 'bleed', power: 500, durationTicks: 300, intervalTicks: 10 },
                    { type: 'damage', power: 1000 },
                ],
            },
        ]);
        const run = battleEngine.simulate({ seed: 3, maxTicks: 300, lethalRule: 'downed', allies: [victim, tank], enemies: [foe] }, []);
        const downedTick = run.events.find((e) => e.type === 'downed')!.tick;
        // 只看落在倒地者身上的跳伤：它会换目标去重新挂给活着的人，那是正常行为
        const dotTicks = run.events
            .filter((e) => {
                if (e.type !== 'damage') return false;
                const data = e.data as { kind: string; target: string };
                return data.kind === 'dot' && data.target === 'victim';
            })
            .map((e) => e.tick);
        expect(dotTicks.filter((t) => t > downedTick)).toEqual([]);
    });

    it('异常触发与抵抗次数进摘要', () => {
        const run = battleEngine.simulate(ailmentInit({ poison: 600 }, 'poison'), []);
        const heroStat = run.summary.unitStats?.find((s) => s.uid === 'hero')!;
        expect(heroStat.ailmentApplied + heroStat.ailmentResisted).toBeGreaterThan(0);
    });
});
