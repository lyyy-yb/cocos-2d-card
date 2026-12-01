/**
 * sg4a-1 重伤与可解释摘要的性质测试。
 *
 * 判据一律写成性质（不写成某个具体稳态数值），固定种子，概率用区间断言并说明样本量。
 * 所有场景都显式传 lethalRule='downed'；death 模式的回归由 sg-battle-baseline 与
 * sg-battle-engine 负责，本文件不做重复覆盖。
 */
import { describe, expect, it } from 'vitest';
import type { BattleInit, BattleSkillSpec } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { basicAttack, makeStats, makeUnit } from './sg-battle-fixtures';

/** 治疗技。target 用 lowestHpAlly，才能自动去救倒地的人。 */
function healSkill(power: number, cooldownTicks = 0): BattleSkillSpec {
    return {
        id: 'heal',
        name: '治疗',
        manual: false,
        auto: 'autoCast',
        target: 'lowestHpAlly',
        cooldownTicks,
        effects: [{ type: 'heal', power }],
    };
}

/** 自动挂持续伤害。用来构造「同一 tick 双方同时倒地」。 */
function dotSkill(power: number, intervalTicks: number): BattleSkillSpec {
    return {
        id: 'poison',
        name: '毒',
        manual: false,
        auto: 'autoCast',
        target: 'frontEnemy',
        effects: [{ type: 'dot', power, durationTicks: 120, intervalTicks }],
    };
}

function downedInit(allies: BattleInit['allies'], enemies: BattleInit['enemies'], seed = 7, maxTicks = 1800): BattleInit {
    return { seed, maxTicks, lethalRule: 'downed', allies, enemies };
}

