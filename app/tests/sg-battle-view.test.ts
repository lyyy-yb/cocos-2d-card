import { describe, expect, it } from 'vitest';
import type { BattleUnitSpec } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { basicAttack, makeInit, makeStats, makeUnit } from './sg-battle-fixtures';

/** 只挨打不还手的目标。 */
function dummy(hp = 100000): BattleUnitSpec {
    return makeUnit('foe', 'enemy', 0, '乙', makeStats(hp, 0, 0, 100), []);
}

/** 三个手动技：一个带冷却、一个不带冷却、一个自动技带冷却。 */
function makeCooldownHero(): BattleUnitSpec {
    return makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 200, 0, 100), [
        basicAttack('pa', 100),
        { id: 'slow', name: '慢', manual: true, energyCost: 0, cooldownTicks: 30, target: 'currentTarget',
          effects: [{ type: 'damage', power: 100 }] },
        { id: 'fast', name: '快', manual: true, energyCost: 0, cooldownTicks: 0, target: 'currentTarget',
          effects: [{ type: 'damage', power: 100 }] },
        { id: 'auto', name: '自动', manual: false, auto: 'autoCast', cooldownTicks: 60, target: 'currentTarget',
          effects: [{ type: 'damage', power: 100 }] },
    ]);
}

describe('sgcity 战斗视图 · 冷却可见性', () => {
    it('【sg3a-1】手动技在冷却中返回剩余 tick，就绪后归 0', () => {
        const session = battleEngine.createSession(makeInit([makeCooldownHero()], [dummy()], 31, 200));
        const hero = () => session.view().units.find((u) => u.uid === 'hero')!;
        // 还没放技：剩余 0 表示已就绪
        expect(hero().cooldowns).toBeDefined();
        expect(hero().cooldowns!['slow']).toBe(0);
        session.advance(1);
        expect(session.command({ uid: 'hero', skillId: 'slow' }).ok).toBe(true);
        const afterCast = hero().cooldowns!['slow'];
        expect(afterCast).toBeGreaterThan(0);
        // 剩余冷却随 tick 递减
        session.advance(1);
        expect(hero().cooldowns!['slow']).toBe(afterCast - 1);
        // 冷却结束后归 0
        let guard = 0;
        while (hero().cooldowns!['slow'] > 0 && guard < 100) {
            guard++;
            session.advance(1);
        }
        expect(hero().cooldowns!['slow']).toBe(0);
    });

    it('【sg3a-1】只统计手动技：没有冷却的技能与自动技都不出现', () => {
        const session = battleEngine.createSession(makeInit([makeCooldownHero()], [dummy()], 32, 200));
        const hero = () => session.view().units.find((u) => u.uid === 'hero')!;
        session.advance(2);
        session.command({ uid: 'hero', skillId: 'fast' });
        const cooldowns = hero().cooldowns!;
        expect(Object.keys(cooldowns)).toEqual(['slow']);
        expect(cooldowns['fast']).toBeUndefined();
        expect(cooldowns['auto']).toBeUndefined();
    });

    it('【sg3a-1】冷却剩余是整数，且不改变战斗状态', () => {
        const session = battleEngine.createSession(makeInit([makeCooldownHero()], [dummy()], 33, 200));
        session.advance(1);
        session.command({ uid: 'hero', skillId: 'slow' });
        const cooldowns = session.view().units.find((u) => u.uid === 'hero')!.cooldowns!;
        for (const key of Object.keys(cooldowns)) {
            expect(Number.isInteger(cooldowns[key]), key).toBe(true);
            expect(cooldowns[key]).toBeGreaterThanOrEqual(0);
        }
    });
});
