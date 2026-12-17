/**
 * 彩色专属装备（quality 6）链路：只能打造、条件解锁、同款唯一、绑定武将、不可分解。
 *
 * 为什么单独测：彩色专属是《装备与专武配置总表》§6 的独立体系——它既不是普通蓝图的
 * 「来源图首通 + 工坊品质上限」，也不是奇物的「固定来源直接发」。一旦把它混进普通
 * 打造分支，就会出现「玩家永远打造不出来」或「同款能刷出第二件」这种静默坏掉的情况。
 */
import { describe, expect, it } from 'vitest';
import { config, newWorld, reopen } from './sg-testkit';
import type { World } from './sg-testkit';

const MAIN = 'sgcity.save.main';

interface ColorGear {
    id: string;
    name: string;
    ownerHeroId?: string;
    equipmentId?: string;
    unlockCondition?: { professionRank?: number; workshopLevel?: number };
}

const colorGear = config.equipment.find((e) => e.quality >= 6) as ColorGear;
const ownerRow = config.heroes.find((h) => h.id === colorGear.ownerHeroId)!;
const cond = colorGear.unlockCondition ?? { professionRank: 2, workshopLevel: 5 };

/** 造一个「已拥有绑定武将且条件齐备」的存档：工坊满级、转职到位、资源充足。 */
function readyWorld(opts: { workshop?: number; professionRank?: number; withOwner?: boolean; story?: boolean } = {}): World {
    const world = newWorld();
    const raw = JSON.parse(world.session.exportSaveText());
    raw.state.buildings.workshop = opts.workshop ?? cond.workshopLevel ?? 5;
    raw.state.buildings.tavern = 5;
    raw.state.resources.silver = 999999;
    raw.state.resources.iron = 99999;
    raw.state.resources.blueprint = 99;
    if (opts.withOwner !== false) {
        const uid = `hero:${ownerRow.id}`;
        raw.state.heroes[uid] = {
            uid,
            heroId: ownerRow.id,
            level: 60,
            exp: 0,
            promotion: 0,
            equipment: {},
            aptitudeTier: ownerRow.aptitudeTier ?? 4,
            professionId: ownerRow.classId,
            professionRank: opts.professionRank ?? cond.professionRank ?? 2,
        };
    }
    world.storage.set(MAIN, JSON.stringify(raw));
    world.storage.set('sgcity.save.backup', JSON.stringify(raw));
    if (opts.story !== false && cond.signatureUnlockId) {
        raw.state.signatureUnlocks = [cond.signatureUnlockId];
        world.storage.set(MAIN, JSON.stringify(raw));
        world.storage.set('sgcity.save.backup', JSON.stringify(raw));
    }
    return world;
}

