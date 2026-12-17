/**
 * P0-2 存档与次日回访（2026-12-16 后续开发计划）。
 *
 * 为什么这样写：计划要求在行军、事件选择、守关结算、打造、离线领取五类节点的
 * 「前后分别重启」，并核对三件事——取消续行不多扣粮、同一场战斗不重复结算、
 * 同一时段产出只入账一次；再分别追踪已拥有装备/已知蓝图/地图/塔层，点击后能找到
 * 对应物品或目标关卡、返回保留原筛选。
 *
 * 沿用 P0-1 的做法：Cocos 页面 import 'cc' 无法在 Node 里渲染，这里按玩家在页面上
 * 真正点击的顺序驱动同一套会话命令，并断言页面实际消费的读模型；浏览器点击/返回
 * 手势覆盖不了的留空框给浏览器回归，写进 docs/evidence 的 README。
 *
 * 与 P0-1 的分工：P0-1 已钉住「重开后材料逐字段不变、同一结算键重复提交走 duplicate、
 * 隔夜产出只入账一次」。本文件补的是「节点前也重启」这一维、守关（试炼塔）结算维、
 * 以及四类追踪目标的定位读模型与筛选保留，不重做已有断言。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import type { BattleSummary, TimedCommand } from '../assets/scripts/standalone/contract/battle';
import type { GameSession } from '../assets/scripts/standalone/domain';
import type { World } from './sg-testkit';
import {
    bossBattleInit, config, expectOk, newWorld, playBattle, reopen,
} from './sg-testkit';
import { emptyRosterFilter, rosterUiState } from '../assets/scripts/standalone/ui/heroRoster';

const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-16-P0-2-存档与次日回访');
const MAIN = 'sgcity.save.main';
const SEAL = 'eq-01-se';       // 行军印：map-01 来源
const SKIN = 'eq-01-ar';       // 皮甲：map-01 来源，可打造
const TOWER_GEAR = 'set-fentian-armor'; // 离火道袍：tower-200 来源

function writeEvidence(name: string, payload: unknown): void {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const file = join(EVIDENCE_DIR, name);
    writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    expect(existsSync(file), '证据文件应落盘').toBe(true);
}

/** 把会话对象换成从同一份存档重开的新会话（= 切后台/杀进程冷启动）。 */
function restart(world: World): GameSession {
    world.session = reopen(world);
    return world.session;
}

/** 页面消费的读模型快照：只取重启不该变化、且能暴露「重复扣/重复发/重复结算」的字段。 */
function snapshot(session: GameSession) {
    const s = session.state;
    return JSON.parse(JSON.stringify({
        resources: s.resources,
        productionRemainder: s.productionRemainder,
        lastProductionAt: s.lastProductionAt,
        expedition: s.expedition,
        items: s.items,
        nextItemSeq: s.nextItemSeq,
        maps: s.maps,
        tower: s.tower,
        settlements: s.settlements,
        knownBlueprintIds: s.knownBlueprintIds,
        ownedUniqueEquipment: s.ownedUniqueEquipment,
        heroes: s.heroes,
        trackedGoal: s.trackedGoal,
    }));
}

function readEnvelope(world: World): Record<string, any> {
    return JSON.parse(world.storage.get(MAIN)!) as Record<string, any>;
}

function writeEnvelope(world: World, envelope: Record<string, any>): void {
    world.storage.set(MAIN, JSON.stringify(envelope));
    world.session = reopen(world);
}

/** 给打造/事件测试备齐前置：蓝图已解锁、来源图已首通、材料充足。 */
function grantForgePrereqs(world: World, blueprintId: string): void {
    const envelope = readEnvelope(world);
    const row = config.equipment.find((e) => e.id === blueprintId)!;
    envelope.state.knownBlueprintIds = Array.from(new Set([...(envelope.state.knownBlueprintIds || []), blueprintId]));
    envelope.state.maps[row.sourceMapId] = envelope.state.maps[row.sourceMapId] || { unlocked: true, firstCleared: false };
    envelope.state.maps[row.sourceMapId].unlocked = true;
    envelope.state.maps[row.sourceMapId].firstCleared = true;
    envelope.state.resources.silver = 5000;
    envelope.state.resources.iron = 500;
    envelope.state.resources.wood = 500;
    envelope.state.resources.food = 200;
    writeEnvelope(world, envelope);
}

