/** 名册和候选只加载方图，站位复用头像，详情复用画卷，离线时也必须能认出本人。 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { roleIconPlan, roleDetailPortraitPlan } from '../assets/scripts/core/RoleAssetPlan';
import { GALLERY_ART_IDS } from '../assets/scripts/core/RoleAssetPlan';
import heroes from '../../shared-config/sgcity/hero.json';

const bundles = resolve(__dirname, '../assets/bundles');
const manifest = JSON.parse(readFileSync(join(bundles, 'config/asset-manifest.json'), 'utf8'));
const remote = JSON.parse(readFileSync(join(bundles, 'config/remote-portraits.json'), 'utf8'));

function srcOf(name: string): string {
    return readFileSync(resolve(__dirname, '../assets/scripts/standalone/ui', name + '.ts'), 'utf8');
}

function imageHash(paths: string[]): string {
    for (const path of paths) {
        for (const ext of ['jpg', 'png', 'webp']) {
            const file = join(bundles, 'role', path + '.' + ext);
            if (existsSync(file)) return createHash('sha256').update(readFileSync(file)).digest('hex');
        }
    }
    throw new Error('缺本人素材 ' + paths.join(', '));
}

describe('武将头像与立绘 · 分档', () => {
    it('详情大图和画卷共用取图入口', () => {
        for (const name of ['HeroDetailView', 'portraitGallery']) {
            expect(srcOf(name)).toContain('assetRepo.roleDetailPortraitFrame(');
            expect(srcOf(name)).not.toContain('assetRepo.roleIconFrame(');
        }
    });

    it('名册按页取头像，可打开画卷和带筛选上下文的详情', () => {
        const src = srcOf('HeroRosterView');
        expect(src).toContain('assetRepo.roleIconFrame(');
        expect(src).toContain('showPortraitGallery(');
        expect(src).toContain('rosterContext:');
        expect(src).not.toContain('roleDetailPortraitFrame(');
    });

    it('编队站位与候选用本人头像，技能信息独占右侧', () => {
        const src = srcOf('FormationView');
        expect(src).toContain('this.mountAvatar(frame, hero.heroId, 96, 96)');
        expect(src).toContain('this.mountAvatar(strip, hero.heroId, 44, 44');
        expect(src).toMatch(/private mountAvatar\([^}]*assetRepo\.roleIconFrame\(/);
    });

    it('酒馆候选卡与候选详情用头像，可单独打开画卷', () => {
        const src = srcOf('TavernView');
        expect(src.match(/assetRepo\.roleIconFrame\(/g)).toHaveLength(2);
        expect(src).toContain('showPortraitGallery(');
        expect(src).not.toContain('roleDetailPortraitFrame(');
    });

    it('每张高清立绘都与本人的方图不同，离线包内也能找到本人肖像', () => {
        const checked = new Set<string>();
        for (const hero of heroes) {
            const face = imageHash(roleIconPlan(manifest, hero.artId, hero.id).candidates);
            const detail = imageHash(roleDetailPortraitPlan(hero.artId, hero.id).candidates);
            const hd = remote.entries[hero.id];
            if (hd) {
                expect(hd.sha256).toMatch(/^[0-9a-f]{64}$/);
                expect(hd.sha256, hero.name).not.toBe(face);
                checked.add(hero.id);
            }
            if (GALLERY_ART_IDS.includes(String(hero.artId)) && !hd) {
                expect(detail, hero.name + ' 缺独立的包内立绘').not.toBe(face);
            }
        }
        expect(checked.size).toBeGreaterThanOrEqual(65);
        expect(checked.size).toBe(Object.keys(remote.entries).length);
    });

    it('180 人的首选头像只取本人方图，不回退通用剪影或他人素材', () => {
        expect(heroes).toHaveLength(180);
        const faces = new Set<string>();
        for (const hero of heroes) {
            const [path] = roleIconPlan(manifest, hero.artId, hero.id).candidates;
            expect([hero.artId + '/icon', hero.id + '/portrait'], hero.name).toContain(path);
            faces.add(imageHash([path]));
        }
        expect(faces.size).toBe(heroes.length);
    });

    it('包内不再留按武将 id 建的旧头像文件', () => {
        for (const hero of heroes) {
            if (String(hero.id) === String(hero.artId)) continue;
            expect(existsSync(join(bundles, 'role', hero.id, 'icon.webp')), hero.name).toBe(false);
        }
    });
});
