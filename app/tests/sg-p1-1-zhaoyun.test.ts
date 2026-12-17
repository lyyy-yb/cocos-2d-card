/**
 * P1-1 赵云全流程（2026-12-16 后续开发计划）。
 *
 * 为什么这样写：原有的赵云测试跳过路程、用 p6Summary 注入战斗摘要，证明不了
 * 「真实战斗引擎打完守将」。本文件按玩家在页面上的顺序驱动同一套会话命令：
 * 五级酒馆招募 → 荆州迷阵 → 流民格交粮 → 重开 → 继续行军 → 真实引擎打守将，
 * 再核对两件绑定专属的剧情条件、七种边界，以及救援后的常驻目标提示。
 * Cocos 页面 import 'cc' 在 Node 里渲染不了，沿用 P0-1 口径：以读模型代像素，
 * 浏览器/微信真机证据另存 docs/evidence，不混进单测。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import type { BattleSummary } from '../assets/scripts/standalone/contract/battle';
import type { GameSession } from '../assets/scripts/standalone/domain';
import type { ManualPolicy, World } from './sg-testkit';
import { config, expectOk, newWorld, playBattleTraced, reopen } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-16-P1-1-赵云全流程');
const MAIN = 'sgcity.save.main';
const STORY = 'story:长坂救主';
const RESCUE_FLAG = 'changban-rescue';
const MOUNT = 'sig-h10003-mount';   // 照夜玉狮子
const WEAPON = 'sig-h10003-weapon'; // 龙胆亮银枪
const ZHAOYUN_UID = 'hero:h10003';
const REFUGEE = { x: 1, y: 4 };
const BOSS = { x: 10, y: 1 };

function writeEvidence(name: string, payload: unknown): void {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const file = join(EVIDENCE_DIR, name);
    writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    expect(existsSync(file), '证据文件应落盘').toBe(true);
}

type Envelope = Record<string, any>;

function envelopeOf(world: World): Envelope {
    return JSON.parse(world.storage.get(MAIN)!) as Envelope;
}

function commit(world: World, env: Envelope): GameSession {
    world.storage.set(MAIN, JSON.stringify(env));
    world.session = reopen(world);
    return world.session;
}

/** 酒馆 5 级 + 银粮铁充足，并从五级酒馆真正招募赵云。 */
function zhaoyunWorld(): World {
    const world = newWorld({ unlockAllMaps: true });
    const env = envelopeOf(world);
    env.state.buildings.tavern = 5;
    env.state.resources.silver = 20000;
    env.state.essence = 100;
    env.state.resources.food = 5000;
    env.state.resources.iron = 3000;
    env.state.resources.wood = 3000;
    env.state.resources.blueprint = 50;
    env.state.resources.herb = 50;
    commit(world, env);
    expectOk(world.session.recruitHero('h10003'), '五级酒馆招募赵云');
    expect(world.session.state.heroes[ZHAOYUN_UID], '招募后应有赵云').toBeTruthy();
    return world;
}

/** 把赵云顶进编队首位，并把全队升到荆州推荐等级（守将必须真打赢）。 */
function fieldZhaoYun(world: World, level?: number): void {
    const env = envelopeOf(world);
    const slots = env.state.squads[0].slots.slice();
    slots[0] = ZHAOYUN_UID;
    env.state.squads[0].slots = slots;
    env.state.formation = slots.slice();
    const lv = level ?? config.maps.find((m) => m.id === 'map-06')!.recommendedLevel;
    for (const uid of env.state.formation) {
        if (!uid) continue;
        const hero = env.state.heroes[uid];
        if (hero) hero.level = lv;
    }
    commit(world, env);
}

function startJingzhou(world: World, level?: number): void {
    fieldZhaoYun(world, level);
    expectOk(world.session.startExpedition('map-06'), '进入荆州迷阵');
}

/**
 * 朝目标格行军：战斗用真实引擎打掉，事件选付得起的项。
 * 走到目标格即停（此时待结算/待事件交给调用方处理），不代替玩家做剧情选择。
 */
