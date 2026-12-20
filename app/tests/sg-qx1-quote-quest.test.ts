/**
 * 2A 前置核对与 QX1/QX2 的会话与纯函数回归。
 *
 * - QX1-b：工坊升级与配方打造的双报价取舍，五种库存组合按计划文档已测样例逐项钉死。
 * - QX1-a：锁图缺口判断（前置未通指前置；已通差建筑指建筑；当前/要求/差额）。
 * - P1-2 任务资格：招募/打造按真实事件判定，新档五将与开局赠装不再凭空领奖；未知任务拒绝。
 * - QX2-c：回执对照——「现在收后离开」与「不领直接离开」两条路径按离线验收的 16/40/24 口径复现。
 * - QX2-a：备料目标可临时指定（升级工坊），缺省仍按主动追踪。
 */
import { describe, expect, it } from 'vitest';
import type { ResourceBag, ResourceId } from '../assets/scripts/standalone/domain/config';
import { dualQuoteLines, missingOfCost, nearestUnlockGap, quoteTradeOff } from '../assets/scripts/standalone/domain/unlock';
import { config, expectOk, newWorld, playBattle, reopen } from './sg-testkit';

const KEY = 'sgcity.save.main';
const UP: ResourceBag = { silver: 360, wood: 120, iron: 30 };
const FORGE: ResourceBag = { silver: 100, iron: 18 };
const res = (silver: number, wood: number, iron: number) =>
    ({ silver, wood, iron } as Record<ResourceId, number>);

describe('QX1-b · 双报价取舍（计划文档五种库存样例）', () => {
    it('420/120/30：分别可付、合计不够，两个顺序各差 40 银 18 铁', () => {
        const t = quoteTradeOff(UP, FORGE, undefined, res(420, 120, 30));
        expect(t.bothPayable).toBe(true);
        expect(t.tradeOff).toBe(true);
        expect(t.upgradeMissing).toEqual({});
        expect(t.forgeMissing).toEqual({});
        expect(t.forgeAfterUpgrade).toEqual({ silver: 40, iron: 18 });
        expect(t.upgradeAfterForge).toEqual({ silver: 40, iron: 18 });
    });

    it('460/120/48：可连续做完两项，零余额，无冲突警告', () => {
        const t = quoteTradeOff(UP, FORGE, undefined, res(460, 120, 48));
        expect(t.bothPayable).toBe(true);
        expect(t.tradeOff).toBe(false);
        expect(t.forgeAfterUpgrade).toEqual({});
        expect(t.upgradeAfterForge).toEqual({});
    });

    it('490/59/33：仅够造盾——升级原缺 61 木，造盾后升级另缺 15 铁', () => {
        const t = quoteTradeOff(UP, FORGE, undefined, res(490, 59, 33));
        expect(t.bothPayable).toBe(false);
        expect(t.upgradeMissing).toEqual({ wood: 61 });
        expect(t.forgeMissing).toEqual({});
        expect(t.upgradeAfterForge).toEqual({ wood: 61, iron: 15 });
    });

    it('600/120/72 且配方被品质锁住：仅可先升级，不提示缺图纸缺料', () => {
        const t = quoteTradeOff(UP, null, '工坊 2 级才解锁该品质', res(600, 120, 72));
        expect(t.bothPayable).toBe(false);
        expect(t.forgeCost).toBeNull();
        expect(t.upgradeMissing).toEqual({});
        expect(t.forgeAfterUpgrade).toBeNull();
    });

    it('485/145/1 与 565/185/6：都付不起，原缺口分别 29/17 与 24/12 铁', () => {
        const a = quoteTradeOff(UP, FORGE, undefined, res(485, 145, 1));
        expect(a.upgradeMissing).toEqual({ iron: 29 });
        expect(a.forgeMissing).toEqual({ iron: 17 });
        const b = quoteTradeOff(UP, FORGE, undefined, res(565, 185, 6));
        expect(b.upgradeMissing).toEqual({ iron: 24 });
        expect(b.forgeMissing).toEqual({ iron: 12 });
    });

    it('报价来自会话 costOf：工坊二级 360/120/30、团盾 100/18（赤壁战前场景口径）', () => {
        const world = newWorld();
        const env = JSON.parse(world.storage.get(KEY)!);
        const st = env.state as { maps: Record<string, { firstCleared?: boolean; unlocked?: boolean }>;
            buildings: Record<string, number>; resources: Record<string, number> };
        st.maps['map-01'].firstCleared = true;
        st.maps['map-02'].firstCleared = true;
        st.buildings.workshop = 1;
        st.resources = { ...st.resources, silver: 420, wood: 120, iron: 30 };
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        const up = expectOk(world.session.costOf('building', 'workshop'), '升级报价');
        expect(up.cost).toEqual({ silver: 360, wood: 120, iron: 30 });
        const shield = expectOk(world.session.costOf('forge', 'eq-01-shield'), '团盾报价');
        expect(shield.cost).toEqual({ silver: 100, iron: 18 });
        // 与 QX1 样例同口径：分别可付、合计不够。
        const t = quoteTradeOff(up.cost, shield.cost, undefined, world.session.state.resources);
        expect(t.tradeOff).toBe(true);
    });

    it('dualQuoteLines 五种口径：品质锁(600/120/72)说明必先升级及余料、490/59/33 列原缺与新增缺铁 15', () => {
        const b = { name: '工坊', need: 2, current: 1 };
        const shield2 = config.equipment.find(e => e.id === 'eq-02-shield')!;
        // 600/120/72 + 镔铁战盾（品质 2 锁定）：必须先升工坊，升后余银铁可造。
        const tLock = quoteTradeOff(UP, null, '工坊 2 级才解锁该品质', res(600, 120, 72));
        const lockLines = dualQuoteLines(b, shield2.name, tLock, shield2.forgeCost, res(600, 120, 72));
        expect(lockLines.join('\n')).toContain('必须先升工坊');
        expect(lockLines.join('\n')).toContain('升级后余 银两240 · 精铁42');
        // 490/59/33：原缺木材 61，先造团盾后新增缺精铁 15。
        const tPart = quoteTradeOff(UP, FORGE, undefined, res(490, 59, 33));
        const partLines = dualQuoteLines(b, '团盾', tPart);
        expect(partLines.join('\n')).toContain('原缺 木材61');
        expect(partLines.join('\n')).toContain('精铁15');
    });
});

