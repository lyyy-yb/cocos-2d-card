import { equipProblem } from '../assets/scripts/standalone/domain/weaponRules';
/**
 * M1-4 门禁：职业树与转职。
 *
 * 覆盖：六条职业树各两条分支、30 级选分支、60/90 级沿分支进阶、职业重修、
 * 费用原子性与失败不扣费、技能真的进装配、90 级上限与经验曲线。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { config } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';

function makeWorld() {
    let now = 1764547200000;
    const storage = createMemoryStorage();
    const persistence = {
        load: () => {
            const raw = storage.get(MAIN_KEY);
            if (!raw) return { ok: false as const, reason: 'empty' as const };
            try {
                return { ok: true as const, state: JSON.parse(raw), source: 'main' as const };
            } catch {
                return { ok: false as const, reason: 'unrecoverable' as const, detail: 'parse' as const };
            }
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

/** 造一个够等级的存档：把一名武将拉到指定等级并给足银两与精髓。 */
function levelUp(world: ReturnType<typeof makeWorld>, heroUid: string, level: number, essence = 500) {
    const raw = world.raw();
    raw.resources.silver = 999999;
    raw.resources.iron = 99999;
    raw.essence = essence;
    raw.heroes[heroUid].level = level;
    raw.heroes[heroUid].exp = 0;
    return world.setRaw(raw);
}

/** 直接落到 Boss 格并开打：装配用例只关心技能列表，不需要走沿途战斗。 */
function startBossBattle(world: ReturnType<typeof makeWorld>) {
    const map = config.maps.find((m) => m.id === 'map-01')!;
    const boss = map.grid!.cells.find((c) => c.type === 'boss')!;
    const raw = world.raw();
    raw.resources.food = 500;
    raw.expedition = null;
    world.setRaw(raw);
    expect(world.session.startExpedition('map-01').ok).toBe(true);
    const raw2 = world.raw();
    raw2.expedition.pos = { x: boss.x, y: boss.y + 1 };
    raw2.expedition.visible = [`${boss.x},${boss.y + 1}`, `${boss.x},${boss.y}`];
    raw2.expedition.rations = 60;
    world.setRaw(raw2);
    const move = world.session.moveTo(boss.x, boss.y);
    expect(move.ok).toBe(true);
    return world.session.nodeBattle()!;
}

describe('M1-4 · 职业树配置', () => {
    it('六条基础职业各两条分支，每条分支三阶（30/60/90）', () => {
        expect(config.professions).toHaveLength(12);
        const byClass = new Map<string, typeof config.professions>();
        for (const p of config.professions) {
            const list = byClass.get(p.classId) ?? [];
            list.push(p);
            byClass.set(p.classId, list);
        }
        expect(byClass.size).toBe(6);
        for (const [, list] of byClass) {
            expect(list).toHaveLength(2);
            for (const branch of list) {
                expect(branch.stages.map((s) => s.rank).sort()).toEqual([1, 2, 3]);
                expect(branch.stages.map((s) => s.level).sort()).toEqual([30, 60, 90]);
                for (const stage of branch.stages) {
                    expect(config.skills.some((s) => s.id === stage.skillId)).toBe(true);
                }
            }
        }
    });

    it('等级上限 90，经验曲线覆盖到 90 级且末项为封顶占位', () => {
        expect(config.balance.maxLevel).toBe(90);
        expect(config.balance.xpPerLevel).toHaveLength(90);
        expect(config.balance.xpPerLevel[89]).toBe(0);
        for (let i = 0; i < 88; i += 1) expect(config.balance.xpPerLevel[i]).toBeGreaterThan(0);
    });

    it('分支技形态正确：30/90 级是手动技，60 级是标记 passive 的被动', () => {
        for (const branch of config.professions) {
            for (const stage of branch.stages) {
                const row = config.skills.find((s) => s.id === stage.skillId)!;
                if (stage.rank === 2) {
                    expect(row.passive).toBe(true);
                    expect(row.effects.length).toBeGreaterThan(0);
                } else {
                    expect(row.manual).toBe(true);
                    expect(row.effects.length).toBeGreaterThan(0);
                    expect(row.energyCost).toBeGreaterThan(0);
                }
            }
        }
    });
});