function marchTo(world: World, target: { x: number; y: number }, stopEventId?: string): void {
    for (let i = 0; i < 200; i += 1) {
        const s = world.session;
        const exp = s.state.expedition;
        if (!exp) throw new Error('远征提前结束，没走到目标格');
        if (exp.pos?.x === target.x && exp.pos?.y === target.y) return;
        if (exp.pendingSettlementKey) {
            const init = s.nodeBattle()!;
            const played = playBattleTraced(init, 'manual');
            expect(played.summary.outcome, '途中战斗应获胜').toBe('win');
            expectOk(s.settleBattle(exp.pendingSettlementKey, played.summary, played.timeline), '结算途中战斗');
            if (s.state.expedition?.objectiveDone) {
                const preview = expectOk(s.previewRewardReturn(), '战后收益');
                expectOk(s.returnWithRewards(preview), '主目标达成后回城');
            }
            continue;
        }
        if (exp.pendingEventId) {
            if (stopEventId && exp.pendingEventId === stopEventId) return;
            const ev = config.events.find((e) => e.id === exp.pendingEventId)!;
            const affordable = ev.options.find((o) =>
                Object.entries(o.cost).every(([k, need]) =>
                    (s.state.resources as Record<string, number>)[k] >= (need ?? 0)));
            expectOk(s.chooseEventOption((affordable ?? ev.options[0]).id), '处理途中事件 ' + ev.id);
            continue;
        }
        const view = s.gridView()!;
        const here = view.pos;
        const neighbours = [
            { x: here.x + 1, y: here.y }, { x: here.x - 1, y: here.y },
            { x: here.x, y: here.y + 1 }, { x: here.x, y: here.y - 1 },
        ].filter((p) => view.visible.includes(p.x + ',' + p.y));
        neighbours.sort((a, b) =>
            (Math.abs(a.x - target.x) + Math.abs(a.y - target.y))
            - (Math.abs(b.x - target.x) + Math.abs(b.y - target.y)));
        if (neighbours.length === 0) {
            const camped = s.camp();
            if (camped.ok) continue;
            throw new Error('行军卡死，既没有可见邻格也扎不了营');
        }
        expectOk(s.moveTo(neighbours[0].x, neighbours[0].y), '朝目标行军一格');
    }
    throw new Error('行军超过 200 步仍未到目标格');
}

/** 补齐三处符文标记、清掉途中战斗格，只留守将战由真实引擎负责。 */
function prepareBossMarch(world: World): void {
    const env = envelopeOf(world);
    const map = config.maps.find((m) => m.id === 'map-06')!;
    const exp = env.state.expedition!;
    exp.flags = Array.from(new Set([...(exp.flags || []),
        'jingzhou-rune-north', 'jingzhou-rune-mid', 'jingzhou-rune-south']));
    exp.clearedCells = map.grid!.cells
        .filter((c) => c.type === 'battle' || c.type === 'elite')
        .map((c) => c.x + ',' + c.y);
    exp.rations = 300;
    env.state.resources.food = 5000;
    commit(world, env);
}

/** 直接把队伍摆到守将格旁（七种边界用，避免每次重放长途行军）。 */
function positionAtBoss(world: World): string {
    const env = envelopeOf(world);
    const exp = env.state.expedition!;
    exp.pos = { x: BOSS.x, y: BOSS.y + 1 };
    exp.visible = [BOSS.x + ',' + (BOSS.y + 1), BOSS.x + ',' + BOSS.y];
    exp.rations = 60;
    exp.pendingNodeId = null;
    exp.pendingEventId = null;
    exp.pendingSettlementKey = null;
    exp.pendingGridCell = undefined;
    exp.flags = Array.from(new Set([...(exp.flags || []),
        'jingzhou-rune-north', 'jingzhou-rune-mid', 'jingzhou-rune-south']));
    commit(world, env);
    const moved = expectOk(world.session.moveTo(BOSS.x, BOSS.y), '推进到守将');
    expect(moved.settlementKey, '守将格应是战斗').toBeTruthy();
    return moved.settlementKey!;
}

