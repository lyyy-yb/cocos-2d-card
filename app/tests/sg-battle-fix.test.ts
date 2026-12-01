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

describe('sgcity 战斗核心 · 第二批次要修复', () => {
    it('【A7】death 紧跟在 damage 后面，被打死的一方不再从这一击拿受击能量', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 500, 0, 100), [basicAttack('pa', 1000)]);
        const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(300, 0, 0, 100), []);
        const session = battleEngine.createSession(makeInit([hero], [foe], 9, 60));
        const events: BattleEvent[] = [];
        while (!session.over) {
            for (const event of session.advance(1)) {
                events.push(event);
            }
        }
        const damageIndex = events.findIndex((e) => e.type === 'damage' && (e.data as Record<string, unknown>).target === 'foe');
        expect(damageIndex).toBeGreaterThanOrEqual(0);
        expect(events[damageIndex + 1].type).toBe('death');
        const takeEvents = events.filter((e) => e.type === 'energy' && (e.data as Record<string, unknown>).target === 'foe' && (e.data as Record<string, unknown>).reason === 'take');
        expect(takeEvents.length).toBe(0);
    });

    it('【A8】指令里的 targetUids 有重复时只结算一次', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 200, 0, 100), [
            basicAttack('pa', 0),
            { id: 'hit', name: '击', manual: true, energyCost: 0, cooldownTicks: 0, target: 'currentTarget',
              effects: [{ type: 'damage', power: 500 }] },
        ]);
        const session = battleEngine.createSession(makeInit([hero], [dummy()], 10, 60));
        session.advance(1);
        const result = session.command({ uid: 'hero', skillId: 'hit', targetUids: ['foe', 'foe', 'foe'] });
        expect(result.ok).toBe(true);
        const events: BattleEvent[] = [];
        while (!session.over) {
            for (const event of session.advance(1)) {
                events.push(event);
            }
        }
        expect(damageOf(events, 'skill', 'hit').length).toBe(1);
    });

    it('【A9】战斗已分出胜负后指令被拒，战斗状态不变', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 500, 0, 100), [
            basicAttack('pa', 1000),
            { id: 'manual', name: '手动', manual: true, energyCost: 0, cooldownTicks: 0, target: 'currentTarget',
              effects: [{ type: 'damage', power: 100 }] },
        ]);
        const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(300, 0, 0, 100), []);
        const session = battleEngine.createSession(makeInit([hero], [foe], 11, 60));
        while (!session.over) {
            session.advance(1);
        }
        expect(session.over).toBe(true);
        const before = JSON.stringify(session.view());
        const result = session.command({ uid: 'hero', skillId: 'manual' });
        expect(result.ok).toBe(false);
        expect(result.ok === false ? result.reason : '').toBe('over');
        expect(JSON.stringify(session.view())).toBe(before);
    });

    it('【A10】damage.amount 是伤害总量，overkill 是其中超出剩余生命的部分', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 500, 0, 100), [basicAttack('pa', 1000)]);
        const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(300, 0, 0, 100), []);
        const session = battleEngine.createSession(makeInit([hero], [foe], 12, 60));
        const events: BattleEvent[] = [];
        while (!session.over) {
            for (const event of session.advance(1)) {
                events.push(event);
            }
        }
        const hit = events.find((e) => e.type === 'damage')!;
        const data = hit.data as Record<string, number>;
        expect(data.amount).toBe(500);
        expect(data.overkill).toBe(200);
        expect(data.hpAfter).toBe(0);
    });

    it('【A11】能量常量与契约一致：造成伤害 +100，承受命中 +60', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 100, 0, 100), [basicAttack('pa', 1000)]);
        const session = battleEngine.createSession(makeInit([hero], [dummy()], 13, 60));
        session.advance(1);
        const view = session.view();
        const heroView = view.units.find((u) => u.uid === 'hero')!;
        const foeView = view.units.find((u) => u.uid === 'foe')!;
        expect(heroView.energy).toBe(100);
        expect(foeView.energy).toBe(60);
    });
    it('【A12】session.summary 返回副本，外部改动不污染会话', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 500, 0, 100), [basicAttack('pa', 1000)]);
        const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(300, 0, 0, 100), []);
        const session = battleEngine.createSession(makeInit([hero], [foe], 14, 60));
        while (!session.over) {
            session.advance(1);
        }
        const first = session.summary!;
        first.outcome = 'lose';
        first.checksum = 0;
        const second = session.summary!;
        expect(second.outcome).toBe('win');
        expect(second.checksum).not.toBe(0);
    });

    it('【A13】start 事件回显的 seed 与 tickRate 都是整数', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 100, 0, 100), [basicAttack('pa', 100)]);
        const init = makeInit([hero], [dummy()], 15, 60);
        init.seed = 15.75;
        init.tickRate = 29.5;
        const session = battleEngine.createSession(init);
        const events = session.advance(1);
        const start = events.find((e) => e.type === 'start')!;
        const data = start.data as Record<string, number>;
        expect(Number.isInteger(data.seed)).toBe(true);
        expect(Number.isInteger(data.tickRate)).toBe(true);
        expect(data.seed).toBe(15);
        expect(data.tickRate).toBe(29);
    });

    it('【A14】被拒绝的指令不进校验和：交互会话与无指令结算同一校验和', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 200, 0, 100), [
            basicAttack('pa', 600),
            { id: 'costly', name: '贵', manual: true, energyCost: 900, cooldownTicks: 30, target: 'currentTarget',
              effects: [{ type: 'damage', power: 400 }] },
        ]);
        const init = makeInit([hero], [dummy()], 16, 120);
        const session = battleEngine.createSession(init);
        session.advance(1);
        const rejected = session.command({ uid: 'hero', skillId: 'costly' });
        expect(rejected.ok).toBe(false);
        expect(rejected.ok === false ? rejected.reason : '').toBe('energy');
        while (!session.over) {
            session.advance(1);
        }
        const plain = battleEngine.simulate(init);
        expect(session.summary!.checksum).toBe(plain.summary.checksum);
        expect(session.summary!.outcome).toBe(plain.summary.outcome);
    });

    it('【A15】dot 不能指定到自己人；施法者被反弹打死后多段攻击不再继续', () => {
        const caster = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 200, 0, 100), [
            basicAttack('pa', 0),
            { id: 'poison', name: '毒', manual: true, energyCost: 0, cooldownTicks: 0, target: 'currentTarget',
              effects: [{ type: 'dot', power: 300, durationTicks: 60 }] },
        ]);
        const ally = makeUnit('mate', 'ally', 1, '乙', makeStats(5000, 100, 0, 100), [basicAttack('pa', 0)]);
        const foe = makeUnit('foe', 'enemy', 0, '丙', makeStats(5000, 100, 0, 100), [basicAttack('pa', 0)]);
        const session = battleEngine.createSession(makeInit([caster, ally], [foe], 17, 60));
        const wrong = session.command({ uid: 'hero', skillId: 'poison', targetUids: ['mate'] });
        expect(wrong.ok).toBe(false);
        expect(wrong.ok === false ? wrong.reason : '').toBe('target');

        const striker = makeUnit('striker', 'ally', 0, '甲', makeStats(100, 100, 0, 100), [
            { id: 'combo', name: '连击', manual: false, auto: 'basicAttack', target: 'currentTarget', intervalTicks: 30,
              effects: [{ type: 'multiHit', power: 1000, hits: 3 }] },
        ]);
        const mirror = makeUnit('mirror', 'enemy', 0, '乙', makeStats(5000, 0, 0, 100), [
            { id: 'fan', name: '反弹', manual: false, auto: 'autoCast', priority: 10, target: 'self',
              intervalTicks: 30, autoEnergyThreshold: 0, cooldownTicks: 0,
              effects: [{ type: 'reflect', value: 1000, durationTicks: 120, target: 'self' }] },
        ]);
        const duel = battleEngine.createSession(makeInit([striker], [mirror], 18, 60));
        const events: BattleEvent[] = [];
        while (!duel.over) {
            for (const event of duel.advance(1)) {
                events.push(event);
            }
        }
        // 施法者被反弹打死后，剩下的段数不再落地

        expect(damageOf(events, 'attack', 'combo').length).toBe(1);
    });
});

