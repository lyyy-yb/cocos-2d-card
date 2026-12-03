/**
 * M8 内容结构门禁（装备总表 v2.2 §3 / §6）。
 *
 * <p>这组断言只证明配置结构：15 套四件防具、60 名绝世/封神各两件彩色唯一装备、
 * 红装层来源固定、奇物仍无品质。它不替代数值平衡或真机验收。
 */
import { describe, expect, it } from 'vitest';
import { config } from './sg-testkit';

describe('M8 · 装备内容结构', () => {
    it('15 套四件防具套装齐全，槽位不重复', () => {
        const armorSlots = ['helmet', 'armor', 'leggings', 'boots'];
        const sets = new Set(config.equipment.filter((e) => e.setId).map((e) => e.setId));
        expect(sets.size).toBe(15);
        for (const setId of sets) {
            const pieces = config.equipment.filter((e) => e.setId === setId);
            expect(pieces, `${setId} 件数`).toHaveLength(4);
            expect(new Set(pieces.map((e) => e.slot)), `${setId} 槽位`).toEqual(new Set(armorSlots));
        }
    });

    it('红色三套准确挂在总表指定的 12 个塔层', () => {
        const expected: Record<string, string[]> = {
            'SET-FENTIAN': ['tower-150', 'tower-200', 'tower-250', 'tower-300'],
            'SET-SHENJI': ['tower-650', 'tower-700', 'tower-750', 'tower-800'],
            'SET-ZHENGUO': ['tower-1150', 'tower-1200', 'tower-1250', 'tower-1300'],
        };
        for (const [setId, sources] of Object.entries(expected)) {
            const pieces = config.equipment.filter((e) => e.setId === setId);
            expect(pieces.map((e) => e.sourceMapId).sort()).toEqual(sources.slice().sort());
        }
    });

    it('绝世/封神 60 人各有唯一彩色武器与战马，一流及以下没有彩装', () => {
        const colored = config.equipment.filter((e) => e.quality === 6);
        expect(colored).toHaveLength(120);
        const byOwner = new Map<string, string[]>();
        for (const item of colored) {
            expect(item.unique).toBe(true);
            expect(item.equipmentId).toBeTruthy();
            const owner = item.ownerHeroId || '';
            expect(owner.length).toBeGreaterThan(0);
            byOwner.set(owner, [...(byOwner.get(owner) || []), item.slot]);
        }
        expect(byOwner.size).toBe(60);
        for (const [owner, slots] of byOwner) {
            expect(slots.sort()).toEqual(['mount', 'weapon']);
            const hero = config.heroes.find((h) => h.id === owner);
            expect(hero, owner).toBeDefined();
            expect(hero!.aptitudeTier!, owner).toBeGreaterThanOrEqual(4);
        }
        const lowTierIds = new Set(config.heroes.filter((h) => (h.aptitudeTier ?? 1) < 4).map((h) => h.id));
        for (const item of colored) {
            expect(lowTierIds.has(item.ownerHeroId || '')).toBe(false);
        }
    });

    it('13 款奇物仍然无品质、唯一且不可分解', () => {
        const curios = config.equipment.filter((e) => e.quality === 0);
        expect(curios).toHaveLength(13);
        for (const item of curios) {
            expect(item.unique).toBe(true);
            expect(item.equipmentId).toBeTruthy();
            expect(item.decomposeReward).toEqual({});
            expect(item.forgeCost).toEqual({});
            expect(item.enhanceBaseCost).toEqual({});
        }
    });
});