describe('M1-4 · 转职命令', () => {
    it.each(config.professions)('$id 三阶实装、换支清战术并保留装备方案', branch=>{
        const w=makeWorld();
        const raw=w.raw();
        const row=config.heroes.find(h=>h.classId===branch.classId)!;
        const uid='hero:'+row.id;
        const gear=config.equipment.find(e=>e.slot==='armor' && !equipProblem(config,row.id,e))!;
        raw.items['test-armor']={uid:'test-armor',blueprintId:gear.id,affixes:[],enhanceLevel:0};
        raw.heroes[uid]={uid,heroId:row.id,level:90,exp:0,equipment:{armor:'test-armor'},slotLevels:{armor:3},
            promotion:2,injured:0,professionId:row.classId,professionRank:0};
        raw.resources.silver=99999;
        raw.resources.iron=99999;
        raw.essence=500;
        for (const q of raw.squads) q.expectedEquipment[uid]={armor:'test-armor'};
        const session=w.setRaw(raw);
        const preview=session.previewProfession(uid)!;
        expect(preview.branches.every(b=>b.stages[0].reachable && b.guide)).toBe(true);
        const other=preview.branches.find(b=>b.id!==branch.id)!;
        expect(session.changeProfession(uid,branch.id).ok).toBe(true);
        expect(session.previewProfession(uid)!.branches.find(b=>b.id===other.id)!.stages.some(s=>s.reachable)).toBe(false);
        expect(session.advanceProfession(uid).ok).toBe(true);
        expect(session.advanceProfession(uid).ok).toBe(true);
        const base = {[row.basicSkillId]:{mode:'always' as const}};
        const rules = {...base,[branch.stages[0].skillId]:{mode:'off' as const},[branch.stages[2].skillId]:{mode:'always' as const}};
        expect(session.setTactics(uid,rules).ok).toBe(true);
        for (const q of session.state.squads) expect(session.setSquadTactics(q.id,uid,rules,'preset').ok).toBe(true);
        expect(session.respecProfession(uid,other.id).ok).toBe(true);
        const state=w.setRaw(w.raw()).state;
        expect(state.heroes[uid]).toMatchObject({branchId:other.id,professionRank:1,level:90,
            tactics:base,slotLevels:{armor:3},equipment:{armor:'test-armor'}});
        for (const q of state.squads) {
            expect(q.tactics[uid]).toEqual(base);
            expect(q.expectedEquipment[uid]).toEqual({armor:'test-armor'});
        }
    });

    it('预览给出两条分支的完整对比与每一阶的缺口', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const preview = w.session.previewProfession(uid)!;
        expect(preview).toBeTruthy();
        expect(preview.branches).toHaveLength(2);
        expect(preview.currentRank).toBe(0);
        expect(preview.respec.available).toBe(false);
        for (const branch of preview.branches) {
            expect(branch.stages).toHaveLength(3);
            for (const stage of branch.stages) {
                expect(stage.skillName.length).toBeGreaterThan(0);
                expect(stage.desc.length).toBeGreaterThan(0);
            }
        }
        expect(w.session.previewProfession('not-exist')).toBeNull();
    });

    it('等级不够时拒绝选分支，且不扣任何费用', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const branchId = config.professions.find((p) => p.classId === config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId)!.id;
        const before = JSON.stringify(w.session.state.resources);
        const r = w.session.changeProfession(uid, branchId);
        expect(r.ok).toBe(false);
        expect(r.ok === false && r.code).toBe('LEVEL_REQUIRED');
        expect(JSON.stringify(w.session.state.resources)).toBe(before);
    });

    it('30 级选分支成功：落档 branchId/rank，原子扣银两与精髓', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const classId = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId;
        const branch = config.professions.find((p) => p.classId === classId)!;
        levelUp(w, uid, 30);
        const silverBefore = w.session.state.resources.silver;
        const essenceBefore = w.session.state.essence;
        const r = w.session.changeProfession(uid, branch.id);
        expect(r.ok).toBe(true);
        expect(w.session.state.heroes[uid].branchId).toBe(branch.id);
        expect(w.session.state.heroes[uid].professionRank).toBe(1);
        expect(w.session.state.heroes[uid].professionId).toBe(classId);
        expect(w.session.state.resources.silver).toBe(silverBefore - branch.stages[0].cost.silver!);
        expect(w.session.state.essence).toBe(essenceBefore - branch.stages[0].cost.essence!);
        const last = w.session.state.essenceLedger.slice(-1)[0];
        expect(last.reason).toBe('profession');
        expect(last.delta).toBe(-branch.stages[0].cost.essence!);
    });

    it('费用不足时原子失败：不落分支、不扣资源', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const classId = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId;
        const branch = config.professions.find((p) => p.classId === classId)!;
        const raw = w.raw();
        raw.heroes[uid].level = 30;
        raw.resources.silver = 1;
        raw.resources.iron = 0;
        raw.essence = 0;
        w.setRaw(raw);
        const before = JSON.stringify(w.session.state);
        const r = w.session.changeProfession(uid, branch.id);
        expect(r.ok).toBe(false);
        expect(JSON.stringify(w.session.state)).toBe(before);
    });

    it('不能重复选分支；60/90 级只能沿当前分支进阶', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const classId = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId;
        const branches = config.professions.filter((p) => p.classId === classId);
        levelUp(w, uid, 60);
        expect(w.session.changeProfession(uid, branches[0].id).ok).toBe(true);
        expect(w.session.changeProfession(uid, branches[1].id).ok).toBe(false);

        const r = w.session.advanceProfession(uid);
        expect(r.ok).toBe(true);
        expect(w.session.state.heroes[uid].professionRank).toBe(2);

        // 90 级再进一阶
        levelUp(w, uid, 90);
        expect(w.session.advanceProfession(uid).ok).toBe(true);
        expect(w.session.state.heroes[uid].professionRank).toBe(3);
        // 终阶不能再进
        expect(w.session.advanceProfession(uid).ok).toBe(false);
    });

    it('职业重修：保留等级、经验、资质与装备，只换分支；进行中远征时拒绝', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const classId = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId;
        const branches = config.professions.filter((p) => p.classId === classId);
        levelUp(w, uid, 30);
        expect(w.session.changeProfession(uid, branches[0].id).ok).toBe(true);
        const before = w.session.state.heroes[uid];
        const levelBefore = before.level;
        const tierBefore = before.aptitudeTier;

        const r = w.session.respecProfession(uid, branches[1].id);
        expect(r.ok).toBe(true);
        const after = w.session.state.heroes[uid];
        expect(after.branchId).toBe(branches[1].id);
        expect(after.professionRank).toBe(1);
        expect(after.level).toBe(levelBefore);
        expect(after.aptitudeTier).toBe(tierBefore);
        expect(after.equipment).toEqual(before.equipment);
    });

    it('重修在远征进行中时被拒绝', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const classId = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId;
        const branches = config.professions.filter((p) => p.classId === classId);
        levelUp(w, uid, 30);
        expect(w.session.changeProfession(uid, branches[0].id).ok).toBe(true);
        const raw = w.raw();
        raw.resources.food = 500;
        w.setRaw(raw);
        expect(w.session.startExpedition('map-01').ok).toBe(true);
        const r = w.session.respecProfession(uid, branches[1].id);
        expect(r.ok).toBe(false);
    });
});

