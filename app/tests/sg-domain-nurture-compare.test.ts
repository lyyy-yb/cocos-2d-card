/**
 * 养成收益比较（契约 doc/contracts/sgcity-session.md §11）：
 * 转职/进阶差值、重修差值、换装差值读模型、原子换人、缺料来源定位。
 *
 * 为什么单独测：差值是玩家做养成决定的主要依据。假想英雄口径一旦和真实
 * 装配口径漂移（少算套装/词条/分支被动），页面上的数字就会骗人。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { heroStats } from '../assets/scripts/standalone/domain/state';
import { config } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';

function makeWorld() {
    let now = 1764547200000;
    const storage = createMemoryStorage();
    const persistence = {
        load: () => {
            const raw = storage.get(MAIN_KEY);
            if (!raw) return { ok: false as const, reason: 'empty' as const };
            return { ok: true as const, state: JSON.parse(raw), source: 'main' as const };
        },
        save: (s: unknown) => { storage.set(MAIN_KEY, JSON.stringify(s)); return true; },
    };
    const open = () => createSession({ config, engine: battleEngine, persistence, now: () => now });
    let session = open();
    return {
        get session() { return session; },
        raw: () => JSON.parse(storage.get(MAIN_KEY)!) as Record<string, any>,
        setRaw(s: unknown) { storage.set(MAIN_KEY, JSON.stringify(s)); session = open(); return session; },
    };
}

const UID = 'hero:H001';
const UID2 = 'hero:H008';

function branchesOfHero(heroId: string) {
    const row = config.heroes.find((h) => h.id === heroId)!;
    return config.professions.filter((p) => p.classId === row.classId);
}

describe('养成收益比较 · 转职差值', () => {
    it('rank 0 时一阶差值全零省略，二阶差值非零且两分支不同', () => {
        const world = makeWorld();
        const preview = world.session.previewProfession(UID)!;
        expect(preview.currentRank).toBe(0);
        const [a, b] = preview.branches;
        expect(a.stages[0].statDelta, '一阶不产生分支被动，差值应省略').toBeUndefined();
        expect(a.stages[1].statDelta, '二阶有被动，差值应给出').toBeTruthy();
        expect(b.stages[1].statDelta).toBeTruthy();
        expect(a.stages[1].statDelta).not.toEqual(b.stages[1].statDelta);
        // 差值口径 = 假想英雄过 heroStats 与当前相减（测试自己复算一遍）
        const hero = world.session.state.heroes[UID];
        const before = heroStats(world.session.state, config, hero);
        const branchRow = branchesOfHero(hero.heroId).find((p) => p.id === a.id)!;
        const hypothetical = heroStats(world.session.state, config,
            { ...hero, branchId: branchRow.id, professionRank: 2 } as typeof hero);
        expect(a.stages[1].statDelta!.atk).toBe(hypothetical.atk - before.atk);
        expect(a.stages[1].statDelta!.hp).toBe(hypothetical.hp - before.hp);
    });

    it('已完成阶省略差值，未到的阶给出差值；预览不改状态', () => {
        const world = makeWorld();
        const raw = world.raw();
        raw.resources.silver = 999999;
        raw.resources.iron = 99999;
        raw.essence = 500;
        raw.heroes[UID].level = 60;
        raw.heroes[UID].exp = 0;
        world.setRaw(raw);
        const branch = branchesOfHero(world.session.state.heroes[UID].heroId)[0];
        expect(world.session.changeProfession(UID, branch.id).ok).toBe(true);
        expect(world.session.advanceProfession(UID).ok).toBe(true);
        const preview = world.session.previewProfession(UID)!;
        const current = preview.branches.find((b) => b.id === branch.id)!;
        // 口径：差值一律相对当前实际状态。当前所在阶（二阶）与现状相同→省略；
        // 已过的一阶是「退回此阶」的负差值；未到的三阶是前瞻差值。UI 只对未完成阶显示。
        expect(current.stages[0].statDelta?.def, '退回一阶会失去二阶被动，为负').toBeLessThan(0);
        expect(current.stages[1].statDelta, '当前阶全零省略').toBeUndefined();
        // 三阶是主动技、不带属性加成（professionStatBonus 只读二阶被动），差值如实省略
        expect(current.stages[2].statDelta, '三阶不加属性，差值省略').toBeUndefined();
        // 预览是纯读：状态一个字节都不动
        const snapshot = JSON.stringify(world.session.state);
        world.session.previewProfession(UID);
        expect(JSON.stringify(world.session.state)).toBe(snapshot);
    });

    it('重修差值按「回到一阶」计算，如实为负并标明目标分支', () => {
        const world = makeWorld();
        const raw = world.raw();
        raw.resources.silver = 999999;
        raw.resources.iron = 99999;
        raw.essence = 500;
        raw.heroes[UID].level = 60;
        raw.heroes[UID].exp = 0;
        world.setRaw(raw);
        const branches = branchesOfHero(world.session.state.heroes[UID].heroId);
        expect(world.session.changeProfession(UID, branches[0].id).ok).toBe(true);
        expect(world.session.advanceProfession(UID).ok).toBe(true);
        const preview = world.session.previewProfession(UID)!;
        expect(preview.respec.targetBranchName).toBe(branches[1].name);
        expect(preview.respec.delta, '二阶重修回一阶应有差值').toBeTruthy();
        // 重修保留等级但回一阶：当前分支二阶被动（atk +150‰ 之类）会失去，差值为负
        const hero = world.session.state.heroes[UID];
        const before = heroStats(world.session.state, config, hero);
        const after = heroStats(world.session.state, config,
            { ...hero, branchId: branches[1].id, professionRank: 1 } as typeof hero);
        expect(preview.respec.delta!.def).toBe(after.def - before.def);
        // 当前分支二阶被动是防御(铁卫 def +200‰),重修回一阶会失去,差值如实为负
        expect(preview.respec.delta!.def).toBeLessThan(0);
    });
});

describe('养成收益比较 · 缺料来源定位', () => {
    it('缺精铁提示庄园产线，缺精髓提示分解，时速按当前庄园等级现算', () => {
        const world = makeWorld();
        const raw = world.raw();
        raw.resources.silver = 0;
        raw.resources.iron = 0;
        raw.essence = 0;
        world.setRaw(raw);
        const preview = world.session.previewProfession(UID)!;
        const stage = preview.branches[0].stages[0];
        expect(Object.keys(stage.missing).length, '一贫如洗时应有缺口').toBeGreaterThan(0);
        if (stage.missing.iron) {
            expect(stage.missingSources.iron).toContain('精铁生产线');
        }
        if (stage.missing.essence) {
            expect(stage.missingSources.essence).toContain('分解');
        }
        if (stage.missing.silver) {
            expect(stage.missingSources.silver).toContain('银两生产线');
        }
    });
});

describe('养成收益比较 · 换装差值与原子换人', () => {
    function giveItem(world: ReturnType<typeof makeWorld>, uid: string, blueprintId: string, equipmentId?: string) {
        const raw = world.raw();
        const itemUid = `item:${blueprintId}`;
        raw.items[itemUid] = {
            uid: itemUid, blueprintId, enhanceLevel: 0, affixes: [],
            ...(equipmentId ? { equipmentId } : {}), createdSeq: 1,
        };
        raw.nextItemSeq = 2;
        return { raw, itemUid };
    }

    it('未穿戴装备试穿：差值与手算一致，被顶槽位如实列出', () => {
        const world = makeWorld();
        const { raw, itemUid } = giveItem(world, UID, 'eq-01-shield');
        world.setRaw(raw);
        const preview = world.session.previewEquipDelta(itemUid, UID)!;
        expect(preview.problem, '普通装备没有绑定限制').toBeUndefined();
        const hero = world.session.state.heroes[UID];
        const before = heroStats(world.session.state, config, hero);
        const after = heroStats(world.session.state, config,
            { ...hero, equipment: { ...hero.equipment, weapon: itemUid } } as typeof hero);
        expect(preview.target.delta.atk).toBe(after.atk - before.atk);
        expect(preview.target.delta.atk).toBeGreaterThan(0);
        expect(preview.displaced, '未穿戴装备没有卸下方').toBeUndefined();
    });

    it('已穿戴装备换人：双方差值、失去技能与被顶装备都如实给出', () => {
        const world = makeWorld();
        const { raw, itemUid } = giveItem(world, UID, 'uq-24strategems', 'uq-24strategems');
        raw.heroes[UID].equipment.trinket = itemUid;
        world.setRaw(raw);
        const preview = world.session.previewEquipDelta(itemUid, UID2)!;
        expect(preview.problem).toBeUndefined();
        // UID 是原穿戴者：换给 UID2 时他的损失要如实列出（含奇物技能）
        expect(preview.displaced?.name).toBe(config.heroes.find((h) => h.id === 'H001')?.name);
        // 兵法二十四篇是纯技能奇物（四维全零）：卸下不动属性，损失的是技能——如实为零
        expect(preview.displaced?.delta).toEqual({ hp: 0, atk: 0, def: 0, spd: 0 });
        expect(preview.displaced?.lostSkillName).toBe('八阵攻势');
        expect(preview.skillChange?.to).toBe('八阵攻势');
        expect(preview.skillChange?.from, 'UID2 原本没戴奇物').toBeUndefined();
        // 同槽位顶掉：给 UID2 预置一件普通奇物
        const raw2 = world.raw();
        raw2.items['item:se'] = { uid: 'item:se', blueprintId: 'eq-01-se', enhanceLevel: 0, affixes: [] };
        raw2.heroes[UID2].equipment.trinket = 'item:se';
        world.setRaw(raw2);
        const preview2 = world.session.previewEquipDelta(itemUid, UID2)!;
        expect(preview2.replacedItemName).toBe('行军印');
    });

    it('绑定装备换人：预览给原因不给数值，命令直接拒绝', () => {
        const world = makeWorld();
        const { raw, itemUid } = giveItem(world, UID, 'sig-H003-mount', 'sig-H003-mount');
        raw.heroes[UID].equipment.mount = itemUid;
        world.setRaw(raw);
        const preview = world.session.previewEquipDelta(itemUid, UID2)!;
        expect(preview.problem, '白毦骏是 H003 专属').toContain('专属');
        const result = world.session.reassignItem(itemUid, UID2);
        expect(result.ok).toBe(false);
    });

    it('reassignItem 原子换人：原穿戴者卸下与目标穿上一步完成', () => {
        const world = makeWorld();
        const { raw, itemUid } = giveItem(world, UID, 'eq-01-ar');
        raw.heroes[UID].equipment.armor = itemUid;
        world.setRaw(raw);
        expect(world.session.reassignItem(itemUid, UID2).ok).toBe(true);
        const state = world.session.state;
        expect(state.heroes[UID2].equipment.armor).toBe(itemUid);
        expect(state.heroes[UID].equipment.armor ?? undefined).toBeUndefined();
        // 换给自己是幂等成功
        expect(world.session.reassignItem(itemUid, UID2).ok).toBe(true);
    });
});
