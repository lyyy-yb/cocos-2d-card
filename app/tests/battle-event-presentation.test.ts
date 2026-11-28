import { describe, expect, it } from 'vitest';
import type { BattleEvent } from '../assets/scripts/battle/BattleChecksum';
import {
    battleActionBar,
    battleEnergy,
    battleEventTag,
    battleGuardFor,
    battleHpUpdates,
    battleShield,
    battleStacks,
    battleSwap,
    battleWarn,
} from '../assets/scripts/battle/BattleEventPresentation';

const ev = (t: number, type: BattleEvent['type'], fields: Record<string, unknown> = {}): BattleEvent => ({
    t,
    type,
    ...fields,
});

describe('战斗 v2 事件展示解释层', () => {
    it('HP 目标按 update 语义解析：缺省更新 dst，2 更新 src', () => {
        const damage = battleHpUpdates(ev(10, 'DAMAGE', { dst: 'e0', src: 'p0', hpAfter: 100 }));
        expect(damage).toEqual([{ unitId: 'e0', hpAfter: 100 }]);

        const lifesteal = battleHpUpdates(ev(11, 'HEAL', { dst: 'p0', src: 'e0', hpAfter: 200, update: 2 }));
        expect(lifesteal).toEqual([{ unitId: 'e0', hpAfter: 200 }]);
    });

    it('护盾、能量、行动条、层数均可从 v2 字段解释', () => {
        expect(battleShield(ev(12, 'BUFF_ADD', { unitId: 'p0', shield: 800 })))
            .toEqual({ unitId: 'p0', gained: 800 });

        expect(battleEnergy(ev(13, 'ENERGY_CHANGE', { unitId: 'p0', energy: 6500, energyDelta: -1500 })))
            .toEqual({ unitId: 'p0', energy: 6500, delta: -1500 });

        expect(battleActionBar(ev(14, 'POSITION_SHIFT', {
            unitId: 'p0', barBefore: 100, barAfter: 900,
        }))).toEqual({ unitId: 'p0', before: 100, after: 900, ratio: 0.9 });

        expect(battleStacks(ev(15, 'BUFF_ADD', { unitId: 'p0', stacks: 3 }))).toBe(3);
    });

    it('换位、守护、告警与短标签可提取；v1 普通伤害不产生 v2 表现字段', () => {
        const swap = battleSwap(ev(20, 'POSITION_SHIFT', {
            unitId: 'p0', swappedWith: 'p1', slot: 5,
        }));
        expect(swap).toEqual({ unitId: 'p0', swappedWith: 'p1', slot: 5 });

        const damage = ev(21, 'DAMAGE', {
            dst: 'e0', guardFor: 'e1', hurtType: 12, warn: '触发次数超限',
        });
        expect(battleGuardFor(damage)).toBe('e1');
        expect(battleEventTag(damage)).toBe('守护');
        expect(battleWarn(damage)).toBe('触发次数超限');

        const normal = ev(22, 'DAMAGE', { dst: 'e0', src: 'p0', value: 1, hpAfter: 99 });
        expect(battleShield(normal)).toBeNull();
        expect(battleEnergy(normal)).toBeNull();
        expect(battleActionBar(normal)).toBeNull();
        expect(battleSwap(normal)).toBeNull();
        expect(battleEventTag(normal)).toBeUndefined();
        expect(battleGuardFor(normal)).toBeUndefined();
        expect(battleWarn(normal)).toBeUndefined();
    });
});