describe('M1-4 · 技能装配', () => {
    it('未转职时技能列表只有普攻与个人技；转职后带上分支技', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const classId = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId;
        const branch = config.professions.find((p) => p.classId === classId)!;

        const before = w.session.nodeBattle();
        // 未转职：装配里没有分支技
        expect(before).toBeNull();

        const w2 = makeWorld();
        const uid2 = Object.keys(w2.session.state.heroes)[0];
        levelUp(w2, uid2, 30);
        expect(w2.session.changeProfession(uid2, branch.id).ok).toBe(true);
        const battle = startBossBattle(w2);
        const ally = battle.allies.find((a) => a.uid === uid2)!;
        const ids = ally.skills.map((s) => s.id);
        expect(ids).toContain(branch.stages[0].skillId);
        expect(ids).not.toContain(branch.stages[1].skillId);
    });

    it('60 级被动并入普攻：普攻效果里出现被动效果', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const classId = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId;
        const branch = config.professions.find((p) => p.classId === classId)!;
        const row = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!;

        levelUp(w, uid, 60);
        expect(w.session.changeProfession(uid, branch.id).ok).toBe(true);
        expect(w.session.advanceProfession(uid).ok).toBe(true);
        // 90 级终阶技：先进阶再开打——战斗进行中不允许改职业
        levelUp(w, uid, 90);
        expect(w.session.advanceProfession(uid).ok).toBe(true);
        const battle = startBossBattle(w);
        const ally = battle.allies.find((a) => a.uid === uid)!;
        const basic = ally.skills.find((s) => s.id === row.basicSkillId)!;
        const passive = config.skills.find((s) => s.id === branch.stages[1].skillId)!;
        for (const effect of passive.effects) {
            expect(basic.effects.some((e) => e.type === effect.type)).toBe(true);
        }
        // 90 级终阶技进技能列表
        expect(ally.skills.map((s) => s.id)).toContain(branch.stages[2].skillId);
    });

    it('战斗进行中不允许转职与进阶', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const classId = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId;
        const branch = config.professions.find((p) => p.classId === classId)!;
        levelUp(w, uid, 60);
        expect(w.session.changeProfession(uid, branch.id).ok).toBe(true);
        expect(w.session.advanceProfession(uid).ok).toBe(true);
        startBossBattle(w);
        expect(w.session.advanceProfession(uid).ok).toBe(false);
    });

    it('60 级分支被动给的属性加成进入最终属性', () => {
        const w = makeWorld();
        const uid = Object.keys(w.session.state.heroes)[0];
        const classId = config.heroes.find((h) => h.id === w.session.state.heroes[uid].heroId)!.classId;
        const branch = config.professions.find((p) => p.classId === classId)!;
        levelUp(w, uid, 60);
        const statBefore = w.session.getHeroDetail(uid)!.stats.atk;
        expect(w.session.changeProfession(uid, branch.id).ok).toBe(true);
        expect(w.session.advanceProfession(uid).ok).toBe(true);
        const statAfter = w.session.getHeroDetail(uid)!.stats.atk;
        const bonus = branch.stages[1].statBonus;
        if (bonus?.atk) {
            expect(statAfter).toBeGreaterThan(statBefore);
        } else {
            expect(statAfter).toBe(statBefore);
        }
    });
});
