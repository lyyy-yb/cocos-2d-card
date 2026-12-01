/**
 * sg4a-4 最小战术规则与手动排队的性质测试。
 *
 * 规则类型与判定顺序见 doc/contracts/sgcity-battle.md 第 14.4 / 14.5 节。
 * 全部场景显式给 tactics（或 manualQueue），未配置战术的旧行为由既有测试与基线样本守着。
 */
import { describe, expect, it } from 'vitest';
import type { BattleInit, BattleSkillSpec, BattleTactics } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { basicAttack, makeStats, makeUnit } from './sg-battle-fixtures';

function autoNuke(power: number): BattleSkillSpec {
    return {
        id: 'nuke',
        name: '重击',
        manual: false,
        auto: 'autoCast',
        target: 'frontEnemy',
        cooldownTicks: 30,
        effects: [{ type: 'damage', power }],
    };
}

function healSkill(power: number): BattleSkillSpec {
    return {
        id: 'heal',
        name: '治疗',
        manual: false,
        auto: 'autoCast',
        target: 'lowestHpAlly',
        effects: [{ type: 'heal', power }],
    };
}

function withTactics(init: BattleInit, uid: string, tactics: BattleTactics): BattleInit {
    return {
        ...init,
        allies: init.allies.map((u) => (u.uid === uid ? { ...u, tactics } : u)),
        enemies: init.enemies.map((u) => (u.uid === uid ? { ...u, tactics } : u)),
    };
}

function skillEvents(run: { events: { type: string; data?: unknown }[] }, actor: string, skillId?: string) {
    return run.events.filter((e) => {
        if (e.type !== 'skill' && e.type !== 'attack') return false;
        const data = e.data as { actor: string; skillId: string };
        return data.actor === actor && (skillId === undefined || data.skillId === skillId);
    });
}

