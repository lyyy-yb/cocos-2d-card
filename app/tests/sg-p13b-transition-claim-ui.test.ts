/**
 * P1-3 后半段 · 列传页过渡领取入口（替身页面）。
 *
 * 为什么这样写：Cocos 页面 import "cc" 在 Node 里渲染不了，沿用 P1-2 口径——
 * 只替换绘制，真实调用 openStory 里的按钮回调与会话命令，核对过渡篇走过渡领取、
 * 实装篇仍只去出征、手动确认按钮不再出现。
 */
import { join, resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { config, expectOk, newWorld, reopen } from './sg-testkit';
import type { World } from './sg-testkit';
import { getStory } from '../assets/scripts/standalone/domain/personalStories';

const { pageActions, texts, stubNode } = vi.hoisted(() => ({
  pageActions: new Map<string, (...args: any[]) => void>(),
  texts: [] as string[],
  stubNode: { name: '', active: true, isValid: true, addComponent: () => {}, on: () => {},
    getChildByName: () => null, setSiblingIndex: () => {}, destroy: () => {} },
}));
vi.mock('cc', () => ({ BlockInputEvents: class {}, Color: class {} }));
vi.mock('../assets/scripts/standalone/ui/page', () => ({ SgPage: class {}, PAGE_TOP: 500 }));
vi.mock('../assets/scripts/ui/Ui', () => ({
  button: (_p: unknown, name: string, ...args: unknown[]) => {
    const cb = args[4] as (...a: unknown[]) => void;
    if (typeof cb === "function") pageActions.set(name, [...(pageActions.get(name) ?? []), cb]);
    return { ...stubNode };
  },
  label: (_p: unknown, text: unknown) => { texts.push(String(text)); return { ...stubNode }; },
  labelLeft: (_p: unknown, text: unknown) => { texts.push(String(text)); return { ...stubNode }; },
  outline: () => ({ ...stubNode }), rect: () => ({ ...stubNode }),
  panel: () => ({ ...stubNode }), roundRect: () => ({ ...stubNode }),
  Radius: { avatar: 10 },
  Palette: new Proxy({}, { get: () => '#000' }),
}));
vi.mock('../assets/scripts/standalone/ui/inkstyle', () => ({
  inkSectionTitle: () => {}, inkTab: () => {}, Ink: new Proxy({}, { get: () => "#000" }),
}));
vi.mock('../assets/scripts/standalone/ui/inkcomponents', () => ({ inkSkillCard: () => {} }));
vi.mock('../assets/scripts/standalone/ui/components', () => ({
  aptitudeColor: () => '#000', emptyState: () => {}, equipmentCard: () => {},
  equipmentIconName: () => 'icon', equipmentQualityColor: () => '#000',
  equipmentQualityName: () => '普通', heroCardModel: () => ({ power: 1, aptitudeName: '' }),
  resourceName: (id: string) => id, setRow: () => {}, slotName: (s: string) => s,
  SLOT_NAMES: { weapon: 1, helmet: 2, armor: 3, leggings: 4, boots: 5, mount: 6, trinket: 7 },
}));
vi.mock('../assets/scripts/standalone/ui/heroRoster', () => ({ syncRosterPageToUid: () => {} }));
vi.mock('../assets/scripts/standalone/ui/portraitGallery', () => ({ showPortraitGallery: () => {} }));
vi.mock('../assets/scripts/core/RoleAssetPlan', () => ({ GALLERY_ART_IDS: [] }));
vi.mock('../assets/scripts/core/AssetRepo', () => ({ assetRepo: {}, attachSprite: () => {} }));
vi.mock('../assets/scripts/ui/framework/UIManager', () => ({ uiManager: { toast: () => {} } }));
vi.mock('../assets/scripts/standalone/ui/heroBiographies', () => ({ heroBiographies: {}, biographyLines: () => [] }));
vi.mock('../assets/scripts/standalone/ui/portraitLight', () => ({ portraitLight: () => {} }));
vi.mock('../assets/scripts/standalone/ui/layout', () => ({
  inkNextTitleY: (y: number) => y, inkSectionContentY: (y: number) => y, wrapText: (t: string) => [t],
}));
import { HeroDetailView } from '../assets/scripts/standalone/ui/HeroDetailView';

const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-16-P1-3-统一剧情判定');
const MAIN = 'sgcity.save.main';
// P1-5 首批八篇接成 live 后，过渡篇另选仍为 transition 的一篇做样本。
const TRANSITION_STORY = 'story:三陈平吴';
const LIVE_STORY = 'story:长坂救主';
/** P1-5 首批接成 live 的八篇：列传页一律走「前往出征」。 */
const P1_5_LIVE: Array<[string, string]> = [
  ['story:白毦卫主', '白毦卫主'],
  ['story:子午谷奇谋', '子午谷奇谋'],
  ['story:落凤连环', '落凤连环'],
  ['story:继志北伐', '继志北伐'],
  ['story:据水断桥', '据水断桥'],
  ['story:出师北伐', '出师北伐'],
  ['story:仁德入蜀', '仁德入蜀'],
  ['story:定军扬威', '定军扬威'],
];

function envelopeOf(world: World): Record<string, any> {
  return JSON.parse(world.storage.get(MAIN)!) as Record<string, any>;
}
function claimWorld(): World {
  const world = newWorld();
  const env = envelopeOf(world);
  env.state.buildings.tavern = 5;
  env.state.buildings.workshop = 5;
  env.state.resources.silver = 999999;
  env.state.resources.iron = 999999;
  env.state.resources.blueprint = 99;
  const uid = 'hero:H147';
  if (!env.state.heroes[uid]) {
    env.state.heroes[uid] = { uid, heroId: 'H147', level: 60, exp: 0, promotion: 0, equipment: {}, professionRank: 3 };
    env.state.squads[0].slots[0] = uid;
    env.state.formation = env.state.squads[0].slots.slice();
  } else {
    env.state.heroes[uid].professionRank = 3;
  }
  world.storage.set(MAIN, JSON.stringify(env));
  world.session = reopen(world);
  return world;
}
function popup(world: World, storyId: string, storyName: string): HeroDetailView {
  const view: any = new HeroDetailView();
  const nav = { openExpedition: vi.fn(), openWorkshop: vi.fn(), openManor: vi.fn(),
    openTower: vi.fn(), openProfession: vi.fn(), back: vi.fn() };
  Object.assign(view, {
    params: { config, session: world.session, nav, audio: {} },
    heroUid: "hero:h10002", tab: "立绘·列传", selectedSlot: null, rosterContext: null,
    root: stubNode, pageLayout: { height: 1334 },
    skinNode: () => {}, scrollToTop: () => {}, render: () => {}, setTitle: () => {},
    closeStory: () => {},
  });
  pageActions.clear();
  texts.length = 0;
  (view as any).openStory(storyId, storyName);
  return view;
}

describe('P1-3 后半段 · 列传页过渡领取入口', () => {
  it("过渡篇弹层有过渡领取按钮与说明，点它写凭证且不出现手动确认按钮", () => {
    const world = claimWorld();
    const view = popup(world, TRANSITION_STORY, "三陈平吴");
    expect(pageActions.has('过渡领取'), '过渡篇应有过渡领取按钮').toBe(true);
    expect(pageActions.has('完成剧情'), '手动确认按钮应已移除').toBe(false);
    expect(texts.some((t) => t.indexOf('过渡领取，剧情实装后转为剧情条件') >= 0), '应有过渡领取说明').toBe(true);
    pageActions.get("过渡领取")![0]!();
    expect(world.session.state.signatureUnlocks).toContain(TRANSITION_STORY);
    expectOk(world.session.forge('sig-H147-mount'), '过渡领取后可打造');
    expect(reopen(world).state.signatureUnlocks).toContain(TRANSITION_STORY);
    expect(view.heroUid).toBe("hero:h10002");
  });

  it("实装篇弹层只有前往出征，不走过渡领取", () => {
    const world = claimWorld();
    popup(world, LIVE_STORY, "长坂救主");
    expect(pageActions.has('前往出征'), '实装篇应去出征').toBe(true);
    expect(pageActions.has('过渡领取'), '实装篇不应有过渡领取').toBe(false);
    expect(pageActions.has('完成剧情'), '手动确认按钮应已移除').toBe(false);
    expect(texts.some((t) => t.indexOf('过渡领取，剧情实装后转为剧情条件') >= 0)).toBe(false);
  });

  it("P1-5 首批八篇：列传页不再出现过渡领取，一律走前往出征", () => {
    const world = claimWorld();
    for (const [storyId, storyName] of P1_5_LIVE) {
      popup(world, storyId, storyName);
      expect(pageActions.has('前往出征'), storyId + ' 应去出征').toBe(true);
      expect(pageActions.has('过渡领取'), storyId + ' 不应再有过渡领取').toBe(false);
      expect(pageActions.has('完成剧情'), storyId + ' 不应有手动确认').toBe(false);
      expect(texts.some((t) => t.indexOf('过渡领取，剧情实装后转为剧情条件') >= 0), storyId + ' 不应有过渡领取说明').toBe(false);
    }
  });
});
