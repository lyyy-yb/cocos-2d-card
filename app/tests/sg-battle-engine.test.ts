import type { BattleEvent, TimedCommand } from '../assets/scripts/standalone/contract/battle';
import { battleEngine, computeChecksum } from '../assets/scripts/standalone/domain/battle/index';
import { makeDuel, makeLoseDuel, makePartialLoseDuel, makeScenario, runSession } from './sg-battle-fixtures';
import { describe, expect, it } from 'vitest';

describe('sgcity 战斗核心', () => {
    it('同种子加同指令时间线：事件流、summary 与 checksum 逐项相等', () => {
        const scenario = makeScenario();
        const commands: TimedCommand[] = [
            { tick: 40, uid: 'guanyu', skillId: 'shan', targetUids: ['boss'] },
            { tick: 200, uid: 'zhangfei', skillId: 'hudun' },
        ];
        const a = battleEngine.simulate(scenario.init, commands);
        const b = battleEngine.simulate(scenario.init, commands);
        expect(a.events.length).toBeGreaterThan(0);
        expect(a.events).toEqual(b.events);
        expect(a.summary).toEqual(b.summary);
        expect(a.summary.checksum).toBe(b.summary.checksum);
    });

    it('分段推进（每段 1 帧、7 帧、不规则）与一次算完结果一致', () => {
        const scenario = makeScenario();
        // 91 是 7 与 13 的公倍数，三种分段都能正好落在这一帧上下达指令
        const commands: TimedCommand[] = [{ tick: 91, uid: 'guanyu', skillId: 'shan', targetUids: ['boss'] }];
        const whole = battleEngine.simulate(scenario.init, commands);
        for (const chunk of [1, 7, 13]) {
            const run = runSession(scenario.init, commands, chunk);
            expect(run.events.length).toBe(whole.events.length);
            expect(run.events).toEqual(whole.events);
            expect(run.summary).toEqual(whole.summary);
        }
    });

    it('纯度：连续跑两场互不影响，且不改写开战输入', () => {
        const init = makeScenario().init;
        const snapshot = JSON.stringify(init);
        const first = battleEngine.simulate(init);
        expect(JSON.stringify(init)).toBe(snapshot);
        const second = battleEngine.simulate(init);
        expect(second.events).toEqual(first.events);
        expect(second.summary).toEqual(first.summary);
    });

    it('手动技被拒：能量不足、未知单位、敌方单位、未知技能、非手动技、目标非法', () => {
        const session = battleEngine.createSession(makeDuel());
        const before = JSON.stringify(session.view());
        const cases: { cmd: { uid: string; skillId: string; targetUids?: string[] }; reason: string }[] = [
            { cmd: { uid: 'hero', skillId: 'manual' }, reason: 'energy' },
            { cmd: { uid: 'ghost', skillId: 'manual' }, reason: 'unknown-unit' },
            { cmd: { uid: 'foe', skillId: 'pa' }, reason: 'enemy-unit' },
            { cmd: { uid: 'hero', skillId: 'nope' }, reason: 'unknown-skill' },
            { cmd: { uid: 'hero', skillId: 'pa' }, reason: 'not-manual' },
        ];
        for (const item of cases) {
            const result = session.command(item.cmd);
            expect(result.ok).toBe(false);
            expect(result.ok === false ? result.reason : '').toBe(item.reason);
            expect(JSON.stringify(session.view())).toBe(before);
        }
        // 攒够能量后，目标非法要报 target
        for (let i = 0; i < 12; i++) {
            session.advance(1);
        }
        const view = session.view();
        const hero = view.units.find((u) => u.uid === 'hero');
        expect(hero).toBeDefined();
        expect(hero && hero.energy).toBeGreaterThanOrEqual(100);
        const bad = session.command({ uid: 'hero', skillId: 'manual', targetUids: ['ghost'] });
        expect(bad.ok).toBe(false);
        expect(bad.ok === false ? bad.reason : '').toBe('target');
    });

    it('手动技被拒：冷却中、单位已死亡、战斗已结束', () => {
        const session = battleEngine.createSession(makeDuel());
        for (let i = 0; i < 12; i++) {
            session.advance(1);
        }
        const first = session.command({ uid: 'hero', skillId: 'manual' });
        expect(first.ok).toBe(true);
        const second = session.command({ uid: 'hero', skillId: 'manual' });
        expect(second.ok).toBe(false);
        expect(second.ok === false ? second.reason : '').toBe('cooldown');

        const dying = battleEngine.createSession(makePartialLoseDuel());
        let guard = 0;
        while (guard < 400) {
            const weak = dying.view().units.find((u) => u.uid === 'weak');
            if (weak && !weak.alive) {
                break;
            }
            guard++;
            dying.advance(1);
        }
        const dead = dying.command({ uid: 'weak', skillId: 'pa' });
        expect(dead.ok).toBe(false);
        expect(dead.ok === false ? dead.reason : '').toBe('dead');
        expect(dying.over).toBe(false);

        const finished = battleEngine.createSession(makeLoseDuel());
        let finishGuard = 0;
        while (!finished.over && finishGuard < 400) {
            finishGuard++;
            finished.advance(1);
        }
        expect(finished.over).toBe(true);
        const after = finished.command({ uid: 'hero', skillId: 'pa' });
        expect(after.ok).toBe(false);
        expect(after.ok === false ? after.reason : '').toBe('over');
    });

    it('蓄力被带打断效果的技能命中时：发出 chargeInterrupt，蓄力技不释放', () => {
        const scenario = makeScenario();
        const session = battleEngine.createSession(scenario.init);
        const seen: BattleEvent[] = [];
        let charging = false;
        let interrupted = false;
        let guard = 0;
        while (!session.over && !interrupted && guard < 600) {
            guard++;
            const events = session.advance(1);
            for (const event of events) {
                seen.push(event);
                if (event.type === 'chargeStart') {
                    charging = true;
                }
                if (event.type === 'chargeInterrupt') {
                    interrupted = true;
                }
            }
            if (interrupted) {
                break;
            }
            if (charging) {
                session.command({ uid: 'guanyu', skillId: scenario.interruptSkill, targetUids: [scenario.bossUid] });
            }
        }
        expect(interrupted).toBe(true);
        expect(seen.some((e) => e.type === 'chargeStart')).toBe(true);
        expect(seen.some((e) => e.type === 'chargeRelease')).toBe(false);
    });

    it('边界：治疗不超上限、生命不低于零、护盾不破负、能量夹在 0~1000', () => {
        const scenario = makeScenario();
        const run = battleEngine.simulate(scenario.init);
        const maxHp = new Map<string, number>();
        for (const unit of scenario.init.allies) {
            maxHp.set(unit.uid, unit.stats.hp);
        }
        for (const unit of scenario.init.enemies) {
            maxHp.set(unit.uid, unit.stats.hp);
        }
        for (const event of run.events) {
            const data = event.data as Record<string, number> | undefined;
            if (!data) {
                continue;
            }
            if (event.type === 'heal') {
                expect(data.amount).toBeGreaterThanOrEqual(0);
                expect(data.hpAfter).toBeLessThanOrEqual(maxHp.get(String(data.target)) ?? 0);
            }
            if (event.type === 'damage') {
                expect(data.amount).toBeGreaterThanOrEqual(0);
                expect(data.hpAfter).toBeGreaterThanOrEqual(0);
                expect(data.shieldAbsorbed).toBeGreaterThanOrEqual(0);
            }
            if (event.type === 'energy') {
                expect(data.energyAfter).toBeGreaterThanOrEqual(0);
                expect(data.energyAfter).toBeLessThanOrEqual(1000);
            }
            if (event.type === 'shield') {
                expect(data.shieldAfter).toBeGreaterThanOrEqual(0);
            }
        }
        const session = battleEngine.createSession(scenario.init);
        while (!session.over) {
            session.advance(1);
        }
        for (const unit of session.view().units) {
            expect(unit.hp).toBeGreaterThanOrEqual(0);
            expect(unit.hp).toBeLessThanOrEqual(unit.maxHp);
            expect(unit.energy).toBeGreaterThanOrEqual(0);
            expect(unit.energy).toBeLessThanOrEqual(1000);
        }
    });

    it('校验和：删、改、加任意一条事件都会让 checksum 变化', () => {
        const run = battleEngine.simulate(makeScenario().init);
        const events = run.events;
        const base = computeChecksum(events);
        expect(events.length).toBeGreaterThan(10);
        for (let i = 0; i < events.length; i++) {
            const removed = events.slice(0, i).concat(events.slice(i + 1));
            expect(computeChecksum(removed)).not.toBe(base);
            const modified = events.slice();
            modified[i] = { tick: modified[i].tick + 1, type: modified[i].type, data: modified[i].data };
            expect(computeChecksum(modified)).not.toBe(base);
            const inserted = events.slice(0, i).concat([
                { tick: events[i].tick, type: 'state', data: { target: 'probe', state: 'dot', action: 'apply', value: 1, durationTicks: 1, source: null } },
            ], events.slice(i));
            expect(computeChecksum(inserted)).not.toBe(base);
        }
    });

    it('扰动 k 条事件时：checksum 变化，差异条数等于扰动条数', () => {
        const run = battleEngine.simulate(makeScenario().init);
        const events = run.events;
        const base = computeChecksum(events);
        for (const k of [1, 2, 3]) {
            const mutated = events.slice();
            for (let i = 0; i < k; i++) {
                const index = 3 + i * 5;
                mutated[index] = { tick: mutated[index].tick + 1, type: mutated[index].type, data: mutated[index].data };
            }
            let diff = 0;
            for (let i = 0; i < events.length; i++) {
                if (mutated[i] !== events[i]) {
                    diff++;
                }
            }
            expect(diff).toBe(k);
            expect(computeChecksum(mutated)).not.toBe(base);
        }
    });

    it('无浮点：事件、summary、view 里所有数字都是整数', () => {
        const session = battleEngine.createSession(makeScenario().init);
        const all: BattleEvent[] = [];
        while (!session.over) {
            for (const event of session.advance(1)) {
                all.push(event);
            }
        }
        const check = (value: unknown, path: string): void => {
            if (typeof value === 'number') {
                expect(Number.isInteger(value), path).toBe(true);
                return;
            }
            if (Array.isArray(value)) {
                value.forEach((item, index) => check(item, path + '[' + index + ']'));
                return;
            }
            if (value && typeof value === 'object') {
                const obj = value as Record<string, unknown>;
                for (const key of Object.keys(obj)) {
                    check(obj[key], path + '.' + key);
                }
            }
        };
        for (const event of all) {
            check(event, 'event');
        }
        check(session.summary, 'summary');
        check(session.view(), 'view');
    });
});
