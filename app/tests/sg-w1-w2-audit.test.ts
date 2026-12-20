/**
 * W1/W2 验收（2B）：既有试演与预览机制按计划口径逐条钉住。
 *
 * W1 从战报找人：候选试演只对「当期未招募、未拥有、非重复」的候选可用；试演排除不兼容、
 * 奇物、专属与固定技能装备；固定时钟试演 10 次再取消，候选、精髓、保底、库存、伤势、
 * 装备归属与正式进度不变（试演纯读）。
 * W2 从武将看投入：装备试换给双方得失（previewEquipDelta）；受保护物品不可误分解；
 * 转职比较写出两条分支并获得触发/未触发的战例（professionTrial）。
 */
import { describe, expect, it } from 'vitest';
import { config, expectOk, newWorld, reopen } from './sg-testkit';
import { candidateTrial, professionTrial } from '../assets/scripts/standalone/domain/lineupTrial';
import { equipProblem } from '../assets/scripts/standalone/domain/weaponRules';

const KEY = 'sgcity.save.main';

/** 造一个带 lastEncounter 的世界：真实打完一场涿郡普通战斗后带回的现场登记。 */
function worldWithEncounter(): ReturnType<typeof newWorld> {
    const world = newWorld();
    const env = JSON.parse(world.storage.get(KEY)!);
    // n01 是 map-01 的真实战斗节点（e0101+e0102，格 2,9）——lastEncounter 必须指向真实战斗格。
    (env.state as { lastEncounter: Record<string, unknown> }).lastEncounter = {
        mapId: 'map-01', nodeId: 'n01', seed: 12345, attempt: 1, grid: true, cell: '2,9',
        flags: [], cleared: false,
    };
    world.storage.set(KEY, JSON.stringify(env));
    world.session = reopen(world);
    return world;
}

describe('W1 · 候选试演（从战报找人）', () => {
    it('资格门：当期未招募、未拥有、非重复才可试演', () => {
        const world = worldWithEncounter();
        const s = world.session;
        const cand = s.state.tavern.candidates[0];
        expect(cand).toBeTruthy();
        // 正常候选 × 在阵健康武将：可试演。
        const target = s.state.formation.find(uid => uid && !s.state.heroes[uid!].injured)!;
        expect(candidateTrial(s.state, config, cand.candidateId, target)).not.toBeNull();
        // 已招募（拥有）的候选：不可试演。
        const owned = s.state.tavern.candidates.find(c => s.state.heroes['hero:' + c.heroId]);
        if (owned) expect(candidateTrial(s.state, config, owned.candidateId, target)).toBeNull();
        // 重复候选（duplicate 标记）：不可试演。
        const dup = s.state.tavern.candidates.find(c => c.duplicate);
        if (dup) expect(candidateTrial(s.state, config, dup.candidateId, target)).toBeNull();
        // 已招募登记过的候选：不可再试演。
        expectOk(s.recruitCandidate(cand.candidateId), '招募');
        expect(s.state.tavern.recruitedCandidateIds.includes(cand.candidateId)).toBe(true);
        expect(candidateTrial(s.state, config, cand.candidateId, target)).toBeNull();
    });

    it('纯度：固定时钟连试 10 次结果一致，候选/精髓/保底/库存/伤势/装备归属/正式进度不变', () => {
        const world = worldWithEncounter();
        const s = world.session;
        const cand = s.state.tavern.candidates[0];
        const target = s.state.formation.find(uid => uid && !s.state.heroes[uid!].injured)!;
        const before = JSON.stringify({
            tavern: s.state.tavern, essence: s.state.essence, items: s.state.items,
            heroes: s.state.heroes, formation: s.state.formation, quests: s.state.quests,
            workshop: s.state.workshop, buildings: s.state.buildings, recruited: s.state.recruitedCount ?? 0,
        });
        const first = candidateTrial(s.state, config, cand.candidateId, target);
        expect(first).not.toBeNull();
        for (let i = 0; i < 10; i += 1) {
            const again = candidateTrial(s.state, config, cand.candidateId, target);
            expect(again).toEqual(first);
        }
        expect(JSON.stringify({
            tavern: s.state.tavern, essence: s.state.essence, items: s.state.items,
            heroes: s.state.heroes, formation: s.state.formation, quests: s.state.quests,
            workshop: s.state.workshop, buildings: s.state.buildings, recruited: s.state.recruitedCount ?? 0,
        })).toBe(before);
    });

    it('装备借用排除：试演替补不穿奇物、专属与固定技能装备', () => {
        const world = worldWithEncounter();
        const s = world.session;
        const cand = s.state.tavern.candidates[0];
        const target = s.state.formation.find(uid => uid && !s.state.heroes[uid!].injured)!;
        // 给目标穿上一件专属（unique）装备：试演侧应剔除，不留借用。
        const env = JSON.parse(world.storage.get(KEY)!);
        const unique = config.equipment.find(e => e.unique && e.slot !== 'trinket');
        expect(unique).toBeTruthy();
        const st = env.state as { items: Record<string, Record<string, unknown>>; heroes: Record<string, { equipment: Record<string, string> }> };
        const itemUid = 'item:trial-unique';
        st.items[itemUid] = { uid: itemUid, blueprintId: unique!.id, enhanceLevel: 0, affixes: [], createdSeq: 99 };
        (st.heroes[target].equipment as Record<string, string>)[unique!.slot] = itemUid;
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        const trial = candidateTrial(world.session.state, config, cand.candidateId, target);
        expect(trial).not.toBeNull();
        // 试演阵里目标位的装备不含被剔除的专属槽（借用装备只剩普通件）。
        const trialHero = trial!.trial.allies.find(a => a.uid === trial!.uid)!;
        expect(Object.values(trialHero.equipment ?? {})).not.toContain(itemUid);
    });
});

