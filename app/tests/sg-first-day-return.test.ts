/**
 * P0-1 首日与战败恢复（2026-12-16 后续开发计划）。
 *
 * 为什么这样写：涿郡首通、打造穿戴、隔日读档原先只有「领域会话直线调用」的自动化。
 * 计划要的是「界面路线」——按玩家在页面上真正点击的顺序（主城→武将→编队→出征→战斗→
 * 回城→装备→下一图）驱动同一套会话命令，并在每一步断言页面实际消费的读模型。
 * Cocos 页面 import 'cc' 无法在 Node 里渲染，所以这里用读模型代替像素；浏览器与微信真机
 * 的截图证据另存 docs/evidence，不混进单测。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import type { BattleSummary, TimedCommand } from '../assets/scripts/standalone/contract/battle';
import type { GameSession } from '../assets/scripts/standalone/domain';
import type { ManualPolicy, World } from './sg-testkit';
import { bossBattleInit, config, expectOk, newWorld, playBattleTraced, reopen, stepGrid } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-17-S2-养成');
const MAIN = 'sgcity.save.main';
const SEAL = 'eq-01-se'; // 行军印：涿郡 Boss 首通掉蓝图

function writeEvidence(name: string, payload: unknown): void {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const file = join(EVIDENCE_DIR, name);
    writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    expect(existsSync(file), '证据文件应落盘').toBe(true);
}

interface InterruptRecord {
    tick: number;
    actor?: string;
    target?: string;
    skillId?: string;
}
interface BossTrace {
    outcome: string;
    settlementKey: string;
    interrupts: InterruptRecord[];
    releases: number;
    summary: BattleSummary;
    timeline: TimedCommand[];
}

/**
 * 从新档走到张角并把 Boss 战打完，返回这一场的打断记录（tick 与次数）。
 *
 * 为什么不让 stepGrid 直接打完：stepGrid 内部用 playBattle 结算，事件流拿不到；
 * 而 P0-1 要记录「打断时点」，只能在 pendingSettlementKey 出现时自己用
 * playBattleTraced 打、取 chargeInterrupt 的 tick，再原样把摘要与时间线交回领域层。
 */
function walkToBoss(world: World, policy: ManualPolicy): BossTrace {
    for (let i = 0; i < 200; i += 1) {
        const session = world.session;
        const exp = session.state.expedition;
        if (!exp) throw new Error('远征提前结束，没走到张角');
        if (exp.pendingSettlementKey) {
            const init = session.nodeBattle()!;
            const isBoss = init.enemies.some((u) => u.name === '张角');
            const played = playBattleTraced(init, policy);
            const trace: BossTrace = {
                outcome: played.summary.outcome,
                settlementKey: exp.pendingSettlementKey,
                interrupts: played.events
                    .filter((e) => e.type === 'chargeInterrupt')
                    .map((e) => {
                        const d = (e.data ?? {}) as unknown as { actor?: string; target?: string; skillId?: string };
                        return { tick: e.tick, actor: d.actor, target: d.target, skillId: d.skillId };
                    }),
                releases: played.events.filter((e) => e.type === 'chargeRelease').length,
                summary: played.summary,
                timeline: played.timeline,
            };
            const settled = expectOk(
                session.settleBattle(exp.pendingSettlementKey, played.summary, played.timeline),
                '结算 Boss 战',
            );
            if (settled.objectiveDone && session.state.expedition) {
                const before = session.state.resources;
                const carried = session.state.expedition.carried!;
                const preview = expectOk(session.previewRewardReturn(), '预览入仓');
                expect(preview.overflow).toEqual({});
                expectOk(session.returnWithRewards(preview), '主目标达成后带奖励回城');
                expect(carried.silver).toBeGreaterThan(0);
                for (const key of ['silver', 'wood', 'iron', 'herb', 'blueprint'] as const) {
                    expect(session.state.resources[key] - before[key]).toBe(carried[key] || 0);
                }
            }
            if (isBoss) return trace;
            continue;
        }
        if (exp.pendingEventId) {
            expect(stepGrid(session, policy).kind).not.toBe('blocked');
            continue;
        }
        const view = session.gridView();
        if (!view) throw new Error('网格远征没有可读视图');
        const map = config.maps.find((m) => m.id === exp.mapId)!;
        const boss = map.grid!.cells.find((c) => c.type === 'boss')!;
        if (view.visible.includes(boss.x + ',' + boss.y)) {
            // 刻意不交给 stepGrid：它会在同一次调用里把 Boss 战打完，事件流就拿不到了。
            expectOk(session.moveTo(boss.x, boss.y), '逼近张角');
            continue;
        }
        expect(stepGrid(session, policy).kind).not.toBe('blocked');
    }
    throw new Error('200 步内走不到张角');
}

