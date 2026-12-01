import { describe, expect, it } from 'vitest';
import type { BattleEvent, BattleUnitSpec } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { basicAttack, makeInit, makeStats, makeUnit } from './sg-battle-fixtures';

function damageOf(events: readonly BattleEvent[], kind: string, skillId?: string): number[] {
    const out: number[] = [];
    for (const event of events) {
        if (event.type !== 'damage') {
            continue;
        }
        const data = event.data as Record<string, unknown>;
        if (data.kind !== kind) {
            continue;
        }
        if (skillId !== undefined && data.skillId !== skillId) {
            continue;
        }
        out.push(Number(data.amount));
    }
    return out;
}

function tickOf(events: readonly BattleEvent[], type: string, match: (data: Record<string, unknown>) => boolean): number[] {
    const out: number[] = [];
    for (const event of events) {
        if (event.type !== type) {
            continue;
        }
        const data = event.data as Record<string, unknown>;
        if (match(data)) {
            out.push(event.tick);
        }
    }
    return out;
}

/** 只挨打不还手的目标，用来观察持续伤害。 */
function dummy(hp = 100000): BattleUnitSpec {
    return makeUnit('foe', 'enemy', 0, '乙', makeStats(hp, 0, 0, 100), []);
}

describe('sgcity 战斗核心 · 第二批重要修复', () => {
    it('【A1】dot 的 stack 模式叠加的是每跳伤害，不只是展示用的 value', () => {
        const build = (times: number) => {
            const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 200, 0, 100), [
                basicAttack('pa', 0),
                { id: 'dot', name: '毒', manual: true, energyCost: 0, cooldownTicks: 0, target: 'currentTarget',
                  effects: [{ type: 'dot', power: 500, durationTicks: 120, intervalTicks: 10, stack: 'stack' }] },
            ]);
            return makeInit([hero], [dummy()], 5, 200);
        };
        const run = (times: number) => {
            const session = battleEngine.createSession(build(times));
            for (let i = 0; i < times; i++) {
                session.advance(1);
                session.command({ uid: 'hero', skillId: 'dot' });
            }
            const events: BattleEvent[] = [];
            while (!session.over) {
                for (const event of session.advance(1)) {
                    events.push(event);
                }
            }
            return events;
        };
        const single = damageOf(run(1), 'dot');
        const stacked = damageOf(run(2), 'dot');
        expect(single.length).toBeGreaterThan(0);
        expect(stacked.length).toBeGreaterThan(0);
        // 叠加两次，每一跳伤害要翻倍
        expect(stacked[0]).toBe(single[0] * 2);
    });

    it('【A2】普攻的伤害事件 kind 是 attack，技能才是 skill', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 200, 0, 100), [
            basicAttack('pa', 600),
            { id: 'skill', name: '技', manual: true, energyCost: 0, cooldownTicks: 0, target: 'currentTarget',
              effects: [{ type: 'damage', power: 700 }] },
        ]);
        const session = battleEngine.createSession(makeInit([hero], [dummy()], 3, 120));
        session.advance(1);
        session.command({ uid: 'hero', skillId: 'skill' });
        const events: BattleEvent[] = [];
        while (!session.over) {
            for (const event of session.advance(1)) {
                events.push(event);
            }
        }
        const basic = damageOf(events, 'attack', 'pa');
        const skilled = damageOf(events, 'skill', 'skill');
        expect(basic.length).toBeGreaterThan(0);
        expect(skilled.length).toBeGreaterThan(0);
        expect(events.some((e) => e.type === 'damage' && (e.data as Record<string, unknown>).kind === 'skill' && (e.data as Record<string, unknown>).skillId === 'pa')).toBe(false);
    });

    it('【A3】护盾被打空后清空过期时间，之后再上盾按新盾自己的时长过期', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 10, 0, 100), [
            basicAttack('pa', 0),
            { id: 'shield', name: '盾', manual: true, energyCost: 0, cooldownTicks: 0, target: 'self',
              effects: [{ type: 'shield', power: 500, durationTicks: 60, target: 'self' }] },
            { id: 'shieldShort', name: '短盾', manual: true, energyCost: 0, cooldownTicks: 0, target: 'self',
              effects: [{ type: 'shield', power: 500, durationTicks: 10, target: 'self' }] },
        ]);
        const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(100000, 3000, 0, 100), [basicAttack('pa', 1000)]);
        const session = battleEngine.createSession(makeInit([hero], [foe], 4, 200));
        session.advance(1);
        session.command({ uid: 'hero', skillId: 'shield' });
        const events: BattleEvent[] = [];
        let emptiedAt = -1;
        let guard = 0;
        while (!session.over && guard < 40) {
            guard++;
            for (const event of session.advance(1)) {
                events.push(event);
                if (event.type === 'damage') {
                    const data = event.data as Record<string, unknown>;
                    if (Number(data.shieldAbsorbed) > 0) {
                        emptiedAt = event.tick;
                    }
                }
            }
            if (emptiedAt >= 0) {
                break;
            }
        }
        expect(emptiedAt).toBeGreaterThanOrEqual(0);
        session.command({ uid: 'hero', skillId: 'shieldShort' });
        const after: BattleEvent[] = [];
        while (!session.over) {
            for (const event of session.advance(1)) {
                after.push(event);
            }
        }
        const expires = tickOf(after, 'state', (data) => data.state === 'shield' && data.action === 'expire');
        expect(expires.length).toBeGreaterThan(0);
        // 新盾按自己的 10 tick 过期，不是沿用旧盾的到期时间
        expect(expires[0]).toBeLessThan(emptiedAt + 60);
    });

    it('【A4】手动蓄力技公告的 releaseTick 与实际释放 tick 一致', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 200, 0, 100), [
            basicAttack('pa', 0),
            { id: 'charge', name: '蓄力', manual: true, energyCost: 0, cooldownTicks: 0, target: 'currentTarget',
              charge: { ticks: 45 },
              effects: [{ type: 'damage', power: 300 }] },
        ]);
        const session = battleEngine.createSession(makeInit([hero], [dummy()], 6, 200));
        session.advance(1);
        session.command({ uid: 'hero', skillId: 'charge' });
        const events: BattleEvent[] = [];
        while (!session.over) {
            for (const event of session.advance(1)) {
                events.push(event);
            }
        }
        const start = events.find((e) => e.type === 'chargeStart');
        expect(start).toBeDefined();
        const announced = Number((start!.data as Record<string, unknown>).releaseTick);
        const released = tickOf(events, 'chargeRelease', () => true);
        expect(released.length).toBe(1);
        expect(released[0]).toBe(announced);
    });

    it('【A5】致死一击同样触发反弹', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(600, 0, 0, 100), [
            basicAttack('pa', 0),
            { id: 'fan', name: '反弹', manual: true, energyCost: 0, cooldownTicks: 0, target: 'self',
              effects: [{ type: 'reflect', value: 500, durationTicks: 120, target: 'self' }] },
        ]);
        const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(5000, 500, 0, 100), [basicAttack('pa', 1000)]);
        const session = battleEngine.createSession(makeInit([hero], [foe], 7, 60));
        session.advance(1);
        session.command({ uid: 'hero', skillId: 'fan' });
        const events: BattleEvent[] = [];
        while (!session.over) {
            for (const event of session.advance(1)) {
                events.push(event);
            }
        }
        const reflected = damageOf(events, 'reflect');
        expect(reflected.length).toBeGreaterThan(0);
        expect(reflected[0]).toBeGreaterThan(0);
        expect(events.some((e) => e.type === 'death' && (e.data as Record<string, unknown>).target === 'hero')).toBe(true);
    });

    it('【A6】打断后蓄力技至少再冷却 30 tick，同一 tick 不能重新蓄力', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 200, 0, 100), [
            basicAttack('pa', 0),
            { id: 'shan', name: '打断', manual: true, energyCost: 0, cooldownTicks: 0, target: 'currentTarget',
              effects: [{ type: 'damage', power: 100 }, { type: 'interruptCharge' }] },
        ]);
        const boss = makeUnit('boss', 'enemy', 0, '张角', makeStats(100000, 100, 0, 100), [
            basicAttack('pa', 0),
            { id: 'leiji', name: '雷击', manual: false, auto: 'autoCast', priority: 20, target: 'allEnemies',
              intervalTicks: 30, autoEnergyThreshold: 0, cooldownTicks: 0, charge: { ticks: 30 },
              effects: [{ type: 'aoeDamage', power: 100, target: 'allEnemies' }] },
        ]);
        const session = battleEngine.createSession(makeInit([hero], [boss], 8, 300));
        const events: BattleEvent[] = [];
        let interruptedAt = -1;
        let issued = false;
        let guard = 0;
        while (!session.over && guard < 200) {
            guard++;
            for (const event of session.advance(1)) {
                events.push(event);
                if (event.type === 'chargeInterrupt') {
                    interruptedAt = event.tick;
                }
            }
            if (!issued && events.some((e) => e.type === 'chargeStart')) {
                issued = true;
                // 打断要落在蓄力窗口内，所以等 chargeStart 之后的下一 tick 再下令
                session.command({ uid: 'hero', skillId: 'shan' });
            }
        }
        expect(interruptedAt).toBeGreaterThanOrEqual(0);
        const charges = tickOf(events, 'chargeStart', () => true);
        const afterInterrupt = charges.filter((tick) => tick > interruptedAt);
        expect(afterInterrupt.length).toBeGreaterThan(0);
        expect(afterInterrupt[0]).toBeGreaterThanOrEqual(interruptedAt + 30);
    });
});