describe('sg4a-1 重伤态', () => {
    it('重伤单位不再行动，且留在摘要的重伤名单里', () => {
        // 前排是脆皮（会被打倒），后排是肉盾（战斗继续），敌方按 frontEnemy 先打前排
        const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(120, 60, 0, 100), [basicAttack('pa', 300)]);
        const tank = makeUnit('tank', 'ally', 1, '肉盾', makeStats(4000, 10, 0, 50), [basicAttack('pa', 100)]);
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(9000, 400, 0, 120), [basicAttack('pa', 1000)]);
        const run = battleEngine.simulate(downedInit([victim, tank], [foe]), []);

        const downed = run.events.find(
            (e) => e.type === 'downed' && (e.data as { target: string }).target === 'victim',
        );
        expect(downed, '脆皮应当被打进重伤').toBeTruthy();
        const downedTick = downed!.tick;

        const actedAfter = run.events.filter((e) => {
            if (e.type !== 'attack' && e.type !== 'skill') return false;
            const actor = (e.data as { actor?: string }).actor;
            return actor === 'victim' && e.tick > downedTick;
        });
        expect(actedAfter, '重伤之后不该再有任何行动').toEqual([]);

        expect(run.summary.downedAtEnd).toContain('victim');
        expect(run.summary.downedCounts?.victim).toBe(1);
        // 未真阵亡：alive 口径下仍算存活
        expect(run.summary.allyAlive).toBe(2);
    });

    it('重伤闪避率在 50% 附近（40 个固定种子，约 1960 次判定）', () => {
        // 一次 multiHit 把敌方前排打到重伤，后续段数落在重伤单位身上，每段都是一次闪避判定。
        // 40 个种子 × 每场 49 次判定 ≈ 1960 样本；二项分布标准差约 22 次（1.1%），
        // 取 44%~56% 区间（±5σ 以上），能稳定通过而不会把 50% 以外的实现放过。
        let dodged = 0;
        let total = 0;
        for (let seed = 1; seed <= 40; seed++) {
            const striker = makeUnit('striker', 'ally', 0, '连击', makeStats(100, 100, 0, 100), [
                {
                    id: 'pa',
                    name: '连击',
                    manual: false,
                    auto: 'basicAttack',
                    target: 'frontEnemy',
                    intervalTicks: 30,
                    effects: [{ type: 'multiHit', power: 500, hits: 50 }],
                },
            ]);
            // 前排 30 生命：第一段就打倒，之后 49 段全是闪避判定
            const frail = makeUnit('frail', 'enemy', 0, '脆', makeStats(30, 0, 0, 1), [basicAttack('pa', 1)]);
            const wall = makeUnit('wall', 'enemy', 1, '墙', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
            const run = battleEngine.simulate(downedInit([striker], [frail, wall], seed, 60), []);

            const hits = run.events.filter(
                (e) => e.type === 'damage' && (e.data as { target: string }).target === 'frail',
            );
            // 第 1 段是正常伤害（把它打倒），之后每段一次判定：闪避的带 dodged=true，
            // 没闪避的是一条 amount>0、hpAfter 为 0 的普通伤害
            total += hits.length - 1;
            for (const e of hits) {
                if ((e.data as { dodged?: boolean }).dodged === true) {
                    dodged += 1;
                }
            }
        }
        expect(total).toBeGreaterThanOrEqual(1500);
        const ratio = dodged / total;
        expect(ratio).toBeGreaterThan(0.44);
        expect(ratio).toBeLessThan(0.56);
    });

    it('治疗到 30% 以上才复活，不足只回血不复活', () => {
        // 敌方一击恰好打倒（1000 伤害打 1000 生命）；治疗 200 → 200‰ 不复活；再来一次 → 400‰ 复活
        const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(1000, 10, 0, 100), [basicAttack('pa', 100)]);
        // 医者必须厚到能撑过两轮，否则全场会在第一次治疗后就因「我方全灭」结束
        const healer = makeUnit('healer', 'ally', 1, '医', makeStats(100000, 100, 0, 90), [healSkill(2000)]);
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(9999, 1000, 0, 120), [basicAttack('pa', 1000)]);
        const run = battleEngine.simulate(downedInit([victim, healer], [foe], 7, 200), []);

        const heals = run.events.filter(
            (e) => e.type === 'heal' && (e.data as { target: string }).target === 'victim',
        );
        expect(heals.length).toBeGreaterThanOrEqual(2);
        const firstHealHp = (heals[0].data as { hpAfter: number }).hpAfter;
        expect(firstHealHp).toBeLessThan(300);

        const revives = run.events.filter(
            (e) => e.type === 'revive' && (e.data as { target: string }).target === 'victim',
        );
        // 第一次治疗之后不该有复活，复活必须发生在生命达到 300‰ 之后
        const earlyRevive = revives.filter((e) => e.tick <= heals[0].tick);
        expect(earlyRevive).toEqual([]);
        expect(revives.length).toBeGreaterThanOrEqual(1);
        expect((revives[0].data as { hpAfter: number }).hpAfter).toBeGreaterThanOrEqual(300);
    });

    it('治疗量不足 30% 时不复活，战斗结束时仍记重伤', () => {
        const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(1000, 10, 0, 100), [basicAttack('pa', 100)]);
        const healer = makeUnit('healer', 'ally', 1, '医', makeStats(900, 100, 0, 90), [healSkill(2000)]);
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(9999, 1000, 0, 120), [basicAttack('pa', 1000)]);
        // 只跑到第一次治疗之后：maxTicks 25 内只有一次治疗机会
        const run = battleEngine.simulate(downedInit([victim, healer], [foe], 7, 25), []);
        expect(run.events.some((e) => e.type === 'revive')).toBe(false);
        expect(run.summary.downedAtEnd).toContain('victim');
    });

    it('复活后再次归零会累加击倒次数，并记下最后一次的来源', () => {
        // 敌方每次都能一击打倒，医者每次治到 400‰ 立刻复活，于是会反复倒地
        const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(1000, 10, 0, 100), [basicAttack('pa', 100)]);
        const healer = makeUnit('healer', 'ally', 1, '医', makeStats(900, 100, 0, 90), [healSkill(4000)]);
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(99999, 1000, 0, 120), [basicAttack('pa', 1000)]);
        const run = battleEngine.simulate(downedInit([victim, healer], [foe], 7, 400), []);

        const downs = run.events.filter(
            (e) => e.type === 'downed' && (e.data as { target: string }).target === 'victim',
        );
        expect(downs.length).toBeGreaterThanOrEqual(2);
        // 事件里报的序号必须是递增的 1、2、3…
        expect(downs.map((e) => (e.data as { downedCount: number }).downedCount)).toEqual(
            downs.map((_, i) => i + 1),
        );
        const victimStat = run.summary.unitStats?.find((s) => s.uid === 'victim');
        expect(victimStat?.downedCount).toBe(downs.length);
        expect(victimStat?.lastDownedBy).toBe('foe');
    });

    it('同一段攻击内重伤期间不重复累计击倒', () => {
        // 一次 50 段攻击把敌方前排打倒，后续 49 段都落在重伤单位上，但击倒只算 1 次
        const striker = makeUnit('striker', 'ally', 0, '连击', makeStats(100, 100, 0, 100), [
            {
                id: 'pa',
                name: '连击',
                manual: false,
                auto: 'basicAttack',
                target: 'frontEnemy',
                intervalTicks: 30,
                effects: [{ type: 'multiHit', power: 500, hits: 50 }],
            },
        ]);
        const frail = makeUnit('frail', 'enemy', 0, '脆', makeStats(30, 0, 0, 1), [basicAttack('pa', 1)]);
        const wall = makeUnit('wall', 'enemy', 1, '墙', makeStats(1000000, 0, 0, 1), [basicAttack('pa', 1)]);
        const run = battleEngine.simulate(downedInit([striker], [frail, wall], 3, 60), []);
        const downs = run.events.filter((e) => e.type === 'downed' && (e.data as { target: string }).target === 'frail');
        expect(downs.length).toBe(1);
        expect(run.summary.downedCounts?.frail).toBe(1);
    });

    it('我方全部重伤立即判负', () => {
        const victim = makeUnit('victim', 'ally', 0, '脆皮', makeStats(100, 10, 0, 100), [basicAttack('pa', 10)]);
        const foe = makeUnit('foe', 'enemy', 0, '敌', makeStats(9999, 1000, 0, 120), [basicAttack('pa', 1000)]);
        const run = battleEngine.simulate(downedInit([victim], [foe], 7, 300), []);
        expect(run.summary.outcome).toBe('lose');
        expect(run.summary.downedAtEnd).toEqual(['victim']);
    });

    it('同一 tick 双方同时倒地时先判胜', () => {
        // 双方互相挂毒，毒每 tick 跳一次、每跳 100（远超 30 生命），所以会在同一 tick 同时倒地
        const hero = makeUnit('a', 'ally', 0, '甲', makeStats(30, 100, 0, 100), [
            basicAttack('pa', 100),
            dotSkill(1000, 1),
        ]);
        const foe = makeUnit('e', 'enemy', 0, '乙', makeStats(30, 100, 0, 100), [basicAttack('pa', 100), dotSkill(1000, 1)]);
        const run = battleEngine.simulate(downedInit([hero], [foe], 7, 300), []);
        // 双方都在 tick 1 的到期结算里倒地，胜负判定先看敌方 → win
        const allyDown = run.events.find((e) => e.type === 'downed' && (e.data as { target: string }).target === 'a');
        const foeDown = run.events.find((e) => e.type === 'downed' && (e.data as { target: string }).target === 'e');
        expect(allyDown?.tick).toBe(foeDown?.tick);
        expect(run.summary.outcome).toBe('win');
    });

    it('摘要给出每个单位的行动统计', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(900, 80, 100, 100), [basicAttack('pa', 500)]);
        const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(900, 80, 100, 100), [basicAttack('pa', 500)]);
        const run = battleEngine.simulate(downedInit([hero], [foe], 5, 600), []);
        const stats = run.summary.unitStats;
        expect(stats).toBeTruthy();
        expect(stats!.map((s) => s.uid)).toEqual(['hero', 'foe']);
        const heroStat = stats!.find((s) => s.uid === 'hero')!;
        expect(heroStat.actions).toBeGreaterThan(0);
        expect(heroStat.damageDealt).toBeGreaterThan(0);
        // 造成伤害的总量应当与被承受的总量一致：伤害不凭空产生
        const foeStat = stats!.find((s) => s.uid === 'foe')!;
        expect(heroStat.damageDealt).toBe(foeStat.damageTaken);
    });

    it('death 模式不写重伤相关字段，摘要形状与旧版一致', () => {
        const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(500, 80, 100, 100), [basicAttack('pa', 600)]);
        const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(400, 60, 50, 100), [basicAttack('pa', 500)]);
        const run = battleEngine.simulate({ seed: 3, maxTicks: 600, allies: [hero], enemies: [foe] }, []);
        expect(Object.keys(run.summary).sort()).toEqual(
            ['allyAlive', 'allyHpPermille', 'checksum', 'outcome', 'rounds', 'ticks'].sort(),
        );
        expect(run.events.some((e) => e.type === 'downed' || e.type === 'revive')).toBe(false);
    });
});
