/**
 * P0-4 画卷快速翻页无串图。
 *
 * <p>画卷是 Cocos 节点层，Node 里渲染不了；这里把 cc 绘制与 AssetRepo 取图
 * 全部替换成可观察的替身，只跑真实的 showPortraitGallery 翻页逻辑：
 * 连续翻 20 次后让每一幅的取图回调都带帧回来，只有「当前这一幅」允许挂图。
 */
import { describe, expect, it, vi } from 'vitest';

const H = vi.hoisted(() => {
  const buttons = new Map<string, () => void>();
  const presenters: Array<{ heroId: string; present: (f: string | null) => void }> = [];
  const attached: string[] = [];
  const labels: Array<{ string: string; node: { active: boolean; parent: unknown } }> = [];
  const stage: any = {
    name: 'portrait-stage', isValid: true, children: [] as any[],
    addComponent: () => ({}), setPosition: () => {}, insertChild: () => {},
    getChildByName: () => null, on: () => stage, destroy: () => { stage.isValid = false; },
  };
  const mask: any = {
    name: 'gallery-mask', isValid: true, children: [] as any[],
    addComponent: () => ({}), setPosition: () => {}, insertChild: () => {},
    getChildByName: (n: string) => (n === 'gallery-mask' ? mask : null),
    on: () => mask, destroy: () => { mask.isValid = false; },
  };
  return { buttons, presenters, attached, labels, stage, mask };
});

vi.mock('cc', () => ({
  BlockInputEvents: class {},
  Color: class { constructor(_r: number, _g: number, _b: number, _a: number) {} },
  Node: class {},
  SpriteFrame: class {},
}));
vi.mock('../assets/scripts/ui/Ui', () => ({
  Palette: new Proxy({}, { get: () => ({}) }),
  button: (_p: unknown, name: string, ...args: unknown[]) => { H.buttons.set(name, args[4] as () => void); },
  clear: (parent: any) => { parent.children = []; },
  label: (parent: any, text: string) => {
    const o = { string: String(text ?? ''), isValid: true, node: { active: true, parent } };
    H.labels.push(o);
    if (parent && Array.isArray(parent.children)) parent.children.push(o);
    return o;
  },
  make: (_name: string, _parent: unknown, _w: number, _h: number, _x: number, _y: number) => H.stage,
  outline: () => {},
  rect: () => H.mask,
}));
vi.mock('../assets/scripts/standalone/ui/portraitLight', () => ({ portraitLight: () => {} }));
vi.mock('../assets/scripts/standalone/ui/kit', () => ({
  pageInsets: () => ({ top: 0, bottom: 0, capsuleBottom: 0 }),
  pageSize: () => ({ w: 390, h: 844 }),
}));
vi.mock('../assets/scripts/standalone/ui/layout', () => ({
  galleryLayout: () => ({ width: 200, height: 300, center: 0, controls: -220 }),
}));
vi.mock('../assets/scripts/core/AssetRepo', () => ({
  assetRepo: {
    roleDetailPortraitFrame: (_artId: unknown, heroId: string, present: (f: string | null) => void) => {
      H.presenters.push({ heroId, present });
    },
  },
  attachSprite: (_stage: unknown, frame: any) => { H.attached.push(frame.id); return { name: 'gallery-art' }; },
}));

import { showPortraitGallery } from '../assets/scripts/standalone/ui/portraitGallery';
import { GALLERY_ART_IDS } from '../assets/scripts/core/RoleAssetPlan';
import { config } from './sg-testkit';

describe('P0-4 · 画卷快速翻页无串图', () => {
  it('20 次连续翻页后只有当前一幅接受迟到高清，旧幅回调全部被挡掉', () => {
    const root = { getChildByName: () => null };
    showPortraitGallery(root as any, config, undefined, false);
    expect(H.presenters.length, '首幅应发起一次取图').toBe(1);
    const total = GALLERY_ART_IDS.length;
    expect(total, '画卷应有多幅可翻').toBeGreaterThan(20);
    for (let i = 0; i < 20; i += 1) H.buttons.get('下一幅')!();
    expect(H.presenters.length, '每次翻页都请求新一幅').toBe(21);
    H.presenters.forEach((p) => p.present({ id: 'frame:' + p.heroId, originalSize: { width: 100, height: 150 } } as any));
    const last = H.presenters[H.presenters.length - 1];
    expect(H.attached, '只能挂当前一幅的帧').toEqual(['frame:' + last.heroId]);
    const lastName = config.heroes.find((h) => h.artId === last.heroId || h.id === last.heroId)?.name;
    expect(H.labels[0].string).toContain(lastName ?? '');
    expect(H.labels[0].string).toContain('21 / ' + total);
  });
});