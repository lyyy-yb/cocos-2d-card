/**
 * 南中双首领的倒下联动（契约 doc/contracts/sgcity-battle.md §21）：
 * 孟获与祝融互相挂钩，谁先被击倒，另一人攻击提升。
 *
 * 为什么单独测：这是「一方倒下另一方强化」从文案变成规则的最后一步。
 * 联动挂在引擎的重伤结算上（opt-in 字段），必须证明四件事——
 * 触发真的发生、加成真的改变输出、小兵倒下不触发、未配字段不受影响。
 */
import { describe, expect, it } from 'vitest';
import type { BattleInit, BattleSkillSpec, BattleUnitSpec } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { basicAttack, makeStats, makeUnit } from './sg-battle-fixtures';
import { bossBattleInit, config, newWorld } from './sg-testkit';

/** 从真实表取一行技能（深拷贝）。南中首领的 phaseTable 挂在普攻上，isBoss 由此成立。 */
function realSkill(id: string): BattleSkillSpec {
    const row = config.skills.find((s) => s.id === id);
    if (!row) throw new Error(`真实技能表缺少 ${id}`);
    return JSON.parse(JSON.stringify(row)) as BattleSkillSpec;
}

/** 南中首领夹具：血量压小让三连倒地落进时间窗，普攻用真实行保住 phaseTable。 */
function southBoss(uid: string, name: string, basicId: string, withEnrage: boolean): BattleUnitSpec {
    return {
        uid,
        side: 'enemy',
        slot: 0,
        name,
        stats: makeStats(1500, 370, 20, 96),
        skills: [realSkill(basicId)],
        ...(withEnrage ? { enrageOnBossDowned: { atkPermille: 250 } } : {}),
    };
}

function bruiser(): BattleUnitSpec {
    return makeUnit('bruiser', 'ally', 0, '打手', makeStats(999999, 400, 0, 200), [basicAttack('pa', 1200)]);
}

function run(enemies: BattleUnitSpec[], maxTicks = 600) {
    const init: BattleInit = { seed: 11, maxTicks, allies: [bruiser()], enemies, lethalRule: 'downed' };
    return battleEngine.simulate(init, []);
}

const enrageEvents = (run: ReturnType<typeof battleEngine.simulate>) =>
    run.events.filter((e) => e.type === 'enrage');

describe('南中双首领 · 倒下联动', () => {
    it('配置侧：仅孟获与祝融带联动字段，其余敌人不配（防外溢）', () => {
        const withField = config.enemies.filter((e) => e.enrageOnBossDowned);
        // e0792 是塔尾守关的孟获变体（2026-12-18 守关机制化），沿用南中联动，不算外溢。
        expect(withField.map((e) => e.id).sort()).toEqual(['e0790', 'e0791', 'e0792']);
        for (const row of withField) expect(row.enrageOnBossDowned!.atkPermille).toBe(250);
    });

    it('装配侧：南中 Boss 战两份 spec 都带字段，其他地图的首领战不带', () => {
        const nanzhong = bossBattleInit('map-07', newWorld({ unlockAllMaps: true }));
        const bosses = nanzhong.enemies.filter((u) => u.name === '孟获' || u.name === '祝融');
        expect(bosses.length).toBe(2);
        for (const boss of bosses) expect(boss.enrageOnBossDowned).toEqual({ atkPermille: 250 });
        for (const mapId of ['map-02', 'map-04', 'map-05', 'map-08']) {
            const init = bossBattleInit(mapId, newWorld({ unlockAllMaps: true }));
            expect(init.enemies.some((u) => u.enrageOnBossDowned),
                `${mapId} 的首领不该带倒下联动`).toBe(false);
        }
    });

    it('引擎侧：一名首领被击倒，另一人立即获得攻击加成并发出 enrage 事件', () => {
        const withField = run([
            southBoss('boss-a', '孟获', 'skill-e0790-basic', false),
            southBoss('boss-b', '祝融', 'skill-e0791-basic', true),
        ]);
        const base = run([
            southBoss('boss-a', '孟获', 'skill-e0790-basic', false),
            southBoss('boss-b', '祝融', 'skill-e0791-basic', false),
        ]);
        const events = enrageEvents(withField);
        expect(events.length, '击倒同伴后必须发出 enrage 事件').toBeGreaterThan(0);
        const first = events[0].data as { actor: string; source: string; atkPermille: number; total: number };
        expect(first.actor).toBe('boss-b');
        expect(first.source).toBe('boss-a');
        expect(first.atkPermille).toBe(250);
        expect(first.total).toBe(250);
        // 加成必须真的改变输出：同种子同阵容，带联动的一局祝融打出的伤害更多
        const dealtOf = (r: ReturnType<typeof battleEngine.simulate>) =>
            r.summary?.unitStats.find((u) => u.uid === 'boss-b')?.damageDealt ?? 0;
        expect(dealtOf(withField), '怒吼加成没有改变实际输出').toBeGreaterThan(dealtOf(base));
        // 未配字段的对照局不应产生事件
        expect(enrageEvents(base)).toHaveLength(0);
    });

    it('小兵倒下不触发联动——「一方倒下」指双首领，不是清杂兵的代价', () => {
        const mob = makeUnit('mob', 'enemy', 0, '藤甲兵', makeStats(1500, 40, 20, 90), [basicAttack('pa', 60)]);
        const boss = southBoss('boss-b', '祝融', 'skill-e0791-basic', true);
        const result = run([mob, boss], 400);
        expect(enrageEvents(result)).toHaveLength(0);
        // 小兵不倒、直接打 Boss 的对照：Boss 自己倒下也不给任何单位加成
        const bossOnly = run([southBoss('boss-solo', '祝融', 'skill-e0791-basic', true)], 400);
        expect(enrageEvents(bossOnly)).toHaveLength(0);
    });

    it('重复触发累加：三名首领顺序倒地，幸存者的加成从 250 累到 500', () => {
        // 用第三个首领代替「复活再倒地」场景：敌方治疗者在不挨打时不回能，
        // 复活路线在能量模型下不稳定；顺序倒地同样证明「累加不覆盖」的口径。
        const result = run([
            southBoss('boss-a', '首领甲', 'skill-e0790-basic', true),
            southBoss('boss-b', '首领乙', 'skill-e0790-basic', true),
            southBoss('boss-c', '首领丙', 'skill-e0791-basic', true),
        ], 900);
        const events = enrageEvents(result);
        // 甲倒下：乙、丙各 +250；乙倒下：丙再 +250（total 500）
        expect(events.length).toBe(3);
        const byActor = new Map(events.map((e) => {
            const d = e.data as { actor: string; source: string; total: number };
            return [`${d.actor}<-${d.source}`, d.total];
        }));
        expect(byActor.get('boss-b<-boss-a')).toBe(250);
        expect(byActor.get('boss-c<-boss-a')).toBe(250);
        expect(byActor.get('boss-c<-boss-b')).toBe(500);
    });
});
