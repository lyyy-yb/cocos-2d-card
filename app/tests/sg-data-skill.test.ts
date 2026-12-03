import { describe, expect, it } from 'vitest';
import classRows from '../../shared-config/sgcity/class.json';
import heroRows from '../../shared-config/sgcity/hero.json';
import buildingRows from '../../shared-config/sgcity/building.json';
import resourceRows from '../../shared-config/sgcity/resource.json';
import mapRows from '../../shared-config/sgcity/map.json';
import eventRows from '../../shared-config/sgcity/event.json';
import equipmentRows from '../../shared-config/sgcity/equipment.json';
import enemyRows from '../../shared-config/sgcity/enemy.json';
import progressionRows from '../../shared-config/sgcity/progression.json';
import balanceRows from '../../shared-config/sgcity/balance.json';
import skillRows from '../../shared-config/sgcity/skill.json';
import { loadSgcityConfig, validateSgcityConfig } from '../assets/scripts/standalone/data';
import type { SgcityTables } from '../assets/scripts/standalone/data';

const tables = {
    class: classRows, hero: heroRows, building: buildingRows, resource: resourceRows,
    map: mapRows, event: eventRows, equipment: equipmentRows, enemy: enemyRows,
    progression: progressionRows, balance: balanceRows, skill: skillRows,
} as unknown as SgcityTables;

function copy(): SgcityTables {
    return JSON.parse(JSON.stringify(tables)) as SgcityTables;
}

function field(table: string, rowId: string, path: string): string {
    return `${table}:${rowId}.${path}`;
}

function expectLocated(errors: ReturnType<typeof validateSgcityConfig>, table: string, rowId: string, fieldName: string): void {
    const hit = errors.find((e) => e.table === table && e.rowId === rowId && e.field.includes(fieldName));
    expect(hit, JSON.stringify(errors)).toBeDefined();
    expect(hit?.message.length).toBeGreaterThan(0);
}

/** 按引用找技能，不写死具体 id 与数量。 */
function skillsOf(table: SgcityTables, unit: { basicSkillId: string; skillIds?: string[]; manualSkillId?: string }) {
    const ids = [unit.basicSkillId, unit.manualSkillId, ...(unit.skillIds || [])].filter((x): x is string => Boolean(x));
    return (table.skill || []).filter((s) => ids.indexOf(s.id) >= 0);
}

describe('sg1c-4 技能真表', () => {
    it('技能表存在且通过完整校验', () => {
        expect(tables.skill && tables.skill.length).toBeGreaterThan(0);
        expect(validateSgcityConfig(tables)).toEqual([]);
        expect(() => loadSgcityConfig(tables)).not.toThrow();
    });

    it('每个单位有且只有一个普攻，英雄有可用手动技', () => {
        for (const unit of [...tables.hero, ...tables.enemy]) {
            const own = skillsOf(tables, unit);
            expect(own.filter((s) => s.auto === 'basicAttack').length, field('unit', unit.id, 'basic')).toBe(1);
        }
        for (const hero of tables.hero) {
            const manual = (tables.skill || []).find((s) => s.id === hero.manualSkillId);
            // 武将总表 §6.1：一流及以上有专属技；三流/二流必须是 null，
            // 不能配一个空壳技能骗过「每个英雄都有主动技」的检查。
            if ((hero.aptitudeTier ?? 1) >= 3) {
                expect(manual?.manual, hero.id).toBe(true);
                expect(manual?.effects.length, hero.id).toBeGreaterThan(0);
            } else {
                expect(hero.manualSkillId, hero.id).toBeNull();
            }
        }
    });

    it('Boss 阶段表唯一且阶段技能不越界', () => {
        for (const boss of tables.enemy.filter((e) => e.kind === 'boss')) {
            const own = skillsOf(tables, boss);
            expect(own.filter((s) => s.phaseTable).length, boss.id).toBe(1);
            const maxPhase = Math.max(...own.map((s) => s.phaseTable?.length || 0));
            for (const skill of own) {
                if (skill.phase !== undefined) expect(skill.phase, skill.id).toBeLessThanOrEqual(maxPhase);
            }
        }
    });

    it('Boss 有蓄力技时，英雄手动技提供打断', () => {
        const bossCharge = tables.enemy.some((e) => e.kind === 'boss'
            && skillsOf(tables, e).some((s) => s.charge !== undefined));
        if (!bossCharge) return;
        const interrupt = (tables.skill || []).some((s) => s.manual
            && s.effects.some((e) => (e as unknown as Record<string, unknown>).type === 'interruptCharge'));
        expect(interrupt).toBe(true);
    });

    it('自动技门槛不低于同英雄手动技能量消耗', () => {
        for (const hero of tables.hero) {
            const manual = (tables.skill || []).find((s) => s.id === hero.manualSkillId);
            if (!manual) continue;
            for (const skill of skillsOf(tables, hero)) {
                if (skill.auto === 'autoCast' && skill.autoEnergyThreshold !== undefined) {
                    expect(skill.autoEnergyThreshold, skill.id).toBeGreaterThanOrEqual(manual.energyCost);
                }
            }
        }
    });
});

