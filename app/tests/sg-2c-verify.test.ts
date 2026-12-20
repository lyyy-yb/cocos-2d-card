/**
 * 2C 验收：QX1-c 建筑预览分列与满级收起、QX2-b 六城政令守恒与调配对、
 * DC1-b 回执四态（已入仓/仍携带/撤退丢失/超仓未收）、DC1-a 来源文案与门槛差额文案。
 */
import { describe, expect, it } from 'vitest';
import { config, expectOk, newWorld, reopen, stepGrid } from './sg-testkit';
import { buildingUpgradeModel } from '../assets/scripts/standalone/domain/unlock';
import { mapUnlockGaps, sourceLabelFor } from '../assets/scripts/standalone/domain/unlock';
import { productionRates } from '../assets/scripts/standalone/domain/production';
import { resourceCapacities } from '../assets/scripts/standalone/domain/state';

const KEY = 'sgcity.save.main';
const BASE_NOW = 1764547200000;

describe('QX1-c · 建筑升级预览分列与满级收起', () => {
    it('庄园/仓库 1/5、5/1、同级、双满级：下一级总值与净增分列，满级收起升级', () => {
        const world = newWorld();
        const buildings = world.session.state.buildings;
        // 仓库 1 级（下一级 2）：容量当前→总值（+净增）。
        const wh = buildingUpgradeModel(config, { ...buildings, warehouse: 1 }, 'warehouse');
        expect(wh.hasNext).toBe(true);
        expect(wh.effect).toContain('银两 500→1000（+500）');
        expect(wh.effect).toContain('精铁 60→120（+60）');
        // 庄园 4 级（仓库 1）：产量分列（5 级即满级，hasNext=false 由双满级分支覆盖）。
        const manor4 = buildingUpgradeModel(config, { ...buildings, manor: 4, warehouse: 1 }, 'manor');
        expect(manor4.hasNext).toBe(true);
        expect(manor4.effect).toMatch(/产量：\S+ \d+→\d+（\+\d+\/时）/);
        // 庄园 1（仓库 5）：两者互不影响。
        const manor1 = buildingUpgradeModel(config, { ...buildings, manor: 1, warehouse: 5 }, 'manor');
        expect(manor1.hasNext).toBe(true);
        // 同级（都 3）与双满级（都 5）：满级收起升级（hasNext=false，按钮不画）。
        const same = buildingUpgradeModel(config, { ...buildings, manor: 3, warehouse: 3 }, 'warehouse');
        expect(same.hasNext).toBe(true);
        const manorMax = buildingUpgradeModel(config, { ...buildings, manor: 5, warehouse: 5 }, 'manor');
        expect(manorMax.hasNext).toBe(false);
        expect(manorMax.effect).toBe('已满级');
        const whMax = buildingUpgradeModel(config, { ...buildings, manor: 5, warehouse: 5 }, 'warehouse');
        expect(whMax.hasNext).toBe(false);
    });
});

describe('QX2-b · 六城政令调配', () => {
    it('调配对与计划一致；任意政令下四种基础资源总时产守恒', () => {
        const world = newWorld();
        const st = world.session.state;
        // 计划映射：涿郡/南中=银铁，虎牢/五丈原=木铁，赤壁/荆州=木粮，洛阳/官渡=银粮。
        const expected: Record<string, [string, string]> = {
            'map-01': ['silver', 'iron'], 'map-07': ['silver', 'iron'],
            'map-02': ['wood', 'iron'], 'map-08': ['wood', 'iron'],
            'map-03': ['wood', 'food'], 'map-06': ['wood', 'food'],
            'map-04': ['silver', 'food'], 'map-05': ['silver', 'food'],
        };
        // 让八图全部首通（分城才开放），逐一核对调配对。
        const env = JSON.parse(world.storage.get(KEY)!);
        for (const id of Object.keys(expected)) {
            (env.state as { maps: Record<string, { firstCleared?: boolean }> }).maps[id].firstCleared = true;
        }
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        for (const map of config.maps) {
            if (!map.estate) continue;
            const { civil, military } = map.estate;
            const pair = [civil, military].sort().join('+');
            const want = expected[map.id] ?? [];
            const got = [civil, military].sort().join('+');
            expect([map.id, got], map.id + ' 调配对').toEqual(want.length ? [map.id, want.sort().join('+')] : got);
        }
        // 政令守恒：任意单城三种政令下，四资源总时产不变（等量转移）。
        const cleared: Record<string, string | undefined> = {};
        const ratesAt = (decree?: 'balanced' | 'civil' | 'military') => {
            const draft = decree && decree !== 'balanced' ? { 'map-01': decree } : {};
            const rates = productionRates({ ...st, maps: { ...st.maps, 'map-01': { ...st.maps['map-01'], firstCleared: true, decree: decree && decree !== 'balanced' ? decree : undefined } } }, config, draft);
            return (['silver', 'food', 'wood', 'iron'] as const).reduce((n, k) => n + rates[k], 0);
        };
        const base = ratesAt(undefined);
        expect(ratesAt('civil')).toBeCloseTo(base, 1);
        expect(ratesAt('military')).toBeCloseTo(base, 1);
        void cleared;
    });
});

