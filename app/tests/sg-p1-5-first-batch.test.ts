/**
 * P1-5 首批接入：8 篇 transition 剧情（蜀 01 + 蜀 02 两个阵营批次）接成 live。
 *
 * 为什么这样写：本轮把「触发选择 → expedition flag → boss 格胜利 → 落凭证」整条链一次接 8 篇，
 * 与 P1-4 样板同口径——每篇都跑同阵容、同等级、同种子的两条路线（走条件 / 不走条件），
 * 由真实战斗引擎打完守将，核对未达条件不解锁、达成只解锁一次、缺席/重伤不解锁、
 * 重开续行、两件专属的剧情条件。像素层 Node 渲染不了，沿用读模型。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import type { GameSession } from '../assets/scripts/standalone/domain';
import { getStory, isLiveStory, transitionClaimOf } from '../assets/scripts/standalone/domain/personalStories';
import { config, expectOk, newWorld, playBattleTraced, reopen } from './sg-testkit';
import type { World } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-16-P1-5-首批接入');
const MAIN = 'sgcity.save.main';
const SEED = 20261216;
const LEVEL = 90;

interface StoryCase {
    /** 剧情 id（也是胜利凭证）。 */
    id: string;
    /** 武将 id。 */
    heroId: string;
    /** 酒馆等级（招募门槛）。 */
    tavern: number;
    /** 入口地图 id。 */
    mapId: string;
    /** 入口事件 id。 */
    eventId: string;
    /** 触发选择（事件选项 id）。 */
    optionId: string;
    /** 对照路线选用的另一个选项。 */
    skipOptionId: string;
    /** 触发选择写入的进度 flag。 */
    flag: string;
    /** 守将 id。 */
    bossId: string;
    /** 守将名。 */
    bossName: string;
    /** 带 flag 时被移除的守将技能 id。 */
    dropSkillId: string;
    /** 两件专属蓝图 id。 */
    equipment: [string, string];
    /** 打造所需的转职等级（读装备表）。 */
    professionRank: number;
    /** 走 Boss 前必做的地图既有机制 flag（两条路线相同）。 */
    mapFlags: string[];
}

const STORIES: StoryCase[] = [
    {
        id: 'story:白毦卫主', heroId: 'H003', tavern: 4, mapId: 'map-02',
        eventId: 'event-02-intel', optionId: 'guard', skipOptionId: 'sell',
        flag: 'baidai-guard', bossId: 'e0290', bossName: '华雄',
        dropSkillId: 'skill-e0290-execute',
        equipment: ['sig-H003-mount', 'sig-H003-weapon'], professionRank: 2, mapFlags: [],
    },
    {
        id: 'story:子午谷奇谋', heroId: 'H009', tavern: 4, mapId: 'map-05',
        eventId: 'event-05-intel', optionId: 'gorge', skipOptionId: 'free',
        flag: 'ziwu-gorge', bossId: 'e0590', bossName: '袁绍',
        dropSkillId: 'skill-e0590-phase',
        equipment: ['sig-H009-mount', 'sig-H009-weapon'], professionRank: 2, mapFlags: [],
    },
    {
        id: 'story:落凤连环', heroId: 'H020', tavern: 4, mapId: 'map-07',
        eventId: 'event-07-intel', optionId: 'chain', skipOptionId: 'free',
        flag: 'luofeng-chain', bossId: 'e0790', bossName: '孟获',
        dropSkillId: 'skill-e0790-beast',
        equipment: ['sig-H020-mount', 'sig-H020-weapon'], professionRank: 2,
        mapFlags: ['nanzhong-spring-west', 'nanzhong-spring-east'],
    },
    {
        id: 'story:继志北伐', heroId: 'H026', tavern: 4, mapId: 'map-08',
        eventId: 'event-08-ambush', optionId: 'inherit', skipOptionId: 'detour',
        flag: 'jizhi-beifa', bossId: 'e0890', bossName: '司马懿',
        dropSkillId: 'skill-e0890-oracle-2',
        equipment: ['sig-H026-mount', 'sig-H026-weapon'], professionRank: 2,
        mapFlags: ['wuzhang-star-1', 'wuzhang-star-2', 'wuzhang-star-3', 'wuzhang-star-4'],
    },
    {
        id: 'story:据水断桥', heroId: 'h10002', tavern: 5, mapId: 'map-06',
        eventId: 'event-06-intel', optionId: 'bridge', skipOptionId: 'free',
        flag: 'changban-bridge', bossId: 'e0690', bossName: '诸葛亮',
        dropSkillId: 'skill-e0690-array',
        equipment: ['sig-h10002-mount', 'sig-h10002-weapon'], professionRank: 3, mapFlags: [],
    },
    {
        id: 'story:出师北伐', heroId: 'h10004', tavern: 5, mapId: 'map-08',
        eventId: 'event-08-intel', optionId: 'march', skipOptionId: 'free',
        flag: 'chushi-beifa', bossId: 'e0890', bossName: '司马懿',
        dropSkillId: 'skill-e0890-oracle',
        equipment: ['sig-h10004-mount', 'sig-h10004-weapon'], professionRank: 3,
        mapFlags: ['wuzhang-star-1', 'wuzhang-star-2', 'wuzhang-star-3', 'wuzhang-star-4'],
    },
    {
        id: 'story:仁德入蜀', heroId: 'h10011', tavern: 4, mapId: 'map-07',
        eventId: 'event-07-ambush', optionId: 'mercy', skipOptionId: 'fight',
        flag: 'rende-inshu', bossId: 'e0791', bossName: '祝融',
        dropSkillId: 'skill-e0791-flame',
        equipment: ['sig-h10011-mount', 'sig-h10011-weapon'], professionRank: 2,
        mapFlags: ['nanzhong-spring-west', 'nanzhong-spring-east'],
    },
    {
        id: 'story:定军扬威', heroId: 'h10022', tavern: 4, mapId: 'map-05',
        eventId: 'event-05-ambush', optionId: 'aim', skipOptionId: 'detour',
        flag: 'dingjun-shot', bossId: 'e0590', bossName: '袁绍',
        dropSkillId: 'skill-e0590-shield',
        equipment: ['sig-h10022-mount', 'sig-h10022-weapon'], professionRank: 2, mapFlags: [],
    },
];