describe('sg1c-4 技能负向诊断', () => {
    it('未知效果类型报出位置', () => {
        const bad = copy();
        (bad.skill![0].effects[0] as { type: string }).type = 'not-an-effect';
        expectLocated(validateSgcityConfig(bad), 'skill', bad.skill![0].id, 'effects[0].type');
    });

    it('多段攻击缺 hits 报出位置', () => {
        const bad = copy();
        const target = bad.skill!.find((s) => s.effects.some((e) => (e as unknown as Record<string, unknown>).type === 'multiHit'))!;
        delete (target.effects.find((e) => (e as unknown as Record<string, unknown>).type === 'multiHit') as Record<string, unknown>).hits;
        expectLocated(validateSgcityConfig(bad), 'skill', target.id, 'effects[0].hits');
    });

    it('非法条件与目标报出位置', () => {
        const bad = copy();
        const target = bad.skill!.find((s) => s.effects.some((e) => (e as unknown as Record<string, unknown>).when))!;
        ((target.effects.find((e) => (e as unknown as Record<string, unknown>).when) as { when: { kind: string } }).when).kind = 'sometimes';
        expectLocated(validateSgcityConfig(bad), 'skill', target.id, 'when.kind');
        const badTarget = copy();
        (badTarget.skill![0].effects[0] as { target: string }).target = 'anyEnemy';
        expectLocated(validateSgcityConfig(badTarget), 'skill', badTarget.skill![0].id, 'effects[0].target');
    });

    it('Boss 阶段表重复或阈值不递减会报错', () => {
        const duplicate = copy();
        const boss = duplicate.enemy.find((e) => e.kind === 'boss')!;
        const phaseSkill = skillsOf(duplicate, boss).find((s) => s.phaseTable)!;
        boss.skillIds.push(skillsOf(duplicate, boss).find((s) => s.id !== phaseSkill.id)!.id);
        const other = (duplicate.skill || []).find((s) => s.id === boss.skillIds[boss.skillIds.length - 1])!;
        other.phaseTable = [{ index: 1, hpPermille: 1000 }, { index: 2, hpPermille: 500 }];
        expectLocated(validateSgcityConfig(duplicate), 'enemy', boss.id, 'skillIds');

        const badOrder = copy();
        const badSkill = (badOrder.skill || []).find((s) => s.phaseTable)!;
        badSkill.phaseTable![1].hpPermille = badSkill.phaseTable![0].hpPermille;
        expectLocated(validateSgcityConfig(badOrder), 'skill', badSkill.id, 'phaseTable[1].hpPermille');
    });

    it('蓄力 tick 非正报出位置', () => {
        const bad = copy();
        const charging = bad.skill!.find((s) => s.charge)!;
        charging.charge!.ticks = 0;
        expectLocated(validateSgcityConfig(bad), 'skill', charging.id, 'charge.ticks');
    });
});
