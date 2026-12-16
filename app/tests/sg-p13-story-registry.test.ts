/**
 * P1-3 统一剧情判定（2026-12-16 后续开发计划）。
 *
 * 为什么这样写：60 篇剧情的条件原先散在 session.ts 的四处写死分支，本次集中到
 * personalStories.ts 的 STORY_REGISTRY。这里钉住三件事：①登记表与配置一致、
 * 周瑜/貂蝉两篇查表判定；②旧档已解锁凭证不回收、行为不变；③58 篇过渡篇按酒馆等级
 * 在列传页过渡领取、手动确认入口已收回；列传阅读独立、不读写剧情凭证。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import type { GameState } from '../assets/scripts/standalone/domain';
import {
  DIAOCHAN_STORY, GUAN_YU_STORY, RESCUE_STORY, STORY_REGISTRY, STORY_SOURCE_MAP,
  ZHOUYU_STORY,
  canRescue, getStory, isLiveStory, liveStories, primaryEquipmentOf,
  rescueEvent, storyIds, storyOfEquipment, storyVictories,
} from '../assets/scripts/standalone/domain/personalStories';
import { heroBiographies, biographyLines } from '../assets/scripts/standalone/ui/heroBiographies';
import { config, expectOk, newWorld, reopen } from './sg-testkit';
import type { World } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-16-P1-3-统一剧情判定');
const MAIN = 'sgcity.save.main';
const ZHAOYUN = 'h10003';
const ZHAOYUN_UID = 'hero:h10003';
const MOUNT = 'sig-h10003-mount';
const WEAPON = 'sig-h10003-weapon';
const G_MOUNT = 'sig-h10001-mount';
const G_WEAPON = 'sig-h10001-weapon';
const TRANSITION_STORY = 'story:据水断桥';
const T_MOUNT = 'sig-h10002-mount';

function writeEvidence(name: string, payload: unknown): void {
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const file = join(EVIDENCE_DIR, name);
  writeFileSync(file, JSON.stringify(payload, null, 2) + "\n", 'utf8');
  expect(existsSync(file), '证据文件应落盘').toBe(true);
}

type Envelope = Record<string, any>;
function envelopeOf(world: World): Envelope {
  return JSON.parse(world.storage.get(MAIN)!) as Envelope;
}
function commit(world: World, env: Envelope): void {
  world.storage.set(MAIN, JSON.stringify(env));
  world.session = reopen(world);
}
/** 只在测试里构造判定所需的字段；被测函数只读这些字段，不读整份存档。 */
function fakeState(opts: {
  mapId?: string; mode?: string; objectiveDone?: boolean; flags?: string[];
  formation?: string[]; heroes?: Record<string, any>; signature?: string[];
  pendingEventId?: string;
}): GameState {
  return {
    expedition: opts.mapId ? {
      mapId: opts.mapId, mode: opts.mode ?? "grid",
      objectiveDone: !!opts.objectiveDone, flags: opts.flags ?? [],
      pendingEventId: opts.pendingEventId,
    } : null,
    formation: opts.formation ?? [],
    heroes: opts.heroes ?? {},
    signatureUnlocks: opts.signature ?? [],
  } as unknown as GameState;
}
function hero(heroId: string, injured = 0): any {
  return { uid: 'hero:' + heroId, heroId, injured, level: 1, promotion: 0, equipment: {}, exp: 0, professionRank: 3 };
}
/** 首发五将以外按需注入武将并保证在队，避免依赖酒馆招募的随机性。 */
function ensureHero(env: Envelope, heroId: string): string {
  const uid = 'hero:' + heroId;
  if (!env.state.heroes[uid]) {
    env.state.heroes[uid] = hero(heroId);
    const slots = env.state.squads[0].slots.slice();
    const empty = slots.indexOf(null);
    slots[empty >= 0 ? empty : 0] = uid;
    env.state.squads[0].slots = slots;
    env.state.formation = slots.slice();
  } else {
    env.state.heroes[uid].professionRank = 3;
  }
  return uid;
}
/** 小康档：工坊 5、资源充足，专属只差剧情凭证。 */
function richWorld(): World {
  const world = newWorld();
  const env = envelopeOf(world);
  env.state.buildings.workshop = 5;
  env.state.resources.silver = 999999;
  env.state.resources.iron = 999999;
  env.state.resources.wood = 999999;
  env.state.resources.herb = 999999;
  env.state.resources.food = 999999;
  env.state.resources.blueprint = 99;
  commit(world, env);
  return world;
}

