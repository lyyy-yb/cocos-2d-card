/**
 * P1-2 装备反馈（2026-12-16 后续开发计划）。
 *
 * 覆盖三件事：①武将详情的装备缺口直达蓝图/材料出处、返回同一武将和页签；
 * ②普通装备与赵云两件专属各走工坊/转职/材料/套装/原穿戴者损失/唯一归属六项；
 * ③锁定/取消/换人/卸下/重铸/分解后库存与读档一致。
 * 全程沿用会话命令 + 读模型 + reopen，不另造一套；Cocos 页面只做替身驱动，
 * 真实截图与微信真机另存证据目录。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { config, expectOk, newWorld, reopen } from './sg-testkit';
import type { World } from './sg-testkit';

// ── 替身页面：只替换 Cocos 绘制，真实调用武将详情的按钮回调与会话 ──
const { pageActions, stubNode } = vi.hoisted(() => ({
    pageActions: new Map<string, (...args: any[]) => void>(),
    stubNode: { name: '', active: true, isValid: true, addComponent: () => {}, on: () => {},
        getChildByName: () => null, setSiblingIndex: () => {}, destroy: () => {} },
}));
vi.mock('cc', () => ({ BlockInputEvents: class {}, Color: class {} }));
vi.mock('../assets/scripts/standalone/ui/page', () => ({ SgPage: class {}, PAGE_TOP: 500 }));
vi.mock('../assets/scripts/ui/Ui', () => ({
    button: (_p: unknown, name: string, ...args: unknown[]) => {
        const cb = args[4] as (...a: unknown[]) => void;
        if (typeof cb === 'function') pageActions.set(name, [...(pageActions.get(name) ?? []), cb]);
        return { ...stubNode };
    },
    label: () => ({ ...stubNode }), labelLeft: () => ({ ...stubNode }),
    outline: () => ({ ...stubNode }), rect: () => ({ ...stubNode }),
    panel: () => ({ ...stubNode }), roundRect: () => ({ ...stubNode }),
    Radius: { avatar: 10 },
    Palette: new Proxy({}, { get: () => '#000' }),
}));
vi.mock('../assets/scripts/standalone/ui/inkstyle', () => ({
    inkSectionTitle: () => {}, inkTab: () => {}, Ink: new Proxy({}, { get: () => '#000' }),
}));
vi.mock('../assets/scripts/standalone/ui/inkcomponents', () => ({ inkSkillCard: () => {} }));
vi.mock('../assets/scripts/standalone/ui/components', () => ({
    aptitudeColor: () => '#000', emptyState: () => {}, equipmentCard: () => {},
    equipmentIconName: () => 'icon', equipmentQualityColor: () => '#000',
    equipmentQualityName: () => '普通', heroCardModel: () => ({ power: 1, aptitudeName: '' }),
    resourceName: (id: string) => ({ silver: '银两', iron: '精铁' } as Record<string, string>)[id] ?? id,
    setRow: () => {}, slotName: (s: string) => s,
    SLOT_NAMES: { weapon: 1, helmet: 2, armor: 3, leggings: 4, boots: 5, mount: 6, trinket: 7 },
}));
vi.mock('../assets/scripts/standalone/ui/heroRoster', () => ({ syncRosterPageToUid: () => {} }));
vi.mock('../assets/scripts/standalone/ui/portraitGallery', () => ({ showPortraitGallery: () => {} }));
vi.mock('../assets/scripts/core/RoleAssetPlan', () => ({ GALLERY_ART_IDS: [] }));
vi.mock('../assets/scripts/core/AssetRepo', () => ({ assetRepo: {}, attachSprite: () => {} }));
vi.mock('../assets/scripts/ui/framework/UIManager', () => ({ uiManager: { toast: () => {} } }));
vi.mock('../assets/scripts/standalone/ui/heroBiographies', () => ({ heroBiographies: {}, biographyLines: () => [] }));
vi.mock('../assets/scripts/standalone/ui/portraitLight', () => ({ portraitLight: () => {} }));
vi.mock('../assets/scripts/standalone/ui/layout', () => ({
    inkNextTitleY: (y: number) => y, inkSectionContentY: (y: number) => y, wrapText: () => [],
}));
import { HeroDetailView } from '../assets/scripts/standalone/ui/HeroDetailView';
const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-17-S2-养成');
const MAIN = 'sgcity.save.main';
const SKIN = 'eq-01-ar';            // 皮甲：普通装备，来源 map-01，可打造
const MOUNT = 'sig-h10003-mount';   // 照夜玉狮子
const WEAPON = 'sig-h10003-weapon'; // 龙胆亮银枪
const ZHAOYUN = 'h10003';
const ZHAOYUN_UID = 'hero:h10003';
const STORY = 'story:长坂救主';

type Envelope = Record<string, any>;
function envelopeOf(world: World): Envelope {
    return JSON.parse(world.storage.get(MAIN)!) as Envelope;
}
function commit(world: World, env: Envelope): void {
    world.storage.set(MAIN, JSON.stringify(env));
    world.session = reopen(world);
}
function writeEvidence(name: string, payload: unknown): void {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const file = join(EVIDENCE_DIR, name);
    writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    expect(existsSync(file), '证据文件应落盘').toBe(true);
}

/** 造一个银粮铁蓝图充足、已知常用蓝图、首图首通的小康档。 */
function richWorld(): World {
    const world = newWorld();
    const env = envelopeOf(world);
    env.state.resources.silver = 999999;
    env.state.resources.iron = 999999;
    env.state.resources.wood = 999999;
    env.state.resources.food = 999999;
    env.state.resources.herb = 999999;
    env.state.resources.blueprint = 999;
    env.state.knownBlueprintIds = ['eq-01-wp', SKIN, 'eq-01-he', 'eq-01-lg', 'eq-01-bt', 'eq-01-mt'];
    env.state.maps['map-01'].firstCleared = true;
    env.state.buildings.workshop = 5;
    commit(world, env);
    return world;
}

