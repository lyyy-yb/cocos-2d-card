/**
 * 八图首领的差异化：不再共用同一套蓄力+变阵模板。
 *
 * 为什么单独测：路线图 §二 要求「每图一场能靠准备改变结果的首领战」。
 * 如果 map-04～map-08 的 Boss 技能 id 只有名字不同、数值与效果完全一样，
 * 那「八图有区别」就只是文案层面的差别，玩家换图后感受不到任何变化。
 */
import { describe, expect, it } from 'vitest';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import type { BattleInit, BattleSkillSpec, BattleUnitSpec } from '../assets/scripts/standalone/contract/battle';
import { basicAttack, makeStats, makeUnit } from './sg-battle-fixtures';
import { bossBattleInit, config, newWorld } from './sg-testkit';

interface EnemyRow {
    id: string;
    name: string;
    kind?: string;
    skillIds: string[];
}

const skillById = new Map(config.skills.map((s) => [s.id, s]));

describe('八图首领 · 差异化', () => {
    it('map-04～map-08 的首领各有专属机制技，不共用同一套蓄力+变阵', () => {
        const targets = ['e0490', 'e0590', 'e0690', 'e0790', 'e0890'];
        const signatures = new Map<string, string>();
        for (const id of targets) {
            const enemy = config.enemies.find((e) => e.id === id) as unknown as EnemyRow;
            expect(enemy, `找不到首领 ${id}`).toBeTruthy();
            // 每位首领的技能 id 集合互不相同
            const sig = enemy.skillIds.join('|');
            expect(signatures.has(sig), `${enemy.name} 的技能与其他首领重复`).toBe(false);
            signatures.set(sig, enemy.name);
            // 至少有一条带蓄力窗口的机制技（可被手动打断）
            const charges = enemy.skillIds.filter((s) => skillById.get(s)?.charge);
            expect(charges.length, `${enemy.name} 没有可打断的蓄力技`).toBeGreaterThan(0);
        }
        expect(signatures.size).toBe(targets.length);
    });

    it('机制技的伤害威力与模板不同（不是只改了名字）', () => {
        const powerOf = (id: string) => {
            const spec = skillById.get(id)!;
            const dmg = spec.effects.find((e) => e.type === 'aoeDamage' || e.type === 'damage');
            return dmg && 'power' in dmg ? dmg.power : 0;
        };
        const powers = ['skill-e0490-taunt', 'skill-e0590-shield', 'skill-e0690-array',
            'skill-e0790-beast', 'skill-e0890-oracle'].map(powerOf);
        // 各不相同，说明每位 Boss 的输出节奏确实有别
        expect(new Set(powers).size, '机制技威力全一样，Boss 实际没差别').toBeGreaterThan(1);
        for (const p of powers) expect(p).toBeGreaterThan(0);
    });
});

