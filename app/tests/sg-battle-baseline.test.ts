import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BattleInit, TimedCommand } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';

interface Sample {
    name: string;
    description: string;
    init: BattleInit;
    commands: TimedCommand[];
    expected: { summary: unknown; checksum: number };
}

const DIR = resolve(process.cwd(), '..', 'lab', 'fixtures', 'sgcity', 'battle');

describe('sgcity 战斗基线样本', () => {
    it('样本重跑后 summary 与 checksum 不变', () => {
        const files = readdirSync(DIR).filter((name) => name.startsWith('case-') && name.endsWith('.json'));
        expect(files.length).toBeGreaterThan(0);
        for (const file of files) {
            const sample = JSON.parse(readFileSync(resolve(DIR, file), 'utf8')) as Sample;
            const run = battleEngine.simulate(sample.init, sample.commands);
            expect(run.summary, sample.name).toEqual(sample.expected.summary);
            expect(run.summary.checksum, sample.name).toBe(sample.expected.checksum);
        }
    });
});
