/**
 * P0-4 编队：5 人档与 180 人档下的候选首尾页、前后排、满队换人、
 * 二队切换自动、重开与主队不变。
 *
 * <p>页面像素层渲染不了，沿用 P0-1 的做法：驱动同一套会话命令，
 * 断言页面消费的读模型（getSquadPreview / getHeroDetail / state），
 * 候选翻页与换人确认框用 FormationView 的回调替身驱动。
 */
import { describe, expect, it, vi } from 'vitest';
import { config, newWorld, reopen } from './sg-testkit';
import type { World } from './sg-testkit';
import { FormationView } from '../assets/scripts/standalone/ui/FormationView';

const H = vi.hoisted(() => ({
  actions: new Map<string, Array<() => void>>(),
  seen: [] as string[],
  labels: [] as string[],
  confirms: [] as any[],
}));

vi.mock('cc', () => ({ Node: { EventType: { TOUCH_END: 'touch-end' } }, Color: class {} }));
vi.mock('../assets/scripts/standalone/ui/page', () => ({ SgPage: class {}, PAGE_TOP: 500 }));
vi.mock('../assets/scripts/ui/Ui', () => ({
  label: (_p: unknown, text: string) => { H.labels.push(String(text)); return { string: '', node: { active: true, parent: null } }; },
  labelLeft: (_p: unknown, text: string) => { H.labels.push(String(text)); return { string: '', node: { active: true, parent: null } }; },
  outline: () => {}, rect: () => ({}), roundRect: () => ({}),
}));
vi.mock('../assets/scripts/core/AssetRepo', () => ({ assetRepo: { roleIconFrame: () => Promise.resolve(null) } }));
vi.mock('../assets/scripts/standalone/ui/inkstyle', () => ({
  Ink: {},
  inkButton: (_p: unknown, name: string, ...args: unknown[]) => {
    const arr = H.actions.get(name) ?? []; arr.push(args[4] as () => void); H.actions.set(name, arr);
  },
  inkTab: (_p: unknown, name: string, ...args: unknown[]) => {
    const arr = H.actions.get(name) ?? []; arr.push(args[5] as () => void); H.actions.set(name, arr);
  },
  inkPanel: () => ({ on: () => {}, getChildByName: () => null, name: '' }),
  inkFigure: () => {},
}));
vi.mock('../assets/scripts/standalone/ui/components', () => ({
  classNameOf: () => '', heroPower: () => 1,
  textField: () => ({ value: () => '' }),
  confirmOverlay: (_root: unknown, cfg: any) => { H.confirms.push(cfg); },
}));

const KEY = 'sgcity.save.main';

/** 造一个拥有指定数量武将的档：小档用初始 5 人，大档补齐到 180 人。 */
function worldWith(count: number): World {
  const w = newWorld();
  if (count <= Object.keys(w.session.state.heroes).length) return w;
  const env = JSON.parse(w.storage.get(KEY)!);
  for (const row of config.heroes) {
    if (Object.keys(env.state.heroes).length >= count) break;
    const uid = 'hero:' + row.id;
    if (env.state.heroes[uid]) continue;
    env.state.heroes[uid] = {
      uid, heroId: row.id, level: 1, exp: 0, promotion: 0, equipment: {},
      aptitudeTier: row.aptitudeTier ?? 1, professionId: row.classId, professionRank: 0,
    };
  }
  w.storage.set(KEY, JSON.stringify(env));
  w.session = reopen(w);
  return w;
}

/** 只画候选区，把每个被渲染的候选 uid 记进 seen。 */
function candidateView(session: any, squad: any) {
  H.actions.clear(); H.seen.length = 0;
  const view: any = new FormationView();
  Object.assign(view, {
    params: { config, session },
    render: () => view.renderCandidates({}, squad, 0),
    renderCandidateCard: (_p: unknown, _s: unknown, hero: { uid: string }) => H.seen.push(hero.uid),
  });
  return view;
}

function slotOf(heroId: string): string {
  const row = config.heroes.find((h) => h.id === heroId)!;
  return config.classes.find((c) => c.id === row.classId)?.defaultSlot ?? 'back';
}

describe('P0-4 · 编队（5 人档）', () => {
  it('候选首页/末页与前后排筛选都可驱动，二队操作不改主队', () => {
    const state = JSON.parse(JSON.stringify(newWorld().session.state));
    const owned = config.balance.initialHeroIds.slice();
    state.heroes = Object.fromEntries(owned.map((h: string) => [h, { uid: h, heroId: h }]));
    const squad = state.squads[1];
    squad.slots = [owned[0], owned[1], null, null, null, null];
    const view = candidateView({ state }, squad);
    view.render();
    expect(H.seen.slice()).toEqual(owned.slice(2));
    const front = owned.slice(2).filter((id: string) => slotOf(id) === 'front');
    const back = owned.slice(2).filter((id: string) => slotOf(id) === 'back');
    for (const [label, want] of [['前排', front], ['后排', back]] as Array<[string, string[]]>) {
      H.seen.length = 0;
      H.actions.get(label)![0]!();
      expect(H.seen.slice()).toEqual(want);
    }
    // 5 人档：候选只有一页，首页即末页
    H.seen.length = 0; H.actions.clear();
    view.render();
    const all = H.seen.slice();
    if (H.actions.has('下一页')) H.actions.get('下一页')![0]!();
    expect(H.seen.slice()).toEqual(all);
  });

  it('换人/自动设置只改二队，重开后主队槽位与自动模式不变', () => {
    const w = newWorld();
    const mainBefore = JSON.parse(JSON.stringify(w.session.state.squads[0]));
    const uid = w.session.state.formation[0]!;
    expect(w.session.replaceFormationSlot('squad-2', 0, uid).ok).toBe(true);
    expect(w.session.setHeroAutoMode(uid, false, 'squad-2').ok).toBe(true);
    const reopened = reopen(w).state;
    expect(reopened.squads[1].autoMode[uid]).toBe(false);
    expect(reopened.squads[1].slots[0]).toBe(uid);
    expect(reopened.squads[0]).toEqual(mainBefore);
    expect(reopened.activeSquadId).toBe('squad-1');
  });
});

