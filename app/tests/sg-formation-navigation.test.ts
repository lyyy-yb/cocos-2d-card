import { expect, it, vi } from 'vitest';
import { config, newWorld, reopen } from './sg-testkit';
import { FormationView } from '../assets/scripts/standalone/ui/FormationView';

// 仅替换 Cocos 绘制，真实调用编队回调和会话。
const actions = new Map<string, () => void>();
vi.mock('cc', () => ({}));
vi.mock('../assets/scripts/standalone/ui/page', () => ({ SgPage: class {}, PAGE_TOP: 500 }));
vi.mock('../assets/scripts/ui/Ui', () => ({ label: () => {} }));
vi.mock('../assets/scripts/core/AssetRepo', () => ({ assetRepo: {} }));
vi.mock('../assets/scripts/standalone/ui/inkstyle', () => ({
    Ink: {},
    inkButton: (_: unknown, name: string, ...args: unknown[]) => actions.set(name, args[4] as () => void),
    inkTab: (_: unknown, name: string, ...args: unknown[]) => actions.set(name, args[5] as () => void),
}));
vi.mock('../assets/scripts/standalone/ui/components', () => ({ classNameOf: () => '', heroPower: () => 1 }));

it('在二队设置手动，重开仍只改变二队', () => {
    const world = newWorld();
    const session = world.session;
    const uid = session.state.squads[0].slots.find(Boolean)!;
    expect(session.replaceFormationSlot('squad-2', 0, uid).ok).toBe(true);
    const view: any = new FormationView();
    Object.assign(view, { params: { config, session }, squadId: 'squad-2', pickedUid: uid,
        failToast: () => {}, render: () => {} });
    view.renderSelected({}, session.state.squads[1], 0);
    actions.get('自动')!();
    const saved = reopen(world).state;
    expect(saved.activeSquadId).toBe('squad-1');
    expect(saved.squads.map(s => s.autoMode[uid] ?? true)).toEqual([true, false, true]);
});

it('满图鉴时每位未上阵武将均可翻到，前后排筛选重置页码', () => {
    const state = JSON.parse(JSON.stringify(newWorld().session.state));
    state.heroes = Object.fromEntries(config.heroes.map(h => [h.id, { uid: h.id, heroId: h.id }]));
    const squad = state.squads[0];
    squad.slots = config.heroes.slice(0, 6).map(h => h.id);
    const view: any = new FormationView();
    const seen: string[] = [];
    Object.assign(view, { params: { config, session: { state } },
        render: () => view.renderCandidates({}, squad, 0),
        renderCandidateCard: (_: unknown, _s: unknown, h: { uid: string }) => seen.push(h.uid) });
    view.render();
    for (const [label, slot] of [['全部', 'all'], ['前排', 'front'], ['后排', 'back']]) {
        const bench = config.heroes.slice(6).filter(h => slot === 'all' ||
            config.classes.find(c => c.id === h.classId)?.defaultSlot === slot).map(h => h.id);
        seen.length = 0;
        actions.get(label)!();
        for (let i = 8; i < bench.length; i += 8) actions.get('下一页')!();
        expect(seen).toEqual(bench);
        actions.get('下一页')!();
        expect(seen.slice(bench.length)).toEqual(bench.slice(0, 8));
        actions.get('上一页')!();
        expect(seen[seen.length - 1]).toBe(bench[bench.length - 1]);
    }
});