describe('P1-3 · 统一剧情判定', () => {
  it("登记表 60 篇齐全：2 篇 live、58 篇过渡，每篇两件装备与配置对齐", () => {
    const ids = storyIds();
    expect(ids).toHaveLength(60);
    expect(new Set(ids).size).toBe(60);
    const live = liveStories().map((s) => s.id).sort();
    expect(live).toEqual([ZHOUYU_STORY, DIAOCHAN_STORY].sort());
    expect(ids.filter((id) => getStory(id)!.status === 'transition')).toHaveLength(58);
    for (const id of ids) {
      const s = getStory(id)!;
      expect(s.id).toBe(id);
      expect(s.name).toBe(id.replace('story:', ''));
      expect(s.heroId).toBeTruthy();
      if (s.status === 'transition') {
        expect(s.transitionClaim, id + ' 应有过渡领取条件').toBeTruthy();
        const heroRow = config.heroes.find((h) => h.id === s.heroId);
        expect(s.transitionClaim!.tavernLevel).toBe(heroRow?.requiredTavernLevel ?? 1);
      } else {
        expect(s.transitionClaim).toBeUndefined();
      }
      expect(s.equipmentIds).toHaveLength(2);
      for (const eqId of s.equipmentIds) {
        const row = config.equipment.find((e) => e.id === eqId);
        expect(row, id + ' 的装备 ' + eqId + ' 应在配置里').toBeTruthy();
        expect(row!.quality).toBeGreaterThanOrEqual(6);
        expect(row!.ownerHeroId).toBe(s.heroId);
        expect(row!.unlockCondition?.signatureUnlockId).toBe(id);
      }
    }
    const cfgIds = Array.from(new Set(config.equipment
      .map((e) => e.unlockCondition?.signatureUnlockId)
      .filter((x): x is string => !!x))).sort();
    expect(ids.slice().sort()).toEqual(cfgIds);
    expect(isLiveStory(RESCUE_STORY), '长坂救主已退回过渡').toBe(false);
    expect(isLiveStory(GUAN_YU_STORY), '千里走单骑已退回过渡').toBe(false);
    expect(isLiveStory(ZHOUYU_STORY)).toBe(true);
    expect(isLiveStory(DIAOCHAN_STORY)).toBe(true);
    expect(isLiveStory(TRANSITION_STORY)).toBe(false);
    expect(Object.keys(STORY_SOURCE_MAP).sort()).toEqual([ZHOUYU_STORY, DIAOCHAN_STORY].sort());
    expect(STORY_SOURCE_MAP[ZHOUYU_STORY]).toBe('map-03');
    expect(STORY_SOURCE_MAP[DIAOCHAN_STORY]).toBe('map-04');
    expect(STORY_SOURCE_MAP[RESCUE_STORY]).toBeUndefined();
    expect(STORY_SOURCE_MAP[GUAN_YU_STORY]).toBeUndefined();
    writeEvidence("p1-3-registry-summary.json", {
      total: ids.length, live, transition: 58, configAligned: true,
      liveDetail: liveStories().map((s) => ({
        id: s.id, heroId: s.heroId, mapId: s.mapId,
        entryEventId: s.entryEventId, triggerChoice: s.triggerChoice,
        eventProgress: s.eventProgress, goalText: s.goalText,
        credential: s.id, equipmentIds: s.equipmentIds, status: s.status,
      })),
    });
  });

  it("周瑜/貂蝉两篇按登记表判定：条件、进度、目标文案、凭证与装备关系都在表里", () => {
    const z = getStory(ZHOUYU_STORY)!;
    expect(z.status).toBe('live');
    expect(z.heroId).toBe('H091');
    expect(z.mapId).toBe('map-03');
    expect(z.entryEventId).toBe('event-03-intel');
    expect(z.triggerChoice).toBe('read');
    expect(z.eventProgress).toContain('chibi-fire-plan');
    expect(z.progressHint).toContain('击败守将');
    expect(z.equipmentIds).toEqual(["sig-H091-mount","sig-H091-weapon"]);
    expect(primaryEquipmentOf(ZHOUYU_STORY)).toBe("sig-H091-mount");
    expect(storyOfEquipment(config.equipment.find((e) => e.id === "sig-H091-mount")!)).toBe(z);
    const g = getStory(DIAOCHAN_STORY)!;
    expect(g.status).toBe('live');
    expect(g.heroId).toBe('H133');
    expect(g.mapId).toBe('map-04');
    expect(g.equipmentIds).toEqual(["sig-H133-mount","sig-H133-weapon"]);
    expect(g.victory).toContain('董卓');
    expect(primaryEquipmentOf(DIAOCHAN_STORY)).toBe("sig-H133-mount");
    const t = getStory(TRANSITION_STORY)!;
    expect(t.status).toBe('transition');
    expect(t.mapId).toBeNull();
    expect(t.entryEventId).toBeNull();
    expect(t.goalText).toContain('过渡');
    expect(t.eventProgress).toContain('过渡');
    expect(Object.keys(STORY_REGISTRY)).toHaveLength(60);
  });

  it("赵云/关羽两篇已退回过渡：保留判定字段备将来用，但不再进 live 判定", () => {
    const z = getStory(RESCUE_STORY)!;
    expect(z.status).toBe('transition');
    expect(z.transitionClaim).toEqual({ tavernLevel: 5 });
    expect(z.progressHint).toContain('过渡领取');
    expect(z.mapId).toBe('map-06');
    expect(z.requireFormationHeroId).toBe('h10003');
    const g = getStory(GUAN_YU_STORY)!;
    expect(g.status).toBe('transition');
    expect(g.transitionClaim).toEqual({ tavernLevel: 1 });
    expect(g.progressHint).toContain('过渡领取');
    expect(g.mapId).toBe('map-02');
    expect(g.requireFormationHeroId).toBe('h10001');
    // storyVictories 只遍历 live 篇，两篇不再因守关胜利落凭证。
    const fake = fakeState({ mapId: "map-06", mode: "grid", formation: [ZHAOYUN_UID],
      heroes: { [ZHAOYUN_UID]: hero(ZHAOYUN) }, flags: ["changban-rescue"] });
    expect(storyVictories(fake, 'map-06', 'boss')).toEqual([]);
    const fake2 = fakeState({ mapId: "map-02", formation: ["hero:h10001"],
      heroes: { "hero:h10001": hero("h10001") } });
    expect(storyVictories(fake2, 'map-02', 'boss')).toEqual([]);
  });

  it("守关胜利按登记表落凭证：周瑜带队在 map-03 获胜落凭证，其余情况不落", () => {
    const yuid = "hero:H091";
    const zhou = fakeState({ mapId: "map-03", mode: "grid", formation: [yuid],
      heroes: { [yuid]: hero("H091") }, flags: ["chibi-fire-plan"] });
    expect(storyVictories(zhou, 'map-03', 'boss')).toContain(ZHOUYU_STORY);
    expect(storyVictories(zhou, 'map-03', 'battle')).not.toContain(ZHOUYU_STORY);
    expect(storyVictories(zhou, 'map-01', 'boss')).toEqual([]);
    const absent = fakeState({ mapId: "map-03", formation: [], heroes: {} });
    expect(storyVictories(absent, 'map-03', 'boss')).toEqual([]);
    const old = fakeState({ mapId: "map-03", formation: [yuid],
      heroes: { [yuid]: hero("H091") }, flags: ["chibi-fire-plan"], signature: [ZHOUYU_STORY] });
    expect(storyVictories(old, 'map-03', 'boss')).toEqual([]);
    writeEvidence("p1-3-guan-yu-verdict.json", {
      retiredStories: [RESCUE_STORY, GUAN_YU_STORY],
      note: "历史文件名保留，内容改为退回过渡后的判定证据",
      withHero: storyVictories(zhou, "map-03", "boss"),
      nonBoss: storyVictories(zhou, "map-03", "battle"),
      wrongMap: storyVictories(zhou, "map-01", "boss"),
      absent: storyVictories(absent, "map-03", "boss"),
      oldCredentialKept: old.signatureUnlocks,
    });
  });

  it("赵云救援事件仍是地图既有内容：标记照落，但守关不再解锁剧情", () => {
    const atRefugee = fakeState({ mapId: "map-06", mode: "grid", formation: [ZHAOYUN_UID],
      heroes: { [ZHAOYUN_UID]: hero(ZHAOYUN) }, flags: [],
      pendingEventId: "event-06-refugees" });
    expect(canRescue(atRefugee)).toBe(true);
    expect(rescueEvent(atRefugee)).toBe(true);
    expect(storyVictories(atRefugee, 'map-06', 'boss')).toEqual([]);
    const rescued = fakeState({ mapId: "map-06", mode: "grid", formation: [ZHAOYUN_UID],
      heroes: { [ZHAOYUN_UID]: hero(ZHAOYUN) }, flags: ["changban-rescue"] });
    expect(rescueEvent(rescued)).toBe(false);
    expect(storyVictories(rescued, 'map-06', 'boss')).toEqual([]);
    const injured = fakeState({ mapId: "map-06", mode: "grid", formation: [ZHAOYUN_UID],
      heroes: { [ZHAOYUN_UID]: hero(ZHAOYUN, 1) }, flags: ["changban-rescue"] });
    expect(canRescue(injured)).toBe(false);
    expect(storyVictories(injured, 'map-06', 'boss')).toEqual([]);
    const done = fakeState({ mapId: "map-06", mode: "grid", formation: [ZHAOYUN_UID],
      heroes: { [ZHAOYUN_UID]: hero(ZHAOYUN) }, flags: ["changban-rescue"], objectiveDone: true });
    expect(canRescue(done)).toBe(false);
    expect(storyVictories(done, 'map-06', 'boss')).toEqual([]);
  });
  it("旧档凭证不回收：两篇已退回过渡 + 一篇过渡的旧档读档后照旧打造、不重复", () => {
    const world = richWorld();
    const env = envelopeOf(world);
    ensureHero(env, "h10003");
    ensureHero(env, "h10001");
    ensureHero(env, "h10002");
    env.state.signatureUnlocks = [RESCUE_STORY, GUAN_YU_STORY, TRANSITION_STORY];
    commit(world, env);
    const s = world.session;
    for (const id of [MOUNT, WEAPON, G_MOUNT, G_WEAPON, T_MOUNT]) {
      expectOk(s.forge(id), '旧档专属仍可打造 ' + id);
      expect(s.forge(id).ok, '同款唯一不可重复打造').toBe(false);
    }
    const before = s.state.signatureUnlocks.slice();
    expect(before.filter((x) => x === RESCUE_STORY)).toHaveLength(1);
    expect(before.filter((x) => x === GUAN_YU_STORY)).toHaveLength(1);
    expect(before.filter((x) => x === TRANSITION_STORY)).toHaveLength(1);
    // 手动确认入口已收回：再点一律拒绝，旧档凭证只读不回收。
    expect(s.unlockSignature(RESCUE_STORY).ok).toBe(false);
    expect(s.unlockSignature(TRANSITION_STORY).ok).toBe(false);
    expect(s.claimTransitionStory(TRANSITION_STORY).ok).toBe(false);
    expect(s.state.signatureUnlocks).toEqual(before);
    expect(reopen(world).state.signatureUnlocks).toEqual(before);
    writeEvidence("p1-3-old-save.json", {
      signature: before, forged: [MOUNT, WEAPON, G_MOUNT, G_WEAPON, T_MOUNT],
      manualConfirmRemoved: true, unchangedAfterReopen: true,
    });
  });

  it("手动确认入口已收回：所有剧情一律拒绝，未知剧情仍报不存在", () => {
    const world = richWorld();
    const env = envelopeOf(world);
    ensureHero(env, "h10002");
    commit(world, env);
    const s = world.session;
    const before = s.state.signatureUnlocks.slice();
    for (const id of [RESCUE_STORY, GUAN_YU_STORY, ZHOUYU_STORY, DIAOCHAN_STORY, TRANSITION_STORY]) {
      expect(s.unlockSignature(id).ok, id).toBe(false);
    }
    const live = s.unlockSignature(ZHOUYU_STORY);
    if (!live.ok) expect(live.message).toBe(getStory(ZHOUYU_STORY)!.goalText);
    const trans = s.unlockSignature(TRANSITION_STORY);
    if (!trans.ok) expect(trans.message).toContain('入口已收回');
    const unknown = s.unlockSignature("story:不存在");
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.message).toContain('不存在');
    expect(s.state.signatureUnlocks).toEqual(before);
    writeEvidence("p1-3b-manual-removed.json", {
      blocked: [RESCUE_STORY, GUAN_YU_STORY, ZHOUYU_STORY, DIAOCHAN_STORY, TRANSITION_STORY],
      unknownBlocked: true, stateUnchanged: true,
    });
  });

  it("过渡领取：酒馆等级达标才可取、只领一次、写同一凭证、两件专属照旧打造、读档保留", () => {
    const world = richWorld();
    const env = envelopeOf(world);
    ensureHero(env, "h10002");
    env.state.buildings.tavern = 1;
    commit(world, env);
    let s = world.session;
    const need = getStory(TRANSITION_STORY)!.transitionClaim!.tavernLevel;
    expect(need).toBeGreaterThan(1);
    const locked = s.claimTransitionStory(TRANSITION_STORY);
    expect(locked.ok).toBe(false);
    if (!locked.ok) expect(locked.message).toContain('酒馆');
    expect(s.state.signatureUnlocks).not.toContain(TRANSITION_STORY);
    const env2 = envelopeOf(world);
    env2.state.buildings.tavern = need;
    commit(world, env2);
    s = world.session;
    expectOk(s.claimTransitionStory(TRANSITION_STORY), "过渡领取");
    expect(s.state.signatureUnlocks).toContain(TRANSITION_STORY);
    const again = s.claimTransitionStory(TRANSITION_STORY);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.message).toContain('已领取');
    expect(expectOk(s.costOf('forge', T_MOUNT), '费用视图').missing.storyLocked).toBeUndefined();
    expectOk(s.forge(T_MOUNT), '过渡领取后可打造');
    expect(reopen(world).state.signatureUnlocks).toContain(TRANSITION_STORY);
    writeEvidence("p1-3b-transition-claim.json", {
      story: TRANSITION_STORY, tavernRequired: need,
      lockedBelowTavern: true, onceOnly: true, credentialWritten: true,
      forgeAfterClaim: true, survivesReopen: true,
    });
  });

  it("live 两篇不走过渡领取；退回的两篇可领取且与实装篇互不串", () => {
    const world = richWorld();
    const env = envelopeOf(world);
    ensureHero(env, "h10003");
    ensureHero(env, "h10001");
    env.state.buildings.tavern = 5;
    commit(world, env);
    const s = world.session;
    for (const id of [ZHOUYU_STORY, DIAOCHAN_STORY]) {
      const r = s.claimTransitionStory(id);
      expect(r.ok, id).toBe(false);
      if (!r.ok) expect(r.message).toContain('不存在');
    }
    expect(s.state.signatureUnlocks).toEqual([]);
    // 赵云酒馆 5 级、关羽酒馆 1 级，均达标可领，写同一凭证。
    expectOk(s.claimTransitionStory(RESCUE_STORY), "长坂救主过渡领取");
    expectOk(s.claimTransitionStory(GUAN_YU_STORY), "千里走单骑过渡领取");
    expect(s.state.signatureUnlocks).toContain(RESCUE_STORY);
    expect(s.state.signatureUnlocks).toContain(GUAN_YU_STORY);
    expect(s.claimTransitionStory(RESCUE_STORY).ok, "一次性").toBe(false);
    expect(s.claimTransitionStory(GUAN_YU_STORY).ok, "一次性").toBe(false);
  });
  it("列传阅读独立：演义文案不读写剧情登记与凭证", () => {
    const world = newWorld();
    const before = JSON.stringify(world.session.state);
    const key = Object.keys(heroBiographies).find((k) => k === ZHAOYUN) ?? Object.keys(heroBiographies)[0];
    const lines = biographyLines(heroBiographies[key] ?? "");
    expect(lines.length).toBeGreaterThan(0);
    expect(JSON.stringify(world.session.state)).toBe(before);
    expect(world.session.state.signatureUnlocks).toEqual([]);
    expect(getStory(ZHAOYUN)).toBeUndefined();
    expect(storyOfEquipment(config.equipment.find((e) => e.id === MOUNT)!)).toBe(getStory(RESCUE_STORY));
  });
});
