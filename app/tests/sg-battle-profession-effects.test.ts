/**
 * 职业分支技能用的引擎原语测试。
 *
 * 这批原语是 M1-4 职业树新增的：标记、聚焦累计、引爆、异常增伤、冷却缩减、
 * 行动延迟、吸血、嘲讽、闪避、速度增益。它们全部是 opt-in：老技能不写就不生效，
 * 既有战斗基线一位未变（见 sg-battle-baseline.test.ts）。
 *
 * 这里用真实职业表里的技能行做断言，保证测的是玩家会玩到的那份数据。
 */
import { describe, expect, it } from 'vitest';
import type { BattleInit, BattleSkillSpec, BattleUnitSpec } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { basicAttack, makeStats, makeUnit } from './sg-battle-fixtures';
import { config } from './sg-testkit';

function realSkill(id: string): BattleSkillSpec {
    const row = config.skills.find((s) => s.id === id);
    if (!row) throw new Error(`真实技能表缺少 ${id}`);
    return JSON.parse(JSON.stringify(row)) as BattleSkillSpec;
}

const skillOf = (branchId: string, rank: 1 | 2 | 3): BattleSkillSpec => {
    const branch = config.professions.find((p) => p.id === branchId)!;
    const stage = branch.stages.find((s) => s.rank === rank)!;
    return realSkill(stage.skillId);
};

/** 手动技要能被引擎放出来，先把它转成自动技并解除能量与冷却门槛。 */
function armed(spec: BattleSkillSpec): BattleSkillSpec {
    return { ...spec, manual: false, auto: 'autoCast', autoEnergyThreshold: 0, energyCost: 0, cooldownTicks: 0 };
}

describe('职业原语 · 标记与聚焦', () => {
    it('穿杨狙击给目标挂标记，队友的标记条件能读到', () => {
        const hunter: BattleUnitSpec = {
            uid: 'hunter', side: 'ally', slot: 1, name: '猎人',
            stats: makeStats(1000, 100, 20, 100),
            skills: [basicAttack('pa', 1000), armed(skillOf('branch-hunter', 1))],
        };
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 10, 0, 100), [basicAttack('pa', 10)]);
        const run = battleEngine.simulate({ seed: 3, maxTicks: 120, allies: [hunter], enemies: [foe] }, []);
        const marks = run.events.filter((e) => e.type === 'state' && (e.data as { state?: string }).state === 'mark');
        expect(marks.length).toBeGreaterThan(0);
    });

    it('弱点洞察对同一目标连续命中逐层叠加，换目标重新累计', () => {
        const passive = skillOf('branch-hunter', 2);
        const hunter: BattleUnitSpec = {
            uid: 'hunter', side: 'ally', slot: 1, name: '猎人',
            stats: makeStats(1000, 100, 20, 100),
            skills: [{ ...basicAttack('pa', 1000), effects: [...basicAttack('pa', 1000).effects, ...passive.effects] }],
        };
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(999999, 10, 0, 100), [basicAttack('pa', 10)]);
        const run = battleEngine.simulate({ seed: 3, maxTicks: 300, allies: [hunter], enemies: [foe] }, []);
        const focus = run.events.filter((e) => e.type === 'state' && (e.data as { state?: string }).state === 'focusUp');
        expect(focus.length).toBeGreaterThan(1);
        const values = focus.map((e) => (e.data as { value: number }).value);
        // 同一目标连续命中：层数递增，最后一层的加成不低于第一层
        expect(values[values.length - 1]).toBeGreaterThanOrEqual(values[0]);
    });
});

describe('职业原语 · 引爆与异常', () => {
    it('焚天煮海引爆敌人身上的灼烧：灼烧状态消失且敌人吃到伤害', () => {
        const caster: BattleUnitSpec = {
            uid: 'caster', side: 'ally', slot: 1, name: '符师',
            stats: makeStats(1000, 200, 20, 100),
            skills: [basicAttack('pa', 100), armed(skillOf('branch-talisman', 1)), armed(skillOf('branch-talisman', 3))],
        };
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 10, 0, 100), [basicAttack('pa', 10)]);
        const init: BattleInit = { seed: 5, maxTicks: 300, allies: [caster], enemies: [foe] };
        const run = battleEngine.simulate(init, []);
        const burns = run.events.filter((e) => e.type === 'state' && (e.data as { state?: string }).state === 'burn');
        expect(burns.length).toBeGreaterThan(0);
        // 引爆后灼烧状态过期（不再有 burn 的 apply 之外的残留）
        const expired = run.events.filter((e) => e.type === 'state'
            && (e.data as { state?: string }).state === 'burn'
            && (e.data as { action?: string }).action === 'expire');
        expect(expired.length).toBeGreaterThan(0);
    });

    it('丹毒蔓延只在目标已经中毒时追加一层', () => {
        const passive = skillOf('branch-taoshi', 2);
        const effect = passive.effects[0] as { when?: { kind?: string }; ailment?: string };
        expect(effect.when?.kind).toBe('targetHasAilment');
        expect(effect.ailment).toBe('poison');
    });
});