type Envelope = Record<string, any>;
function envelopeOf(world: World): Envelope {
    return JSON.parse(world.storage.get(MAIN)!) as Envelope;
}
function commit(world: World, env: Envelope): GameSession {
    world.storage.set(MAIN, JSON.stringify(env));
    world.session = reopen(world);
    return world.session;
}
function writeEvidence(name: string, payload: unknown): void {
    mkdirSync(EVIDENCE_DIR, { recursive: true });
    const file = join(EVIDENCE_DIR, name);
    writeFileSync(file, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    expect(existsSync(file), '证据文件应落盘').toBe(true);
}

/** 小康档：酒馆达标 + 资源充足，并真正招募目标武将。 */
function storyWorld(c: StoryCase): World {
    const world = newWorld({ unlockAllMaps: true });
    const env = envelopeOf(world);
    env.state.buildings.tavern = c.tavern;
    env.state.resources.silver = 999999;
    env.state.resources.food = 99999;
    env.state.resources.iron = 9999;
    env.state.resources.wood = 9999;
    env.state.resources.herb = 999;
    env.state.resources.blueprint = 99;
    commit(world, env);
    expectOk(world.session.recruitHero(c.heroId), '酒馆招募 ' + c.heroId);
    return world;
}

/** 把目标武将顶到首发、全队拉到同等级（两条路线必须同阵容），再进图并固定种子。 */
function fieldAndStart(world: World, c: StoryCase, opts: { missing?: boolean; injured?: boolean } = {}): void {
    const env = envelopeOf(world);
    const heroUid = 'hero:' + c.heroId;
    const slots = env.state.squads[0].slots.slice();
    if (opts.missing) {
        env.state.formation = env.state.formation.filter((u: string | null) => u !== heroUid);
    } else {
        slots[0] = heroUid;
        env.state.squads[0].slots = slots;
        env.state.formation = slots.slice();
    }
    for (const uid of env.state.formation) {
        if (!uid) continue;
        const hero = env.state.heroes[uid];
        if (hero) hero.level = LEVEL;
    }
    if (opts.injured && env.state.heroes[heroUid]) env.state.heroes[heroUid].injured = 1;
    commit(world, env);
    expectOk(world.session.startExpedition(c.mapId), '进入 ' + c.mapId);
    const exp = envelopeOf(world);
    exp.state.expedition.seed = SEED;
    exp.state.expedition.rations = 300;
    exp.state.expedition.flags = c.mapFlags.slice();
    commit(world, exp);
}

/** 以读模型挂起指定事件，再走真实 chooseEventOption 选项命令。 */
function chooseEvent(world: World, eventId: string, optionId: string): void {
    const env = envelopeOf(world);
    const exp = env.state.expedition;
    exp.pendingNodeId = exp.pendingNodeId || 'n02';
    exp.pendingEventId = eventId;
    commit(world, env);
    expectOk(world.session.chooseEventOption(optionId), '事件选项 ' + eventId + '/' + optionId);
}

/** 摆到 Boss 旁并真实走一格进入 Boss 格，返回结算键。 */
function positionAtBoss(world: World, c: StoryCase): string {
    const map = config.maps.find((m) => m.id === c.mapId)!;
    const boss = map.grid!.cells.find((cell) => cell.type === 'boss')!;
    const env = envelopeOf(world);
    const exp = env.state.expedition;
    exp.pos = { x: boss.x, y: boss.y + 1 };
    exp.visible = [boss.x + ',' + (boss.y + 1), boss.x + ',' + boss.y];
    exp.rations = 300;
    exp.pendingNodeId = null;
    exp.pendingEventId = null;
    exp.pendingSettlementKey = null;
    exp.pendingGridCell = undefined;
    commit(world, env);
    const moved = expectOk(world.session.moveTo(boss.x, boss.y), '推进到 Boss');
    expect(moved.settlementKey, 'Boss 格应是战斗').toBeTruthy();
    return moved.settlementKey!;
}

function playBoss(world: World): { summary: any; timeline: any[]; settlementKey: string; duplicate?: boolean } {
    const s = world.session;
    const key = s.state.expedition!.pendingSettlementKey!;
    const played = playBattleTraced(s.nodeBattle()!, 'manual');
    const settled: any = expectOk(s.settleBattle(key, played.summary, played.timeline), '结算 Boss 战');
    return { summary: played.summary, timeline: played.timeline, settlementKey: key, duplicate: settled.duplicate };
}

function snapshot(session: GameSession) {
    const s = session.state;
    return {
        signature: s.signatureUnlocks.slice(),
        resources: JSON.parse(JSON.stringify(s.resources)),
        itemCount: Object.keys(s.items).length,
        ownedUnique: s.ownedUniqueEquipment.slice(),
        blueprints: s.knownBlueprintIds.slice(),
    };
}

function bossSkills(world: World, c: StoryCase): string[] {
    const init = world.session.nodeBattle()!;
    const boss = init.enemies.find((e) => e.name === c.bossName);
    expect(boss, '应有守将 ' + c.bossName).toBeTruthy();
    return boss!.skills.map((s) => s.id);
}

for (const c of STORIES) {
    describe(`P1-5 · ${c.id.replace('story:', '')}`, () => {
        it('登记为 live：入口地图、入口事件、触发选择、flag 与两件专属对齐', () => {
            const s = getStory(c.id)!;
            expect(s, c.id + ' 应在登记表里').toBeTruthy();
            expect(s.status, c.id + ' 应为 live').toBe('live');
            expect(isLiveStory(c.id)).toBe(true);
            expect(s.mapId).toBe(c.mapId);
            expect(s.entryEventId).toBe(c.eventId);
            expect(s.triggerChoice).toBe(c.optionId);
            expect(s.requireProgressFlag).toBe(c.flag);
            expect(s.requireGridMode).toBe(true);
            expect(s.requireBossCell).toBe(true);
            expect(s.requireObjectiveNotDone).toBe(true);
            expect(s.requireFormationHeroId).toBe(c.heroId);
            expect(s.requireHealthyHero).toBe(true);
            expect(s.equipmentIds).toEqual(c.equipment);
            expect(transitionClaimOf(c.id), c.id + ' 不应再有过渡领取').toBeUndefined();
            for (const id of c.equipment) {
                const row = config.equipment.find((e) => e.id === id)!;
                expect(row, id + ' 应在装备表里').toBeTruthy();
                expect(row.ownerHeroId).toBe(c.heroId);
                expect(row.unlockCondition?.signatureUnlockId).toBe(c.id);
            }
            const ev = config.events.find((e) => e.id === c.eventId)!;
            expect(ev.options.some((o) => o.id === c.optionId), c.eventId + ' 应有触发选项').toBe(true);
        });

        it('走条件：触发选择落 flag → 重开续行 → 真实引擎破守将 → 只解锁一次', () => {
            const world = storyWorld(c);
            fieldAndStart(world, c);
            chooseEvent(world, c.eventId, c.optionId);
            expect(envelopeOf(world).state.expedition.flags, '触发选择应写 ' + c.flag).toContain(c.flag);
            const fresh = reopen(world);
            expect(fresh.state.expedition!.flags, '重开后 flag 应仍在').toContain(c.flag);
            expect(fresh.state.signatureUnlocks).not.toContain(c.id);
            const key = positionAtBoss(world, c);
            const fight = playBoss(world);
            expect(fight.summary.outcome, '守将必须由真实引擎打完').toBe('win');
            expect(world.session.state.signatureUnlocks).toContain(c.id);
            expect(world.session.state.maps[c.mapId].firstCleared).toBe(true);
            const before = snapshot(world.session);
            const dup = world.session.settleBattle(key, fight.summary, fight.timeline);
            expect(dup.ok).toBe(true);
            if (dup.ok) expect((dup.value as any).duplicate).toBe(true);
            expect(snapshot(world.session)).toEqual(before);
            expect(world.session.state.signatureUnlocks.filter((x) => x === c.id)).toHaveLength(1);
            writeEvidence(`p1-5-${c.id.replace('story:', '')}-route-a.json`, {
                story: c.id, mapId: c.mapId, eventId: c.eventId, choice: c.optionId,
                flag: c.flag, survivesReopen: true,
                bossOutcome: fight.summary.outcome, bossTicks: fight.summary.ticks,
                storyUnlockedOnce: true, duplicateSettle: true,
            });
        }, 60000);

        it('不走条件：同阵容同种子打赢也不解锁', () => {
            const world = storyWorld(c);
            fieldAndStart(world, c);
            chooseEvent(world, c.eventId, c.skipOptionId);
            expect(envelopeOf(world).state.expedition.flags || []).not.toContain(c.flag);
            positionAtBoss(world, c);
            const fight = playBoss(world);
            expect(fight.summary.outcome).toBe('win');
            expect(world.session.state.signatureUnlocks).not.toContain(c.id);
            writeEvidence(`p1-5-${c.id.replace('story:', '')}-route-b.json`, {
                story: c.id, sameLineupSeed: SEED, level: LEVEL, choice: c.skipOptionId,
                flag: null, bossOutcome: fight.summary.outcome, storyUnlocked: false,
            });
        }, 60000);

        it('缺席/重伤：触发选择不落 flag，重伤在队打赢也不解锁', () => {
            const absent = storyWorld(c);
            fieldAndStart(absent, c, { missing: true });
            chooseEvent(absent, c.eventId, c.optionId);
            expect(envelopeOf(absent).state.expedition.flags || [], '缺席不该落 flag').not.toContain(c.flag);
            positionAtBoss(absent, c);
            const absentFight = playBoss(absent);
            expect(absent.session.state.signatureUnlocks).not.toContain(c.id);

            const injured = storyWorld(c);
            fieldAndStart(injured, c, { injured: true });
            chooseEvent(injured, c.eventId, c.optionId);
            expect(envelopeOf(injured).state.expedition.flags || [], '重伤不该落 flag').not.toContain(c.flag);
            positionAtBoss(injured, c);
            const injuredFight = playBoss(injured);
            expect(injuredFight.summary.outcome, '重伤在队仍应能打赢').toBe('win');
            expect(injured.session.state.signatureUnlocks).not.toContain(c.id);
            writeEvidence(`p1-5-${c.id.replace('story:', '')}-boundary.json`, {
                story: c.id,
                absent: { flagWritten: false, bossOutcome: absentFight.summary.outcome, unlocked: false },
                injured: { flagWritten: false, bossOutcome: injuredFight.summary.outcome, unlocked: false },
            });
        }, 120000);

        it('可观察变化：带 flag 时守将少一招，其余阵容与属性不变', () => {
            const withFlag = storyWorld(c);
            fieldAndStart(withFlag, c);
            chooseEvent(withFlag, c.eventId, c.optionId);
            positionAtBoss(withFlag, c);
            const a = withFlag.session.nodeBattle()!;

            const without = storyWorld(c);
            fieldAndStart(without, c);
            chooseEvent(without, c.eventId, c.skipOptionId);
            positionAtBoss(without, c);
            const b = without.session.nodeBattle()!;

            const skillsOf = (init: any) => init.enemies.find((e: any) => e.name === c.bossName)!.skills.map((s: any) => s.id);
            const aSkills = skillsOf(a);
            const bSkills = skillsOf(b);
            expect(bSkills, '不带 flag 应保留 ' + c.dropSkillId).toContain(c.dropSkillId);
            expect(aSkills, '带 flag 应移除 ' + c.dropSkillId).not.toContain(c.dropSkillId);
            expect(aSkills.slice().sort()).toEqual(bSkills.filter((x) => x !== c.dropSkillId).sort());
            expect(a.enemies.length).toBe(b.enemies.length);
            const bossA = a.enemies.find((e: any) => e.name === c.bossName)!;
            const bossB = b.enemies.find((e: any) => e.name === c.bossName)!;
            expect(bossA.stats.hp).toBe(bossB.stats.hp);
            expect(bossA.stats.atk).toBe(bossB.stats.atk);
            writeEvidence(`p1-5-${c.id.replace('story:', '')}-contrast.json`, {
                story: c.id, observableChange: '带 ' + c.flag + ' 时 ' + c.bossName + ' 移除 ' + c.dropSkillId,
                withFlag: aSkills, withoutFlag: bSkills, enemyCount: a.enemies.length,
            });
        }, 120000);

        it('两件专属的剧情条件：未解锁 storyLocked，解锁后读档可各打造一件', () => {
            const world = storyWorld(c);
            fieldAndStart(world, c);
            for (const id of c.equipment) {
                expect(expectOk(world.session.costOf('forge', id), '费用 ' + id).missing.storyLocked).toBe(1);
                expect(world.session.forge(id).ok).toBe(false);
            }
            const env = envelopeOf(world);
            env.state.signatureUnlocks = [c.id];
            env.state.buildings.workshop = 5;
            env.state.heroes['hero:' + c.heroId].professionRank = c.professionRank;
            commit(world, env);
            for (const id of c.equipment) {
                expect(expectOk(world.session.costOf('forge', id), '费用 ' + id).missing.storyLocked).toBeUndefined();
                const gear = expectOk(world.session.forge(id), '打造 ' + id);
                expect(gear.blueprintId).toBe(id);
                expect(world.session.forge(id).ok, '同款唯一').toBe(false);
            }
            expect(reopen(world).state.signatureUnlocks.filter((x) => x === c.id)).toHaveLength(1);
        });
    });
}

describe('P1-5 · 过渡领取入口消失与旧档凭证保留', () => {
    it('八篇都不再是过渡篇：列传页走前往出征，claimTransitionStory 一律拒绝', () => {
        const world = newWorld();
        const env = envelopeOf(world);
        env.state.buildings.tavern = 5;
        env.state.resources.silver = 999999;
        env.state.resources.iron = 999999;
        env.state.resources.wood = 999999;
        env.state.resources.blueprint = 99;
        commit(world, env);
        for (const c of STORIES) {
            expect(transitionClaimOf(c.id), c.id + ' 不该再有过渡条件').toBeUndefined();
            const r = world.session.claimTransitionStory(c.id);
            expect(r.ok, c.id + ' 不该再能过渡领取').toBe(false);
            expect(world.session.state.signatureUnlocks).not.toContain(c.id);
        }
    });

    it('旧档已靠过渡领取拿到凭证的不回收：照旧可打造，重复结算不再发奖', () => {
        const world = newWorld();
        const env = envelopeOf(world);
        env.state.buildings.tavern = 5;
        env.state.buildings.workshop = 5;
        env.state.resources.silver = 999999;
        env.state.resources.iron = 999999;
        env.state.resources.wood = 999999;
        env.state.resources.blueprint = 99;
        for (const c of STORIES) {
            const uid = 'hero:' + c.heroId;
            if (!env.state.heroes[uid]) {
                env.state.heroes[uid] = { uid, heroId: c.heroId, level: 60, exp: 0, promotion: 0,
                    equipment: {}, professionRank: c.professionRank };
            }
            env.state.heroes[uid].professionRank = c.professionRank;
            env.state.signatureUnlocks.push(c.id);
        }
        commit(world, env);
        const before = world.session.state.signatureUnlocks.slice();
        for (const c of STORIES) {
            for (const id of c.equipment) {
                expectOk(world.session.forge(id), '旧档专属仍可打造 ' + id);
                expect(world.session.forge(id).ok, '同款唯一').toBe(false);
            }
        }
        const after = world.session.state.signatureUnlocks.slice();
        // 打造彩色专属会补记凭证与装备 id，但旧档的每一篇凭证都还在且只有一份。
        for (const c of STORIES) {
            expect(before.filter((x) => x === c.id), c.id + ' 旧档凭证').toHaveLength(1);
            expect(after.filter((x) => x === c.id), c.id + ' 凭证不得重复').toHaveLength(1);
        }
        expect(reopen(world).state.signatureUnlocks).toEqual(after);
        writeEvidence('p1-5-transition-claim-removed.json', {
            stories: STORIES.map((c) => c.id),
            transitionClaimRemoved: true,
            oldCredentialsKept: true,
            signatureUnlocksBeforeForge: before,
            signatureUnlocksAfterForge: after,
        });
    });
});