describe('QX1-a · 锁图缺口', () => {
    function stateWith(firstCleared: number, workshop: number) {
        const world = newWorld();
        const env = JSON.parse(world.storage.get(KEY)!);
        const st = env.state as { maps: Record<string, { firstCleared?: boolean }>; buildings: Record<string, number> };
        for (const id of ['map-01', 'map-02'].slice(0, firstCleared)) st.maps[id].firstCleared = true;
        st.buildings.workshop = workshop;
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        return world.session;
    }

    it('虎牢未通：赤壁的缺口指向前置；虎牢已通：指向工坊差额', () => {
        // 虎牢（map-02）未通：它是「已解锁未首通」的可打图，军令优先指向它（主城层排序保证）；
        // 缺口表如实报告赤壁的前置未通。
        const s1 = stateWith(1, 1);
        const gap1 = nearestUnlockGap(s1.state, config);
        expect(gap1?.mapId).toBe('map-03');
        expect(gap1?.bossOk).toBe(false);
        expect(gap1?.bossMapName).toBe('虎牢古道');
        // 虎牢未通时工坊往往也还没升：缺口同时存在，但标题按「先通前置」优先（gapHeadline 口径）。
        expect(gap1?.building?.id).toBe('workshop');
        // 虎牢已通、工坊一级：最近缺口 = 赤壁的工坊 2 级（现 1，差 1 级）。
        const s2 = stateWith(2, 1);
        const gap = nearestUnlockGap(s2.state, config);
        expect(gap?.mapId).toBe('map-03');
        expect(gap?.bossOk).toBe(true);
        expect(gap?.building).toEqual({ id: 'workshop', name: '工坊', need: 2, current: 1 });
    });

    it('missingOfCost 只列不足项', () => {
        expect(missingOfCost({ silver: 360, iron: 30 }, res(400, 100, 10))).toEqual({ iron: 20 });
        expect(missingOfCost({ silver: 100 }, res(400, 0, 0))).toEqual({});
    });
});