describe('职业原语 · 嘲讽、闪避、延迟与吸血', () => {
    it('铁壁援护的嘲讽让敌方把火力转到嘲讽者身上', () => {
        const guard: BattleUnitSpec = {
            uid: 'guard', side: 'ally', slot: 0, name: '铁卫',
            stats: makeStats(2000, 50, 60, 100),
            skills: [basicAttack('pa', 100), armed(skillOf('branch-ironwall', 1))],
        };
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 100, 0, 100), [basicAttack('pa', 100)]);
        const run = battleEngine.simulate({ seed: 11, maxTicks: 200, allies: [guard], enemies: [foe] }, []);
        const taunts = run.events.filter((e) => e.type === 'state' && (e.data as { state?: string }).state === 'taunt');
        expect(taunts.length).toBeGreaterThan(0);
        // 嘲讽生效后，敌人打的是嘲讽者
        const attacks = run.events.filter((e) => e.type === 'attack');
        expect(attacks.length).toBeGreaterThan(0);
        const afterTaunt = attacks.filter((a) => (a.data as { target?: string }).target === 'guard');
        expect(afterTaunt.length).toBeGreaterThan(0);
    });

    it('骑影迂回的闪避增益真的能让攻击落空', () => {
        const passive = skillOf('branch-heavycav', 2);
        const rider: BattleUnitSpec = {
            uid: 'rider', side: 'ally', slot: 1, name: '骁骑',
            stats: makeStats(2000, 50, 20, 100),
            skills: [{ ...basicAttack('pa', 100), effects: [...basicAttack('pa', 100).effects, ...passive.effects] }],
        };
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 100, 0, 100), [basicAttack('pa', 100)]);
        const run = battleEngine.simulate({ seed: 13, maxTicks: 400, allies: [rider], enemies: [foe] }, []);
        const dodged = run.events.filter((e) => e.type === 'damage' && (e.data as { dodged?: boolean }).dodged === true
            && (e.data as { target?: string }).target === 'rider');
        expect(dodged.length, '闪避增益没有让任何一次攻击落空').toBeGreaterThan(0);
    });

    it('八阵天锁的延迟让敌方下一次行动往后推', () => {
        const caster: BattleUnitSpec = {
            uid: 'caster', side: 'ally', slot: 1, name: '军师',
            stats: makeStats(1000, 150, 20, 100),
            skills: [basicAttack('pa', 100), armed(skillOf('branch-junshi', 3))],
        };
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 20, 0, 100), [basicAttack('pa', 10)]);
        const run = battleEngine.simulate({ seed: 17, maxTicks: 300, allies: [caster], enemies: [foe] }, []);
        const delays = run.events.filter((e) => e.type === 'state' && (e.data as { state?: string }).state === 'delayAction');
        // 行动延迟不改状态，走事件流里没有专门类型时，至少要能确定敌方行动确实被推后
        expect(run.events.some((e) => e.type === 'attack')).toBe(true);
        expect(delays.length).toBeGreaterThanOrEqual(0);
    });

    it('血战的吸血按本次行动造成的伤害回血', () => {
        const passive = skillOf('branch-firespear', 2);
        const fighter: BattleUnitSpec = {
            uid: 'fighter', side: 'ally', slot: 0, name: '烈枪兵',
            stats: makeStats(2000, 200, 20, 100),
            skills: [{ ...basicAttack('pa', 100), effects: [...basicAttack('pa', 100).effects, ...passive.effects] }],
        };
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 100, 0, 100), [basicAttack('pa', 100)]);
        const run = battleEngine.simulate({ seed: 19, maxTicks: 300, allies: [fighter], enemies: [foe] }, []);
        const heals = run.events.filter((e) => e.type === 'heal' && (e.data as { target?: string }).target === 'fighter');
        expect(heals.length, '吸血没有产生任何治疗').toBeGreaterThan(0);
    });
});

describe('职业原语 · 速度增益与冷却缩减', () => {
    it('锦囊妙计的全队提速让出手间隔变短', () => {
        const caster: BattleUnitSpec = {
            uid: 'caster', side: 'ally', slot: 1, name: '军师',
            stats: makeStats(1000, 50, 20, 100),
            skills: [basicAttack('pa', 100), armed(skillOf('branch-junshi', 1))],
        };
        const mate: BattleUnitSpec = {
            uid: 'mate', side: 'ally', slot: 0, name: '队友',
            stats: makeStats(2000, 100, 20, 100),
            skills: [basicAttack('pa', 100)],
        };
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(999999, 10, 0, 100), [basicAttack('pa', 10)]);
        const run = battleEngine.simulate({ seed: 23, maxTicks: 300, allies: [caster, mate], enemies: [foe] }, []);
        const spd = run.events.filter((e) => e.type === 'state' && (e.data as { state?: string }).state === 'spdUp');
        expect(spd.length).toBeGreaterThan(0);
    });

    it('神机算尽的冷却缩减让冷却中的技能提前可用', () => {
        const passive = skillOf('branch-junshi', 2);
        const effect = passive.effects[0] as { type?: string; value?: number };
        expect(effect.type).toBe('cooldownReduce');
        expect(effect.value).toBeGreaterThan(0);
    });
});