describe('sgcity 战斗核心 · 单位级能量参数', () => {
    it('startEnergy 决定开场能量，缺省为 0', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 100, 0, 100), [basicAttack('pa', 0)]);
        hero.startEnergy = 400;
        const session = battleEngine.createSession(makeInit([hero], [dummy()], 19, 60));
        const view = session.view();
        expect(view.units.find((u) => u.uid === 'hero')!.energy).toBe(400);
    });

    it('energyGainPermille 缩放该单位获得的能量，缺省为 1000 不变', () => {
        const build = (gain?: number) => {
            const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 100, 0, 100), [basicAttack('pa', 1000)]);
            if (gain !== undefined) {
                hero.energyGainPermille = gain;
            }
            return makeInit([hero], [dummy()], 20, 60);
        };
        const energyAfter = (gain?: number) => {
            const session = battleEngine.createSession(build(gain));
            session.advance(1);
            const view = session.view();
            return {
                hero: view.units.find((u) => u.uid === 'hero')!.energy,
                foe: view.units.find((u) => u.uid === 'foe')!.energy,
            };
        };
        const plain = energyAfter();
        expect(plain.hero).toBe(100);
        expect(plain.foe).toBe(60);
        // 倍率作用于获得能量的一方：倍率给在英雄身上，只影响英雄自己攒的能量
        const doubled = energyAfter(2000);
        expect(doubled.hero).toBe(plain.hero * 2);
        expect(doubled.foe).toBe(plain.foe);
        const halved = energyAfter(500);
        expect(halved.hero).toBe(Math.floor((plain.hero * 500) / 1000));
        expect(halved.foe).toBe(plain.foe);
    });

    it('两个字段缺省时行为与显式写缺省值完全一致', () => {
        const base = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 100, 0, 100), [basicAttack('pa', 600)]);
        const explicit = makeUnit('hero', 'ally', 0, '甲', makeStats(5000, 100, 0, 100), [basicAttack('pa', 600)]);
        explicit.startEnergy = 0;
        explicit.energyGainPermille = 1000;
        const a = battleEngine.simulate(makeInit([base], [dummy()], 21, 120));
        const b = battleEngine.simulate(makeInit([explicit], [dummy()], 21, 120));
        expect(b.events).toEqual(a.events);
        expect(b.summary.checksum).toBe(a.summary.checksum);
    });
});


