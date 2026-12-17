/*
 * P1-4 两个新样板：周瑜《火烧赤壁》与貂蝉《闭月离间》。
 *
 * 为什么这样写：两篇从 transition 接到 live，靠的是把事件触发选择按登记表写成 expedition flag，
 * 再由 storyVictories 在真实 Boss 胜利时落凭证。本文件按玩家顺序驱动会话命令：招募 → 进图 →
 * 情报事件选项 → 重开 → 真实引擎打 Boss → 结算，再对比同阵容同种子的走条件/不走条件两条路线，
 * 核对未达不解锁、达成只解锁一次与两件专属的剧情条件。像素层 Node 渲染不了，沿用读模型。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import type { BattleInit } from '../assets/scripts/standalone/contract/battle';
import type { GameSession } from '../assets/scripts/standalone/domain';
import { CHIBI_PLAN_FLAG, DIAOCHAN_STORY, LIANHUAN_FLAG, ZHOUYU_STORY } from '../assets/scripts/standalone/domain';
import type { ManualPolicy, World } from './sg-testkit';
import { config, expectOk, newWorld, playBattleTraced, reopen } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-16-P1-4-两个新样板');
const MAIN = 'sgcity.save.main';
const SEED = 20261216;
const ZHOUYU_UID = 'hero:H091';
const DIAOCHAN_UID = 'hero:H133';
const ZHOU_MOUNT = 'sig-H091-mount';
const ZHOU_WEAPON = 'sig-H091-weapon';
const DIAO_MOUNT = 'sig-H133-mount';
const DIAO_WEAPON = 'sig-H133-weapon';
const ZHOU_MAP = 'map-03';
const DIAO_MAP = 'map-04';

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

/** 造一个招募了目标武将、图已解锁、资源充足的小康档。 */
function storyWorld(heroId: string, tavern: number): World {
    const world = newWorld({ unlockAllMaps: true });
    const env = envelopeOf(world);
    env.state.buildings.tavern = tavern;
    env.state.resources.silver = 20000;
    env.state.essence = 100;
    env.state.resources.food = 5000;
    env.state.resources.iron = 3000;
    env.state.resources.wood = 3000;
    env.state.resources.herb = 50;
    env.state.resources.blueprint = 50;
    commit(world, env);
    expectOk(world.session.recruitHero(heroId), '酒馆招募 ' + heroId);
    return world;
}

/** 把目标武将顶到首发、全队升到该图推荐等级（保证真能打赢），再进图并固定种子。 */
function fieldAndStart(world: World, heroUid: string, mapId: string, opts: { missing?: boolean; injured?: boolean } = {}): void {
    const env = envelopeOf(world);
    const slots = env.state.squads[0].slots.slice();
    if (opts.missing) env.state.formation = env.state.formation.filter((u: string | null) => u !== heroUid);
    else {
        slots[0] = heroUid;
        env.state.formation = slots.slice();
    }
    env.state.squads[0].slots = slots;
    // 固定高于各图推荐的等级：两条同阵容同种子路线都必须真打赢，差异只在剧情 flag。
    const lv = 45;
    for (const uid of env.state.formation) {
        if (!uid) continue;
        const hero = env.state.heroes[uid];
        if (hero) hero.level = lv;
    }
    if (opts.injured && env.state.heroes[heroUid]) env.state.heroes[heroUid].injured = 1;
    commit(world, env);
    expectOk(world.session.startExpedition(mapId), '进入 ' + mapId);
    const exp = envelopeOf(world);
    exp.state.expedition.seed = SEED;
    exp.state.expedition.rations = 300;
    commit(world, exp);
}

/** 以读模型挂起指定情报事件，再走真实 chooseEventOption 选项命令。 */
function chooseIntel(world: World, eventId: string, optionId: string): void {
    const env = envelopeOf(world);
    const exp = env.state.expedition;
    exp.pendingNodeId = exp.pendingNodeId || 'n02';
    exp.pendingEventId = eventId;
    commit(world, env);
    expectOk(world.session.chooseEventOption(optionId), '情报选项 ' + eventId + '/' + optionId);
}