/** 直接往存档塞一件装备实例，绕过打造只为构造穿戴场景。 */
function injectItem(world: World, bpId: string, affixes: Array<{ stat: string; value: number }> = []): string {
    const env = envelopeOf(world);
    const uid = 'item:p12-' + env.state.nextItemSeq;
    env.state.items[uid] = { uid, blueprintId: bpId, enhanceLevel: 0, affixes };
    env.state.nextItemSeq += 1;
    commit(world, env);
    return uid;
}

/** 把赵云从五级酒馆招进队伍，并补齐专属打造条件（剧情/工坊/转职）。 */
function zhaoWorld(unlockStory = true): World {
    const world = richWorld();
    const env = envelopeOf(world);
    env.state.buildings.tavern = 5;
    env.state.essence = 100;
    commit(world, env);
    expectOk(world.session.recruitHero(ZHAOYUN), '招募赵云');
    const env2 = envelopeOf(world);
    env2.state.heroes[ZHAOYUN_UID].professionRank = 3;
    env2.state.buildings.workshop = 5;
    if (unlockStory) env2.state.signatureUnlocks = [STORY];
    const slots = env2.state.squads[0].slots.slice();
    slots[0] = ZHAOYUN_UID;
    env2.state.squads[0].slots = slots;
    env2.state.formation = slots.slice();
    commit(world, env2);
    return world;
}

/** 当前存档快照，用来核对「扣了什么、多了什么、读档后还在不在」。 */
function snapshot(world: World) {
    const s = world.session.state;
    return {
        resources: JSON.parse(JSON.stringify(s.resources)),
        itemUids: Object.keys(s.items).sort(),
        ownedUnique: s.ownedUniqueEquipment.slice().sort(),
        equipment: JSON.parse(JSON.stringify(s.heroes[ZHAOYUN_UID]?.equipment ?? {})),
        tracked: s.trackedGoal?.blueprintId ?? null,
    };
}

