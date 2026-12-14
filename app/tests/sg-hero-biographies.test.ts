import { describe, expect, it } from 'vitest';
import { biographyLines, heroBiographies } from '../assets/scripts/standalone/ui/heroBiographies';
import { config } from './sg-testkit';

describe('武将列传', () => {
    it('每个武将主键恰有一篇独立小传', () => {
        expect(Object.keys(heroBiographies).sort()).toEqual(config.heroes.map(h => h.id).sort());
        expect(new Set(Object.values(heroBiographies)).size).toBe(config.heroes.length);
        for (const hero of config.heroes) {
            expect(heroBiographies[hero.id].length, hero.name).toBeGreaterThanOrEqual(30);
        }
    });

    it('小传分行完整、每行不超过画幅，标点不落到行首', () => {
        for (const text of Object.values(heroBiographies)) {
            const lines = biographyLines(text);
            expect(lines.join('')).toBe(text);
            for (const line of lines) {
                expect(line.length).toBeLessThanOrEqual(23);
                expect(line).not.toMatch(/^[，。！？、]/);
            }
        }
    });

    it('立绘编号和旧主键不同的武将不会串传', () => {
        for (const [name, story] of [['关羽', '挂印'], ['赵云', '长坂'], ['小乔', '琴弦'], ['周仓', '赤兔']]) {
            const hero = config.heroes.find(h => h.name === name)!;
            expect(heroBiographies[hero.id]).toContain(story);
        }
    });
});
