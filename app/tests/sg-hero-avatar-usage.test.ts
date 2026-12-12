/**
 * 武将头像（脸）与立绘（全身）必须分档使用（回归防护）。
 *
 * <p>2026-12-12 用户指出：武将头像和立绘不该是同一张图，头像只要脸。
 * 暖墨改造那轮把列表、候选这些「头像位」也换成了全身立绘，缩到 38~116 见方
 * 后只剩几个像素的脸；而旧头像（icon 槽）又是另一次出图画的另一个人，
 * 直接拿回来顶替也对不上立绘。
 *
 * <p>口径：icon 槽 = 头像（脸特写，方图），figure 槽 = 立绘（全身，2:3）。
 * 列表 / 候选 / 战斗头像条用 icon；详情页大图、武将页主图、编队站位卡用 figure。
 */
import { existsSync, readFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { roleIconPlan } from '../assets/scripts/core/RoleAssetPlan';

const UI_DIR = resolve(__dirname, '../assets/scripts/standalone/ui');
const ROOT = resolve(__dirname, '../..');

function srcOf(name: string): string {
    return readFileSync(join(UI_DIR, name), 'utf8');
}

describe('武将头像与立绘 · 分档', () => {
    it('详情页大图用立绘，不用头像', () => {
        const src = srcOf('HeroDetailView.ts');
        expect(src.includes('roleFigureFrame')).toBe(true);
        expect(src.includes('roleIconFrame')).toBe(false);
    });

    it('武将页：上方主图用立绘，格子用头像', () => {
        const src = srcOf('HeroRosterView.ts');
        expect(src.includes('roleFigureFrame')).toBe(true);
        expect(src.includes('roleIconFrame')).toBe(true);
    });

    it('编队页：站位卡用立绘，候选行用头像', () => {
        const src = srcOf('FormationView.ts');
        expect(src.includes('roleFigureFrame')).toBe(true);
        expect(src.includes('roleIconFrame')).toBe(true);
    });

    it('酒馆页：候选卡与候选详情都是头像位', () => {
        const src = srcOf('TavernView.ts');
        expect(src.includes('roleIconFrame')).toBe(true);
        expect(src.includes('roleFigureFrame')).toBe(false);
    });

    it('清单里头像与立绘是两张不同的图（sha256 不同）', () => {
        const manifest = JSON.parse(readFileSync(join(ROOT, 'doc', 'assets', 'asset-manifest.json'), 'utf8'));
        const roles = manifest.roles ?? {};
        const heroes = JSON.parse(readFileSync(join(ROOT, 'shared-config', 'sgcity', 'hero.json'), 'utf8'));
        const list = Array.isArray(heroes) ? heroes : (heroes.heroes ?? []);
        let checked = 0;
        for (const hero of list) {
            const artId = String(hero.artId ?? hero.id);
            const entry = roles[artId];
            if (!entry || !entry.iconSha256 || !entry.figureSha256) continue;
            expect(entry.iconSha256, artId + ' 的头像与立绘是同一张图').not.toBe(entry.figureSha256);
            checked += 1;
        }
        expect(checked, '清单里能对上的武将太少').toBeGreaterThan(100);
    });

    it('每个武将的头像都取到按 artId 装的脸（不落旧像素小人图）', () => {
        // 清单里武将有两套键（武将 id / artId），运行时先查武将 id 键。
        // 那一键若还指着旧的 96x96 像素小人图，新装的脸就等于没装。
        const manifest = JSON.parse(readFileSync(
            join(ROOT, 'app', 'assets', 'bundles', 'config', 'asset-manifest.json'), 'utf8'));
        const heroes = JSON.parse(readFileSync(join(ROOT, 'shared-config', 'sgcity', 'hero.json'), 'utf8'));
        const list = Array.isArray(heroes) ? heroes : (heroes.heroes ?? []);
        const bad: string[] = [];
        for (const hero of list) {
            const artId = String(hero.artId ?? hero.id);
            const plan = roleIconPlan(manifest, artId, String(hero.id));
            const first = plan.candidates[0] ?? '';
            if (!first.startsWith(artId + '/icon')) bad.push(String(hero.id) + ' -> ' + first);
        }
        expect(bad, '有武将的头像还在走旧小人图而不是新脸').toEqual([]);
    });

    it('包内不再留按武将 id 建的旧头像文件', () => {
        const roleDir = join(ROOT, 'app', 'assets', 'bundles', 'role');
        const heroes = JSON.parse(readFileSync(join(ROOT, 'shared-config', 'sgcity', 'hero.json'), 'utf8'));
        const list = Array.isArray(heroes) ? heroes : (heroes.heroes ?? []);
        const leftovers: string[] = [];
        for (const hero of list) {
            const heroId = String(hero.id);
            const artId = String(hero.artId ?? hero.id);
            if (heroId === artId) continue;
            if (existsSync(join(roleDir, heroId, 'icon.webp'))) leftovers.push(heroId);
        }
        expect(leftovers, '旧像素小人图还在包里（装包脚本应清掉）').toEqual([]);
    });
});