describe('八图首领 · 阶段演出与星象三段', () => {
    const BOSS_BASICS = [
        'skill-e0190-basic', 'skill-e0290-basic', 'skill-e0390-basic', 'skill-e0490-basic',
        'skill-e0590-basic', 'skill-e0690-basic', 'skill-e0790-basic', 'skill-e0791-basic',
        'skill-e0890-basic',
    ];

    it('九位首领的普攻阶段表全带 label——阶段演出（toast「名字 · label」）的数据基础', () => {
        for (const id of BOSS_BASICS) {
            const basic = skillById.get(id)!;
            expect(basic.phaseTable, `${id} 缺阶段表`).toBeTruthy();
            for (const entry of basic.phaseTable!.slice(1)) {
                expect(entry.label, `${id} 阶段 ${entry.index} 缺 label`).toBeTruthy();
            }
        }
    });

    it('司马懿星象三段：aoe 保持 420 基准，各有打断窗口与正确的 phase 门控', () => {
        const enemy = config.enemies.find((e) => e.id === 'e0890') as unknown as EnemyRow;
        const expectedPhase: Record<string, number> = {
            'skill-e0890-oracle': 1,
            'skill-e0890-oracle-2': 2,
            'skill-e0890-oracle-3': 3,
        };
        for (const [id, phase] of Object.entries(expectedPhase)) {
            expect(enemy.skillIds, `${id} 不在 e0890 技能表`).toContain(id);
            const spec = skillById.get(id)!;
            const aoe = spec.effects.find((e) => e.type === 'aoeDamage');
            expect(aoe && 'power' in aoe ? aoe.power : 0, `${id} 破坏了 420 基准`).toBe(420);
            expect(spec.charge, `${id} 缺打断窗口`).toBeTruthy();
            expect(spec.phase, `${id} 的 phase 门控不对`).toBe(phase);
        }
        // 段位提升只走延迟星坠：段数与威力递增
        const delays = (id: string) => skillById.get(id)!
            .effects.filter((e) => e.type === 'delayDamage')
            .map((e) => ('power' in e ? e.power : 0));
        expect(delays('skill-e0890-oracle')).toEqual([200]);
        expect(delays('skill-e0890-oracle-2')).toEqual([240, 240]);
        expect(delays('skill-e0890-oracle-3')).toEqual([300, 300]);
    });

    it('星台装配削弱覆盖全部三段（每台 -10%）', () => {
        const world = newWorld({ unlockAllMaps: true });
        bossBattleInit('map-08', world);
        const base = world.session.state;
        const aoeById = (flags: string[]) => {
            const init = buildNodeBattle({ ...base, expedition: { ...base.expedition!, flags } }, config)!;
            const boss = init.enemies.find((u) => u.name === '司马懿')!;
            const out: Record<string, number> = {};
            for (const skill of boss.skills.filter((s) => s.charge)) {
                const aoe = skill.effects.find((e) => e.type === 'aoeDamage');
                out[skill.id] = aoe && 'power' in aoe ? aoe.power : 0;
            }
            return out;
        };
        expect(aoeById([])['skill-e0890-oracle']).toBe(420);
        const twoStars = aoeById(['wuzhang-star-1', 'wuzhang-star-2']);
        expect(twoStars['skill-e0890-oracle']).toBe(336);
        expect(twoStars['skill-e0890-oracle-2']).toBe(336);
        expect(twoStars['skill-e0890-oracle-3']).toBe(336);
        // 变阵也有蓄力窗口，按同一口径削弱
        expect(twoStars['skill-e0890-phase']).toBe(640);
    });

    it('引擎侧：阶段 2/3 只有对应星象段可放，基础段让位', () => {
        // phaseTable 跟踪 Boss 自身血量，所以司马懿必须真的掉血。
        // 阈值改 900/800 是为了让阶段事件落点避开施放格点（无论冷却从起手还是
        // 收势起算，两个语义下都不会有施放 tick 与阶段事件 tick 重合）；
        // 冷却压短让一场战斗放出多段。数值为判据服务，不代表平衡。
        const oracleRow = (id: string): BattleSkillSpec => {
            const row = JSON.parse(JSON.stringify(skillById.get(id)!)) as BattleSkillSpec;
            row.cooldownTicks = 120;
            return row;
        };
        const basic = JSON.parse(JSON.stringify(skillById.get('skill-e0890-basic')!)) as BattleSkillSpec;
        basic.phaseTable = [
            { index: 1, hpPermille: 1000 },
            { index: 2, hpPermille: 900, label: '星垂平野' },
            { index: 3, hpPermille: 800, label: '天变' },
        ];
        const sima: BattleUnitSpec = {
            uid: 'sima', side: 'enemy', slot: 0, name: '司马懿',
            stats: makeStats(20000, 300, 20, 96),
            skills: [basic, oracleRow('skill-e0890-oracle'), oracleRow('skill-e0890-oracle-2'), oracleRow('skill-e0890-oracle-3')],
            startEnergy: 500,
        };
        const striker = makeUnit('striker', 'ally', 0, '打手', makeStats(999999, 300, 0, 100), [basicAttack('pa', 1000)]);
        const init: BattleInit = { seed: 3, maxTicks: 900, allies: [striker], enemies: [sima], lethalRule: 'downed' };
        const run = battleEngine.simulate(init, []);

        // 阶段推进事件：司马懿自身掉到 900‰、800‰ 以下各触发一次
        const phaseEvents = run.events.filter((e) => e.type === 'phase');
        expect(phaseEvents.map((e) => (e.data as { to: number }).to)).toEqual([2, 3]);

        // 每次星象施放所在的阶段，必须与技能门控一致
        const phaseAt = (tick: number) => {
            let phase = 1;
            for (const e of phaseEvents) {
                if (e.tick <= tick) phase = (e.data as { to: number }).to;
            }
            return phase;
        };
        // 蓄力技的施放决定发的是 chargeStart（带 skillId），释放才是 chargeRelease
        const casts = run.events.filter((e) => e.type === 'chargeStart'
            && String((e.data as { skillId?: string }).skillId ?? '').startsWith('skill-e0890-oracle'));
        expect(casts.length, '时间窗内应放出多段星象').toBeGreaterThanOrEqual(3);
        const expectedId = (phase: number) =>
            phase === 1 ? 'skill-e0890-oracle' : `skill-e0890-oracle-${phase}`;
        for (const cast of casts) {
            const skillId = (cast.data as { skillId: string }).skillId;
            expect(skillId, `tick ${cast.tick} 阶段 ${phaseAt(cast.tick)} 不该放 ${skillId}`)
                .toBe(expectedId(phaseAt(cast.tick)));
        }
        // 三段都要实际出现过，不能只有基础段在打
        expect(new Set(casts.map((e) => (e.data as { skillId: string }).skillId)).size).toBe(3);
    });
});
