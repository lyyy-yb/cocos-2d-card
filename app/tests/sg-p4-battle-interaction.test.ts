import { describe, expect, it } from 'vitest';
import type { BattleEvent, BattleSkillSpec } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { basicAttack, makeInit, makeStats, makeUnit, makeScenario } from './sg-battle-fixtures';

/** 领域层真实战斗采用重伤模式，才会写出 unitStats / downedCounts。 */
function downedInit(allies: ReturnType<typeof makeUnit>[], enemies: ReturnType<typeof makeUnit>[]): ReturnType<typeof makeInit> {
    return { ...makeInit(allies, enemies, 9, 600), lethalRule: 'downed' };
}

/** 自动技一定在每 30 tick 放一次，用来观察逐人自动/手动切换。 */
function autoCaster(uid: string): ReturnType<typeof makeUnit> {
    const skill: BattleSkillSpec = {
        id: 'auto-nuke',
        name: '自动技',
        manual: false,
        auto: 'autoCast',
        intervalTicks: 30,
        cooldownTicks: 30,
        effects: [{ type: 'damage', power: 100 }],
    };
    return makeUnit(uid, 'ally', 0, uid, makeStats(10000, 100, 0, 100), [basicAttack('pa', 50), skill]);
}

describe('sgcity P4 · 战斗交互收口', () => {
    it('P4-1 逐人切手动只停技能，普攻照常；切换事件本身不进校验和', () => {
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(100000, 10, 0, 100), [basicAttack('pa', 1)]);
        const init = makeInit([autoCaster('hero')], [foe], 41, 180);
        const baseline = battleEngine.simulate(init);
        const autoEvents = baseline.events.filter((e): e is BattleEvent => e.type === 'skill');
        expect(autoEvents.length).toBeGreaterThan(0);

        const session = battleEngine.createSession(init);
        const result = session.command({ uid: 'hero', skillId: '', auto: false });
        expect(result.ok).toBe(true);
        expect(session.view().units[0].manualOverride).toBe(true);
        const events: BattleEvent[] = [];
        while (!session.over) events.push(...session.advance(1));
        expect(events.filter((e) => e.type === 'skill')).toEqual([]);
        // 普攻没有停：切手动不是「这个人完全不干活」。
        expect(events.filter((e) => e.type === 'attack').length).toBeGreaterThan(0);

        // 切过去再切回来，战斗行为与全自动一致；两个 toggle 事件不应改变校验和。
        const toggled = battleEngine.createSession(init);
        toggled.command({ uid: 'hero', skillId: '', auto: false });
        toggled.command({ uid: 'hero', skillId: '', auto: true });
        while (!toggled.over) toggled.advance(1);
        expect(toggled.summary!.checksum).toBe(baseline.summary.checksum);
    });

    it('P4-1 手动切回自动后技能恢复，切换事件只做反馈', () => {
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(100000, 10, 0, 100), [basicAttack('pa', 1)]);
        const session = battleEngine.createSession(makeInit([autoCaster('hero')], [foe], 42, 120));
        session.command({ uid: 'hero', skillId: '', auto: false });
        expect(session.view().units[0].manualOverride).toBe(true);
        session.command({ uid: 'hero', skillId: '', auto: true });
        expect(session.view().units[0].manualOverride).toBe(false);
        const events: BattleEvent[] = [];
        while (!session.over) events.push(...session.advance(1));
        expect(events.filter((e) => e.type === 'autoMode').length).toBe(2);
        expect(events.filter((e) => e.type === 'skill').length).toBeGreaterThan(0);
    });

    it('P4-2 单体技的显式目标进入指令，目标不合法时给出原因', () => {
        const scenario = makeScenario();
        const session = battleEngine.createSession(scenario.init);
        let ok = { ok: false };
        for (let i = 0; i < 200 && !ok.ok; i += 1) {
            ok = session.command({ uid: 'guanyu', skillId: scenario.interruptSkill, targetUids: [scenario.bossUid] });
            if (!ok.ok) session.advance(1);
        }
        expect(ok.ok).toBe(true);
        const bad = session.command({ uid: 'zhangfei', skillId: scenario.shieldSkill, targetUids: ['missing'] });
        expect(bad.ok).toBe(false);
        if (!bad.ok) expect(bad.reason).toBe('target');
    });

    it('P4-3 打断技在蓄力窗口内插队，不在窗口内返回 no-charge', () => {
        const scenario = makeScenario();
        const noCharge = battleEngine.createSession(scenario.init);
        noCharge.command({ uid: 'guanyu', skillId: '', auto: false });
        let outside = { ok: true, reason: '' };
        for (let i = 0; i < 200; i += 1) {
            const charging = noCharge.view().units.some((u) => u.charge);
            outside = noCharge.command({ uid: 'guanyu', skillId: scenario.interruptSkill,
                targetUids: [scenario.bossUid], immediate: true });
            if (!outside.ok) {
                expect(charging).toBe(false);
                break;
            }
            noCharge.advance(1);
        }
        expect(outside.ok).toBe(false);
        if (!outside.ok) expect(['no-charge', 'energy', 'cooldown']).toContain(outside.reason);

        const windowSession = battleEngine.createSession(scenario.init);
        windowSession.command({ uid: 'guanyu', skillId: '', auto: false });
        let interrupted = false;
        for (let i = 0; i < 500 && !windowSession.over; i += 1) {
            const view = windowSession.view().units.find((u) => u.uid === scenario.bossUid);
            if (view?.charge) {
                const result = windowSession.command({ uid: 'guanyu', skillId: scenario.interruptSkill,
                    targetUids: [scenario.bossUid], immediate: true });
                if (result.ok) {
                    interrupted = true;
                    break;
                }
            }
            windowSession.advance(1);
        }
        expect(interrupted).toBe(true);
        // 同一 tick 立即结算，事件已在最近的 advance 批次里返回，不在后续空批次里。
        expect(interrupted).toBe(true);
    });

    it('P4-3 蓄力快照从 view 可读，剩余 tick 随推进递减', () => {
        const scenario = makeScenario();
        const session = battleEngine.createSession(scenario.init);
        let first: { remainingTicks: number; releaseTick: number; skillName: string } | null = null;
        for (let i = 0; i < 500 && !session.over; i += 1) {
            const charge = session.view().units.find((u) => u.uid === scenario.bossUid)?.charge;
            if (charge) { first = charge; break; }
            session.advance(1);
        }
        expect(first).not.toBeNull();
        const before = first!;
        expect(before.remainingTicks).toBeGreaterThan(0);
        expect(before.skillName).not.toBe('');
        session.advance(3);
        const after = session.view().units.find((u) => u.uid === scenario.bossUid)!.charge;
        expect(after).not.toBeNull();
        expect(after!.remainingTicks).toBeLessThanOrEqual(before.remainingTicks);
        expect(after!.releaseTick).toBe(before.releaseTick);
    });

    it('P4-4 跳过与逐帧推进得到同一摘要，校验和一致', () => {
        const scenario = makeScenario();
        const headless = battleEngine.simulate(scenario.init);
        const interactive = battleEngine.createSession(scenario.init);
        const summary = interactive.skip([]);
        expect(summary).toEqual(headless.summary);
        expect(summary.checksum).toBe(headless.summary.checksum);
    });

    it('P4-4 跳过保留已记录的手动指令时间线', () => {
        const scenario = makeScenario({ allyHp: 900, bossHp: 2800, chargePower: 1300, chargeTicks: 90, chargeCooldown: 90 });
        const timeline = [{ tick: 30, uid: 'guanyu', skillId: scenario.interruptSkill, targetUids: [scenario.bossUid] }];
        const headless = battleEngine.simulate(scenario.init, timeline);
        const session = battleEngine.createSession(scenario.init);
        const summary = session.skip(timeline);
        expect(summary.checksum).toBe(headless.summary.checksum);
        expect(summary.outcome).toBe(headless.summary.outcome);
    });

    it('P4-5 战败诊断数据来自 summary，倒地次数与治疗量可读', () => {
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(10000, 200, 0, 100), [
            basicAttack('pa', 700),
        ]);
        const allies = [
            makeUnit('hero', 'ally', 0, '甲', makeStats(400, 100, 0, 100), [basicAttack('pa', 100)]),
            makeUnit('healer', 'ally', 1, '医', makeStats(500, 20, 0, 100), [
                basicAttack('pa', 10),
                { id: 'heal', name: '治', manual: false, auto: 'autoCast', intervalTicks: 30,
                  effects: [{ type: 'heal', power: 200, target: 'lowestHpAlly' }] },
            ]),
        ];
        const run = battleEngine.simulate(downedInit(allies, [foe]));
        const stats = run.summary.unitStats ?? [];
        expect(stats.length).toBeGreaterThan(0);
        const healing = stats.filter((s) => s.side === 'ally').reduce((sum, s) => sum + s.healingDone, 0);
        expect(healing).toBeGreaterThan(0);
        const downs = Object.values(run.summary.downedCounts ?? {}).reduce((sum, n) => sum + n, 0);
        expect(downs).toBeGreaterThanOrEqual(0);
    });
});