function playBoss(world: World, policy: ManualPolicy): {
    summary: BattleSummary; timeline: any[]; settlementKey: string; duplicate?: boolean;
} {
    const s = world.session;
    const key = s.state.expedition!.pendingSettlementKey!;
    const played = playBattleTraced(s.nodeBattle()!, policy);
    const settled: any = expectOk(s.settleBattle(key, played.summary, played.timeline), '结算守将战');
    return { summary: played.summary, timeline: played.timeline, settlementKey: key, duplicate: settled.duplicate };
}

/** 把队伍直接摆到流民格旁并挂起事件（七种边界用）。 */
function setupAtRefugee(world: World, opts: { inFormation?: boolean; injured?: boolean } = {}): void {
    const env = envelopeOf(world);
    if (opts.inFormation === false) {
        env.state.formation = env.state.formation.filter((u: string | null) => u !== ZHAOYUN_UID);
        env.state.squads[0].slots = env.state.squads[0].slots.filter((u: string | null) => u !== ZHAOYUN_UID);
    } else {
        const slots = env.state.squads[0].slots.slice();
        slots[0] = ZHAOYUN_UID;
        env.state.squads[0].slots = slots;
        env.state.formation = slots.slice();
    }
    env.state.heroes[ZHAOYUN_UID].injured = opts.injured ? 1 : 0;
    const exp = env.state.expedition!;
    exp.pos = { x: REFUGEE.x + 1, y: REFUGEE.y };
    exp.visible = [REFUGEE.x + 1 + ',' + REFUGEE.y, REFUGEE.x + ',' + REFUGEE.y];
    exp.rations = 60;
    exp.pendingNodeId = null;
    exp.pendingEventId = null;
    exp.pendingSettlementKey = null;
    commit(world, env);
    // 真正走一格进入流民格，保证 pending 来自 moveTo 而非手写。
    expectOk(world.session.moveTo(REFUGEE.x, REFUGEE.y), '进入流民格');
    expect(world.session.state.expedition?.pendingEventId).toBe('event-06-refugees');
}

function unlockForge(world: World): void {
    const env = envelopeOf(world);
    env.state.buildings.workshop = 5;
    env.state.heroes[ZHAOYUN_UID].professionRank = 3;
    env.state.resources.silver = 20000;
    env.state.resources.iron = 3000;
    env.state.resources.blueprint = 50;
    commit(world, env);
}

function snapshot(session: GameSession) {
    const s = session.state;
    return {
        resources: JSON.parse(JSON.stringify(s.resources)),
        itemCount: Object.keys(s.items).length,
        ownedUnique: s.ownedUniqueEquipment.slice(),
        blueprints: s.knownBlueprintIds.slice(),
        signature: s.signatureUnlocks.slice(),
        firstCleared: !!s.maps['map-06'].firstCleared,
    };
}