describe('sg4a-4 战术规则', () => {
    it('关闭的技能永不自动释放，但战斗仍由普攻推进', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [
            basicAttack('pa', 100),
            autoNuke(800),
        ]);
        const dummy = makeUnit('dummy', 'enemy', 0, '木桩', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
        const base: BattleInit = { seed: 5, maxTicks: 600, allies: [hero], enemies: [dummy] };
        const run = battleEngine.simulate(withTactics(base, 'hero', { skills: { nuke: { mode: 'off' } } }), []);
        expect(skillEvents(run, 'hero', 'nuke')).toEqual([]);
        expect(skillEvents(run, 'hero', 'pa').length).toBeGreaterThan(0);
    });

    it('治疗阈值按「低于阈值」判定，等于阈值不触发', () => {
        // 阈值 1000：满血（1000‰）不治，掉血后（899‰）才治
        const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(1000, 10, 0, 100), [basicAttack('pa', 10)]);
        const healer = makeUnit('healer', 'ally', 1, '医', makeStats(100000, 100, 0, 90), [healSkill(1000)]);
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 30, 0, 120), [basicAttack('pa', 1000)]);
        const base: BattleInit = { seed: 7, maxTicks: 200, allies: [victim, healer], enemies: [foe] };
        const run = battleEngine.simulate(
            withTactics(base, 'healer', { skills: { heal: { healThresholdPermille: 1000 } } }),
            [],
        );
        const heals = run.events.filter((e) => e.type === 'heal');
        expect(heals.length).toBeGreaterThan(0);
        // 第一次治疗必须发生在受到伤害之后（满血时不治）
        const firstDamage = run.events.find((e) => e.type === 'damage');
        expect(firstDamage!.tick).toBeLessThanOrEqual(heals[0].tick);

        // 阈值 1：只有生命低于 1‰ 才治，整场不该出现治疗
        const never = battleEngine.simulate(
            withTactics(base, 'healer', { skills: { heal: { healThresholdPermille: 1 } } }),
            [],
        );
        expect(never.events.filter((e) => e.type === 'heal')).toEqual([]);
    });

    it('只治疗不攻击：没触发治疗时宁可空转', () => {
        const healer = makeUnit('healer', 'ally', 0, '医', makeStats(100000, 100, 0, 100), [
            basicAttack('pa', 200),
            healSkill(1000),
        ]);
        const dummy = makeUnit('dummy', 'enemy', 0, '木桩', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
        const base: BattleInit = { seed: 5, maxTicks: 300, allies: [healer], enemies: [dummy] };
        const run = battleEngine.simulate(
            withTactics(base, 'healer', { skills: { heal: { healThresholdPermille: 1, healOnly: true } } }),
            [],
        );
        expect(skillEvents(run, 'healer', 'pa')).toEqual([]);
        // 阈值永不满足，也就没有治疗
        expect(skillEvents(run, 'healer', 'heal')).toEqual([]);
    });

    it('攻击目标偏好生效：血量最低与后排', () => {
        // 两个敌人：前排 slot 0 满血、后排 slot 2 残血
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [basicAttack('pa', 300)]);
        const front = makeUnit('front', 'enemy', 0, '前', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
        const back = makeUnit('back', 'enemy', 2, '后', makeStats(1000, 0, 0, 1), [basicAttack('pa', 1)]);
        const base: BattleInit = { seed: 5, maxTicks: 30, allies: [hero], enemies: [front, back] };

        const lowest = battleEngine.simulate(withTactics(base, 'hero', { attackPreference: 'lowestHp' }), []);
        expect((lowest.events.find((e) => e.type === 'damage')!.data as { target: string }).target).toBe('back');

        const rearmost = battleEngine.simulate(withTactics(base, 'hero', { attackPreference: 'backEnemy' }), []);
        expect((rearmost.events.find((e) => e.type === 'damage')!.data as { target: string }).target).toBe('back');

        const frontmost = battleEngine.simulate(base, []);
        expect((frontmost.events.find((e) => e.type === 'damage')!.data as { target: string }).target).toBe('front');
    });

    it('规则能改变战斗结果', () => {
        const build = (tactics?: BattleTactics): BattleInit => {
            // 关掉技能只靠普攻打不死对方；开着技能能在被打死之前打死它
            const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(1200, 100, 0, 100), [basicAttack('pa', 100), autoNuke(700)]);
            const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(1000, 120, 0, 100), [basicAttack('pa', 400)]);
            const init: BattleInit = { seed: 5, maxTicks: 1200, allies: [hero], enemies: [foe] };
            return tactics ? withTactics(init, 'hero', tactics) : init;
        };
        const off = battleEngine.simulate(build({ skills: { nuke: { mode: 'off' } } }), []);
        const on = battleEngine.simulate(build({ skills: { nuke: { mode: 'always' } } }), []);
        expect(off.summary.checksum).not.toBe(on.summary.checksum);
        expect(on.summary.outcome).toBe('win');
        expect(off.summary.outcome).toBe('lose');
    });

    it('同规则同种子结果一致', () => {
        const build = (): BattleInit => {
            const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(600, 100, 0, 100), [basicAttack('pa', 100), autoNuke(700)]);
            const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(1400, 120, 0, 100), [basicAttack('pa', 400)]);
            return withTactics({ seed: 9, maxTicks: 600, allies: [hero], enemies: [foe] }, 'hero', {
                skills: { nuke: { mode: 'always' } },
                attackPreference: 'currentTarget',
            });
        };
        const a = battleEngine.simulate(build(), []);
        const b = battleEngine.simulate(build(), []);
        expect(a.summary.checksum).toBe(b.summary.checksum);
        expect(a.events.length).toBe(b.events.length);
    });
});