describe('P1-2 · 任务资格按真实事件判定', () => {
    it('塔首通等途径发放的装备不算打造；未知任务拒绝；重复领取拒绝', () => {
        const world = newWorld();
        // 塔首通会直接发放成品装备（非打造）：构造一件来路不是打造的装备，持有不证明打造。
        const env = JSON.parse(world.storage.get(KEY)!);
        (env.state as { items: Record<string, unknown> }).items['item:gift'] = {
            uid: 'item:gift', blueprintId: 'eq-01-ar', enhanceLevel: 0,
            affixes: [{ stat: 'atk', value: 5 }], createdSeq: 1,
        };
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        const s = world.session;
        expect(Object.keys(s.state.items).length).toBeGreaterThan(0);
        expect(s.completeQuest('quest-forge').code).toBe('QUEST_INCOMPLETE');
        expect(s.completeQuest('quest-nope').code).toBe('UNKNOWN_ID');
        // 打造一件（白装图纸开局已学）后任务可完成并可领，重复领取拒绝。
        expectOk(s.forge('eq-01-ar'), '打造');
        expect(s.state.workshop.totalForged).toBe(1);
        expectOk(s.completeQuest('quest-forge'), '完成打造任务');
        const claim = expectOk(s.claimQuest('quest-forge'), '领奖');
        expect(claim.reward).toMatchObject({ silver: 100, iron: 10 });
        expect(s.claimQuest('quest-forge').code).toBe('ALREADY_CLAIMED');
        // 已完成的任务不能凭空再造一份（completeQuest 幂等）。
        expect(s.completeQuest('quest-forge')).toMatchObject({ ok: true, value: false });
    });

    it('真实招募后招募任务可领；击败张角与通关第 1 层按真实进度判定', () => {
        const world = newWorld();
        const s = world.session;
        expect(s.completeQuest('quest-boss').code).toBe('QUEST_INCOMPLETE');
        expect(s.completeQuest('quest-tower').code).toBe('QUEST_INCOMPLETE');
        // 招募一名候选（酒馆 1 级、银两够）。
        const cand = s.state.tavern.candidates[0];
        expect(cand).toBeTruthy();
        expectOk(s.recruitCandidate(cand.candidateId), '招募');
        expect(s.state.recruitedCount).toBe(1);
        expectOk(s.completeQuest('quest-recruit'), '完成招募任务');
        // 击败张角（map-01 首通）与塔第 1 层按真实进度。
        const env = JSON.parse(world.storage.get(KEY)!);
        env.state.maps['map-01'].firstCleared = true;
        env.state.tower.maxUnlocked = 1;
        env.state.tower.resumeFloor = 1;
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        expectOk(world.session.completeQuest('quest-boss'), '完成击败张角');
        // 塔第 1 层要真通关：直接拨 maxUnlocked 不算，打赢一场才算（合成战报驱动结算）。
        expect(world.session.completeQuest('quest-tower').code).toBe('QUEST_INCOMPLETE');
        const key = expectOk(world.session.challengeTowerFloor(1), '挑战第 1 层');
        const summary = {
            outcome: 'win', ticks: 60, allyAlive: 6, allyHpPermille: 700, rounds: 2, checksum: 12345,
            allyHpPermilleByUid: {}, allyEnergyByUid: {}, allyCooldownsByUid: {},
            downedCounts: {}, downedAtEnd: [], unitStats: [],
        } as Parameters<typeof world.session.settleTowerBattle>[1];
        expectOk(world.session.settleTowerBattle(key, summary, []), '结算');
        expect(world.session.state.tower.maxCleared).toBe(1);
        expectOk(world.session.completeQuest('quest-tower'), '完成塔层任务');
    });

    it('存档含未知任务 ID 时 claimQuest 仍拒绝且不发奖', () => {
        const world = newWorld();
        const env = JSON.parse(world.storage.get(KEY)!);
        env.state.quests.completed.push('quest-ghost');
        world.storage.set(KEY, JSON.stringify(env));
        const s = reopen(world);
        const before = { ...s.state.resources };
        const r = s.claimQuest('quest-ghost');
        expect(r.ok).toBe(false);
        expect(r.ok ? '' : r.code).toBe('UNKNOWN_ID');
        expect(s.state.resources).toEqual(before);
    });
});

