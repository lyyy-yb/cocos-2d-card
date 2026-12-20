import { describe, expect, it } from 'vitest';
import { config, expectOk, newWorld, reopen } from './sg-testkit';
import type { EstateDraft, GameState } from '../assets/scripts/standalone/domain';
import { resourceCapacities } from '../assets/scripts/standalone/domain/state';
import { EstatePlanner, entryPriority } from '../assets/scripts/standalone/ui/estatePlanner';

const main = 'sgcity.save.main';
const iron = { 'map-01': 'military', 'map-02': 'military' };
function world(count = 2, silver = 420, wood = 120, ore = 12, prepare?: (state: GameState) => void) {
    const w = newWorld();
    const env = JSON.parse(w.storage.get(main)!);
    const state: GameState = env.state;
    for (const map of config.maps) {
        if (map.order > count) continue;
        state.maps[map.id].unlocked = true;
        state.maps[map.id].firstCleared = true;
    }
    Object.assign(state.resources, { silver, wood, iron: ore });
    prepare?.(state);
    w.storage.set(main, JSON.stringify(env));
    w.session = reopen(w);
    return w;
}

describe('分城一键调配', () => {
    it.each([
        [420, 120, 12, iron, 135, 108],
        [360, 92, 30, { 'map-02': 'civil' }, 120, 112],
        [420, 120, 30, {}, 0, 0],
    ] as const)('工坊 %i 银、%i 木、%i 铁，按最晚备齐时间选城', (silver, wood, ore, draft, current, proposed) => {
        const w = world(2, silver, wood, ore);
        const before = w.storage.get(main);
        const p = expectOk(w.session.planEstates('workshop', 8), '工坊');
        expect(p.draft).toEqual(draft);
        expect(p.preview.supply).toMatchObject({ current, proposed });
        expect(w.storage.get(main)).toBe(before);
        if (proposed) {
            expectOk(w.session.issueDecrees(p.draft), '颁行');
            w.advanceClock((proposed - 1) * 60000);
            expectOk(w.session.collectProduction(), '前一分钟');
            expect(w.session.upgradeBuilding('workshop').ok).toBe(false);
            w.advanceClock(60000);
            expectOk(w.session.collectProduction(), '到点');
            expectOk(w.session.upgradeBuilding('workshop'), '到点能升');
        }
    });

    it.each([[150, 0, 'military', 135, 120], [0, 18, 'civil', 120, 118]] as const)(
        '追踪团盾 %i 银和 %i 铁', (silver, ore, mode, current, proposed) => {
            const s = world(1, silver, 0, ore).session;
            expectOk(s.trackGoal('eq-01-shield'), '追踪');
            expect(entryPriority(s)).toBe('tracked');
            expect(entryPriority(s, 'workshop')).toBe('workshop');
            const p = expectOk(s.planEstates('tracked', 1), '团盾');
            expect(p.draft).toEqual({ 'map-01': mode });
            expect(p.preview.supply).toMatchObject({ current, proposed });
            expect(s.state.trackedGoal?.blueprintId).toBe('eq-01-shield');
        });

    it('八城混合政令与零头，剪枝结果对照全量 6561 个组合', () => {
        const modes = ['balanced', 'civil', 'military'] as const;
        const w = world(8, 300, 80, 7, state => {
            config.maps.forEach((m, i) => { state.maps[m.id].decree = modes[i % 3]; });
        });
        const s = w.session;
        w.advanceClock(111111);
        const actual = expectOk(s.planEstates('workshop', 8), '建议').preview;
        let best = Infinity;
        let changes = Infinity;
        for (let i = 0; i < 3 ** 8; i++) {
            const draft: EstateDraft = {};
            config.maps.forEach((m, j) => { draft[m.id] = modes[Math.floor(i / 3 ** j) % 3]; });
            const p = expectOk(s.planEstates('workshop', 8, draft), '手动').preview;
            const eta = p.supply!.proposed;
            if (typeof eta === 'number' && (eta < best || eta === best && p.changes < changes)) {
                best = eta;
                changes = p.changes;
            }
        }
        expect([actual.supply?.proposed, actual.changes]).toEqual([best, changes]);
    });

    it('手动草案可撤回，旧方案只结一次，颁行落盘后恢复均衡', () => {
        const w = world();
        const s = w.session;
        w.advanceClock(3600000);
        const planner = new EstatePlanner(s, 'workshop');
        const before = w.storage.get(main);
        planner.edit('map-01', 'civil');
        expect(planner.recommend()).toBe('');
        planner.undo();
        expect(planner.draft).toEqual({ 'map-01': 'civil' });
        expect(planner.recommend()).toBe('');
        expect(planner.draft).toEqual(iron);
        const p = expectOk(planner.preview(), '草案');
        expect(p.shortage).toEqual({ iron: 10 });
        expect(w.storage.get(main)).toBe(before);
        expect(expectOk(planner.apply(p), '确认').gained.iron).toBe(8);
        expect(planner.apply(p).ok).toBe(false);
        expect(reopen(w).state.maps['map-02'].decree).toBe('military');
        planner.select('balanced');
        expect(planner.recommend()).toBe('');
        expect(planner.draft).toEqual({ 'map-01': 'balanced', 'map-02': 'balanced' });
        expectOk(planner.apply(expectOk(planner.preview(), '均衡')), '恢复');
        expect(s.state.resources.iron).toBe(20);
    });

    it('报价变化拒绝旧确认，手动修改后切换目标保留草案', () => {
        const w = world();
        const planner = new EstatePlanner(w.session, 'workshop');
        planner.recommend();
        const old = expectOk(planner.preview(), '原价');
        w.advanceClock(3600000);
        const before = w.storage.get(main);
        expect(planner.apply(old).ok).toBe(false);
        expect(w.storage.get(main)).toBe(before);
        expect(planner.draft).toEqual({});
        planner.recommend();
        planner.edit('map-01', 'balanced');
        planner.select('iron');
        expect(planner.draft).toEqual({ 'map-02': 'military' });
    });

    it('待领已够时提示先领取，领后从任务页直接去升级', () => {
        const w = world(2, 420, 120, 22);
        w.advanceClock(3600000);
        const s = w.session;
        const p = expectOk(s.planEstates('workshop', 1), '含待领');
        expect(p.needsCollection).toBe(true);
        expect(p.draft).toEqual({});
        expect(s.getQuestBoard().campaign.actions[0].kind).toBe('manor');
        expectOk(s.collectProduction(), '领取');
        expect(expectOk(s.planEstates('workshop', 1), '入仓').needsCollection).toBe(false);
        expect(s.getQuestBoard().building.actions.map(a => a.kind)).toEqual(['workshop']);
    });

    it('确认写入失败不丢草案，重试保留旧账并只发一次', () => {
        const w = world();
        w.advanceClock(3600000);
        const planner = new EstatePlanner(w.session, 'workshop');
        planner.recommend();
        const shown = expectOk(planner.preview(), '草案');
        const before = w.session.state;
        const save = w.storage.set;
        w.storage.set = () => { throw new Error('模拟写满'); };
        try {
            expect(planner.apply(shown)).toMatchObject({ ok: false, code: 'PERSISTENCE_FAILED' });
            expect(w.session.state).toBe(before);
            expect(planner.draft).toEqual(iron);
        } finally { w.storage.set = save; }
        expectOk(planner.apply(shown), '重试');
        expect(reopen(w).state.resources.iron).toBe(20);
    });

    it('未收复、未追踪、图纸未开放、满仓、满级均不生成无效推荐', () => {
        expect(expectOk(newWorld().session.planEstates('balanced', 1), '新局').blocked).toContain('涿郡');
        const s = world(1, 20, 12, 0, st => {
            st.buildings.manor = 5;
            st.resources.food = resourceCapacities(st, config).food;
        }).session;
        expect(expectOk(s.planEstates('tracked', 1), '未追踪').blocked).toContain('追踪');
        expectOk(s.trackGoal('eq-02-shield'), '锁定目标');
        for (const focus of ['tracked', 'manor', 'food'] as const) {
            const empty = expectOk(s.planEstates(focus, 8), '无效');
            expect(empty.draft).toEqual({});
            expect(empty.blocked).toBeTruthy();
        }
    });

    it('增产只涉及关联地区，超出离线上限时优先找到可行方案', () => {
        const s = world(8, 150, 0, 0, st => {
            Object.values(st.maps).forEach(m => { m.decree = 'civil'; });
        }).session;
        const food = expectOk(s.planEstates('food', 1), '备战').draft;
        expect(Object.keys(food).sort()).toEqual(config.maps.filter(m => m.estate?.military === 'food').map(m => m.id).sort());
        expectOk(s.trackGoal('eq-01-shield'), '团盾');
        const wait = expectOk(s.planEstates('tracked', 8), '铁').preview.supply!;
        expect(wait.current).toBe('limit');
        expect(typeof wait.proposed).toBe('number');
    });
});

