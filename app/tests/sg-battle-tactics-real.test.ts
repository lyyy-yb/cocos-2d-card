/**
 * 战术规则在**真实技能表**下的可达性测试（sg4b 复校发现的问题的回归护栏）。
 *
 * 背景：真实表里英雄只有两个技能——普攻（auto='basicAttack'）与手动大招（manual=true），
 * 没有任何一个 auto='autoCast' 的技能。而引擎的战术判定原本只认 autoCast，
 * 于是「始终释放」「治疗阈值」这些规则在真实数据下永远不触发：
 * 刘备的仁德普济是手动技，自动治疗整个不存在；关羽的拖刀斩也是手动技，
 * 「有蓄力时自动打断」同样不触发。
 *
 * 这里用真实表的技能行做断言，保证规则真的能落到玩家玩的那份数据上。
 */
import { describe, expect, it } from 'vitest';
import type { BattleInit, BattleSkillSpec, BattleTactics, BattleUnitSpec } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { basicAttack, makeStats, makeUnit } from './sg-battle-fixtures';
import { config } from './sg-testkit';

/** 从真实表取一行技能（深拷贝），保证测的是玩家会玩到的那份数据。 */
function realSkill(id: string): BattleSkillSpec {
    const row = config.skills.find((s) => s.id === id);
    if (!row) throw new Error(`真实技能表缺少 ${id}`);
    return JSON.parse(JSON.stringify(row)) as BattleSkillSpec;
}

/** 刘备：普攻 + 仁德普济（治疗大招，手动技）。 */
function liuBei(tactics?: BattleTactics): BattleUnitSpec {
    const spec: BattleUnitSpec = {
        uid: 'healer',
        side: 'ally',
        slot: 1,
        name: '刘备',
        stats: makeStats(1200, 70, 40, 100),
        skills: [realSkill('skill-h10011-basic'), realSkill('skill-h10011-manual')],
        ...(tactics ? { tactics } : {}),
    };
    return spec;
}

describe('战术规则 · 真实表可达性', () => {
    it('给刘备的手动治疗技设阈值：队友掉血后引擎自动治疗（不需要玩家下指令）', () => {
        const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(1000, 10, 0, 100), [basicAttack('pa', 10)]);
        const healer = liuBei({ skills: { 'skill-h10011-manual': { healThresholdPermille: 1000 } } });
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 30, 0, 120), [basicAttack('pa', 1000)]);
        const init: BattleInit = { seed: 7, maxTicks: 200, allies: [victim, healer], enemies: [foe] };
        const run = battleEngine.simulate(init, []);
        const heals = run.events.filter((e) => e.type === 'heal');
        expect(heals.length, '阈值规则没有触发治疗').toBeGreaterThan(0);
        // 满血时不治：第一次治疗必须晚于第一次受伤
        const firstDamage = run.events.find((e) => e.type === 'damage');
        expect(firstDamage!.tick).toBeLessThanOrEqual(heals[0].tick);
    });

    it('阈值定得极高时治疗技不自动放（阈值是真的门槛，不是摆设）', () => {
        const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(1000, 10, 0, 100), [basicAttack('pa', 10)]);
        const healer = liuBei({ skills: { 'skill-h10011-manual': { healThresholdPermille: 1 } } });
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 30, 0, 120), [basicAttack('pa', 1000)]);
        const run = battleEngine.simulate({ seed: 7, maxTicks: 200, allies: [victim, healer], enemies: [foe] }, []);
        expect(run.events.filter((e) => e.type === 'heal')).toEqual([]);
    });

    it('「始终释放」让手动大招在能量与冷却都够时自动释放', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [
            basicAttack('pa', 100),
            { id: 'ult', name: '大招', manual: true, energyCost: 100, cooldownTicks: 30, target: 'currentTarget', effects: [{ type: 'damage', power: 900 }] },
        ]);
        hero.startEnergy = 1000;
        const dummy = makeUnit('dummy', 'enemy', 0, '木桩', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
        const init: BattleInit = { seed: 5, maxTicks: 200, allies: [hero], enemies: [dummy], manualQueue: true };

        const off = battleEngine.simulate(init, []);
        const on = battleEngine.simulate({
            ...init,
            allies: [{ ...hero, tactics: { skills: { ult: { mode: 'always' } } } }],
        }, []);
        const castCount = (run: typeof off) => run.events.filter((e) => e.type === 'skill' && (e.data as { skillId: string }).skillId === 'ult').length;
        expect(castCount(off), '没有规则时手动技不该被自动释放').toBe(0);
        expect(castCount(on), '写了「始终释放」却一次都没放').toBeGreaterThan(0);
    });

    it('「关闭」让普攻停手：只放技能不普攻（DC2 的常见配法）', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [basicAttack('pa', 100)]);
        const dummy = makeUnit('dummy', 'enemy', 0, '木桩', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
        const init: BattleInit = { seed: 5, maxTicks: 120, allies: [hero], enemies: [dummy] };
        const run = battleEngine.simulate({ ...init, allies: [{ ...hero, tactics: { skills: { pa: { mode: 'off' } } } }] }, []);
        expect(run.events.filter((e) => e.type === 'attack' && (e.data as { actor: string }).actor === 'hero')).toEqual([]);
    });

    it('没配规则时行为与以前一致：手动技只由玩家排入，引擎不自己放', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [
            basicAttack('pa', 100),
            { id: 'ult', name: '大招', manual: true, energyCost: 100, cooldownTicks: 30, target: 'currentTarget', effects: [{ type: 'damage', power: 900 }] },
        ]);
        hero.startEnergy = 1000;
        const dummy = makeUnit('dummy', 'enemy', 0, '木桩', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
        const run = battleEngine.simulate({ seed: 5, maxTicks: 200, allies: [hero], enemies: [dummy], manualQueue: true }, []);
        expect(run.events.filter((e) => e.type === 'skill' && (e.data as { skillId: string }).skillId === 'ult')).toEqual([]);
    });
});
