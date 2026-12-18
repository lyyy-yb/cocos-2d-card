/**
 * M2 门禁：词条重铸锁定、批量分解保护、套装从四防具累计、强化上限。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { config } from './sg-testkit';
import { resourceCapacities } from '../assets/scripts/standalone/domain/state';

const MAIN_KEY = 'sgcity.save.main';

function makeWorld(seed?: unknown) {
    let now = 1764547200000;
    const storage = createMemoryStorage(seed ? { [MAIN_KEY]: JSON.stringify(seed) } : {});
    const persistence = {
        load: () => {
            const raw = storage.get(MAIN_KEY);
            if (!raw) return { ok: false as const, reason: 'empty' as const };
            return { ok: true as const, state: JSON.parse(raw), source: 'main' as const };
        },
        save: (s: unknown) => { storage.set(MAIN_KEY, JSON.stringify(s)); return true; },
    };
    let session = createSession({ config, engine: battleEngine, persistence, now: () => now });
    return {
        get session() { return session; },
        reopen() { session = createSession({ config, engine: battleEngine, persistence, now: () => now }); return session; },
        raw() { return JSON.parse(storage.get(MAIN_KEY)!) as Record<string, any>; },
        setRaw(s: unknown) { storage.set(MAIN_KEY, JSON.stringify(s)); session = createSession({ config, engine: battleEngine, persistence, now: () => now }); },
    };
}

/** 造一个带若干装备、足够资源的状态。 */
function richState() {
    const w = makeWorld();
    const raw = w.raw();
    raw.resources.silver = 999999;
    raw.resources.iron = 999999;
    raw.knownBlueprintIds = ['eq-01-shield', 'eq-01-ar', 'eq-01-he', 'eq-01-lg', 'eq-01-bt', 'eq-01-mt'];
    raw.items = {
        'item:1': { uid: 'item:1', blueprintId: 'eq-01-shield', enhanceLevel: 0, affixes: [{ stat: 'atk', value: 12 }, { stat: 'spd', value: 5 }] },
        'item:2': { uid: 'item:2', blueprintId: 'eq-01-ar', enhanceLevel: 0, affixes: [{ stat: 'hp', value: 24 }, { stat: 'def', value: 6 }] },
        'item:3': { uid: 'item:3', blueprintId: 'eq-01-he', enhanceLevel: 0, affixes: [{ stat: 'hp', value: 12 }, { stat: 'def', value: 4 }] },
        'item:4': { uid: 'item:4', blueprintId: 'eq-01-lg', enhanceLevel: 0, affixes: [{ stat: 'hp', value: 14 }, { stat: 'def', value: 4 }] },
        'item:5': { uid: 'item:5', blueprintId: 'eq-01-bt', enhanceLevel: 0, affixes: [{ stat: 'hp', value: 8 }, { stat: 'spd', value: 6 }] },
        'item:6': { uid: 'item:6', blueprintId: 'eq-01-mt', enhanceLevel: 0, affixes: [{ stat: 'atk', value: 8 }, { stat: 'spd', value: 8 }] },
    };
    raw.nextItemSeq = 7;
    w.setRaw(raw);
    return w;
}

