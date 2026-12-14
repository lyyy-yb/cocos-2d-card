import { describe, expect, it } from 'vitest';
import { interruptBlock, marchWarning } from '../assets/scripts/standalone/ui/actionHints';

describe('行军和打断提示', () => {
    const unit = { alive: true, energy: 200 };
    const skill = { id: 'interrupt', energyCost: 200 };
    it('引擎冷却优先，旧快照使用本地计时', () => {
        expect(interruptBlock({ ...unit, cooldowns: { interrupt: 0 } }, skill, 100)).toBe('');
        expect(interruptBlock({ ...unit, cooldowns: { interrupt: 1 } }, skill, 0)).toBe('冷却中');
        expect(interruptBlock(unit, skill, 1)).toBe('冷却中');
    });
    it('重伤、离场和缺能量不能打断', () => {
        expect(interruptBlock({ ...unit, downed: true }, skill, 0)).toBe('无法行动');
        expect(interruptBlock(undefined, skill, 0)).toBe('无法行动');
        expect(interruptBlock({ ...unit, energy: 199 }, skill, 0)).toBe('能量不足');
    });
    it('允许普通战，伏兵、奇遇或缺粮需要确认', () => {
        expect(marchWarning(2, 2, ['普通战斗'])).toBe('');
        expect(marchWarning(3, 2, [])).toContain('断粮');
        expect(marchWarning(2, 2, ['伏兵遭遇'])).toContain('伏兵');
        expect(marchWarning(2, 2, ['事件抉择'])).toContain('奇遇');
    });
});