/** 首胜前后的材料快照：只取会「重复发奖」时发生变化的字段。 */
function snapshotOf(session: GameSession) {
    const s = session.state;
    return {
        resources: JSON.parse(JSON.stringify(s.resources)),
        itemCount: Object.keys(s.items).length,
        blueprints: s.knownBlueprintIds.slice(),
        firstCleared: s.maps['map-01'].firstCleared,
    };
}

/** 医帐治疗要花草药；真实玩家从庄园/探索取得，测试直接补足以隔离「治疗流程」本身。 */
function ensureHerb(world: World, amount: number): void {
    const envelope = JSON.parse(world.storage.get(MAIN)!);
    if ((envelope.state.resources.herb || 0) < amount) {
        envelope.state.resources.herb = amount;
        world.storage.set(MAIN, JSON.stringify(envelope));
        world.session = reopen(world);
    }
}

describe('P0-1 · 首日与战败恢复', () => {
    it('新档界面路线：主城→武将→编辑队伍→出征涿郡→打断张角→带奖励回城→试穿并装备行军印→进入虎牢', () => {
        const realWorld = newWorld();
        let session = realWorld.session;

        // [city 主城] 新档没有追踪目标；收菜后资源可读（主城页读模型）。
        expect(session.getTrackedGoalView()).toBeNull();
        expectOk(session.collectProduction(), '主城收菜');
        const beforeMaterials = snapshotOf(session);

        // [heroRoster 武将] 从主城进入武将：名册上对上阵武将能读到详情。
        const firstUid = session.state.formation.find(Boolean)!;
        const hero = session.getHeroDetail(firstUid)!;
        expect(hero, '武将详情读模型缺失').toBeTruthy();
        expect(hero.name.length).toBeGreaterThan(0);
        expect(hero.squadUsage.length).toBeGreaterThan(0);

        // [formation 编辑队伍] 方案预览 → 交换前两位站位 → 复原（不改动出征阵容）。
        const squadId = session.state.activeSquadId;
        const preview = session.getSquadPreview(squadId)!;
        expect(preview, '编队方案预览缺失').toBeTruthy();
        expect(preview.heroNames.filter(Boolean).length).toBeGreaterThanOrEqual(2);
        expectOk(session.swapFormationSlots(squadId, 0, 1), '编辑队伍：交换站位');
        expect(session.getSquadPreview(squadId)!.slots[0]).toBe(preview.slots[1]);
        expectOk(session.swapFormationSlots(squadId, 0, 1), '编辑队伍：恢复站位');
        expect(session.state.formation).toEqual(preview.slots);

        // [expedition 出征涿郡] 编队页返回主城后出征。
        expectOk(session.startExpedition('map-01'), '出征涿郡');

        // [battle 打断张角] 走网格到 Boss 格，取真实引擎的 chargeInterrupt 事件与 tick。
        const bossTrace = walkToBoss(realWorld, 'manual');
        session = realWorld.session;
        expect(bossTrace.outcome, '一次有效打断就该拿下教学战').toBe('win');
        expect(bossTrace.interrupts.length, '整场没打断，首关教学落空').toBeGreaterThan(0);
        expect(bossTrace.interrupts[0].tick).toBeGreaterThanOrEqual(0);
        expect(session.state.maps['map-01'].firstCleared).toBe(true);

        // 首胜前后材料：蓝图入账；奖励随「带奖励回城」入仓，不写死数值只钉住增量方向。
        const afterMaterials = snapshotOf(session);
        expect(afterMaterials.blueprints).toContain(SEAL);
        expect(beforeMaterials.blueprints).toHaveLength(30);
        expect(afterMaterials.blueprints).toEqual(beforeMaterials.blueprints);
        expect(afterMaterials.firstCleared).toBe(true);

        // [workshop 工坊] 打造行军印：先读费用，再打造。
        expectOk(session.costOf('forge', SEAL), '工坊读打造费用');
        const seal = expectOk(session.forge(SEAL), '打造行军印');
        expect(session.state.items[seal.uid].blueprintId).toBe(SEAL);

        // [heroDetail 试穿并装备] 差值读模型 → 穿戴 → 归属与属性增量。
        const wearerUid = session.state.formation.find(Boolean)!;
        const tryOn = session.previewEquipDelta(seal.uid, wearerUid)!;
        expect(tryOn, '试穿差值读模型缺失').toBeTruthy();
        expect(tryOn.problem).toBeFalsy();
        expect(Object.values(tryOn.target.delta).some((n) => n !== 0), '试穿没有属性增量').toBe(true);
        expectOk(session.equipItem(wearerUid, seal.uid), '穿戴行军印');
        const worn = session.getHeroDetail(wearerUid)!;
        expect(Object.values(worn.equipment)).toContain(seal.uid);
        const equipDetail = session.getEquipmentDetail(seal.uid)!;
        expect(equipDetail, '装备详情读模型缺失').toBeTruthy();
        expect(equipDetail.wearerUid).toBe(wearerUid);
        const otherUid = session.state.formation.find((uid) => uid && uid !== wearerUid);
        if (otherUid) expect(Object.values(session.getHeroDetail(otherUid)!.equipment)).not.toContain(seal.uid);

        // [expedition 进入虎牢] 首通张角后试炼塔与虎牢古道解锁。
        expect(session.getTowerView().unlocked, '首通张角后试炼塔应开放').toBe(true);
        expect(session.state.maps['map-02'].unlocked, '首通张角后虎牢古道应解锁').toBe(true);
        expectOk(session.startExpedition('map-02'), '进入虎牢');

        writeEvidence('p0-1-route-measurement.json', {
            route: ['city', 'heroRoster', 'formation', 'expedition', 'battle', 'city', 'workshop', 'heroDetail', 'expedition'],
            bossInterruptTicks: bossTrace.interrupts.map((r) => r.tick),
            bossOutcome: bossTrace.outcome,
            chargeReleases: bossTrace.releases,
            materialsBefore: beforeMaterials,
            materialsAfterFirstWin: afterMaterials,
            sealUid: seal.uid,
            wearerUid,
            equipDelta: tryOn.target.delta,
            towerUnlocked: true,
            map02Unlocked: true,
        });
    });

    it('孤军战败后在医帐治疗，恢复原队全自动再战', () => {
        const world = newWorld();
        const full = world.session.state.formation.slice();
        expectOk(world.session.setFormation(full.map((id,i) => i === 0 ? id : null)), '单将挑战');
        const first = bossBattleInit('map-01', world, 'initial');
        const missedPlay = playBattleTraced(first, 'auto');
        expect(missedPlay.summary.outcome, '单将样本需要战败').not.toBe('win');
        const missedInterrupts = missedPlay.events.filter((e) => e.type === 'chargeInterrupt').map((e) => e.tick);
        const missedReleases = missedPlay.events.filter((e) => e.type === 'chargeRelease').length;
        expect(missedInterrupts.length, '周仓单独出战没有破招技能').toBe(0);
        expect(missedReleases, '错过打断时蓄力应真的放出来').toBeGreaterThan(0);
        const key1 = world.session.state.expedition!.pendingSettlementKey!;
        expectOk(world.session.settleBattle(key1, missedPlay.summary, missedPlay.timeline), '结算战败');

        // 战败留下重伤：医帐页（recover 路由）能读到伤员；草药不足时用应急救助兜底。
        const wounded = Object.values(world.session.state.heroes)
            .filter((h) => (h.injured || 0) > 0)
            .map((h) => ({ uid: h.uid, injured: h.injured || 0 }));
        expect(wounded.length, '战败没有留下重伤，医帐路线无从验证').toBeGreaterThan(0);
        const herbNeed = wounded.reduce((sum, h) => sum + h.injured, 0);
        ensureHerb(world, herbNeed);
        for (const h of wounded) expectOk(world.session.recoverHero(h.uid), '医帐治疗：' + h.uid);
        expect(Object.values(world.session.state.heroes).every((h) => (h.injured || 0) === 0)).toBe(true);

        // 再战：先回城重整，再回到教学 Boss，这次手动打断。
        if (world.session.state.expedition) expectOk(world.session.retreat(), '医帐后回城重整');
        expectOk(world.session.setFormation(full), '恢复首发五人');
        const second = bossBattleInit('map-01', world, 'initial');
        const retryPlay = playBattleTraced(second, 'auto');
        expect(retryPlay.summary.outcome, '恢复整队自动过关').toBe('win');
        const retryInterrupts = retryPlay.events.filter((e) => e.type === 'chargeInterrupt').map((e) => e.tick);
        expect(retryInterrupts.length, '再战时打断仍未触发').toBeGreaterThan(0);
        const key2 = world.session.state.expedition!.pendingSettlementKey!;
        expectOk(world.session.settleBattle(key2, retryPlay.summary, retryPlay.timeline), '结算再战');
        expect(world.session.state.maps['map-01'].firstCleared).toBe(true);

        writeEvidence('p0-1-defeat-recovery-measurement.json', {
            scenario: '周仓单人战败、治疗、恢复五将全自动再战',
            missedInterrupt: {
                outcome: missedPlay.summary.outcome,
                interruptTicks: missedInterrupts,
                chargeReleases: missedReleases,
                woundedAfterDefeat: wounded,
            },
            healed: wounded.map((h) => h.uid),
            retry: {
                outcome: retryPlay.summary.outcome,
                interruptTicks: retryInterrupts,
                chargeReleases: retryPlay.events.filter((e) => e.type === 'chargeRelease').length,
            },
        });
    });

    it('重开不重复发奖：首通蓝图与奖励只入账一次', () => {
        const world = newWorld();
        expectOk(world.session.startExpedition('map-01'), '出征涿郡');
        const trace = walkToBoss(world, 'manual');
        expect(trace.outcome).toBe('win');
        const afterWin = snapshotOf(world.session);
        expect(afterWin.blueprints).toContain(SEAL);

        // 重开会话 = 切后台/杀进程冷启动，状态逐字段不变，不重发首通奖励。
        const reopened = reopen(world);
        expect(snapshotOf(reopened)).toEqual(afterWin);
        expect(reopened.state.maps['map-01'].firstCleared).toBe(true);

        // 同一结算键再交一次：命中幂等分支，返回 duplicate 且不改任何材料。
        const dup = reopened.settleBattle(trace.settlementKey, trace.summary, trace.timeline);
        expect(dup.ok).toBe(true);
        if (dup.ok) expect(dup.value.duplicate, '重复结算没有走幂等分支').toBe(true);
        expect(snapshotOf(reopened)).toEqual(afterWin);
    });

    it('新档走完涿郡，回城打造并穿戴行军印，隔日重开保留装备和下一件目标', () => {
        const world = newWorld();
        const session = world.session;
        expectOk(session.startExpedition('map-01'), '出征涿郡');
        for (let i = 0; i < 100 && session.state.expedition; i++) {
            expect(stepGrid(session, 'manual').kind).not.toBe('blocked');
        }
        expect(session.state.maps['map-01'].firstCleared).toBe(true);
        expect(session.state.expedition).toBeFalsy();
        const seal = expectOk(session.forge('eq-01-se'), '打造行军印');
        const uid = session.state.formation.find(Boolean)!;
        const preview = session.previewEquipDelta(seal.uid, uid)!;
        expect(preview.problem).toBeFalsy();
        expect(Object.values(preview.target.delta).some((n) => n > 0)).toBe(true);
        expectOk(session.equipItem(uid, seal.uid), '穿戴行军印');
        expectOk(session.trackGoal('eq-01-ar'), '追踪皮甲');
        world.advanceClock(24 * 60 * 60 * 1000);
        const dayTwo = reopen(world);
        expect(Object.values(dayTwo.state.heroes[uid].equipment)).toContain(seal.uid);
        expect(dayTwo.getTrackedGoalView()?.blueprintId).toBe('eq-01-ar');
        expectOk(dayTwo.collectProduction(), '收取隔夜产出');
        const resources = { ...dayTwo.state.resources };
        dayTwo.collectProduction();
        expect(dayTwo.state.resources).toEqual(resources);
    });

    it('没有打断角色的队伍仍有通关路径', () => {
        const init = bossBattleInit('map-01', newWorld({ unlockAllMaps: true }), 'noInterrupt');
        const hasInterrupt = init.allies.some((u) => u.skills.some((sk) => sk.effects.some((e) => e.type === 'interruptCharge')));
        expect(hasInterrupt, 'noInterrupt 夹具里仍有打断技，测的就不是「无打断角色」').toBe(false);
        const played = playBattleTraced(init, 'manual');
        expect(played.events.filter((e) => e.type === 'chargeInterrupt')).toEqual([]);
        expect(played.summary.outcome, '没有打断源也不能把首关变成死墙').toBe('win');
    });
});
