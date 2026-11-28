import { describe, expect, it } from 'vitest';
import { percentile } from '../assets/scripts/battle/PerfMath';

describe('PerfSampler 分位数（B4）', () => {
    it('P95 取上分位', () => {
        const v = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100
        expect(percentile(v, 0.95)).toBe(96); // floor(100*0.95)=95 → 第 96 个
        expect(percentile([16.7], 0.95)).toBe(16.7);
        expect(percentile([], 0.95)).toBe(0);
    });
});
