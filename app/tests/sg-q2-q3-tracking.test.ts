/**
 * Q2/Q3（2026-12-16 复核）回归 · 追踪入口与领取/打造提示一致性。
 *
 * Q2：新档可在武将详情的装备缺口追踪「未获得的蓝图」（此前追踪入口只有装备详情页，
 * 必须已有物品才能进；测试直调会话命令绕过了玩家选目标这一步）。
 * Q3：领取/追踪/缺口/打造提示与实际条件一致——领取后工坊、转职、材料不足时不再误报
 * 「可打造」，来源文案不再直出 hero:H127 内部键，过渡篇缺口不再误跳出征。
 *
 * 写法沿用 P1-2/P1-3 口径：只替换 Cocos 绘制，真实调用页面按钮回调与会话命令。
 */
import { join, resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import { config, expectOk, newWorld, reopen } from './sg-testkit';
import type { World } from './sg-testkit';
import { transitionClaimOf } from '../assets/scripts/standalone/domain/personalStories';

const { pageActions, toasts, stubNode } = vi.hoisted(() => ({
  pageActions: new Map<string, (...args: any[]) => void>(),
  toasts: [] as string[],
  stubNode: { name: '', active: true, isValid: true, addComponent: () => {}, on: () => {},
    getChildByName: () => null, setSiblingIndex: () => {}, destroy: () => {} },
}));
vi.mock('cc', () => ({ BlockInputEvents: class {}, Color: class {} }));
vi.mock('../assets/scripts/standalone/ui/page', () => ({ SgPage: class {}, PAGE_TOP: 500 }));
vi.mock('../assets/scripts/ui/Ui', () => ({
  button: (_p: unknown, name: string, ...args: unknown[]) => {
    const cb = args[4] as (...a: unknown[]) => void;
    if (typeof cb === 'function') pageActions.set(name, [...(pageActions.get(name) ?? []), cb]);
    return { ...stubNode };
  },
  label: () => ({ ...stubNode }), labelLeft: () => ({ ...stubNode }),
  outline: () => ({ ...stubNode }), rect: () => ({ ...stubNode }),
  panel: () => ({ ...stubNode }), roundRect: () => ({ ...stubNode }),
  Radius: { avatar: 10 },
  Palette: new Proxy({}, { get: () => '#000' }),
}));
vi.mock('../assets/scripts/standalone/ui/inkstyle', () => ({
  inkSectionTitle: () => {}, inkTab: () => {}, Ink: new Proxy({}, { get: () => '#000' }),
}));
vi.mock('../assets/scripts/standalone/ui/inkcomponents', () => ({ inkSkillCard: () => {} }));
vi.mock('../assets/scripts/standalone/ui/components', () => ({
  aptitudeColor: () => '#000', emptyState: () => {}, equipmentCard: () => {},
  equipmentIconName: () => 'icon', equipmentQualityColor: () => '#000',
  equipmentQualityName: () => '普通', heroCardModel: () => ({ power: 1, aptitudeName: '' }),
  resourceName: (id: string) => ({ silver: '银两', iron: '精铁' } as Record<string, string>)[id] ?? id,
  setRow: () => {}, slotName: (s: string) => s,
  SLOT_NAMES: { weapon: 1, helmet: 2, armor: 3, leggings: 4, boots: 5, mount: 6, trinket: 7 },
}));
vi.mock('../assets/scripts/standalone/ui/heroRoster', () => ({ syncRosterPageToUid: () => {} }));
vi.mock('../assets/scripts/standalone/ui/portraitGallery', () => ({ showPortraitGallery: () => {} }));
vi.mock('../assets/scripts/core/RoleAssetPlan', () => ({ GALLERY_ART_IDS: [] }));
vi.mock('../assets/scripts/core/AssetRepo', () => ({ assetRepo: {}, attachSprite: () => {} }));
vi.mock('../assets/scripts/ui/framework/UIManager', () => ({ uiManager: { toast: (t: string) => { toasts.push(t); } } }));
vi.mock('../assets/scripts/standalone/ui/heroBiographies', () => ({ heroBiographies: {}, biographyLines: () => [] }));
vi.mock('../assets/scripts/standalone/ui/portraitLight', () => ({ portraitLight: () => {} }));
vi.mock('../assets/scripts/standalone/ui/layout', () => ({
  inkNextTitleY: (y: number) => y, inkSectionContentY: (y: number) => y, wrapText: (t: string) => [t],
}));
import { HeroDetailView } from '../assets/scripts/standalone/ui/HeroDetailView';

const ROOT = resolve(__dirname, '..', '..');
const EVIDENCE_DIR = join(ROOT, 'docs', 'evidence', '2026-12-16-开发质量复核');
const MAIN = 'sgcity.save.main';
const GUANYU = 'hero:h10001';
const GUANYU_WEAPON = 'sig-h10001-weapon'; // 青龙偃月刀（酒馆 1 级过渡领取）
const ZHANGJIAO_MOUNT = 'sig-H127-mount';  // 太平黄骠（无地图过渡篇）

type Envelope = Record<string, any>;
function envelopeOf(world: World): Envelope {
  return JSON.parse(world.storage.get(MAIN)!) as Envelope;
}
function commit(world: World, env: Envelope): void {
  world.storage.set(MAIN, JSON.stringify(env));
  world.session = reopen(world);
}

describe('Q2 · 新档追踪未获得的蓝图', () => {
  it('读模型：新档缺口含剧情锁专属，追踪/换目标/取消/隔日保留全通', () => {
    const world = newWorld();
    const view = world.session.getEquipmentGapView(GUANYU, 'weapon');
    const entry = view.entries.find((e) => e.blueprintId === GUANYU_WEAPON);
    expect(entry, '关羽武器缺口').toBeTruthy();
    expect(entry!.missing.storyLocked).toBe(1);
    expectOk(world.session.trackGoal(GUANYU_WEAPON), '新档追踪未获得的蓝图');
    expect(world.session.state.trackedGoal?.blueprintId).toBe(GUANYU_WEAPON);
    expectOk(world.session.trackGoal('eq-01-wp'), '换目标为普通蓝图');
    expect(world.session.state.trackedGoal?.blueprintId).toBe('eq-01-wp');
    expectOk(world.session.clearTrackedGoal(), '取消追踪');
    expect(world.session.state.trackedGoal ?? null).toBeNull();
    expectOk(world.session.trackGoal(GUANYU_WEAPON), '重新挂目标');
    world.session = reopen(world);
    expect(world.session.state.trackedGoal?.blueprintId, '隔日（重开）目标仍在').toBe(GUANYU_WEAPON);
  });

  it('UI：缺口卡出现追踪按钮，点击挂目标、重绘变取消；点击取消清目标', () => {
    const world = newWorld();
    const nav = {
      openWorkshop: vi.fn(), openManor: vi.fn(), openExpedition: vi.fn(),
      openTower: vi.fn(), openProfession: vi.fn(),
    };
    const view: any = new HeroDetailView();
    Object.assign(view, {
      params: { config, session: world.session, nav, audio: {} },
      heroUid: GUANYU, tab: '装备', selectedSlot: null, rosterContext: null,
      skinNode: () => {}, scrollToTop: () => {}, render: () => {},
      setTitle: () => {}, pageLayout: { regionTop: 500, height: 1334 },
    });
    const detail = world.session.getHeroDetail(GUANYU)!;
    pageActions.clear();
    view.drawEquipment({ ...stubNode }, detail);
    expect(pageActions.has('追踪目标'), '缺口卡应有追踪按钮').toBe(true);
    pageActions.get('追踪目标')![0]!();
    expect(world.session.state.trackedGoal?.blueprintId, '点击后目标落档').toBeTruthy();
    pageActions.clear();
    view.drawEquipment({ ...stubNode }, world.session.getHeroDetail(GUANYU)!);
    expect(pageActions.has('取消追踪'), '重绘后按钮变为取消追踪').toBe(true);
    pageActions.get('取消追踪')![0]!();
    expect(world.session.state.trackedGoal ?? null, '再点取消，目标清空').toBeNull();
  });

  it('UI：过渡篇出处按钮直开剧情弹层过渡领取，不再误跳出征', () => {
    const world = newWorld();
    const nav = {
      openWorkshop: vi.fn(), openManor: vi.fn(), openExpedition: vi.fn(),
      openTower: vi.fn(), openProfession: vi.fn(),
    };
    const view: any = new HeroDetailView();
    Object.assign(view, {
      params: { config, session: world.session, nav, audio: {} },
      heroUid: GUANYU, tab: '装备', selectedSlot: null, rosterContext: null,
      skinNode: () => {}, scrollToTop: () => {}, render: () => {},
      setTitle: () => {}, pageLayout: { regionTop: 500, height: 1334 },
    });
    pageActions.clear();
    view.drawEquipment({ ...stubNode }, world.session.getHeroDetail(GUANYU)!);
    expect(pageActions.has('过渡领取'), '过渡篇缺口出处按钮=过渡领取').toBe(true);
    pageActions.get('过渡领取')![0]!(); // 首卡（关羽绑定专属）出口按钮：开剧情弹层
    expect(nav.openExpedition, '不得误跳出征').not.toHaveBeenCalled();
    // 出口按钮和弹层按钮同名「过渡领取」，弹层的完成按钮最后注册，取末位。
    const sheetClaim = pageActions.get('过渡领取')!.at(-1)!;
    expect(sheetClaim, '剧情弹层应出现过渡领取按钮').toBeTruthy();
    sheetClaim!();
    expect(world.session.state.signatureUnlocks, '过渡领取落档').toContain('story:千里走单骑');
    expect(toasts.some((t) => t.indexOf('过渡领取成功') >= 0), '成功反馈').toBe(true);
  });
});

describe('Q3 · 领取/追踪/打造提示一致', () => {
  it('领取后追踪提示按真实打造条件分层，不再误报「可打造」或直出内部键', () => {
    const world = newWorld();
    expectOk(world.session.claimTransitionStory('story:千里走单骑'), '酒馆 1 级过渡领取关羽篇');
    expectOk(world.session.trackGoal(GUANYU_WEAPON), '追踪青龙偃月刀');
    const locked = world.session.getTrackedGoalView()!;
    expect(locked.missingText).toContain('剧情已解锁');
    expect(locked.missingText, '条件不足不得再报可打造').not.toContain('可打造');
    expect(locked.missingText).toContain('工坊');
    expect(locked.missingText).toContain('转职');
    expect(locked.missingText).toContain('银两');
    expect(locked.missingText).toContain('图纸残页');
    expect(locked.missingText, '不得直出内部键 blueprint').not.toContain('blueprint');
    // 条件补齐后提示回到「可打造」，打造完成提示「已拥有 · 目标完成」。
    const env = envelopeOf(world);
    env.state.buildings.workshop = 5;
    env.state.heroes[GUANYU].professionRank = 3;
    env.state.resources.silver = 999999;
    env.state.resources.iron = 999999;
    env.state.resources.blueprint = 999;
    commit(world, env);
    const ready = world.session.getTrackedGoalView()!;
    expect(ready.missingText).toContain('可打造');
    expectOk(world.session.forge(GUANYU_WEAPON), '条件齐备可打造');
    const done = world.session.getTrackedGoalView()!;
    expect(done.done).toBe(true);
    expect(done.missingText).toContain('已拥有');
  });

  it('逐篇核对：过渡篇来源文案不再直出内部键', () => {
    const world = newWorld();
    let checked = 0;
    for (const row of config.equipment) {
      const storyId = row.unlockCondition?.signatureUnlockId;
      if (!storyId || !transitionClaimOf(storyId)) continue;
      if ((row.sourceMapId || '').indexOf('hero:') !== 0) continue;
      expectOk(world.session.trackGoal(row.id), `追踪 ${row.id}`);
      const view = world.session.getTrackedGoalView()!;
      const where = view.whereText;
      const isMapName = config.maps.some((m) => m.name === where);
      const isTower = where.indexOf('试炼塔第') === 0;
      const isOwner = where.indexOf('需拥有武将「') === 0;
      expect(isMapName || isTower || isOwner, `${row.id} 来源文案=${where}`).toBe(true);
      checked += 1;
    }
    expect(checked, '过渡篇专属应全部核对').toBeGreaterThanOrEqual(100);
  });

  it('无地图过渡篇的来源给中文武将名（复核样例 sig-H127-mount）', () => {
    const world = newWorld();
    expectOk(world.session.trackGoal(ZHANGJIAO_MOUNT), '追踪太平黄骠');
    const view = world.session.getTrackedGoalView()!;
    expect(view.whereText).toBe('需拥有武将「张角」');
    expect(view.whereText).not.toContain('hero:');
  });
});