describe('P0-4 · 编队（180 人档）', () => {
  it('候选首尾页、前后排筛选与循环翻页', () => {
    const state = JSON.parse(JSON.stringify(worldWith(180).session.state));
    state.heroes = Object.fromEntries(config.heroes.map((h) => [h.id, { uid: h.id, heroId: h.id }]));
    const squad = state.squads[1];
    squad.slots = config.heroes.slice(0, 6).map((h) => h.id);
    const view = candidateView({ state }, squad);
    view.render();
    const bench = config.heroes.slice(6).map((h) => h.id);
    const first = H.seen.slice();
    expect(first, '首页 8 人').toEqual(bench.slice(0, 8));
    const pages = Math.ceil(bench.length / 8);
    for (let i = 1; i < pages; i += 1) H.actions.get('下一页')![0]!();
    H.seen.length = 0; view.render();
    expect(H.seen.slice(), '末页').toEqual(bench.slice(8 * (pages - 1)));
    H.seen.length = 0;
    H.actions.get('下一页')![0]!();
    expect(H.seen.slice(), '末页再翻回到首页').toEqual(first);
    H.seen.length = 0;
    H.actions.get('上一页')![0]!();
    expect(H.seen.slice(), '首页再退回到末页').toEqual(bench.slice(8 * (pages - 1)));
    for (const [label, slot] of [['前排', 'front'], ['后排', 'back']] as Array<[string, string]>) {
      H.seen.length = 0;
      H.actions.get(label)![0]!();
      const want = bench.filter((id: string) => slotOf(id) === slot);
      expect(H.seen.slice(), label).toEqual(want.slice(0, 8));
    }
  });

  it('满队换人只改目标二队，主队不变，重开保持', () => {
    const w = worldWith(180);
    const mainBefore = JSON.parse(JSON.stringify(w.session.state.squads[0]));
    const uids = Object.keys(w.session.state.heroes).slice(0, 6);
    uids.forEach((uid, i) => expect(w.session.replaceFormationSlot('squad-2', i, uid).ok).toBe(true));
    const full = w.session.state.squads[1].slots.slice();
    const target = Object.keys(w.session.state.heroes).find((u) => !full.includes(u))!;
    const squad = w.session.state.squads[1];
    const view: any = new FormationView();
    Object.assign(view, {
      params: { config, session: w.session }, squadId: 'squad-2', swapUid: full[0],
      failToast: () => {}, render: () => {},
      renderCandidateCard: (_p: unknown, _s: unknown, hero: { uid: string }) => {
        if (hero.uid === target) H.actions.set('替换', [() => view.requestSwap(squad, hero.uid)]);
      },
    });
    H.actions.clear(); H.confirms.length = 0;
    view.renderCandidates({}, squad, 0);
    H.actions.get('替换')![0]!();
    expect(H.confirms.length, '满队点替换应弹确认框').toBe(1);
    H.confirms[0].onConfirm();
    expect(w.session.state.squads[1].slots[0]).toBe(target);
    expect(w.session.state.squads[1].slots.slice(1)).toEqual(full.slice(1));
    expect(w.session.state.squads[0]).toEqual(mainBefore);
    expect(w.session.state.activeSquadId).toBe('squad-1');
    const reopened = reopen(w).state;
    expect(reopened.squads[1].slots).toEqual(w.session.state.squads[1].slots);
    expect(reopened.squads[0]).toEqual(mainBefore);
  });

  it('二队切换自动、应用为出征编队后重开，主队不变', () => {
    const w = worldWith(180);
    const mainBefore = JSON.parse(JSON.stringify(w.session.state.squads[0]));
    const uid = Object.keys(w.session.state.heroes)[0];
    expect(w.session.replaceFormationSlot('squad-2', 0, uid).ok).toBe(true);
    expect(w.session.setHeroAutoMode(uid, false, 'squad-2').ok).toBe(true);
    let reopened = reopen(w).state;
    expect(reopened.squads[1].autoMode[uid]).toBe(false);
    expect(reopened.squads[0].autoMode[uid]).not.toBe(false);
    expect(reopened.squads[0]).toEqual(mainBefore);
    expect(w.session.applySquad('squad-2').ok).toBe(true);
    reopened = reopen(w).state;
    expect(reopened.activeSquadId).toBe('squad-2');
    expect(reopened.formation).toEqual(reopened.squads[1].slots);
    expect(reopened.squads[0]).toEqual(mainBefore);
  });
});