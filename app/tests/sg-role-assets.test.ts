/**
 * F06：武将素材映射清点与回归门禁。
 *
 * <p>做三件事：
 * 1. 按运行时同一套规则（core/RoleAssets.ts）算出每个武将在各入口会取哪张图；
 * 2. 核对包内文件真的存在，并校验解析到的不是别人的图（身份错配）；
 * 3. 把全量清单写到 doc/assets/role-asset-inventory.md（人看的版本）。
 *
 * <p>缺图不算失败：缺图时页面保留可辨身份的占位（名字首字 + 阵营色），
 * 这是设计口径。但「首发五将缺图」和「解析到别人的图」必须失败。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import {
    GALLERY_ART_IDS,
    RECRUIT_PORTRAIT_ART_IDS,
    roleBattlePlan,
    roleCardPlan,
    roleDetailPortraitPlan,
    roleIconPlan,
    rolePortraitPlan,
    roleRecruitPortraitPlan,
} from '../assets/scripts/core/RoleAssetPlan';
import heroRows from '../../shared-config/sgcity/hero.json';
import balanceRows from '../../shared-config/sgcity/balance.json';

const APP = resolve(__dirname, '..');
const ROOT = resolve(APP, '..');
const ROLE_DIR = join(APP, 'assets', 'bundles', 'role');
const MANIFEST_PATH = join(APP, 'assets', 'bundles', 'config', 'asset-manifest.json');
const REMOTE_PATH = join(APP, 'assets', 'bundles', 'config', 'remote-portraits.json');
const OUT_PATH = join(ROOT, 'doc', 'assets', 'role-asset-inventory.md');
const EXTS = ['.png', '.webp', '.jpg', '.jpeg'];

interface HeroRow {
    id: string;
    name: string;
    artId: string | number;
    acquire: string;
}

interface Hit {
    /** 包内相对路径，如 role/10008/icon.webp */
    file: string;
    /** 目录名（武将 id 或 artId） */
    dir: string;
    /** true = 落到通用兜底（剪影），不是本人素材 */
    fallback: boolean;
}

function fileExists(bundlePath: string): string | null {
    const parts = bundlePath.split('/');
    const name = parts.pop() as string;
    const dir = join(ROLE_DIR, ...parts);
    if (!existsSync(dir)) return null;
    for (const ext of EXTS) {
        const full = join(dir, name + ext);
        if (existsSync(full)) return relative(ROLE_DIR, full).replace(/\\/g, '/');
    }
    return null;
}

/** 按计划找到第一张真实存在的图。 */
function resolvePlan(plan: { candidates: string[]; fallback: string | null }): Hit | null {
    for (const candidate of plan.candidates) {
        const file = fileExists(candidate);
        if (file) return { file, dir: candidate.split('/')[0], fallback: false };
    }
    if (plan.fallback !== null) {
        const file = fileExists(plan.fallback);
        if (file) return { file, dir: plan.fallback.split('/')[0], fallback: true };
    }
    return null;
}

const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
const remoteEntries = JSON.parse(readFileSync(REMOTE_PATH, 'utf8')).entries as Record<string, { path: string }>;
const heroes = heroRows as unknown as HeroRow[];
const balance = (balanceRows as unknown as Array<{ id: string; initialHeroIds: string[] }>);
const initialIds = new Set(balance.find((b) => b.id === 'global')?.initialHeroIds ?? []);

interface Row {
    hero: HeroRow;
    initial: boolean;
    icon: Hit | null;
    portrait: Hit | null;
    card: Hit | null;
    battle: Hit | null;
    recruit: Hit | null;
    detail: Hit | null;
    mismatch: string[];
}

function buildRows(): Row[] {
    return heroes.map((h) => {
        const artId = String(h.artId);
        const icon = resolvePlan(roleIconPlan(manifest, artId, h.id));
        const portrait = resolvePlan(rolePortraitPlan(manifest, artId, h.id));
        const card = resolvePlan(roleCardPlan(manifest, artId, h.id));
        const battle = resolvePlan(roleBattlePlan(manifest, artId, h.id));
        const recruit = resolvePlan(roleRecruitPortraitPlan(artId, h.id));
        const detail = resolvePlan(roleDetailPortraitPlan(artId, h.id));
        const own = new Set([String(h.id), artId]);
        const mismatch: string[] = [];
        const pairs: Array<[string, Hit | null]> = [
            ['头像', icon], ['战斗头像', portrait], ['卡面', card],
            ['战斗立绘', battle], ['酒馆肖像', recruit], ['详情肖像', detail],
        ];
        for (const [name, hit] of pairs) {
            if (!hit || hit.fallback) continue;
            const allowed = name === '酒馆肖像'
                ? (own.has(hit.dir) || RECRUIT_PORTRAIT_ART_IDS.includes(hit.dir))
                : own.has(hit.dir);
            if (!allowed) mismatch.push(name + '→' + hit.file);
        }
        return { hero: h, initial: initialIds.has(h.id), icon, portrait, card, battle, recruit, detail, mismatch };
    });
}