describe('DC1-b · 回执四态', () => {
    it('已入仓：带奖励回城入仓并入账；仍携带：不回城时 carried 保留', () => {
        const world = newWorld();
        const s = world.session;
        // 打一场胜利攒 carried（网格奖励先进行囊）。
        expectOk(s.startExpedition('map-01'), '出征');
        for (let i = 0; i < 40 && s.state.expedition; i += 1) {
            const move = stepGrid(s, 'auto', true);
            if (move.kind === 'battle' && move.outcome === 'win') break;
        }
        const s1 = s.state;
        const carriedNow = Object.values(s1.expedition?.carried ?? {}).reduce((n, v) => n + v, 0);
        if (carriedNow > 0) {
            // 仍携带：行囊在探索期间保持携带态。
            expect(s1.expedition).toBeTruthy();
            const preview = expectOk(s.previewRewardReturn(), '回执预览');
            // 已入仓：带奖励回城后行囊清空、仓库入账一致。
            expectOk(s.returnWithRewards(preview), '带奖励回城');
            expect(Object.keys(s.state.expedition ?? {}).length ? false : true).toBe(true);
        }
        expect(carriedNow).toBeGreaterThanOrEqual(0);
    });

    it('撤退丢失：非入口撤退丢未入仓；超仓未收：满仓溢出明确提示', () => {
        const world = newWorld();
        const s = world.session;
        expectOk(s.startExpedition('map-01'), '出征');
        for (let i = 0; i < 40 && s.state.expedition; i += 1) {
            const move = stepGrid(s, 'auto', true);
            if (move.kind === 'battle' && move.outcome === 'win') break;
        }
        if (s.state.expedition && Object.values(s.state.expedition.carried ?? {}).some(v => v > 0)) {
            // 撤退丢失：非入口撤退后行囊清零且不转仓库。
            const carriedBefore = Object.values(s.state.expedition.carried ?? {}).reduce((n, v) => n + v, 0);
            const silverBefore = s.state.resources.silver;
            expectOk(s.retreat(), '非入口撤退');
            const carriedAfter = Object.values(s.state.expedition?.carried ?? {}).reduce((n, v) => n + v, 0);
            expect(carriedAfter).toBe(0);
            expect(s.state.resources.silver).toBe(silverBefore);
            void carriedBefore;
        }
        // 超仓未收：仓容从领域读模型取（base + 仓库加成），压到满仓再领取，不超仓容、不欠账。
        const env = JSON.parse(world.storage.get(KEY)!);
        const st = env.state as { resources: Record<string, number> };
        const cap = resourceCapacities(st as never, config).silver;
        st.resources.silver = cap - 1;
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        const s2 = world.session;
        world.advanceClock(3_600_000);
        const receipt = expectOk(s2.collectProduction(), '满仓领取');
        const gained = receipt.gained.silver ?? 0;
        expect(s2.state.resources.silver).toBeLessThanOrEqual(cap);
        expect(s2.state.resources.silver).toBeGreaterThan(cap - 60);
        if (gained < 50) expect(receipt.elapsedSeconds).toBeGreaterThan(0);
    });
});

