import { describe, expect, it } from 'vitest';
import { biographyLines, heroBiographies } from '../assets/scripts/standalone/ui/heroBiographies';
import { config } from './sg-testkit';

describe('武将列传', () => {
    it('每个武将主键恰有一篇独立小传，并标明资料口径', () => {
        expect(Object.keys(heroBiographies).sort()).toEqual(config.heroes.map(h => h.id).sort());
        expect(new Set(Object.values(heroBiographies)).size).toBe(config.heroes.length);
        for (const hero of config.heroes) {
            const text = heroBiographies[hero.id];
            expect(text.length, hero.name).toBeGreaterThanOrEqual(60);
            expect(text.length, hero.name).toBeLessThanOrEqual(200);
            expect(text.match(/按《演义》，|据史传，/g)?.length, hero.name + ' 应标明资料口径').toBe(1);
            expect(text, hero.name + ' 不应含资料占位文本')
                .not.toMatch(/暂无资料|暂无相关记载|无资料|重定向|可以指|可能指/);
            const clauses = text.split('。').filter(Boolean);
            expect(new Set(clauses).size, hero.name + ' 不应有重复句子').toBe(clauses.length);
        }
    });

    it('小传分行完整、每行不超过画幅，标点不落到行首', () => {
        for (const text of Object.values(heroBiographies)) {
            const lines = biographyLines(text);
            expect(lines.join('')).toBe(text);
            expect(lines.length).toBeGreaterThanOrEqual(3);
            for (const line of lines) {
                expect(line.length).toBeLessThanOrEqual(23);
                expect(line).not.toMatch(/^[，。！？、；：]/);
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