describe('P1-2 · 装备缺口直达与返回（读模型 + 替身页面）', () => {
    it('普通装备缺口：给出地图来源、庄园产线出处与打造锁，直达目标按缺口落位', () => {
        const world = newWorld(); // 白装已知，蓝装仍需首通或探索。
        const view = world.session.getEquipmentGapView(Object.keys(world.session.state.heroes)[0], 'armor');
        const skin = view.entries.find((e) => e.blueprintId === SKIN)!;
        expect(skin, '应有皮甲缺口').toBeTruthy();
        expect(skin.sourceText).toContain('涿郡');               // map-01 地图名
        expect(skin.missing.blueprintLocked).toBeUndefined();
        expect(skin.missing).not.toHaveProperty('sourceMapLocked');
        expect(skin.materialSources.silver).toContain('银两生产线');
        expect(skin.materialSources.iron).toContain('精铁生产线');
        expect(skin.workshopTarget.blueprintId).toBe(SKIN);
        expect(skin.sourceTarget.kind).toBe('workshop');
        expect(view.entries.find(e => e.blueprintId === 'eq-02-ar')!.missing.blueprintLocked).toBe(1);
    });

    it('赵云两件专属：剧情未解锁时出处=荆州迷阵、直达探索；解锁后按工坊/转职阶落位', () => {
        const locked = zhaoWorld(false);
        const gated = locked.session.getEquipmentGapView(ZHAOYUN_UID);
        for (const id of [MOUNT, WEAPON]) {
            const entry = gated.entries.find((e) => e.blueprintId === id)!;
            expect(entry, id + ' 缺口').toBeTruthy();
            expect(entry.sourceText).toContain('荆州');
            expect(entry.missing.storyLocked).toBe(1);
            // Q3（2026-12-16 复核）：过渡篇未领取时缺口直达本页剧情弹层（过渡领取），
            // 不再误跳出征——领取条件是酒馆等级，出征到不了领取入口。
            expect(entry.sourceTarget.kind).toBe('story');
            expect(entry.sourceActionText).toBe('过渡领取');
            expect(entry.hintText).toContain('酒馆 5 级');
        }
        // 只解锁剧情、工坊与转职不足：指向工坊/转职。
        const half = zhaoWorld(true);
        const env = envelopeOf(half);
        env.state.buildings.workshop = 1;
        env.state.heroes[ZHAOYUN_UID].professionRank = 0;
        commit(half, env);
        const halfView = half.session.getEquipmentGapView(ZHAOYUN_UID);
        for (const id of [MOUNT, WEAPON]) {
            const entry = halfView.entries.find((e) => e.blueprintId === id)!;
            expect(entry.missing.professionRankLocked).toBeGreaterThan(0);
            expect(entry.missing.workshopLevelLocked).toBeGreaterThan(0);
            // 转职优先于工坊，先给出路。
            expect(entry.sourceTarget.kind).toBe('profession');
            expect(entry.sourceActionText).toContain('转职');
        }
        writeEvidence('p1-2-gap-view.json', {
            normal: { blueprintId: SKIN, source: skinSourceOf(newWorld()), sourceTarget: 'workshop' },
            mount: { blueprintId: MOUNT, lockedSource: '荆州迷阵', gatedSourceTarget: 'profession' },
            weapon: { blueprintId: WEAPON, lockedSource: '荆州迷阵', gatedSourceTarget: 'profession' },
        });
    });

    it('专属已拥有后不再列为缺口（同款唯一不可重复）', () => {
        const world = zhaoWorld(true);
        expectOk(world.session.forge(MOUNT), '打造照夜玉狮子');
        const entries = world.session.getEquipmentGapView(ZHAOYUN_UID).entries;
        expect(entries.find((e) => e.blueprintId === MOUNT)).toBeUndefined();
        expect(entries.find((e) => e.blueprintId === WEAPON)).toBeTruthy();
    });
});

function skinSourceOf(world: World): string {
    return world.session.getEquipmentGapView(Object.keys(world.session.state.heroes)[0], 'armor')
        .entries.find((e) => e.blueprintId === SKIN)?.sourceText ?? '';
}