describe('sg4a-4 手动技排队', () => {
    function queueInit(manualQueue: boolean): BattleInit {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [
            basicAttack('pa', 200),
            {
                id: 'ult',
                name: '大招',
                manual: true,
                energyCost: 100,
                target: 'currentTarget',
                effects: [{ type: 'damage', power: 900 }],
            },
        ]);
        hero.startEnergy = 1000;
        const dummy = makeUnit('dummy', 'enemy', 0, '木桩', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
        return { seed: 5, maxTicks: 200, allies: [hero], enemies: [dummy], manualQueue };
    }

    it('指令只排队，不立刻释放；在该单位下次行动时放出来', () => {
        const init = queueInit(true);
        const session = battleEngine.createSession(init);
        session.advance(1); // 执行 tick 0，英雄在 tick 0 行动一次
        expect(session.tick).toBe(1);

        const before = session.command({ uid: 'hero', skillId: 'ult' });
        expect(before.ok).toBe(true);
        // 排队状态可从 view 读出来，页面据此显示「已排队」
        expect(session.view().units.find((u) => u.uid === 'hero')!.queuedSkillId).toBe('ult');
        // 排队不产生任何事件
        expect(session.advance(0)).toEqual([]);

        const events = session.advance(35);
        const ult = events.find((e) => e.type === 'skill' && (e.data as { skillId: string }).skillId === 'ult');
        expect(ult, '下次行动应当放出排队的大招').toBeTruthy();
        expect(ult!.tick).toBe(30);
        expect((ult!.data as { manual: boolean }).manual).toBe(true);
        expect(session.view().units.find((u) => u.uid === 'hero')!.queuedSkillId).toBeNull();
    });

    it('排入大招不重置行动读条：后续普攻仍按原节奏', () => {
        const withUlt = battleEngine.simulate(queueInit(true), [{ uid: 'hero', skillId: 'ult', tick: 5 }]);
        const without = battleEngine.simulate(queueInit(false), []);
        const attackTicks = (run: { events: { tick: number; type: string; data?: unknown }[] }) =>
            run.events
                .filter((e) => e.type === 'attack' && (e.data as { actor: string }).actor === 'hero')
                .map((e) => e.tick);
        // 放大招那一轮代替了普攻，但之后的普攻节点不变（30 的整数倍）
        const a = attackTicks(withUlt);
        const b = attackTicks(without);
        expect(a.filter((t) => t !== 30)).toEqual(b.filter((t) => t !== 30));
        expect(b.slice(0, 4)).toEqual([0, 30, 60, 90]);
    });

    it('重复排队被拒，原排队不丢', () => {
        const session = battleEngine.createSession(queueInit(true));
        session.advance(1);
        expect(session.command({ uid: 'hero', skillId: 'ult' }).ok).toBe(true);
        const again = session.command({ uid: 'hero', skillId: 'ult' });
        expect(again.ok).toBe(false);
        if (!again.ok) expect(again.reason).toBe('queued');
        expect(session.view().units.find((u) => u.uid === 'hero')!.queuedSkillId).toBe('ult');
    });

    it('非排队模式下指令仍是立即释放（旧语义不变）', () => {
        const session = battleEngine.createSession(queueInit(false));
        session.advance(1);
        const result = session.command({ uid: 'hero', skillId: 'ult' });
        expect(result.ok).toBe(true);
        const view = session.view().units.find((u) => u.uid === 'hero')!;
        expect(view.queuedSkillId).toBeUndefined();
    });

    it('分段推进与一次算完对同一条指令时间线一致', () => {
        // 时间线里的 tick 必须与播放层下发指令的时机一致：扣能量会在当时发一条 energy 事件，
        // 时机不同事件流必然不同，这不是两条路径不一致。
        const oneShot = battleEngine.simulate(queueInit(true), [{ uid: 'hero', skillId: 'ult', tick: 1 }]);
        const session = battleEngine.createSession(queueInit(true));
        const collected: { tick: number; type: string }[] = [];
        // 播放层：先推进 1 tick，再把指令下发出去（此时 tick 是 1，早于时间线里的 5）
        collected.push(...session.advance(1).map((e) => ({ tick: e.tick, type: e.type })));
        expect(session.command({ uid: 'hero', skillId: 'ult' }).ok).toBe(true);
        let guard = 0;
        while (!session.over && guard < 1000) {
            guard += 1;
            collected.push(...session.advance(7).map((e) => ({ tick: e.tick, type: e.type })));
        }
        expect(session.summary!.checksum).toBe(oneShot.summary.checksum);
        expect(collected.map((e) => e.type)).toEqual(oneShot.events.map((e) => e.type));
    });
});
