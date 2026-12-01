import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';
import { makePerfScenario } from './sg-battle-fixtures';

interface PerfBaseline {
    medianMs: number;
    p95Ms: number;
    units: number;
    ticks: number;
}

const BASELINE_PATH = resolve(process.cwd(), '..', 'lab', 'fixtures', 'sgcity', 'battle', 'perf-baseline.json');

function percentile(sorted: readonly number[], p: number): number {
    if (sorted.length === 0) {
        return 0;
    }
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
    return sorted[index];
}

describe('sgcity 战斗性能', () => {
    // 取 9 个样本里的**最小值**做判据，而不是中位数或 p95：
    // 这条用例是回归保护（算法不许退化），墙钟时间不是代码性质。
    // 机器同时跑构建时中位数可以翻几倍，实测连跑 3 次就红 2 次；最小值只被最干净的那一次决定，
    // 真出现 10 倍退化照样红。
    it('8 单位 1800 tick 的耗时不超过基线的 3 倍', () => {
        const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as PerfBaseline;
        expect(baseline.units).toBe(8);
        expect(baseline.ticks).toBe(1800);
        const init = makePerfScenario(11, baseline.ticks);
        const samples: number[] = [];
        for (let i = 0; i < 9; i++) {
            const started = performance.now();
            const run = battleEngine.simulate(init);
            samples.push(performance.now() - started);
            expect(run.summary.ticks).toBe(baseline.ticks);
        }
        samples.sort((a, b) => a - b);
        const best = percentile(samples, 1 / samples.length);
        expect(best).toBeLessThanOrEqual(baseline.medianMs * 3);
    });
});