describe('M2 · 装备、词条与套装', () => {
    it('试穿同时列出原主失去四件和新主激活两件，换人实装与预测一致', () => {
        const w = richState();
        const raw = w.raw();
        const [a,b] = raw.formation.filter(Boolean);
        const pieces = config.equipment.filter(e=>e.setId==='SET-JIANSHOU');
        for (const row of pieces) {
            const uid = 'item:' + raw.nextItemSeq++;
            raw.items[uid] = {uid,blueprintId:row.id,enhanceLevel:0,affixes:[]};
            raw.heroes[a].equipment[row.slot] = uid;
        }
        const spare = 'item:' + raw.nextItemSeq++;
        raw.items[spare] = {...raw.items[raw.heroes[a].equipment.helmet], uid:spare};
        raw.heroes[b].equipment.helmet = spare;
        w.setRaw(raw);
        const armor = raw.heroes[a].equipment.armor;
        const preview = w.session.previewEquipDelta(armor,b)!;
        expect(preview.target.setChanges![0]).toContain('激活防御');
        expect(preview.displaced!.setChanges![0]).toContain('失去开战');
        expect(w.session.getSetBonus(a)[0].active).toBe(4);
        expect(w.session.reassignItem(armor,b).ok).toBe(true);
        for (const uid of [a,b]) expect(w.session.getSetBonus(uid)[0].active).toBe(2);
        expect(w.session.getHeroDetail(a)?.stats).toEqual(preview.displaced!.after);
        expect(w.session.getHeroDetail(b)?.stats).toEqual(preview.target.after);
    });
    it('旧穿戴按实际所有者迁移，换甲和重开不转移等级，一级工坊不削弱旧等级', () => {
        const w = richState();
        const raw = w.raw();
        const a = 'hero:H001', b = 'hero:H008';
        raw.items['item:2'].enhanceLevel = 8;
        raw.items['item:8'] = {...raw.items['item:2'], uid:'item:8', enhanceLevel:2};
        raw.heroes[a].equipment.armor = 'item:2';
        raw.heroes[b].equipment.armor = 'item:8';
        w.setRaw(raw);
        const s = w.session;
        expect(s.state.enhancementRefund).toBeUndefined();
        expect(s.enhanceEquipment('item:2')).toMatchObject({ok:false,code:'MAX_LEVEL'});
        expect(s.unequipItem(a,'armor').ok).toBe(true);
        expect(s.unequipItem(b,'armor').ok).toBe(true);
        expect(s.getEquipmentDetail('item:2')!.enhanceLevel).toBe(0);
        expect(s.equipItem(b,'item:2').ok).toBe(true);
        expect(s.equipItem(a,'item:8').ok).toBe(true);
        const fresh = w.reopen();
        expect(fresh.getEquipmentDetail('item:8')!.enhanceLevel).toBe(8);
        expect(fresh.getEquipmentDetail('item:2')!.enhanceLevel).toBe(2);
        expect(fresh.state.items['item:2'].enhanceLevel).toBe(0);
        expect(fresh.costOf('enhance','item:2')).toMatchObject({ok:true,value:{cost:{silver:105,iron:15}}});
    });

    it('背包旧强化按旧费率补偿，部分入仓后重开只领余额，不重复分解', () => {
        const w = richState();
        const raw = w.raw();
        const cap = resourceCapacities(w.session.state, config);
        raw.resources.silver = cap.silver! - 20;
        raw.resources.iron = cap.iron!;
        raw.items['item:2'].enhanceLevel = 2;
        w.setRaw(raw);
        expect(w.session.state.enhancementRefund).toEqual({silver:105, iron:15});
        expect(w.session.claimEnhancementRefund()).toMatchObject({ok:true,value:{silver:20,iron:0}});
        expect(w.reopen().state.enhancementRefund).toEqual({silver:85,iron:15});
        expect(w.session.claimEnhancementRefund().ok).toBe(false);
        expect(w.session.forge('eq-01-ar').ok).toBe(true);
        // 新皮甲只腾出 50 银和 9 铁。剩余补偿继续保留到第二次腾仓。
        expect(w.session.claimEnhancementRefund()).toMatchObject({ok:true,value:{silver:50,iron:9}});
        expect(w.reopen().state.enhancementRefund).toEqual({silver:35,iron:6});
        expect(w.session.forge('eq-01-ar').ok).toBe(true);
        expect(w.session.claimEnhancementRefund()).toMatchObject({ok:true,value:{silver:35,iron:6}});
        expect(w.reopen().state.enhancementRefund).toBeUndefined();
        expect(w.session.setItemLocked('item:2',true).ok).toBe(true);
        expect(w.session.decomposeEquipment('item:2').ok).toBe(false);
        expect(w.session.setItemLocked('item:2',false).ok).toBe(true);
        expect(w.session.decomposeItems(['item:2','item:2'])).toMatchObject({ok:true,value:{decomposed:['item:2']}});
    });
    it('+0～+20 强化必成，上限后拒绝，且不损毁', () => {
        const w = richState();
        const raw = w.raw();
        raw.buildings.workshop = 5;
        w.setRaw(raw);
        expect(w.session.equipItem('hero:H001','item:1').ok).toBe(true);
        for (let i = 0; i < 20; i += 1) {
            const r = w.session.enhanceEquipment('item:1');
            expect(r.ok).toBe(true);
        }
        expect(w.reopen().state.heroes['hero:H001'].slotLevels?.weapon).toBe(20);
        expect(w.session.getEquipmentDetail('item:1')?.enhanceLevel).toBe(20);
        expect(w.session.enhanceEquipment('item:1').ok).toBe(false);
        expect(w.session.state.items['item:1']).toBeTruthy();
    });

    it('重铸锁定一条只改另一条，费用扣除且可落档', () => {
        const w = richState();
        const before = w.session.state.items['item:1'].affixes!;
        const silverBefore = w.session.state.resources.silver;
        const r = w.session.reforgeAffix('item:1', 0);
        expect(r.ok).toBe(true);
        expect(r.ok && r.value.after[0]).toEqual(before[0]);
        expect(r.ok && r.value.after[1]).not.toEqual(before[1]);
        expect(w.session.state.resources.silver).toBeLessThan(silverBefore);
        const reopened = w.reopen();
        expect(reopened.state.items['item:1'].affixes![0]).toEqual(before[0]);
    });

    it('锁定、穿戴、编队期望引用的装备拒绝批量分解；普通装备可一次汇总', () => {
        const w = richState();
        const raw = w.raw();
        // item:1 穿戴，item:2 锁定，item:6 编队期望引用，item:3/4/5 可分解。
        const heroUid = Object.keys(raw.heroes)[0];
        raw.heroes[heroUid].equipment.weapon = 'item:1';
        raw.items['item:2'].locked = true;
        raw.squads[0].expectedEquipment[heroUid] = { mount: 'item:6' };
        w.setRaw(raw);

        const r = w.session.decomposeItems(['item:1', 'item:2', 'item:3', 'item:4', 'item:5', 'item:6']);
        expect(r.ok).toBe(true);
        expect(r.ok && r.value.decomposed.sort()).toEqual(['item:3', 'item:4', 'item:5']);
        expect(r.ok && r.value.skipped.map((s) => s.reason)).toEqual(
            expect.arrayContaining(['装备穿戴中', '装备已锁定', '编队期望装备引用中']));
        expect(w.session.state.items['item:1']).toBeTruthy();
        expect(w.session.state.items['item:2']).toBeTruthy();
        expect(w.session.state.items['item:6']).toBeTruthy();
    });

    it('唯一装备永久保护，不可分解', () => {
        const w = richState();
        const raw = w.raw();
        raw.items['item:7'] = {
            uid: 'item:7', blueprintId: 'eq-01-shield', enhanceLevel: 0,
            affixes: [], equipmentId: 'curio-pangu', locked: false,
        };
        raw.ownedUniqueEquipment = ['curio-pangu'];
        w.setRaw(raw);
        const r = w.session.decomposeItems(['item:7']);
        expect(r.ok && r.value.decomposed).toEqual([]);
        expect(r.ok && r.value.skipped[0].reason).toBe('唯一装备不可分解');
    });

    it('套装只从四防具槽累计，2 件与 4 件分别激活', () => {
        const w = richState();
        const raw = w.raw();
        const heroUid = Object.keys(raw.heroes)[0];
        // 用总表里的 15 套防具蓝图构造两件套/四件套，避免依赖旧 set-tianxia 口径。
        const set = config.equipment.find((e) => e.setId === 'SET-YIYONG' && e.slot === 'armor')!;
        const helmet = config.equipment.find((e) => e.setId === 'SET-YIYONG' && e.slot === 'helmet')!;
        const legs = config.equipment.find((e) => e.setId === 'SET-YIYONG' && e.slot === 'leggings')!;
        const boots = config.equipment.find((e) => e.setId === 'SET-YIYONG' && e.slot === 'boots')!;
        raw.items['item:set-armor'] = { uid: 'item:set-armor', blueprintId: set.id, enhanceLevel: 0, affixes: [] };
        raw.items['item:set-helmet'] = { uid: 'item:set-helmet', blueprintId: helmet.id, enhanceLevel: 0, affixes: [] };
        raw.items['item:set-legs'] = { uid: 'item:set-legs', blueprintId: legs.id, enhanceLevel: 0, affixes: [] };
        raw.items['item:set-boots'] = { uid: 'item:set-boots', blueprintId: boots.id, enhanceLevel: 0, affixes: [] };
        raw.heroes[heroUid].equipment = { armor: 'item:set-armor', helmet: 'item:set-helmet' };
        w.setRaw(raw);
        let bonus = w.session.getSetBonus(heroUid);
        expect(bonus.some((b) => b.active === 2 && b.pieces === 2)).toBe(true);

        const raw2 = w.raw();
        raw2.heroes[heroUid].equipment = {
            armor: 'item:set-armor', helmet: 'item:set-helmet', leggings: 'item:set-legs', boots: 'item:set-boots',
        };
        w.setRaw(raw2);
        bonus = w.session.getSetBonus(heroUid);
        expect(bonus.some((b) => b.active === 4 && b.pieces === 4)).toBe(true);

        // 彩色武器与军印不参与套装计数。
        const raw3 = w.raw();
        raw3.heroes[heroUid].equipment = {
            armor: 'item:set-armor', helmet: 'item:set-helmet', weapon: 'item:1', seal: 'item:6',
        };
        w.setRaw(raw3);
        bonus = w.session.getSetBonus(heroUid);
        expect(bonus[0].pieces).toBe(2);
    });
});