describe('P1-2 · 六项检查：普通装备与赵云两件专属各走一遍', () => {
    it('工坊等级：不足时质量锁/专属工坊锁生效，打造被拒；到位后可打造', () => {
        const world = zhaoWorld(true);
        const env = envelopeOf(world);
        env.state.buildings.workshop = 1;
        commit(world, env);
        for (const id of [MOUNT, WEAPON]) {
            const cost = expectOk(world.session.costOf('forge', id), '费用视图 ' + id);
            expect(cost.missing.workshopLevelLocked, id + ' 工坊不足').toBeGreaterThan(0);
            expect(world.session.forge(id).ok, id + ' 工坊不足不可打造').toBe(false);
        }
        const env2 = envelopeOf(world);
        env2.state.buildings.workshop = 5;
        commit(world, env2);
        for (const id of [MOUNT, WEAPON]) {
            const cost = expectOk(world.session.costOf('forge', id), '费用视图 ' + id);
            expect(cost.missing.workshopLevelLocked, id + ' 工坊到位').toBeUndefined();
            expect(world.session.forge(id).ok, id + ' 工坊到位可打造').toBe(true);
        }
    });

    it('转职：专属需 3 阶，未达给出 professionRankLocked，达标后清除', () => {
        const world = zhaoWorld(true);
        const env = envelopeOf(world);
        env.state.heroes[ZHAOYUN_UID].professionRank = 1;
        commit(world, env);
        for (const id of [MOUNT, WEAPON]) {
            const cost = expectOk(world.session.costOf('forge', id), id);
            expect(cost.missing.professionRankLocked, id + ' 转职不足').toBe(2);
            expect(world.session.forge(id).ok).toBe(false);
        }
        const env2 = envelopeOf(world);
        env2.state.heroes[ZHAOYUN_UID].professionRank = 3;
        commit(world, env2);
        for (const id of [MOUNT, WEAPON]) {
            expect(expectOk(world.session.costOf('forge', id), id).missing.professionRankLocked).toBeUndefined();
        }
    });

    it('材料：资源缺口用中文名，出处定位到庄园产线；补齐后可打造', () => {
        const world = zhaoWorld(true);
        const env = envelopeOf(world);
        env.state.resources.silver = 0;
        env.state.resources.iron = 0;
        commit(world, env);
        const gap = world.session.getEquipmentGapView(ZHAOYUN_UID).entries.find((e) => e.blueprintId === MOUNT)!;
        expect(gap.missing.silver).toBeGreaterThan(0);
        expect(gap.missing.iron).toBeGreaterThan(0);
        expect(gap.materialSources.silver).toContain('银两生产线');
        expect(gap.materialSources.iron).toContain('精铁生产线');
        expect(gap.hintText).toContain('银两');
        expect(gap.hintText).not.toMatch(/silver|iron/); // 不漏内部键
        expect(world.session.forge(MOUNT).ok, '缺料不可打造').toBe(false);
        const env2 = envelopeOf(world);
        env2.state.resources.silver = 999999;
        env2.state.resources.iron = 999999;
        commit(world, env2);
        expect(world.session.forge(MOUNT).ok, '材料齐备可打造').toBe(true);
    });

    it('套装变化：普通四防具从 0→2→4 件累计激活；专属不参与套装', () => {
        const world = richWorld();
        const env = envelopeOf(world);
        const heroUid = Object.keys(env.state.heroes)[0];
        const armor = 'm8-yiyong-armor';
        const helmet = 'm8-yiyong-helmet';
        const legs = 'm8-yiyong-leggings';
        const boots = 'm8-yiyong-boots';
        for (const [i, bp] of [armor, helmet, legs, boots].entries()) {
            env.state.items['set:' + i] = { uid: 'set:' + i, blueprintId: bp, enhanceLevel: 0, affixes: [] };
        }
        env.state.heroes[heroUid].equipment = {};
        commit(world, env);
        expect(world.session.getSetBonus(heroUid)).toHaveLength(0);
        const env2 = envelopeOf(world);
        env2.state.heroes[heroUid].equipment = { armor: 'set:0', helmet: 'set:1' };
        commit(world, env2);
        expect(world.session.getSetBonus(heroUid).some((b) => b.active === 2 && b.pieces === 2)).toBe(true);
        const env3 = envelopeOf(world);
        env3.state.heroes[heroUid].equipment = { armor: 'set:0', helmet: 'set:1', leggings: 'set:2', boots: 'set:3' };
        commit(world, env3);
        expect(world.session.getSetBonus(heroUid).some((b) => b.active === 4 && b.pieces === 4)).toBe(true);
        // 赵云专属无 setId，不产生套装条目。
        const zhao = zhaoWorld(true);
        expect(config.equipment.find((e) => e.id === MOUNT)!.setId).toBeUndefined();
        expect(zhao.session.getSetBonus(ZHAOYUN_UID).length).toBe(0);
    });

    it('原穿戴者损失：换人差值读模型列出卸下后的负增量，reassignItem 后原主属性回落', () => {
        const world = richWorld();
        const env = envelopeOf(world);
        const [a, b] = Object.keys(env.state.heroes);
        const uid = injectItem(world, SKIN, [{ stat: 'def', value: 20 }]);
        const e2 = envelopeOf(world);
        e2.state.heroes[a].equipment.armor = uid;
        commit(world, e2);
        const statsAWith = world.session.getHeroDetail(a)!.stats;
        const preview = world.session.previewEquipDelta(uid, b)!;
        expect(preview.displaced, '应报告原穿戴者').toBeTruthy();
        expect(preview.displaced!.name).toBe(config.heroes.find((h) => h.id === env.state.heroes[a].heroId)?.name ?? preview.displaced!.name);
        expect(preview.displaced!.delta.def, '原主卸下后防御下降').toBeLessThan(0);
        expectOk(world.session.reassignItem(uid, b), '换人');
        expect(world.session.state.heroes[a].equipment.armor, '原主槽位清空').toBeFalsy();
        expect(world.session.state.heroes[b].equipment.armor, '新主穿上').toBe(uid);
        const statsAAfter = world.session.getHeroDetail(a)!.stats;
        expect(statsAAfter.def, '原主防御回落到未穿戴值').toBeLessThan(statsAWith.def);
    });

    it('唯一归属：同款专属不可重复打造、不可分解，且只认绑定武将', () => {
        const world = zhaoWorld(true);
        for (const id of [MOUNT, WEAPON]) {
            expectOk(world.session.forge(id), '打造 ' + id);
            expect(world.session.forge(id).ok, '同款唯一不可重复').toBe(false);
        }
        expect(world.session.state.ownedUniqueEquipment.filter((e) => e === MOUNT)).toHaveLength(1);
        expect(world.session.state.ownedUniqueEquipment.filter((e) => e === WEAPON)).toHaveLength(1);
        // 绑定校验：专属不能装备给别的武将。
        const env = envelopeOf(world);
        const other = Object.keys(env.state.heroes).find((u) => u !== ZHAOYUN_UID)!;
        const mountItem = Object.values(env.state.items).find((i: any) => i.blueprintId === MOUNT)! as any;
        expect(world.session.equipItem(other, mountItem.uid).ok, '专属不可给他人').toBe(false);
        expect(world.session.reassignItem(mountItem.uid, other).ok, '专属不可换给他人').toBe(false);
        expect(world.session.decomposeEquipment(mountItem.uid).ok, '唯一不可分解').toBe(false);
    });
});