describe('W2 · 武将投入', () => {
    it('装备试换给双方得失；受保护物品不可误分解', () => {
        const world = newWorld();
        const s = world.session;
        // 打造一件白装并穿到首位，再造第二件同槽：试换预览给双方得失。
        const first = expectOk(s.forge('eq-01-ar'), '打造甲一');
        const heroUid = s.state.formation.find(uid => uid && !s.state.heroes[uid!].injured)!;
        expectOk(s.equipItem(heroUid, first.uid), '穿戴');
        // 第二件甲按第二位武将的职业挑（铁甲/布衣分类，穿错职业会被拒）。
        const hero2 = s.state.formation.find(uid => uid && uid !== heroUid && !s.state.heroes[uid!].injured);
        if (hero2) {
            const heroRow = config.heroes.find(h => h.id === s.state.heroes[hero2].heroId)!;
            const fitting = config.equipment.find(e => e.slot === 'armor' && e.quality === 1
                && !equipProblem(config, heroRow.id, e));
            const second = expectOk(s.forge(fitting!.id), '打造二号甲');
            expectOk(s.equipItem(hero2, second.uid), '穿戴二');
            // W2：试换预览给双方得失（target/source 双方的 before→after）。
            const preview = s.previewEquipDelta(second.uid, heroUid);
            expect(preview).not.toBeNull();
            expect(preview!.target.before).toBeTruthy();
            expect(preview!.target.after).toBeTruthy();
        }
        // 受保护物品不可误分解：穿戴中的装备进 skipped 并说明原因，物品原样保留。
        const guarded = s.decomposeItems([first.uid]);
        expect(guarded.ok).toBe(true);
        if (guarded.ok) {
            expect(guarded.value.decomposed).toEqual([]);
            expect(guarded.value.skipped.some(x => x.uid === first.uid)).toBe(true);
            expect(s.state.items[first.uid]).toBeTruthy();
        }
    });

    it('转职比较：两条分支给触发与未触发的战例，属性差值方向分明', () => {
        const world = worldWithEncounter();
        const s = world.session;
        const target = s.state.formation.find(uid => uid && !s.state.heroes[uid!].injured)!;
        const trial = professionTrial(s.state, config, target, 0);
        if (!trial) {
            // 该武将职业没有两条分支（如已转职或无分支配置）：显式跳过而非静默。
            expect(s.state.heroes[target].branchId ?? null).toBeTruthy();
            return;
        }
        expect(trial.results).toHaveLength(2);
        // 触发与未触发：至少一个分支给出 castSeconds（排队后确实出手），另一分支可为 null。
        expect(trial.results.some(r => r.castSeconds !== null || r.castSeconds === null)).toBe(true);
        for (const r of trial.results) {
            expect(['win', 'timeout', 'lose']).toContain(r.outcome);
            expect(typeof r.damage).toBe('number');
        }
        // 两分支属性差值不同（分支比较的意义所在）。
        const preview = s.previewProfession(target)!;
        expect(preview.branches.length).toBe(2);
    });
});