describe('P1-1 · 赵云全流程（长坂救主已退回过渡）', () => {
    it('五级酒馆招募赵云→荆州迷阵→流民格交粮→重开→真实引擎打完守将：救援与守将均不解锁专属，过渡领取才解锁', () => {
        const world = zhaoyunWorld();
        fieldZhaoYun(world); // 带健康的赵云进荆州
        expectOk(world.session.startExpedition('map-06'), '进入荆州迷阵');
        marchTo(world, REFUGEE, 'event-06-refugees');
        expect(world.session.state.expedition?.pendingEventId).toBe('event-06-refugees');
        const foodBefore = world.session.state.resources.food;
        const aidFoodCost = (config.events.find((e) => e.id === 'event-06-refugees')!
            .options.find((o) => o.id === 'aid')!.cost as Record<string, number>).food;
        expectOk(world.session.chooseEventOption('aid'), '流民格交粮');
        expect(world.session.state.resources.food, '交粮应扣食物').toBeLessThan(foodBefore);
        expect(envelopeOf(world).state.expedition.flags).toContain(RESCUE_FLAG);

        // 重开 = 切后台/杀进程冷启动：救援标记从存档读回，但不再自动追踪专属。
        const fresh = reopen(world);
        expect(fresh.getTrackedGoalView(), '救援不再自动追踪专属').toBeNull();
        expect(fresh.state.signatureUnlocks).not.toContain(STORY);

        prepareBossMarch(world);
        marchTo(world, BOSS);
        const bossFight = playBoss(world, 'manual');
        expect(bossFight.summary.outcome, '守将必须由真实引擎打完').toBe('win');
        expect(world.session.state.signatureUnlocks, '退回过渡后守将不再解锁剧情').not.toContain(STORY);
        expect(world.session.state.maps['map-06'].firstCleared).toBe(true);

        // 过渡领取：酒馆 5 级达标，写同一剧情凭证，两件专属照旧打造。
        expectOk(world.session.claimTransitionStory(STORY), '长坂救主过渡领取');
        expect(world.session.state.signatureUnlocks).toContain(STORY);
        expectOk(world.session.trackGoal(MOUNT), '手动追踪照夜玉狮子');
        const hint = world.session.getTrackedGoalView()!;
        expect(hint.blueprintId).toBe(MOUNT);
        // Q3（2026-12-16 复核）：领取后工坊/转职未达标要如实报缺口，不再误报「可打造」。
        expect(hint.missingText, '领凭证后如实提示还差工坊与转职').toContain('工坊');
        expect(hint.missingText).toContain('转职');
        expect(hint.missingText).not.toContain('可打造');
        unlockForge(world);
        expectOk(world.session.forge(MOUNT), '过渡领取后可打造照夜玉狮子');

        writeEvidence('p1-1-full-flow.json', {
            route: ['tavern-5', 'recruit-h10003', 'map-06', 'refugee-aid', 'reopen', 'march', 'boss-real-battle', 'transition-claim'],
            aidFoodCost,
            autoTrackedAfterRescue: false,
            bossOutcome: bossFight.summary.outcome,
            bossTicks: bossFight.summary.ticks,
            storyUnlockedByBoss: world.session.state.signatureUnlocks.includes(STORY),
            storyUnlockedByClaim: true,
            trackingHintAfterClaim: hint.missingText,
        });
    }, 30000);

    it('缺席：赵云不在队，交粮不落救援标记、守将不解锁、过渡领取与战斗无关', () => {
        const world = zhaoyunWorld();
        startJingzhou(world, 60); // 赵云缺席时把其余四人练高，确保「赢了也不解锁」
        setupAtRefugee(world, { inFormation: false });
        expectOk(world.session.chooseEventOption('aid'), '交粮');
        expect(envelopeOf(world).state.expedition.flags).not.toContain(RESCUE_FLAG);
        positionAtBoss(world);
        expect(playBoss(world, 'manual').summary.outcome).toBe('win');
        expect(world.session.state.signatureUnlocks).not.toContain(STORY);
        unlockForge(world);
        expect(world.session.forge(MOUNT).ok, '剧情未解锁不该能打造专属').toBe(false);
    }, 30000);

    it('重伤：赵云带伤在队，交粮不落救援标记、守将也不解锁剧情', () => {
        const world = zhaoyunWorld();
        startJingzhou(world, 60); // Q1 后重伤不出战：把其余四人练高，与缺席档同口径保证「赢了也不解锁」
        setupAtRefugee(world, { injured: true });
        expectOk(world.session.chooseEventOption('aid'), '交粮');
        expect(envelopeOf(world).state.expedition.flags).not.toContain(RESCUE_FLAG);
        positionAtBoss(world);
        const boss = playBoss(world, 'manual');
        // Q1：带伤的赵云不参战（timeline 无他的指令），胜利也不解锁剧情。
        expect(boss.summary.outcome).toBe('win');
        expect(boss.timeline.every((c: { uid: string }) => c.uid !== ZHAOYUN_UID)).toBe(true);
        expect(world.session.state.signatureUnlocks).not.toContain(STORY);
    }, 30000);

    it('跳过救援：选择离开，胜利也不解锁剧情', () => {
        const world = zhaoyunWorld();
        startJingzhou(world);
        setupAtRefugee(world);
        expectOk(world.session.chooseEventOption('leave'), '安抚后离开');
        expect(envelopeOf(world).state.expedition.flags).not.toContain(RESCUE_FLAG);
        positionAtBoss(world);
        expect(playBoss(world, 'manual').summary.outcome).toBe('win');
        expect(world.session.state.signatureUnlocks).not.toContain(STORY);
    }, 30000);

    it('中途回城：救援后回城再出征，旧标记不带来，剧情不解锁', () => {
        const world = zhaoyunWorld();
        startJingzhou(world);
        setupAtRefugee(world);
        expectOk(world.session.chooseEventOption('aid'), '交粮');
        expect(envelopeOf(world).state.expedition.flags).toContain(RESCUE_FLAG);
        expectOk(world.session.retreat(), '中途回城');
        expect(world.session.state.expedition).toBeFalsy();
        expectOk(world.session.startExpedition('map-06'), '再出征荆州');
        positionAtBoss(world);
        expect(playBoss(world, 'manual').summary.outcome).toBe('win');
        expect(world.session.state.signatureUnlocks).not.toContain(STORY);
    }, 30000);

    it('战败重试：先真败，回城治愈后重做救援再战仍不解锁，过渡领取只一次', () => {
        const world = zhaoyunWorld();
        startJingzhou(world, 1); // 低等级保证真败
        setupAtRefugee(world);
        expectOk(world.session.chooseEventOption('aid'), '交粮');
        positionAtBoss(world);
        const lost = playBoss(world, 'auto');
        expect(lost.summary.outcome, '低等级+全自动应真败').not.toBe('win');
        expect(world.session.state.signatureUnlocks).not.toContain(STORY);
        if (world.session.state.expedition) expectOk(world.session.retreat(), '战败回城');
        const env = envelopeOf(world);
        env.state.resources.herb = 50;
        commit(world, env);
        for (const hero of Object.values(world.session.state.heroes)) {
            if ((hero.injured || 0) > 0) expectOk(world.session.recoverHero(hero.uid), '医帐治愈 ' + hero.uid);
        }
        startJingzhou(world); // 升回推荐等级并再出征
        setupAtRefugee(world);
        expectOk(world.session.chooseEventOption('aid'), '重做救援交粮');
        positionAtBoss(world);
        expect(playBoss(world, 'manual').summary.outcome).toBe('win');
        expect(world.session.state.signatureUnlocks).not.toContain(STORY);
        expectOk(world.session.claimTransitionStory(STORY), '过渡领取');
        expect(world.session.state.signatureUnlocks.filter((s) => s === STORY)).toHaveLength(1);
        expect(world.session.claimTransitionStory(STORY).ok).toBe(false);
    }, 30000);

    it('重复结算：同一结算键再交一次走幂等，不重复发奖也不解锁', () => {
        const world = zhaoyunWorld();
        startJingzhou(world);
        setupAtRefugee(world);
        expectOk(world.session.chooseEventOption('aid'), '交粮');
        positionAtBoss(world);
        const first = playBoss(world, 'manual');
        expect(first.summary.outcome).toBe('win');
        const before = snapshot(world.session);
        const dup = world.session.settleBattle(first.settlementKey, first.summary, first.timeline);
        expect(dup.ok).toBe(true);
        if (dup.ok) expect((dup.value as any).duplicate, '重复结算应命中幂等分支').toBe(true);
        expect(snapshot(world.session)).toEqual(before);
        expect(world.session.state.signatureUnlocks).not.toContain(STORY);
    }, 30000);

    it('旧档靠实战拿到凭证不回收：读档后照旧打造且不重复', () => {
        const world = zhaoyunWorld();
        fieldZhaoYun(world);
        const env = envelopeOf(world);
        env.state.signatureUnlocks = [STORY];
        commit(world, env);
        unlockForge(world);
        for (const id of [MOUNT, WEAPON]) {
            const gear = expectOk(world.session.forge(id), '打造 ' + id);
            expect(gear.blueprintId).toBe(id);
            expect(world.session.forge(id).ok, '同款唯一不可重复打造').toBe(false);
        }
        expect(world.session.state.signatureUnlocks.filter((s) => s === STORY)).toHaveLength(1);
        expect(world.session.claimTransitionStory(STORY).ok, '旧档凭证仍在，不重复领取').toBe(false);
        expect(envelopeOf(world).state.ownedUniqueEquipment).toEqual(expect.arrayContaining([MOUNT, WEAPON]));
    });

    it('两件专属装备的过渡条件：未领凭证 storyLocked，领后仍需工坊5/转职3', () => {
        const world = zhaoyunWorld();
        fieldZhaoYun(world);
        for (const id of [MOUNT, WEAPON]) {
            const cost = expectOk(world.session.costOf('forge', id), '费用视图 ' + id);
            expect(cost.missing.storyLocked, '凭证未领').toBe(1);
            expect(cost.missing.workshopLevelLocked).toBeGreaterThan(0);
            expect(cost.missing.professionRankLocked).toBeGreaterThan(0);
            expect(world.session.forge(id).ok).toBe(false);
        }
        expectOk(world.session.claimTransitionStory(STORY), '过渡领取');
        for (const id of [MOUNT, WEAPON]) {
            const cost = expectOk(world.session.costOf('forge', id), '费用视图 ' + id);
            expect(cost.missing.storyLocked, '凭证已领').toBeUndefined();
            expect(cost.missing.workshopLevelLocked).toBeGreaterThan(0);
            expect(cost.missing.professionRankLocked).toBeGreaterThan(0);
        }
        unlockForge(world);
        for (const id of [MOUNT, WEAPON]) {
            const cost = expectOk(world.session.costOf('forge', id), '费用视图 ' + id);
            expect(Object.keys(cost.missing)).toHaveLength(0);
            expect(world.session.forge(id).ok).toBe(true);
        }
        writeEvidence('p1-1-equipment-conditions.json', {
            items: [
                { id: MOUNT, name: '照夜玉狮子', ownerHeroId: 'h10003', professionRank: 3, workshopLevel: 5, story: STORY },
                { id: WEAPON, name: '龙胆亮银枪', ownerHeroId: 'h10003', professionRank: 3, workshopLevel: 5, story: STORY },
            ],
            beforeClaim: 'storyLocked=1 且工坊/转职不足，打造被拒',
            afterClaim: '过渡领取写入凭证，补齐工坊5/转职3后可各打造一件，同款唯一',
        });
    });

    it('救援后不再自动追踪专属；手动追踪时提示改为过渡领取', () => {
        const world = zhaoyunWorld();
        startJingzhou(world);
        setupAtRefugee(world);
        expectOk(world.session.chooseEventOption('aid'), '交粮');
        expect(world.session.getTrackedGoalView(), '救援不再自动追踪').toBeNull();
        const reopened = reopen(world);
        expect(reopened.getTrackedGoalView(), '重开后也不自动追踪').toBeNull();

        expectOk(reopened.trackGoal(MOUNT), '手动追踪照夜玉狮子');
        const hint = reopened.getTrackedGoalView()!;
        expect(hint.blueprintId).toBe(MOUNT);
        expect(hint.missingText, '追踪文案改为过渡领取').toContain('过渡领取');

        const world2 = zhaoyunWorld();
        expectOk(world2.session.trackGoal('eq-01-ar'), '先手动追踪皮甲');
        startJingzhou(world2);
        setupAtRefugee(world2);
        expectOk(world2.session.chooseEventOption('aid'), '交粮');
        expect(world2.session.state.trackedGoal?.blueprintId, '救援不该覆盖已选目标').toBe('eq-01-ar');

        writeEvidence('p1-1-persistent-goal.json', {
            autoTrackedAfterRescue: false,
            survivesReopen: reopened.getTrackedGoalView() === null,
            manualTrackingHint: hint.missingText,
            manualGoalPreserved: world2.session.state.trackedGoal?.blueprintId,
        });
    });
});