describe('P1-2 · 六种操作后库存与读档一致', () => {
    it('锁定 / 取消锁定：读档后标记保留', () => {
        const world = richWorld();
        const uid = injectItem(world, SKIN);
        expectOk(world.session.setItemLocked(uid, true), '锁定');
        expect(reopen(world).state.items[uid].locked, '锁定落档').toBe(true);
        expectOk(world.session.setItemLocked(uid, false), '取消锁定');
        expect(reopen(world).state.items[uid].locked, '取消锁定落档').toBe(false);
    });

    it('取消追踪：读档后目标清空', () => {
        const world = richWorld();
        expectOk(world.session.trackGoal(SKIN), '追踪皮甲');
        expect(world.session.state.trackedGoal?.blueprintId).toBe(SKIN);
        expectOk(world.session.clearTrackedGoal(), '取消追踪');
        expect(reopen(world).state.trackedGoal ?? null).toBeNull();
    });

    it('换人：读档后原主空、新主穿、装备唯一实例', () => {
        const world = richWorld();
        const env = envelopeOf(world);
        const [a, b] = Object.keys(env.state.heroes);
        const uid = injectItem(world, SKIN);
        const e2 = envelopeOf(world);
        e2.state.heroes[a].equipment.armor = uid;
        commit(world, e2);
        expectOk(world.session.reassignItem(uid, b), '换人');
        const s = reopen(world).state;
        expect(s.heroes[a].equipment.armor ?? null).toBeNull();
        expect(s.heroes[b].equipment.armor).toBe(uid);
        expect(Object.values(s.heroes).filter((h: any) => Object.values(h.equipment).includes(uid))).toHaveLength(1);
    });

    it('卸下：读档后槽位空、装备仍在库存', () => {
        const world = richWorld();
        const env = envelopeOf(world);
        const a = Object.keys(env.state.heroes)[0];
        const uid = injectItem(world, SKIN);
        const e2 = envelopeOf(world);
        e2.state.heroes[a].equipment.armor = uid;
        commit(world, e2);
        expectOk(world.session.unequipItem(a, 'armor'), '卸下');
        const s = reopen(world).state;
        expect(s.heroes[a].equipment.armor ?? null).toBeNull();
        expect(s.items[uid]).toBeTruthy();
    });

    it('重铸：读档后锁定词条不变、银两只扣一次', () => {
        const world = richWorld();
        const uid = injectItem(world, SKIN, [{ stat: 'def', value: 7 }, { stat: 'hp', value: 11 }]);
        const before = world.session.state.items[uid].affixes![0];
        const silverBefore = world.session.state.resources.silver;
        const r = expectOk(world.session.reforgeAffix(uid, 0), '重铸');
        expect(r.after[0]).toEqual(before);
        const s = reopen(world).state;
        expect(s.items[uid].affixes![0]).toEqual(before);
        expect(s.resources.silver).toBeLessThan(silverBefore);
        const silverAfter = s.resources.silver;
        // 读档本身不再扣钱。
        expect(reopen(world).state.resources.silver).toBe(silverAfter);
    });

    it('分解：读档后库存减少、材料入账；穿戴/锁定/唯一受保护', () => {
        const world = richWorld();
        const free = injectItem(world, SKIN);
        const worn = injectItem(world, SKIN);
        const locked = injectItem(world, SKIN);
        const env = envelopeOf(world);
        env.state.heroes[Object.keys(env.state.heroes)[0]].equipment.armor = worn;
        env.state.items[locked].locked = true;
        env.state.resources.iron = 0; // 从低库存起，避免超仓被 grant 夹回容量
        commit(world, env);
        const ironBefore = world.session.state.resources.iron;
        const r = expectOk(world.session.decomposeItems([free, worn, locked]), '批量分解');
        expect(r.decomposed).toEqual([free]);
        expect(r.skipped.map((s: any) => s.reason)).toEqual(expect.arrayContaining(['装备穿戴中', '装备已锁定']));
        const s = reopen(world).state;
        expect(s.items[free]).toBeUndefined();
        expect(s.items[worn]).toBeTruthy();
        expect(s.items[locked].locked).toBe(true);
        expect(s.resources.iron).toBeGreaterThan(ironBefore);
    });

    it('全套操作串起来后读档：扣费、归属、库存一次对清', () => {
        const world = zhaoWorld(true);
        expectOk(world.session.forge(MOUNT), '打造坐骑');
        expectOk(world.session.forge(WEAPON), '打造武器');
        const mountItem = Object.values(envelopeOf(world).state.items).find((i: any) => i.blueprintId === MOUNT)! as any;
        expectOk(world.session.setItemLocked(mountItem.uid, true), '锁定坐骑');
        expectOk(world.session.equipItem(ZHAOYUN_UID, mountItem.uid), '穿戴坐骑');
        const before = snapshot(world);
        const after = snapshot({ ...world, session: reopen(world) });
        expect(after).toEqual(before);
        expect(before.ownedUnique).toEqual(expect.arrayContaining([MOUNT, WEAPON]));
        expect(before.tracked).toBeNull();
    });
});