/** 合成一份合法战斗摘要，供守关结算幂等测试使用（与 sg-p5-tower 同口径）。 */
function towerSummary(win: boolean): BattleSummary {
    return {
        outcome: win ? 'win' : 'lose', ticks: 60, allyAlive: 3, allyHpPermille: 700,
        rounds: 2, checksum: 12345,
        allyHpPermilleByUid: {}, allyEnergyByUid: {}, allyCooldownsByUid: {},
        downedCounts: {}, downedAtEnd: [], unitStats: [],
    };
}

describe('P0-2 · 存档与次日回访', () => {
    it('行军：重启前后远征逐字段一致；取消续行（预览/重复出征/撤退）不多扣粮', () => {
        const world = newWorld();
        const foodBefore = world.session.state.resources.food;
        expectOk(world.session.startExpedition('map-01'), '出征涿郡');
        const afterStart = { ...world.session.state.resources };
        const rations = world.session.state.expedition!.rations!;
        const foodSpent = foodBefore - afterStart.food;
        expect(foodSpent, '出征应把食物换一次粮草').toBeGreaterThan(0);
        expect(rations, '出征应带着粮草').toBeGreaterThan(0);

        // [重启前] 远征状态完整落档，重开后逐字段不变。
        const snapStart = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session), '重启不应丢远征/重复扣粮').toEqual(snapStart);

        // 取消续行之一：远格预览只读，不提交 moveTo 就不扣粮。
        const view = world.session.gridView()!;
        const hereKey = `${view.pos.x},${view.pos.y}`;
        const targetKey = view.visible.find((k) => k !== hereKey) ?? hereKey;
        const [tx, ty] = targetKey.split(',').map(Number);
        expect(world.session.previewPath(tx, ty), '可见格应能预览路径').toBeTruthy();
        expect(snapshot(world.session), '预览/取消不该扣粮').toEqual(snapStart);

        // 取消续行之二：已有远征时再次出征被拒，食物不二次扣除。
        expect(world.session.startExpedition('map-01').ok, '远征中不应能再出征').toBe(false);
        expect(world.session.state.resources.food).toBe(afterStart.food);

        // 真的走一格：逐格扣粮；再重启仍一致。
        expectOk(world.session.moveTo(tx, ty), '走一格');
        const rationsAfter = world.session.state.expedition!.rations!;
        expect(rationsAfter, '移动应逐格消耗粮草').toBeLessThan(rations);
        const snapWalk = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session), '行军中途重启不该丢位置/粮草').toEqual(snapWalk);

        // 取消续行之三：撤退把余粮换回食物一次；再撤退失败、不重复退还。
        const foodBeforeRetreat = world.session.state.resources.food;
        const rationBeforeRetreat = world.session.state.expedition!.rations!;
        expectOk(world.session.retreat(), '取消续行/撤退');
        expect(world.session.state.expedition).toBeFalsy();
        expect(world.session.state.resources.food, '余粮应换回食物').toBeGreaterThanOrEqual(foodBeforeRetreat);
        const snapRetreat = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session)).toEqual(snapRetreat);
        expect(world.session.retreat().ok, '没有远征时撤退应失败').toBe(false);

        writeEvidence('p0-2-march-restart-measurement.json', {
            foodBefore, foodAfterStart: afterStart.food, foodSpent, rationsAtStart: rations,
            rationsAfterWalk: rationsAfter, rationBeforeRetreat,
            foodBeforeRetreat, foodAfterRetreat: snapRetreat.resources.food,
            restartBeforeWalkStable: true, restartMidMarchStable: true,
            previewIsReadOnly: true, secondStartRejected: true, secondRetreatRejected: true,
        });
    });

    it('事件选择：重启前后待事件一致；奖励与代价只入账一次', () => {
        const world = newWorld();
        expectOk(world.session.startExpedition('map-01'), '出征涿郡');
        // 直接落一个待处理事件（网格事件分支只用 pendingEventId，节点 id 仅作回执）。
        const envelope = readEnvelope(world);
        envelope.state.expedition.pendingEventId = 'event-01-refugees';
        envelope.state.expedition.pendingNodeId = 'event-01-refugees';
        envelope.state.resources.food = 100;
        envelope.state.resources.silver = 0;
        writeEnvelope(world, envelope);

        // [重启前] 待事件不丢。
        const snapPending = snapshot(world.session);
        restart(world);
        restart(world); // 连续两次冷启动也不该丢
        expect(snapshot(world.session)).toEqual(snapPending);
        expect(world.session.state.expedition!.pendingEventId).toBe('event-01-refugees');

        // 选「交付粮草」：食物 -6、银两 +100（只入账一次）。
        const before = { ...world.session.state.resources };
        const chosen = expectOk(world.session.chooseEventOption('aid'), '选择事件：交付粮草');
        expect(chosen.eventId).toBe('event-01-refugees');
        const after = world.session.state.resources;
        expect(after.food).toBe(before.food - 6);
        expect(after.silver, '事件奖励应入账').toBeGreaterThan(before.silver);
        expect(world.session.state.expedition!.pendingEventId).toBeFalsy();

        // [重启后] 奖励不重复入账；再选同选项被拒且状态不变。
        const snapAfter = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session), '重启不该重复发事件奖励').toEqual(snapAfter);
        const again = world.session.chooseEventOption('aid');
        expect(again.ok).toBe(false);
        if (!again.ok) expect(again.code).toBe('NO_PENDING_EVENT');
        expect(snapshot(world.session)).toEqual(snapAfter);

        writeEvidence('p0-2-event-restart-measurement.json', {
            pendingBeforeRestart: 'event-01-refugees',
            foodBefore: before.food, foodAfter: after.food, foodDelta: after.food - before.food,
            silverBefore: before.silver, silverAfter: after.silver,
            restartBeforeChoiceStable: true, restartAfterChoiceStable: true,
            secondChoiceRejected: true,
        });
    });

    it('守关结算（出征 Boss）：结算前后重启都不重复结算，duplicate 幂等', () => {
        const world = newWorld();
        const init = bossBattleInit('map-01', world, 'initial');
        const played = playBattle(init, 'manual');
        expect(played.summary.outcome).toBe('win');
        const key = world.session.state.expedition!.pendingSettlementKey!;

        // [结算前] 待结算键不丢。
        const snapPending = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session)).toEqual(snapPending);
        expect(world.session.state.expedition!.pendingSettlementKey).toBe(key);

        expectOk(world.session.settleBattle(key, played.summary, played.timeline), '结算 Boss 战');
        expect(world.session.state.maps['map-01'].firstCleared).toBe(true);

        // [结算后] 首通奖励不重复入账。
        const snapAfter = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session), '重启不该重复发首通奖励').toEqual(snapAfter);
        const dup = world.session.settleBattle(key, played.summary, played.timeline);
        expect(dup.ok).toBe(true);
        if (dup.ok) expect(dup.value.duplicate, '重复结算应命中幂等分支').toBe(true);
        expect(snapshot(world.session)).toEqual(snapAfter);

        writeEvidence('p0-2-expedition-settlement-restart-measurement.json', {
            settlementKey: key, outcome: played.summary.outcome,
            restartBeforeSettleStable: true, restartAfterSettleStable: true,
            duplicateSettle: true, firstCleared: true,
        });
    });

    it('普通塔层：战前战后重启不重复发奖，未走到出口不解锁下一层', () => {
        const world = newWorld();
        // 解锁塔并落到第一层。
        const envelope = readEnvelope(world);
        envelope.state.maps['map-01'].firstCleared = true;
        envelope.state.tower.maxUnlocked = 1;
        envelope.state.tower.resumeFloor = 1;
        writeEnvelope(world, envelope);
        expectOk(world.session.startTowerFloor(1), '进入试炼塔第 1 层');

        let key: string | undefined;
        for (let step = 0; step < 20 && !key; step += 1) {
            const openable = world.session.getTowerFloorView()?.openable ?? [];
            if (openable.length === 0) break;
            const result = world.session.advanceTowerCell(openable[0]);
            if (result.ok && result.value.settlementKey) key = result.value.settlementKey;
        }
        expect(key, '应能走到一场普通战斗').toBeDefined();
        const settlementKey = key!;

        // [结算前] 待结算与楼层快照不丢。
        const snapPending = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session)).toEqual(snapPending);
        expect(world.session.state.tower.pendingSettlementKey).toBe(settlementKey);

        const settled = expectOk(world.session.settleTowerBattle(settlementKey, towerSummary(true), []), '结算守关战');
        expect(settled.win).toBe(true);

        // [结算后] 首通奖励不重复入账；重复结算不改状态（无论返回 duplicate 还是键不匹配）。
        const snapAfter = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session), '重启不该重复发守关奖励').toEqual(snapAfter);
        const dup = world.session.settleTowerBattle(settlementKey, towerSummary(true), []);
        expect(dup.ok, '重复结算不应成功').toBe(false);
        expect(snapshot(world.session), '重复结算不该改状态').toEqual(snapAfter);

        expect(world.session.state.tower.maxUnlocked).toBe(1);
        writeEvidence('p0-2-tower-settlement-restart-measurement.json', {
            settlementKey, outcome: settled.win ? 'win' : 'lose',
            restartBeforeSettleStable: true, restartAfterSettleStable: true,
            secondSettleRejected: true,
            maxUnlockedAfter: world.session.state.tower.maxUnlocked,
        });
    });

    it('打造：重启前后材料/装备一致；打造后重启不重复扣料也不重复造', () => {
        const world = newWorld();
        grantForgePrereqs(world, SEAL);
        expectOk(world.session.costOf('forge', SEAL), '工坊读打造费用');

        // [打造前] 重启不丢材料/蓝图。
        const snapBefore = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session)).toEqual(snapBefore);

        const itemCountBefore = Object.keys(world.session.state.items).length;
        const resourcesBefore = { ...world.session.state.resources };
        const seal = expectOk(world.session.forge(SEAL), '打造行军印');
        expect(world.session.state.items[seal.uid].blueprintId).toBe(SEAL);
        expect(Object.keys(world.session.state.items).length).toBe(itemCountBefore + 1);
        expect(world.session.state.resources.silver).toBeLessThan(resourcesBefore.silver);

        // [打造后] 重启既不重复扣料，也不重复造第二件。
        const snapAfter = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session), '重启不该重复扣料或重复造').toEqual(snapAfter);
        expect(Object.keys(world.session.state.items).length).toBe(itemCountBefore + 1);
        expect(world.session.state.resources.silver).toBe(snapAfter.resources.silver);

        writeEvidence('p0-2-forge-restart-measurement.json', {
            blueprintId: SEAL, itemUid: seal.uid,
            itemCountBefore, itemCountAfter: itemCountBefore + 1,
            silverBefore: resourcesBefore.silver, silverAfter: world.session.state.resources.silver,
            restartBeforeForgeStable: true, restartAfterForgeStable: true,
        });
    });

    it('离线领取：重启前后时段锚一致；同一时段产出只入账一次', () => {
        const world = newWorld();
        expectOk(world.session.collectProduction(), '先收一次，立住时段锚');
        world.advanceClock(24 * 60 * 60 * 1000);

        // [领取前] 重启只带时段锚，资源不提前入账。
        const snapBefore = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session)).toEqual(snapBefore);

        const resourcesBefore = { ...world.session.state.resources };
        const gained = expectOk(world.session.collectProduction(), '收取隔夜产出');
        expect(Object.values(gained.gained).some((n) => (n ?? 0) > 0), '隔夜应有产出').toBe(true);

        // [领取后] 重启不重复入账；同一时刻再收为空且不改资源（P0-1 已有此断言，这里补重启维）。
        const snapAfter = snapshot(world.session);
        restart(world);
        expect(snapshot(world.session), '重启不该重复发隔夜产出').toEqual(snapAfter);
        const again = expectOk(world.session.collectProduction(), '同一时段再收');
        expect(again.elapsedSeconds).toBe(0);
        expect(again.gained).toEqual({});
        expect(world.session.state.resources).toEqual(snapAfter.resources);

        writeEvidence('p0-2-offline-restart-measurement.json', {
            elapsedSeconds: gained.elapsedSeconds, gained: gained.gained,
            resourcesBefore, resourcesAfter: snapAfter.resources,
            restartBeforeCollectStable: true, restartAfterCollectStable: true,
            samePeriodRecollectEmpty: true,
        });
    });

    it('追踪四类目标：已拥有装备/已知蓝图/地图/塔层都能定位到对应物品或关卡', () => {
        // 1) 已拥有装备：造一件行军印 → 追踪蓝图 → 读模型完成，且能找到对应物品实例。
        const owned = newWorld();
        grantForgePrereqs(owned, SEAL);
        const seal = expectOk(owned.session.forge(SEAL), '打造行军印');
        expectOk(owned.session.trackGoal(SEAL), '追踪已拥有装备');
        const ownedView = owned.session.getTrackedGoalView()!;
        expect(ownedView.done, '已拥有应判定完成').toBe(true);
        expect(ownedView.whereText).toContain('涿郡');
        const locatedItem = Object.values(owned.session.state.items).find((it) => it.blueprintId === ownedView.blueprintId);
        expect(locatedItem?.uid, '应能定位到对应物品').toBe(seal.uid);
        expect(owned.session.getEquipmentDetail(seal.uid), '物品详情读模型应可读').toBeTruthy();
        const ownedTrack = snapshot(owned.session);
        restart(owned);
        expect(snapshot(owned.session), '追踪目标应跨重启保留').toEqual(ownedTrack);
        expect(owned.session.getTrackedGoalView()?.done).toBe(true);

        // 2) 已知蓝图：只解锁蓝图未拥有 → 读模型指向工坊打造。
        const known = newWorld();
        grantForgePrereqs(known, SKIN);
        expectOk(known.session.trackGoal(SKIN), '追踪已知蓝图');
        const knownView = known.session.getTrackedGoalView()!;
        expect(knownView.done).toBe(false);
        expect(knownView.missingText).toMatch(/可打造/);
        expect(knownView.whereText).toContain('涿郡');
        expect(known.session.state.knownBlueprintIds).toContain(SKIN);
        expectOk(known.session.costOf('forge', SKIN), '工坊应能定位到这张蓝图');

        // 3) 地图：追踪未解锁蓝图的地图来源 → 读模型指向探索/地图名。
        const mapCase = newWorld();
        expectOk(mapCase.session.trackGoal(SKIN), '追踪地图来源蓝图');
        const mapView = mapCase.session.getTrackedGoalView()!;
        expect(mapView.done).toBe(false);
        expect(mapView.whereText, '应指向来源地图').toContain('涿郡');
        const srcMap = config.maps.find((m) => m.id === 'map-01')!;
        expect(srcMap, '目标地图应存在').toBeTruthy();

        // 4) 塔层：追踪试炼塔来源装备 → 读模型指向对应塔层。
        const towerCase = newWorld();
        expectOk(towerCase.session.trackGoal(TOWER_GEAR), '追踪塔层来源装备');
        const towerView = towerCase.session.getTrackedGoalView()!;
        expect(towerView.whereText, '应指向试炼塔第 200 层').toContain('试炼塔第 200 层');
        expect(towerCase.session.getTowerView(), '塔读模型应可读').toBeTruthy();
        const towerTrack = snapshot(towerCase.session);
        restart(towerCase);
        expect(snapshot(towerCase.session)).toEqual(towerTrack);

        writeEvidence('p0-2-tracking-measurement.json', {
            ownedEquipment: { blueprintId: ownedView.blueprintId, done: ownedView.done, whereText: ownedView.whereText, locatedItemUid: locatedItem?.uid },
            knownBlueprint: { blueprintId: knownView.blueprintId, done: knownView.done, missingText: knownView.missingText, whereText: knownView.whereText },
            map: { blueprintId: mapView.blueprintId, whereText: mapView.whereText, mapId: srcMap.id, mapName: srcMap.name },
            tower: { blueprintId: towerView.blueprintId, whereText: towerView.whereText },
            trackPersistsAcrossRestart: true,
        });
    });

    it('返回保留原筛选：追踪导航不重建会话，名册筛选原样保留', () => {
        const world = newWorld();
        const session = world.session;
        const ui = rosterUiState(session);
        ui.filter.name = '关羽';
        ui.filter.camp = '蜀';
        ui.pageIndex = 2;

        // 追踪一个目标（页面从名册跳走再返回，会话对象不变）。
        expectOk(session.trackGoal(SKIN), '追踪皮甲');
        expect(session.state.trackedGoal?.blueprintId).toBe(SKIN);
        // 从工坊/探索返回名册：同一会话，筛选与页码仍在。
        const back = rosterUiState(session);
        expect(back.filter.name).toBe('关羽');
        expect(back.filter.camp).toBe('蜀');
        expect(back.pageIndex).toBe(2);
        // 另一会话互不串味（重开会话筛选自然失效，符合 heroRoster 的设计）。
        expect(rosterUiState(newWorld().session)).toEqual({
            filter: emptyRosterFilter(), nameDraft: '', pageIndex: 0,
        });

        writeEvidence('p0-2-filter-retention-measurement.json', {
            filterAfterTrackAndBack: { ...back.filter, pageIndex: back.pageIndex },
            sameSession: true,
            otherSessionFresh: true,
        });
    });
});