describe('任务目标与旧记录', () => {
    it('新局与探索途中优先指回战役，不把试炼设为硬前置', () => {
        const s = newWorld().session;
        const board = s.getQuestBoard();
        expect(board.main.mapId).toBe('map-01');
        expect(board.challenge.title).toContain('尚未开放');
        expectOk(s.startExpedition('map-01'), '出发');
        expect(s.getQuestBoard().campaign.title).toBe('远征进行中');
        expect(s.getQuestBoard().campaign.actions).toEqual([]);
    });

    it('虎牢到赤壁的两条路径按真实成本试算，打造后跳转备料，升级后更新现役目标', () => {
        const w = world(2, 420, 120, 30);
        const s = w.session;
        const before = w.storage.get(main);
        const board = s.getQuestBoard();
        expect(board.main.target).toBe('workshop');
        expect(board.campaign.lines.filter(t => t.includes('40') && t.includes('18'))).toHaveLength(2);
        expect(w.storage.get(main)).toBe(before);
        expectOk(s.forge('eq-01-shield'), '团盾');
        const after = s.getQuestBoard();
        expect(after.campaign.actions.map(a => a.kind)).toEqual(['supply']);
        expect(after.campaign.lines.join('')).toMatch(/40.*18/);
        expect(after.training.actions.some(a => a.kind === 'equip')).toBe(true);
        const last = after.heroes[after.heroes.length - 1];
        expect(s.getQuestBoard(last.uid, 'manor').training.title).toContain(last.name);
        expect(s.getQuestBoard(last.uid, 'manor').building.title).toContain('庄园');
        const other = world(2, 420, 120, 30).session;
        expectOk(other.upgradeBuilding('workshop'), '升级');
        expect(other.getQuestBoard().main.mapId).toBe('map-03');
    });

    it('培养页保留主动追踪，挑战页续接未达成的自选目标', () => {
        const s = world(8, 150, 0, 0, st => {
            Object.assign(st.tower, { maxCleared: 650, maxUnlocked: 651, resumeFloor: 651 });
            st.tower.floors[650] = { firstCleared: true, chestTaken: true, goalId: 'no-downs' };
        }).session;
        expectOk(s.trackGoal('eq-01-shield'), '团盾');
        const board = s.getQuestBoard();
        expect(board.training.actions).toContainEqual(expect.objectContaining({ kind: 'supply', priority: 'tracked' }));
        expect(board.challenge.lines.join('')).toContain('第 650 层自选目标');
        expect(board.challenge.actions).toContainEqual(expect.objectContaining({ kind: 'tower', floor: 650 }));
        expect(s.state.trackedGoal?.blueprintId).toBe('eq-01-shield');
    });

    it('旧档可补领且不重复发奖，全境通关后仍有挑战和经营', () => {
        const w = world(8, 200, 20, 10, st => {
            st.quests.completed = ['quest-recruit', 'quest-boss'];
            st.quests.claimed = ['quest-boss'];
        });
        const s = w.session;
        const board = s.getQuestBoard();
        expect(board.starter[0]).toMatchObject({ ready: true, claimed: false });
        expect(board.starter[2].claimed).toBe(true);
        expect(board.challenge.title).toContain('试炼塔');
        expect(board.campaign.title).toContain('全境');
        expect(expectOk(s.claimQuest('quest-recruit'), '补领').reward).toMatchObject({ silver: 100, iron: 10 });
        expect(reopen(w).claimQuest('quest-recruit').ok).toBe(false);
        expect(s.claimQuest('quest-boss').ok).toBe(false);
        expect(s.completeQuest('campaign').ok).toBe(false);
    });
});