function cell(hit: Hit | null): string {
    if (!hit) return '占位';
    if (hit.fallback) return '通用剪影';
    return hit.file;
}

function writeInventory(rows: Row[]): void {
    const count = (key: 'icon' | 'portrait' | 'card' | 'battle' | 'detail' | 'recruit') => rows.filter((r) => r[key] && !r[key].fallback).length;
    const missing = (key: 'icon' | 'portrait' | 'card' | 'battle' | 'detail' | 'recruit') => rows.filter((r) => !r[key]).length;
    const fallback = (key: 'icon' | 'portrait' | 'card' | 'battle' | 'detail' | 'recruit') => rows.filter((r) => r[key] && r[key].fallback).length;
    const lines: string[] = [];
    lines.push('# 武将素材映射清单（F06 自动生成）');
    lines.push('');
    lines.push('> 由 `app/tests/sg-role-assets.test.ts` 生成（`npm run check:role-assets`）。');
    lines.push('> 取材规则与运行时共用 `app/assets/scripts/core/RoleAssetPlan.ts`，清点不会和运行时各说各话。');
    lines.push('> 包内目录：`app/assets/bundles/role/<武将 id 或 artId>/<槽位>.<png|webp>`。');
    lines.push('');
    lines.push('## 一、汇总');
    lines.push('');
    lines.push('| 入口 | 本人素材 | 通用剪影 | 缺（退占位） |');
    lines.push('|---|---|---|---|');
    lines.push('| 头像（编队/酒馆卡/战斗头像条） | ' + count('icon') + ' | ' + fallback('icon') + ' | ' + missing('icon') + ' |');
    lines.push('| 战斗头像 | ' + count('portrait') + ' | ' + fallback('portrait') + ' | ' + missing('portrait') + ' |');
    lines.push('| 卡面 | ' + count('card') + ' | ' + fallback('card') + ' | ' + missing('card') + ' |');
    lines.push('| 战斗立绘 | ' + count('battle') + ' | ' + fallback('battle') + ' | ' + missing('battle') + ' |');
    lines.push('| 详情肖像 | ' + count('detail') + ' | ' + fallback('detail') + ' | ' + missing('detail') + ' |');
    lines.push('| 酒馆肖像 | ' + count('recruit') + ' | 0 | ' + missing('recruit') + '（名字首字占位） |');
    lines.push('');
    lines.push('「缺」不等于白屏：缺图时页面保留可辨身份的占位（名字首字 + 阵营色）。');
    lines.push('');
    lines.push('## 二、首发五将（教程必须人脸可辨）');
    lines.push('');
    lines.push('| 武将 | ID | artId | 头像 | 战斗头像 | 酒馆肖像 | 详情肖像 |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const r of rows.filter((x) => x.initial)) {
        lines.push('| ' + r.hero.name + ' | ' + r.hero.id + ' | ' + r.hero.artId + ' | '
            + cell(r.icon) + ' | ' + cell(r.portrait) + ' | ' + cell(r.recruit) + ' | ' + cell(r.detail) + ' |');
    }
    lines.push('');
    lines.push('## 三、逐人清单');
    lines.push('');
    lines.push('| ID | 姓名 | artId | 身份 | 头像 | 卡面 | 战斗立绘 | 酒馆肖像 | 详情肖像 | 备注 |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|');
    for (const r of rows) {
        const note = r.mismatch.length > 0 ? '身份错配：' + r.mismatch.join('、') : '';
        lines.push('| ' + r.hero.id + ' | ' + r.hero.name + ' | ' + r.hero.artId + ' | '
            + (r.initial ? '首发' : r.hero.acquire) + ' | ' + cell(r.icon) + ' | ' + cell(r.card) + ' | '
            + cell(r.battle) + ' | ' + cell(r.recruit) + ' | ' + cell(r.detail) + ' | ' + note + ' |');
    }
    lines.push('');
    mkdirSync(dirname(OUT_PATH), { recursive: true });
    writeFileSync(OUT_PATH, lines.join('\n'), 'utf8');
}

