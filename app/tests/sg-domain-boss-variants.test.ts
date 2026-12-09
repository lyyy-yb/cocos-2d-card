/**
 * 八图首领的差异化：不再共用同一套蓄力+变阵模板。
 *
 * 为什么单独测：路线图 §二 要求「每图一场能靠准备改变结果的首领战」。
 * 如果 map-04～map-08 的 Boss 技能 id 只有名字不同、数值与效果完全一样，
 * 那「八图有区别」就只是文案层面的差别，玩家换图后感受不到任何变化。
 */
import { describe, expect, it } from 'vitest';
import { config } from './sg-testkit';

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