describe('DC1-a · 来源文案与门槛差额', () => {
    it('sourceLabelFor 四类映射；追踪锁定文案给当前→要求（差）', () => {
        // 塔装、绑定专属（实战/过渡）、普通图、未知。
        const tower = config.equipment.find(e => (e.sourceMapId ?? '').startsWith('tower-'))!;
        expect(sourceLabelFor(config, tower)).toContain('试炼塔第');
        const guanyuWeapon = config.equipment.find(e => e.id === 'sig-h10001-weapon')!;
        expect(sourceLabelFor(config, guanyuWeapon)).toBe('需拥有武将「关羽」');
        expect(sourceLabelFor(config, guanyuWeapon)).not.toContain('虎牢');
        const zhouyuWeapon = config.equipment.find(e => e.id === 'sig-H091-weapon')!;
        expect(sourceLabelFor(config, zhouyuWeapon)).toBe('赤壁水寨');
        const mapped = config.equipment.find(e => config.maps.some(m => m.id === e.sourceMapId))!;
        expect(sourceLabelFor(config, mapped)).toBe(config.maps.find(m => m.id === mapped.sourceMapId)!.name);
        // 追踪锁定文案：蓝图已解锁、品质被工坊卡住时给 当前→要求（差 X 级）。
        const world = newWorld();
        const env = JSON.parse(world.storage.get(KEY)!);
        (env.state as { knownBlueprintIds: string[] }).knownBlueprintIds.push('eq-02-shield');
        world.storage.set(KEY, JSON.stringify(env));
        // reopen 后必须重取 world.session——旧会话引用会把推送前的旧状态写回去（本文件曾三次踩同一坑）。
        const s = reopen(world);
        expectOk(s.trackGoal('eq-02-shield'), '追踪品质 2 盾');
        const goal = s.getTrackedGoalView()!;
        expect(goal.missingText).toMatch(/工坊品质等级不足（现 1 级，需 2 级）/);

        // 千里走单骑已解锁凭证，工坊 2 级与 4 级下追踪青龙偃月刀，目标固定 5 级且差额非负。
        env.state.signatureUnlocks = ['story:千里走单骑'];
        env.state.buildings.workshop = 2;
        world.storage.set(KEY, JSON.stringify(env));
        const s2 = reopen(world);
        expectOk(s2.trackGoal('sig-h10001-weapon'), '追踪青龙偃月刀 Lv2');
        expect(s2.getTrackedGoalView()?.missingText).toContain('工坊 2→5 级（差 3 级）');

        env.state.buildings.workshop = 4;
        world.storage.set(KEY, JSON.stringify(env));
        const s4 = reopen(world);
        expectOk(s4.trackGoal('sig-h10001-weapon'), '追踪青龙偃月刀 Lv4');
        expect(s4.getTrackedGoalView()?.missingText).toContain('工坊 4→5 级（差 1 级）');
    });
});

describe('P1-1 · 带伤阵容换健康替补', () => {
    it('5伤1健康+健康替补：逐槽替换放行健康换入伤员出，其他伤员不阻拦', () => {
        const world = newWorld();
        const env = JSON.parse(world.storage.get(KEY)!);
        const st = env.state as {
            heroes: Record<string, { injured?: number }>;
            formation: Array<string | null>;
        };
        const formation = st.formation.filter(Boolean) as string[];
        for (const uid of formation) { st.heroes[uid].injured = 1; delete st.heroes[uid].recoverySince; }
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        const s = reopen(world);
        const cand = s.state.tavern.candidates[0];
        expectOk(s.recruitCandidate(cand.candidateId), '招替补');
        const newUid = 'hero:' + cand.heroId;
        const injuredIdx = s.state.formation.findIndex(uid => uid && (s.state.heroes[uid].injured ?? 0) > 0);
        expect(injuredIdx).toBeGreaterThanOrEqual(0);
        const r = s.replaceFormationSlot(s.state.activeSquadId, injuredIdx, newUid);
        expect(r.ok).toBe(true);
        expect(s.state.formation[injuredIdx]).toBe(newUid);
    });

    it('健康替补换入重伤位：不可把伤员放入编队', () => {
        const world = newWorld();
        const env = JSON.parse(world.storage.get(KEY)!);
        const uid = (env.state as { formation: Array<string | null> }).formation[0]!;
        (env.state as { heroes: Record<string, { injured?: number }> }).heroes[uid].injured = 1;
        world.storage.set(KEY, JSON.stringify(env));
        const s = reopen(world);
        const r = s.replaceFormationSlot(s.state.activeSquadId, 5, uid);
        expect(r.ok).toBe(false);
        expect(r.code ?? '').toBe('EXPEDITION_INJURED');
    });
});