/** 摆到 Boss 旁并真实走一格进入 Boss 格，返回结算键。 */
function positionAtBoss(world: World, mapId: string): string {
    const map = config.maps.find((m) => m.id === mapId)!;
    const boss = map.grid!.cells.find((c) => c.type === 'boss')!;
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

function initAtBoss(world: World): BattleInit {
    const init = world.session.nodeBattle();
    expect(init, '应有 Boss 战初始态').toBeTruthy();
    return init!;
}

function playBoss(world: World, policy: ManualPolicy): {
    summary: any; timeline: any[]; settlementKey: string; duplicate?: boolean;
} {
    const s = world.session;
    const key = s.state.expedition!.pendingSettlementKey!;
    const played = playBattleTraced(s.nodeBattle()!, policy);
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

function equipOf(id: string) {
    return config.equipment.find((e) => e.id === id)!;
}

describe('P1-4 · 周瑜《火烧赤壁》', () => {
    it('登记为 live：赤壁入口、火攻图触发、同名敌手叙事、两件专属对齐', () => {
        const s = config; // 触发依赖已在 personalStories 测试覆盖，这里核配置侧
        const mount = equipOf(ZHOU_MOUNT);
        const weapon = equipOf(ZHOU_WEAPON);
        expect(mount.name).toBe('赤壁赤骥');
        expect(weapon.name).toBe('赤焰火羽扇');
        for (const gear of [mount, weapon]) {
            expect(gear.ownerHeroId).toBe('H091');
            expect(gear.unlockCondition?.signatureUnlockId).toBe(ZHOUYU_STORY);
            expect(gear.quality).toBeGreaterThanOrEqual(6);
        }
        expect(s.events.find((e) => e.id === 'event-03-intel')!.options.some((o) => o.id === 'read')).toBe(true);
        writeEvidence('p1-4-registry-summary.json', {
            live: [ZHOUYU_STORY, DIAOCHAN_STORY],
            zhouyu: { heroId: 'H091', mapId: ZHOU_MAP, entryEventId: 'event-03-intel', triggerChoice: 'read', flag: CHIBI_PLAN_FLAG, equipment: [ZHOU_MOUNT, ZHOU_WEAPON] },
            diaocan: { heroId: 'H133', mapId: DIAO_MAP, entryEventId: 'event-04-intel', triggerChoice: 'sow', flag: LIANHUAN_FLAG, equipment: [DIAO_MOUNT, DIAO_WEAPON] },
        });
    });

    it('走条件：读火攻图→重开续行→真实引擎破同名守将→只解锁一次', () => {
        const world = storyWorld('H091', 5);
        fieldAndStart(world, ZHOUYU_UID, ZHOU_MAP);
        chooseIntel(world, 'event-03-intel', 'read');
        expect(envelopeOf(world).state.expedition.flags, '读图应写 chibi-fire-plan').toContain(CHIBI_PLAN_FLAG);
        // 重开 = 冷启动：只读回 flag，不重复写凭证
        const fresh = reopen(world);
        expect(fresh.state.expedition!.flags).toContain(CHIBI_PLAN_FLAG);
        expect(fresh.state.signatureUnlocks).not.toContain(ZHOUYU_STORY);
        const key = positionAtBoss(world, ZHOU_MAP);
        const fight = playBoss(world, 'manual');
        expect(fight.summary.outcome, '守将必须由真实引擎打完').toBe('win');
        expect(world.session.state.signatureUnlocks).toContain(ZHOUYU_STORY);
        expect(world.session.state.maps[ZHOU_MAP].firstCleared).toBe(true);
        // 同一结算键再交一次走幂等，不重复发奖、不重复落凭证
        const before = snapshot(world.session);
        const dup = world.session.settleBattle(key, fight.summary, fight.timeline);
        expect(dup.ok).toBe(true);
        if (dup.ok) expect((dup.value as any).duplicate).toBe(true);
        expect(snapshot(world.session)).toEqual(before);
        expect(world.session.state.signatureUnlocks.filter((x) => x === ZHOUYU_STORY)).toHaveLength(1);
        writeEvidence('p1-4-zhouyu-full-flow.json', {
            route: ['tavern-5', 'recruit-H091', 'map-03', 'intel-read', 'reopen', 'boss-real-battle', 'duplicate'],
            flagAfterRead: CHIBI_PLAN_FLAG,
            survivesReopen: true,
            bossOutcome: fight.summary.outcome,
            bossTicks: fight.summary.ticks,
            storyUnlockedOnce: world.session.state.signatureUnlocks.filter((x) => x === ZHOUYU_STORY).length === 1,
            duplicateSettle: true,
        });
    }, 30000);

    it('不走条件（换取军资）：同阵容同种子打赢也不解锁', () => {
        const world = storyWorld('H091', 5);
        fieldAndStart(world, ZHOUYU_UID, ZHOU_MAP);
        chooseIntel(world, 'event-03-intel', 'sell');
        expect(envelopeOf(world).state.expedition.flags).not.toContain(CHIBI_PLAN_FLAG);
        positionAtBoss(world, ZHOU_MAP);
        expect(playBoss(world, 'manual').summary.outcome).toBe('win');
        expect(world.session.state.signatureUnlocks).not.toContain(ZHOUYU_STORY);
        writeEvidence('p1-4-zhouyu-skip-route.json', {
            sameLineupSeed: SEED, choice: 'sell', flag: null,
            bossOutcome: 'win', storyUnlocked: false,
        });
    }, 30000);

    it('复用赤壁风向/火船：战前准备改变 Boss 阵容（东风+两船全清撤掉火油舟师）', () => {
        const noPrep = chibiBossInit([]);
        const prepared = chibiBossInit(['wind-east', 'fire-ship-1', 'fire-ship-2']);
        const ships = (init: BattleInit) => init.enemies.filter((e) => e.name === '火油舟师').length;
        expect(ships(prepared), '两船全清不该再有火油舟师').toBe(0);
        expect(ships(noPrep), '不准备应留火油舟师').toBeGreaterThan(0);
        writeEvidence('p1-4-zhouyu-chibi-reuse.json', {
            noPrep: { enemies: noPrep.enemies.map((e) => ({ name: e.name, skills: e.skills.map((s) => s.id) })) },
            prepared: { enemies: prepared.enemies.map((e) => ({ name: e.name, skills: e.skills.map((s) => s.id) })) },
            fireShipTroopsNoPrep: ships(noPrep), fireShipTroopsPrepared: ships(prepared),
        });
    });

    it('缺席/重伤：周瑜不在队或带伤在读图后也不解锁', () => {
        for (const opt of [{ missing: true }, { injured: true }]) {
            const world = storyWorld('H091', 5);
            fieldAndStart(world, ZHOUYU_UID, ZHOU_MAP, opt);
            chooseIntel(world, 'event-03-intel', 'read');
            positionAtBoss(world, ZHOU_MAP);
            expect(playBoss(world, 'manual').summary.outcome).toBe('win');
            expect(world.session.state.signatureUnlocks).not.toContain(ZHOUYU_STORY);
        }
        writeEvidence('p1-4-zhouyu-absent-injured.json', { absent: 'no-unlock', injured: 'no-unlock' });
    }, 30000);

    it('两件专属的剧情条件：未解锁 storyLocked，解锁后读档可各打造一件', () => {
        const world = storyWorld('H091', 5);
        fieldAndStart(world, ZHOUYU_UID, ZHOU_MAP);
        for (const id of [ZHOU_MOUNT, ZHOU_WEAPON]) {
            expect(expectOk(world.session.costOf('forge', id), '费用 ' + id).missing.storyLocked).toBe(1);
            expect(world.session.forge(id).ok).toBe(false);
        }
        const env = envelopeOf(world);
        env.state.signatureUnlocks = [ZHOUYU_STORY];
        env.state.buildings.workshop = 5;
        env.state.heroes[ZHOUYU_UID].professionRank = 3;
        commit(world, env);
        for (const id of [ZHOU_MOUNT, ZHOU_WEAPON]) {
            expect(expectOk(world.session.costOf('forge', id), '费用 ' + id).missing.storyLocked).toBeUndefined();
            const gear = expectOk(world.session.forge(id), '打造 ' + id);
            expect(gear.blueprintId).toBe(id);
            expect(world.session.forge(id).ok, '同款唯一').toBe(false);
        }
        expect(reopen(world).state.signatureUnlocks.filter((x) => x === ZHOUYU_STORY)).toHaveLength(1);
        writeEvidence('p1-4-zhouyu-equipment.json', {
            items: [{ id: ZHOU_MOUNT, name: '赤壁赤骥' }, { id: ZHOU_WEAPON, name: '赤焰火羽扇' }],
            beforeUnlock: 'storyLocked=1', afterUnlock: '各一件且唯一', survivesReopen: true,
        });
    });
});

describe('P1-4 · 貂蝉《闭月离间》', () => {
    it('情报选择的可观察变化：带 lianhuan-intel 时董卓少一个焚城令蓄力群伤技', () => {
        const withIntel = lianhuanBossInit([LIANHUAN_FLAG]);
        const withoutIntel = lianhuanBossInit([]);
        const dong = (init: BattleInit) => init.enemies.find((e) => e.name === '董卓')!;
        const skillsOf = (init: BattleInit) => dong(init).skills.map((s) => s.id);
        expect(skillsOf(withIntel)).not.toContain('skill-e0490-taunt');
        expect(skillsOf(withoutIntel)).toContain('skill-e0490-taunt');
        // 只能变一处：敌方人数、董卓血量、其余技能完全相同
        expect(withIntel.enemies.length).toBe(withoutIntel.enemies.length);
        expect(dong(withIntel).stats.hp).toBe(dong(withoutIntel).stats.hp);
        expect(skillsOf(withIntel).sort()).toEqual(skillsOf(withoutIntel).filter((x) => x !== 'skill-e0490-taunt').sort());
        writeEvidence('p1-4-diaocan-contrast.json', {
            sameLineupSeed: SEED,
            withIntel: { flag: LIANHUAN_FLAG, dongSkills: skillsOf(withIntel), enemyCount: withIntel.enemies.length },
            withoutIntel: { flag: null, dongSkills: skillsOf(withoutIntel), enemyCount: withoutIntel.enemies.length },
            observableChange: '董卓移除 skill-e0490-taunt（焚城令·蓄力群伤），其余不变',
        });
    });

    it('走条件：散布离间→重开续行→真实引擎破董卓→只解锁一次', () => {
        const world = storyWorld('H133', 4);
        fieldAndStart(world, DIAOCHAN_UID, DIAO_MAP);
        chooseIntel(world, 'event-04-intel', 'sow');
        expect(envelopeOf(world).state.expedition.flags).toContain(LIANHUAN_FLAG);
        const fresh = reopen(world);
        expect(fresh.state.expedition!.flags).toContain(LIANHUAN_FLAG);
        expect(fresh.state.signatureUnlocks).not.toContain(DIAOCHAN_STORY);
        const key = positionAtBoss(world, DIAO_MAP);
        const fight = playBoss(world, 'manual');
        expect(fight.summary.outcome).toBe('win');
        expect(world.session.state.signatureUnlocks).toContain(DIAOCHAN_STORY);
        const before = snapshot(world.session);
        const dup = world.session.settleBattle(key, fight.summary, fight.timeline);
        expect(dup.ok).toBe(true);
        if (dup.ok) expect((dup.value as any).duplicate).toBe(true);
        expect(snapshot(world.session)).toEqual(before);
        expect(world.session.state.signatureUnlocks.filter((x) => x === DIAOCHAN_STORY)).toHaveLength(1);
        writeEvidence('p1-4-diaocan-full-flow.json', {
            route: ['tavern-4', 'recruit-H133', 'map-04', 'intel-sow', 'reopen', 'boss-real-battle', 'duplicate'],
            flagAfterSow: LIANHUAN_FLAG, survivesReopen: true,
            bossOutcome: fight.summary.outcome, bossTicks: fight.summary.ticks,
            storyUnlockedOnce: world.session.state.signatureUnlocks.filter((x) => x === DIAOCHAN_STORY).length === 1,
            duplicateSettle: true,
        });
    }, 30000);

    it('不走条件（听他说完）：同阵容同种子打赢也不解锁，且董卓保留焚城令', () => {
        const world = storyWorld('H133', 4);
        fieldAndStart(world, DIAOCHAN_UID, DIAO_MAP);
        chooseIntel(world, 'event-04-intel', 'free');
        expect(envelopeOf(world).state.expedition.flags).not.toContain(LIANHUAN_FLAG);
        const key = positionAtBoss(world, DIAO_MAP);
        const init = initAtBoss(world);
        expect(init.enemies.find((e) => e.name === '董卓')!.skills.map((s) => s.id)).toContain('skill-e0490-taunt');
        expect(playBoss(world, 'manual').summary.outcome).toBe('win');
        expect(world.session.state.signatureUnlocks).not.toContain(DIAOCHAN_STORY);
        writeEvidence('p1-4-diaocan-skip-route.json', {
            sameLineupSeed: SEED, choice: 'free', flag: null,
            bossOutcome: 'win', storyUnlocked: false, dongKeepsTaunt: true,
        });
    }, 30000);

    it('缺席/重伤：貂蝉不在队或带伤在散布情报后也不解锁', () => {
        for (const opt of [{ missing: true }, { injured: true }]) {
            const world = storyWorld('H133', 4);
            fieldAndStart(world, DIAOCHAN_UID, DIAO_MAP, opt);
            chooseIntel(world, 'event-04-intel', 'sow');
            positionAtBoss(world, DIAO_MAP);
            expect(playBoss(world, 'manual').summary.outcome).toBe('win');
            expect(world.session.state.signatureUnlocks).not.toContain(DIAOCHAN_STORY);
        }
        writeEvidence('p1-4-diaocan-absent-injured.json', { absent: 'no-unlock', injured: 'no-unlock' });
    }, 30000);

    it('两件专属的剧情条件：未解锁 storyLocked，解锁后读档可各打造一件', () => {
        const world = storyWorld('H133', 4);
        fieldAndStart(world, DIAOCHAN_UID, DIAO_MAP);
        for (const id of [DIAO_MOUNT, DIAO_WEAPON]) {
            expect(expectOk(world.session.costOf('forge', id), '费用 ' + id).missing.storyLocked).toBe(1);
            expect(world.session.forge(id).ok).toBe(false);
        }
        const env = envelopeOf(world);
        env.state.signatureUnlocks = [DIAOCHAN_STORY];
        env.state.buildings.workshop = 5;
        env.state.heroes[DIAOCHAN_UID].professionRank = 2;
        commit(world, env);
        for (const id of [DIAO_MOUNT, DIAO_WEAPON]) {
            expect(expectOk(world.session.costOf('forge', id), '费用 ' + id).missing.storyLocked).toBeUndefined();
            const gear = expectOk(world.session.forge(id), '打造 ' + id);
            expect(gear.blueprintId).toBe(id);
            expect(world.session.forge(id).ok, '同款唯一').toBe(false);
        }
        expect(reopen(world).state.signatureUnlocks.filter((x) => x === DIAOCHAN_STORY)).toHaveLength(1);
        writeEvidence('p1-4-diaocan-equipment.json', {
            items: [{ id: DIAO_MOUNT, name: '闭月胭脂' }, { id: DIAO_WEAPON, name: '闭月流云扇' }],
            beforeUnlock: 'storyLocked=1', afterUnlock: '各一件且唯一', survivesReopen: true,
        });
    });
});


/** 构造一个「触发武将不具备资格」的档：没招 / 缺席 / 重伤 三种，供阵容前置测试复用。 */
function worldForIntel(mapId: string, opts: { heroId?: string; heroUid?: string; tavern?: number; missing?: boolean; injured?: boolean }): World {
    let world: World;
    if (!opts.heroId) {
        // 没招：初始队升级进图，hero 根本不在 heroes 表里。
        world = newWorld({ unlockAllMaps: true });
        const env = envelopeOf(world);
        for (const uid of env.state.formation) {
            if (uid && env.state.heroes[uid]) env.state.heroes[uid].level = 45;
        }
        commit(world, env);
        expectOk(world.session.startExpedition(mapId), '进图 ' + mapId);
    } else {
        world = storyWorld(opts.heroId, opts.tavern!);
        fieldAndStart(world, opts.heroUid!, mapId, { missing: opts.missing, injured: opts.injured });
    }
    const env = envelopeOf(world);
    env.state.expedition.seed = SEED;
    env.state.expedition.rations = 300;
    commit(world, env);
    return world;
}

describe('P1-4 · 触发选择的阵容前置（与赵云 aid 同口径）', () => {
    it('貂蝉没招/缺席/重伤选 sow：都不落 lianhuan-intel，董卓保留焚城令', () => {
        const cases = [
            { name: '没招貂蝉', opts: {} },
            { name: '貂蝉缺席', opts: { heroId: 'H133', heroUid: DIAOCHAN_UID, tavern: 4, missing: true } },
            { name: '貂蝉重伤', opts: { heroId: 'H133', heroUid: DIAOCHAN_UID, tavern: 4, injured: true } },
        ];
        const result: Record<string, unknown> = {};
        for (const c of cases) {
            const world = worldForIntel(DIAO_MAP, c.opts);
            chooseIntel(world, 'event-04-intel', 'sow');
            expect(envelopeOf(world).state.expedition.flags || [], c.name + ' 不该落 lianhuan-intel').not.toContain(LIANHUAN_FLAG);
            positionAtBoss(world, DIAO_MAP);
            const dong = initAtBoss(world).enemies.find((e) => e.name === '董卓')!;
            expect(dong.skills.map((s) => s.id), c.name + ' 董卓应保留焚城令').toContain('skill-e0490-taunt');
            result[c.name] = { flagWritten: false, dongKeepsTaunt: true };
        }
        writeEvidence('p1-4-diaocan-sow-formation.json', result);
    }, 30000);

    it('周瑜缺席选 read：不落 chibi-fire-plan（周瑜的 flag 同样只在健康在队时写）', () => {
        const world = worldForIntel(ZHOU_MAP, { heroId: 'H091', heroUid: ZHOUYU_UID, tavern: 5, missing: true });
        chooseIntel(world, 'event-03-intel', 'read');
        expect(envelopeOf(world).state.expedition.flags || [], '周瑜缺席不该落 chibi-fire-plan').not.toContain(CHIBI_PLAN_FLAG);
        writeEvidence('p1-4-zhouyu-read-formation.json', { absent: true, flagWritten: false });
    }, 30000);
});

/** 赤壁 Boss 初始态：招募队、固定种子，只改 flags。 */
function chibiBossInit(flags: string[]): BattleInit {
    const world = newWorld({ unlockAllMaps: true });
    expectOk(world.session.startExpedition(ZHOU_MAP), 'enter map-03');
    const boss = config.maps.find((m) => m.id === ZHOU_MAP)!.grid!.cells.find((c) => c.type === 'boss')!;
    const env = envelopeOf(world);
    env.state.expedition!.seed = SEED;
    env.state.expedition!.flags = flags;
    env.state.expedition!.pos = { x: boss.x, y: boss.y + 1 };
    env.state.expedition!.visible = [boss.x + ',' + (boss.y + 1), boss.x + ',' + boss.y];
    env.state.expedition!.rations = 300;
    commit(world, env);
    world.session.moveTo(boss.x, boss.y);
    return world.session.nodeBattle()!;
}

/** 洛阳 Boss 初始态：招募队、固定种子，只改 flags。 */
function lianhuanBossInit(flags: string[]): BattleInit {
    const world = newWorld({ unlockAllMaps: true });
    expectOk(world.session.startExpedition(DIAO_MAP), 'enter map-04');
    const boss = config.maps.find((m) => m.id === DIAO_MAP)!.grid!.cells.find((c) => c.type === 'boss')!;
    const env = envelopeOf(world);
    env.state.expedition!.seed = SEED;
    env.state.expedition!.flags = flags;
    env.state.expedition!.pos = { x: boss.x, y: boss.y + 1 };
    env.state.expedition!.visible = [boss.x + ',' + (boss.y + 1), boss.x + ',' + boss.y];
    env.state.expedition!.rations = 300;
    commit(world, env);
    world.session.moveTo(boss.x, boss.y);
    return world.session.nodeBattle()!;
}