describe('彩色专属装备 · 打造链路', () => {
    it('条件齐备时能打造出成品，并写进唯一索引与专属解锁记录', () => {
        const session = reopen(readyWorld());
        const r = session.forge(colorGear.id);
        expect(r.ok, '彩色专属应能打造').toBe(true);
        if (!r.ok) return;
        const item = r.value;
        expect(item.equipmentId).toBe(colorGear.equipmentId ?? colorGear.id);
        expect(session.state.ownedUniqueEquipment).toContain(colorGear.equipmentId ?? colorGear.id);
        expect(session.state.signatureUnlocks).toContain(colorGear.equipmentId ?? colorGear.id);
        expect(session.state.items[item.uid]).toBeTruthy();
        const detail = session.getEquipmentDetail(item.uid)!;
        expect(detail.source).toContain('工坊');
        expect(detail.source).not.toContain('hero:');
        expect(detail.fixedEffect).toContain('部位强化');
    });

    it('同款重复打造在扣费前失败，资源不再变化', () => {
        const session = reopen(readyWorld());
        expect(session.forge(colorGear.id).ok).toBe(true);
        const silverAfterFirst = session.state.resources.silver;
        const again = session.forge(colorGear.id);
        expect(again.ok).toBe(false);
        if (!again.ok) expect(again.message).toContain('已拥有');
        expect(session.state.resources.silver).toBe(silverAfterFirst);
        const owned = Object.values(session.state.items).filter((i) => i.equipmentId === (colorGear.equipmentId ?? colorGear.id));
        expect(owned.length).toBe(1);
    });

    it('条件不足时不扣费：工坊等级、绑定武将、转职阶数各挡一次', () => {
        const lowWorkshop = reopen(readyWorld({ workshop: 1 }));
        const r1 = lowWorkshop.forge(colorGear.id);
        expect(r1.ok).toBe(false);
        if (!r1.ok) expect(r1.message).toContain('工坊');
        expect(lowWorkshop.state.resources.silver).toBe(999999);

        const noOwner = reopen(readyWorld({ withOwner: false }));
        const r2 = noOwner.forge(colorGear.id);
        expect(r2.ok).toBe(false);
        if (!r2.ok) expect(r2.message).toContain('拥有');

        const lowRank = reopen(readyWorld({ professionRank: 0 }));
        const r3 = lowRank.forge(colorGear.id);
        expect(r3.ok).toBe(false);
        if (!r3.ok) expect(r3.message).toContain('转职');
        expect(lowRank.state.resources.silver).toBe(999999);
    });

    it('奇物仍然只能按固定来源获得，不能打造', () => {
        const trinket = config.equipment.find((e) => e.quality === 0 && e.unique)!;
        const session = reopen(readyWorld());
        const r = session.forge(trinket.id);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.message).toContain('奇物');
    });

    it('专属剧情未完成时蓝图锁定：列传页过渡领取后解锁且永久记录', () => {
        const world = readyWorld({ story: false });
        const session = reopen(world);
        const before = session.forge(colorGear.id);
        expect(before.ok).toBe(false);
        if (!before.ok) expect(before.message).toContain('专属剧情');
        expect(session.state.resources.silver).toBe(999999);

        const storyId = cond.signatureUnlockId!;
        const unlock = session.claimTransitionStory(storyId);
        expect(unlock.ok).toBe(true);
        expect(session.state.signatureUnlocks).toContain(storyId);
        expect(session.forge(colorGear.id).ok).toBe(true);
        expect(reopen(world).state.signatureUnlocks).toContain(storyId);
    });

    it('彩色专属可强化但不可分解；奇物两者都不行', () => {
        const session = reopen(readyWorld());
        const forged = session.forge(colorGear.id);
        expect(forged.ok).toBe(true);
        if (!forged.ok) return;
        const uid = forged.value.uid;
        expect(session.equipItem('hero:' + ownerRow.id, uid).ok).toBe(true);
        expect(session.enhanceEquipment(uid).ok, '彩色专属可以强化').toBe(true);
        expect(session.unequipItem('hero:' + ownerRow.id, colorGear.slot).ok).toBe(true);
        const batch = session.decomposeItems([uid]);
        expect(batch.ok).toBe(true);
        if (batch.ok) {
            expect(batch.value.decomposed).not.toContain(uid);
            expect(batch.value.skipped.map((s) => s.reason).join('')).toContain('不可分解');
        }
        expect(session.state.items[uid]).toBeTruthy();

        const trinket = config.equipment.find((e) => e.quality === 0 && e.unique)!;
        const trinketRow = trinket as unknown as { id: string };
        const world2 = readyWorld();
        const raw = JSON.parse(world2.storage.get(MAIN)!);
        raw.state.items['item:trinket'] = {
            uid: 'item:trinket', blueprintId: trinketRow.id, enhanceLevel: 0, affixes: [],
            equipmentId: trinketRow.id, createdSeq: 9100,
        };
        world2.storage.set(MAIN, JSON.stringify(raw));
        world2.storage.set('sgcity.save.backup', JSON.stringify(raw));
        const session2 = reopen(world2);
        expect(session2.enhanceEquipment('item:trinket').ok, '奇物不可强化').toBe(false);
    });

    it('彩色专属是绑定装备：只能给绑定武将穿戴', () => {
        const session = reopen(readyWorld());
        const forged = session.forge(colorGear.id);
        expect(forged.ok).toBe(true);
        if (!forged.ok) return;
        const ownerUid = `hero:${ownerRow.id}`;
        const otherUid = Object.keys(session.state.heroes).find((uid) => uid !== ownerUid)!;
        const r = session.equipItem(otherUid, forged.value.uid);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.message).toContain('专属');
        expect(session.equipItem(ownerUid, forged.value.uid).ok).toBe(true);
    });
});