describe('F06 · 取材规则（运行时顺序）', () => {
    // 这几条锁的是运行时真正会按什么顺序找图：AssetRepo 改用 RoleAssetPlan 后，
    // 「头像 → 卡面 → 战斗头像 → 酒馆肖像 → 详情肖像 → 战斗立绘」的顺序不能变。
    const m = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));

    it('头像：优先按武将 id 查清单，退回 artId', () => {
        expect(roleIconPlan(m, '10008', 'H001').candidates).toEqual(['10008/icon']);
        expect(roleIconPlan(m, '10008', 'H001').fallback).toBe('_fallback/icon');
    });

    it('战斗头像：小图优先，再卡面，最后通用剪影', () => {
        const plan = rolePortraitPlan(m, '10008', 'H001');
        expect(plan.candidates).toEqual(['10008/icon', '10008/card']);
        expect(plan.fallback).toBe('_fallback/icon');
    });

    it('卡面：画卷优先，再卡面和头像', () => {
        expect(roleCardPlan(m, '10008', 'H001').candidates).toEqual(['10008/detail', '10008/card', '10008/icon']);
        expect(roleCardPlan(m, '10008', 'H001').fallback).toBe('_fallback/card');
    });

    it('酒馆肖像：先本人 portrait，名单内的 artId 才退 icon，没有兜底', () => {
        expect(roleRecruitPortraitPlan('10008', 'H001').candidates).toEqual(['H001/portrait', '10008/icon']);
        expect(roleRecruitPortraitPlan('10008', 'H001').fallback).toBeNull();
        expect(roleRecruitPortraitPlan('4', 'H004').candidates).toEqual(['H004/portrait']);
    });

    it('详情肖像：本人 detail，再退酒馆那一档', () => {
        expect(roleDetailPortraitPlan('10001', 'h10001').candidates).toEqual([
            '10001/detail', 'h10001/portrait', '10001/icon',
        ]);
        expect(roleDetailPortraitPlan('10001', 'h10001').fallback).toBeNull();
    });

    it('战斗立绘：按清单取 battle 槽位，退通用剪影', () => {
        expect(roleBattlePlan(m, '10001', 'h10001').candidates).toEqual(['10001/battle']);
        expect(roleBattlePlan(m, '10001', 'h10001').fallback).toBe('_fallback/battle');
    });
});

describe('F06 · 武将素材映射清点', () => {
    it('首发五将在每个入口都有本人素材', () => {
        const rows = buildRows();
        const initial = rows.filter((r) => r.initial);
        expect(initial.length, '首发名单读不到，配置表可能改了').toBe(5);
        for (const r of initial) {
            expect(r.icon, r.hero.name + ' 缺头像').not.toBeNull();
            expect(r.icon?.fallback, r.hero.name + ' 的头像落到了通用剪影').toBe(false);
            expect(r.recruit, r.hero.name + ' 酒馆没有本人肖像').not.toBeNull();
        }
    });

    it('没有任何武将的入口解析到别人的素材', () => {
        const rows = buildRows();
        const bad = rows.filter((r) => r.mismatch.length > 0);
        expect(bad.map((r) => r.hero.id + ' ' + r.hero.name + '：' + r.mismatch.join('、')),
            '有武将显示了别人的图').toEqual([]);
    });

    it('每名武将的列表、卡面、战斗头像、酒馆与详情都能加载本人素材', () => {
        const missing = buildRows().filter(row =>
            [row.icon, row.card, row.portrait, row.recruit, row.detail].some(slot => !slot || slot.fallback));
        expect(missing.map(row => row.hero.name)).toEqual([]);
    });

    it('画卷和武将详情指向同一张竖图，战斗和编队使用独立方图', () => {
        const gallery = buildRows().filter(row => GALLERY_ART_IDS.includes(String(row.hero.artId)));
        expect(gallery.length).toBe(GALLERY_ART_IDS.length);
        expect(gallery.filter(row => !row.detail?.file?.endsWith('/detail.jpg')).map(row => row.hero.id).sort())
            .toEqual(Object.keys(remoteEntries).sort());
        expect(new Set(gallery.map(row => row.detail?.file)).size).toBe(gallery.length);
        for (const row of gallery) {
            if (row.detail?.file?.endsWith('/detail.jpg')) {
                // 包内就有高清竖图：画卷与详情用同一张大图，列表与战斗用独立方图。
                expect(row.card?.file).toBe(row.detail?.file);
                expect(row.icon?.file).toBe(row.portrait?.file);
                expect(row.icon?.file).toBe(row.recruit?.file);
                expect(row.icon?.file).not.toBe(row.detail?.file);
                continue;
            }
            // 高清只在服务器上（口径见 doc/contracts/sgcity-seams.md「2026-12-15 远程高清立绘」）：
            // 离线时所有入口落回同一张 192×192 基础画像，在线时画卷与详情取远程同一张高清。
            expect(row.detail?.file, row.hero.name + ' 离线没有基础画像兜底').toBe(row.icon?.file);
            expect(row.card?.file).toBe(row.icon?.file);
            const entry = remoteEntries[row.hero.id];
            expect(entry, row.hero.name + ' 画卷里但远程清单没有登记高清').toBeTruthy();
            expect(entry.path).toBe('role/' + row.hero.id + '/detail.jpg');
        }
    });

    it('生成素材映射清单', () => {
        const rows = buildRows();
        writeInventory(rows);
        expect(existsSync(OUT_PATH), '清单没写出来').toBe(true);
        console.log('[F06·素材清点] 武将 ' + rows.length
            + ' / 头像本人素材 ' + rows.filter((r) => r.icon && !r.icon.fallback).length
            + ' / 酒馆有肖像 ' + rows.filter((r) => r.recruit).length
            + ' / 清单 ' + relative(ROOT, OUT_PATH));
    });
});