describe('QX2 · 回执对照与临时备料目标', () => {
    it('离线验收口径：积 2 小时再离开 8 小时，现在收共 40 铁、不领共 24 铁', () => {
        const world = newWorld();
        const env = JSON.parse(world.storage.get(KEY)!);
        const st = env.state as { maps: Record<string, { firstCleared?: boolean }>;
            resources: Record<string, number>; lastProductionAt: number };
        st.maps['map-01'].firstCleared = true;
        st.resources.iron = 0;
        // 庄园一级精铁 8/小时；先积 2 小时。
        st.lastProductionAt = world.now() - 7_200_000;
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        // 现在收：2 小时整 16 铁（离线上限 3 小时不约束这段）。
        const collected = expectOk(world.session.collectProduction(), '现在收');
        expect(collected.gained.iron).toBe(16);
        // 预览 8 小时（维持原政令）：尾巴按 3 小时上限收 24；「不领直接离开」整段 10 小时也压在 3 小时上限 → 24。
        const p = expectOk(world.session.previewEstates({}, 8), '预览');
        const iron = p.lines.find(l => l.key === 'iron')!;
        expect(iron.currentGain).toBe(24);
        expect(iron.noCollectGain).toBe(24);
        // 仓库升到五级后再看同跨度：现在收后离开 = 24 + 64（8 小时全在），不领 = 10 小时压 7 小时上限 = 56。
        const env2 = JSON.parse(world.storage.get(KEY)!);
        (env2.state as { buildings: Record<string, number>; resources: Record<string, number>; lastProductionAt: number })
            .buildings.warehouse = 5;
        (env2.state as { resources: Record<string, number> }).resources.iron = 0;
        (env2.state as { lastProductionAt: number }).lastProductionAt = world.now() - 7_200_000;
        world.storage.set(KEY, JSON.stringify(env2));
        world.session = reopen(world);
        const p2 = expectOk(world.session.previewEstates({}, 8), '大仓预览');
        const iron2 = p2.lines.find(l => l.key === 'iron')!;
        // 不领：10 小时整段压 7 小时上限（仓五 25200 秒）→ 56；现在收：先收 16，尾巴 8 小时压 7 小时 → 56，合计 72。
        expect(iron2.noCollectGain).toBe(56);
        expect(iron2.currentGain).toBe(56);
        expect((p2.pending.iron ?? 0) + iron2.currentGain).toBe(72);
    });

    it('备料目标可临时指定为升级工坊；缺省仍按主动追踪', () => {
        const world = newWorld();
        const env = JSON.parse(world.storage.get(KEY)!);
        const st = env.state as { maps: Record<string, { firstCleared?: boolean; unlocked?: boolean }>;
            buildings: Record<string, number>; resources: Record<string, number> };
        st.maps['map-01'].firstCleared = true;
        st.maps['map-02'].firstCleared = true;
        st.buildings.workshop = 1;
        st.resources = { ...st.resources, silver: 0, wood: 0, iron: 0 };
        world.storage.set(KEY, JSON.stringify(env));
        world.session = reopen(world);
        expectOk(world.session.trackGoal('eq-01-shield'), '追踪团盾');
        const up = expectOk(world.session.costOf('building', 'workshop'), '升级报价');
        // 临时目标 = 升级工坊：备料等待按升级费用算。
        const p = expectOk(world.session.previewEstates({}, 8, { name: '升级工坊2级', cost: up.cost }), '临时目标预览');
        expect(p.supply?.name).toBe('升级工坊2级');
        // 缺省：按主动追踪团盾。
        const p2 = expectOk(world.session.previewEstates({}, 8), '缺省预览');
        expect(p2.supply?.name).toBe('团盾');
        expect(p2.supplyBottlenecks?.current?.some(b => b.key === 'iron')).toBe(true);
    });

    it('庄园/仓库 5/1 与 1/5：getManorView 分开展示两栋建筑，不误报双满或容量无', () => {
        const world = newWorld();
        const env = JSON.parse(world.storage.get(KEY)!);
        env.state.buildings.manor = 5;
        env.state.buildings.warehouse = 1;
        world.storage.set(KEY, JSON.stringify(env));
        const v51 = reopen(world).getManorView();
        expect(v51.level).toBe(5);
        expect(v51.warehouseLevel).toBe(1);
        expect(v51.upgradePreview).toContain('庄园 Lv.5 已满级');
        expect(v51.upgradePreview).toContain('仓库 Lv.1→2');

        env.state.buildings.manor = 1;
        env.state.buildings.warehouse = 5;
        world.storage.set(KEY, JSON.stringify(env));
        const v15 = reopen(world).getManorView();
        expect(v15.level).toBe(1);
        expect(v15.warehouseLevel).toBe(5);
        expect(v15.upgradePreview).toContain('庄园 Lv.1→2');
        expect(v15.upgradePreview).toContain('仓库 Lv.5 已满级');
        expect(v15.upgradePreview).not.toContain('容量 无');
    });
});