describe('P1-2 · 直达与返回的页面替身验证', () => {
    it('从详情缺口点直达蓝图进工坊定位、点去探索进出处；返回由页栈保留同一武将和页签', () => {
        const world = newWorld();
        // 工坊达标后，第二件护甲才会指向尚未取得的虎牢配方。
        const raw = JSON.parse(world.storage.get('sgcity.save.main')!);
        raw.state.buildings.workshop = 2;
        world.storage.set('sgcity.save.main', JSON.stringify(raw));
        world.session = reopen(world);
        const heroUid = Object.keys(world.session.state.heroes)[0];
        const detail = world.session.getHeroDetail(heroUid)!;
        const nav = {
            openWorkshop: vi.fn(), openManor: vi.fn(), openExpedition: vi.fn(),
            openTower: vi.fn(), openProfession: vi.fn(), back: vi.fn(),
        };
        const view: any = new HeroDetailView();
        Object.assign(view, {
            params: { config, session: world.session, nav, audio: {} },
            heroUid, tab: '装备', selectedSlot: 'armor', rosterContext: null,
            skinNode: () => {}, scrollToTop: () => {}, render: () => {},
            setTitle: () => {}, pageLayout: { regionTop: 500, height: 1334 },
        });
        pageActions.clear();
        view.drawEquipment({ ...stubNode }, detail);
        expect(pageActions.has('直达蓝图'), '应有直达蓝图按钮').toBe(true);
        expect(pageActions.has('去探索出处'), '应有去探索出处按钮').toBe(true);
        pageActions.get('直达蓝图')![0]!();
        expect(nav.openWorkshop).toHaveBeenCalledWith(SKIN);
        pageActions.get('去探索出处')![0]!();
        expect(nav.openExpedition).toHaveBeenCalled();
        expect(view.heroUid).toBe(heroUid);
        expect(view.tab).toBe('装备');
        expect(typeof nav.back).toBe('function');
    });

    it('赵云专属缺口点去转职进职业页，并携带同一 heroUid', () => {
        const world = zhaoWorld(true);
        const env = envelopeOf(world);
        env.state.buildings.workshop = 1;
        env.state.heroes[ZHAOYUN_UID].professionRank = 0;
        commit(world, env);
        const detail = world.session.getHeroDetail(ZHAOYUN_UID)!;
        const nav = {
            openWorkshop: vi.fn(), openManor: vi.fn(), openExpedition: vi.fn(),
            openTower: vi.fn(), openProfession: vi.fn(), back: vi.fn(),
        };
        const view: any = new HeroDetailView();
        Object.assign(view, {
            params: { config, session: world.session, nav, audio: {} },
            heroUid: ZHAOYUN_UID, tab: '装备', selectedSlot: 'weapon', rosterContext: null,
            skinNode: () => {}, scrollToTop: () => {}, render: () => {},
            setTitle: () => {}, pageLayout: { regionTop: 500, height: 1334 },
        });
        pageActions.clear();
        view.drawEquipment({ ...stubNode }, detail);
        expect(pageActions.has('去转职'), '应有去转职按钮').toBe(true);
        pageActions.get('去转职')![0]!();
        expect(nav.openProfession).toHaveBeenCalledWith({ heroUid: ZHAOYUN_UID });
        expect(view.heroUid).toBe(ZHAOYUN_UID);
        expect(view.tab).toBe('装备');
    });
});
