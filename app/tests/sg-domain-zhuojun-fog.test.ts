/**
 * 涿郡妖雾（契约 doc/contracts/sgcity-grid.md §15）：
 * 未点燃烽火时张角蓄力带护盾，点燃一座减半，两座全亮散去。
 *
 * 为什么单独测：2026-12-09 裁决放宽了「保留首通教学数值」红线。
 * 放宽不等于随便改——妖雾必须只挂在蓄力技上，不能新增行动、不能吃掉打断窗口，
 * 且教学基准（auto 0/20、默认五将打断后 ≥18/20）由 sg-first-battle-seeds.test.ts 持续守住。
 */
import { describe, expect, it } from 'vitest';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { bossBattleInit, config, newWorld } from './sg-testkit';

const WEST = 'zhuojun-beacon-west';
const EAST = 'zhuojun-beacon-east';

function chargeSkill(init: ReturnType<typeof bossBattleInit>) {
    const boss = init.enemies.find((u) => u.name === '张角')!;
    return boss.skills.find((s) => s.id === 'skill-e0190-charge')!;
}

function fogFlat(init: ReturnType<typeof bossBattleInit>): number | undefined {
    const effect = chargeSkill(init).effects.find((e) => e.type === 'shield');
    return effect && 'flat' in effect ? effect.flat : undefined;
}

describe('涿郡烽火 · 妖雾', () => {
    it('妖雾随点燃的烽火数量衰减，全亮后散去', () => {
        const world = newWorld({ unlockAllMaps: true });
        const plain = bossBattleInit('map-01', world);
        expect(fogFlat(plain)).toBe(300);

        const withFlags = (flags: string[]) => {
            const base = world.session.state;
            return buildNodeBattle({ ...base, expedition: { ...base.expedition!, flags } }, config)!;
        };
        expect(fogFlat(withFlags([WEST]))).toBe(150);
        expect(fogFlat(withFlags([WEST, EAST]))).toBeUndefined();
    });

    it('妖雾不新增行动、不吃掉蓄力打断窗口', () => {
        const world = newWorld({ unlockAllMaps: true });
        const plain = bossBattleInit('map-01', world);
        const boss = plain.enemies.find((u) => u.name === '张角')!;
        expect(boss.skills.filter((s) => s.charge)).toHaveLength(1);
        expect(chargeSkill(plain).charge?.ticks).toBe(60);
        const effect = chargeSkill(plain).effects.find((e) => e.type === 'shield');
        expect(effect).toMatchObject({ type: 'shield', flat: 300, target: 'self' });
    });

    it('妖雾不外溢到其他地图的首领战', () => {
        for (const mapId of ['map-02', 'map-04', 'map-08']) {
            const init = bossBattleInit(mapId, newWorld({ unlockAllMaps: true }));
            const leaked = init.enemies.some((u) => u.skills.some((s) => s.effects.some(
                (e) => e.type === 'shield' && 'flat' in e && e.flat === 300)));
            expect(leaked, `${mapId} 的首领不该带涿郡妖雾`).toBe(false);
        }
    });

    it('旧档缺少烽火标记时按未准备处理，妖雾保留满强度', () => {
        const world = newWorld({ unlockAllMaps: true });
        bossBattleInit('map-01', world);
        const base = world.session.state;
        const legacy = { ...base, expedition: { ...base.expedition!, flags: [] } };
        const init = buildNodeBattle(legacy, config)!;
        expect(fogFlat(init)).toBe(300);
    });
});
