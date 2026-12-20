import { expect, it } from 'vitest';
import { config, expectOk, newWorld, reopen } from './sg-testkit';
import { campaignAction, sourceLabelFor, workshopQuoteLines, workshopSupply } from '../assets/scripts/standalone/domain/unlock';
import { towerPageFloor } from '../assets/scripts/standalone/domain/tower';
import { bestDeployment, compareTrialScores, formationTrials, trialImprovement } from '../assets/scripts/standalone/domain/lineupTrial';
import { productionRates } from '../assets/scripts/standalone/domain/production';
import type { EstateDraft, GameState } from '../assets/scripts/standalone/domain/types';
import { mapFocusOffset, MAP_CARD_STEP } from '../assets/scripts/standalone/ui/layout';
import { openCampaignAction } from '../assets/scripts/standalone/ui/actionHints';

function fixture(setup: (state: GameState) => void) {
    const w = newWorld();
    const key = 'sgcity.save.main';
    const env = JSON.parse(w.storage.get(key)!);
    setup(env.state);
    w.storage.set(key, JSON.stringify(env));
    return reopen(w);
}

function afterHulao(silver = 600, wood = 120, iron = 72) {
    return fixture(state => {
        for (const id of ['map-01', 'map-02']) Object.assign(state.maps[id], { unlocked: true, firstCleared: true });
        Object.assign(state.resources, { silver, wood, iron });
    });
}

it('军令跟随主线从首图到虎牢后升工坊，再定位赤壁，进行中的探索优先', () => {
    expect(campaignAction(newWorld().session.state, config).mapId).toBe('map-01');
    const s = afterHulao();
    expect(campaignAction(s.state, config)).toMatchObject({ target: 'workshop', mapId: 'map-03' });
    expectOk(s.upgradeBuilding('workshop'), '升级工坊');
    expect(campaignAction(s.state, config)).toMatchObject({ target: 'expedition', mapId: 'map-03' });
    expect(workshopSupply(s, config)).toBeNull();
    expectOk(s.startExpedition('map-01'), '重游首图');
    expect(campaignAction(s.state, config).title).toContain(config.maps[0].name);
});

it('任务与军令传递入口和目标地图，只定位到页面', () => {
    const visits: unknown[] = [];
    const nav = {
        openTower: () => visits.push('tower'),
        openWorkshop: (...args: unknown[]) => visits.push(['workshop', ...args]),
        openExpedition: (...args: unknown[]) => visits.push(['expedition', ...args]),
    };
    const s = afterHulao();
    openCampaignAction(nav, campaignAction(s.state, config), { route: 'quests' });
    expect(s.state.buildings.workshop).toBe(1);
    expectOk(s.upgradeBuilding('workshop'), '解锁赤壁');
    openCampaignAction(nav, campaignAction(s.state, config), { route: 'city' });
    expect(visits).toEqual([
        ['workshop', undefined, undefined, undefined, { route: 'quests' }],
        ['expedition', 'map-03', { route: 'city' }],
    ]);
    expect(s.state.expedition).toBeFalsy();
});

it('只读备料指向能调整缺料的已通分城，材料足够时不显示跳转', () => {
    expect(workshopSupply(afterHulao(490, 59, 33), config)).toMatchObject({ cityId: 'map-02' });
    expect(workshopSupply(afterHulao(485, 145, 1), config)).toMatchObject({ cityId: 'map-01' });
    expect(workshopSupply(afterHulao(), config)?.cityId).toBeUndefined();
});

it('真实会话报价区分合计不够、单项缺料、合计可付，预览不扣款', () => {
    const quote = (s: ReturnType<typeof afterHulao>) => workshopQuoteLines(s, config, 'eq-01-shield').join('');
    const s = afterHulao(420, 120, 30);
    const before = JSON.stringify(s.state);
    expect(quote(s)).toContain('银两40 · 精铁18');
    expect(JSON.stringify(s.state)).toBe(before);
    expect(quote(afterHulao(490, 59, 33))).toContain('新增缺 精铁15');
    expect(quote(afterHulao(460, 120, 48))).toBe('');
});

it('升一级只承诺可造已获图纸且满足其他条件的装备', () => {
    const s = afterHulao();
    expect(workshopQuoteLines(s, config, 'eq-02-shield').join('')).toContain('可造');
    expectOk(s.upgradeBuilding('workshop'), '工坊二级');
    expectOk(s.forge('eq-02-shield'), '验证升级后的报价');
    const rich = afterHulao(900, 120, 150);
    expect(workshopQuoteLines(rich, config, 'eq-03-ar').join('')).toContain('尚未获得图纸');
    expect(workshopQuoteLines(rich, config, 'sig-h10001-weapon').join('')).toMatch(/剧情|转职|招募/);
    expect(workshopQuoteLines(rich, config, 'removed')).toEqual([]);
    for (const sourceMapId of ['old-map', 'tower-invalid']) expect(sourceLabelFor(config, { sourceMapId })).toBe('来源未知');
});

it('跨页定位按图序滚动，失效入口回到列表首部', () => {
    const ids = config.maps.map(m => m.id);
    expect(mapFocusOffset(ids, ids[3])).toBe(3 * MAP_CARD_STEP);
    expect(mapFocusOffset(ids, 'unknown')).toBe(0);
    expect(mapFocusOffset(ids)).toBe(0);
});

it('续战 651 时可回看 650，越界回退，守关未结算时强制返回实战层', () => {
    const s = fixture(state => Object.assign(state.tower, { maxUnlocked: 651, maxCleared: 650, resumeFloor: 651 }));
    expect(towerPageFloor(s.state.tower, 650)).toBe(650);
    for (const bad of [0, 652, -1, 1.5, NaN, undefined]) expect(towerPageFloor(s.state.tower, bad)).toBe(651);
    expectOk(s.challengeTowerFloor(650), '回战 650');
    expect(towerPageFloor(s.state.tower, 651)).toBe(650);
    expect(campaignAction(s.state, config).target).toBe('tower');
});

it('试阵理由与排序一致，持平时不虚报提升，千分之一的差距也能辨认', () => {
    const score = { outcome: 'lose', downs: 1, hp: 502, ticks: 40 } as const;
    expect(trialImprovement(score, score)).toBe('');
    expect(trialImprovement({ ...score, outcome: 'timeout', downs: 2 }, score)).toBe('由败转超时');
    expect(trialImprovement({ ...score, hp: 503 }, score)).toBe('余血 50.2%→50.3%');
    expect(trialImprovement({ ...score, ticks: 41 }, score)).toContain('撑得更久');
    expect(compareTrialScores({ ...score, outcome: 'win', ticks: 41 }, { ...score, outcome: 'win' })).toBeGreaterThan(0);
});

it('一键布阵只换阵法时也用玩家原阵作基准', () => {
    const { state } = newWorld().session;
    const squad = state.squads.find(q => q.id === state.activeSquadId)!;
    const first = bestDeployment(state, config, squad.id, 1)!;
    const results = formationTrials(state, config, squad.id, first.slots, 1)!.results;
    const best = results.find(r => r.style === first.style)!;
    const base = results.find(r => compareTrialScores(best, r) < 0)!;
    expect(base).toBeDefined();
    const squads = state.squads.map(q => q.id === squad.id ? { ...q, slots: first.slots, arrayStyle: base.style } : q);
    const next = bestDeployment({ ...state, squads, formation: first.slots }, config, squad.id, 1)!;
    expect(next.slots).toEqual(first.slots);
    expect(next.reason).toContain(trialImprovement(best, base));
});

it('八城三类政令与庄园五级共 32805 组，产量非负且调拨守恒', () => {
    const state: GameState = JSON.parse(newWorld().storage.get('sgcity.save.main')!).state;
    const ids = config.maps.map(m => m.id);
    for (const id of ids) state.maps[id].firstCleared = true;
    const modes = ['balanced', 'civil', 'military'] as const;
    const draft: EstateDraft = {};
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    let count = 0;
    for (let level = 1; level <= 5; level++) {
        state.buildings.manor = level;
        const total = sum(Object.values(productionRates(state, config)));
        for (let code = 0; code < 3 ** ids.length; code++) {
            let n = code;
            for (const id of ids) {
                draft[id] = modes[n % 3];
                n = Math.floor(n / 3);
            }
            const values = Object.values(productionRates(state, config, draft));
            if (values.some(v => v < 0) || sum(values) !== total) throw new Error(`庄园 ${level} 级，政令 ${code}`);
            count++;
        }
    }
    expect(count).toBe(32805);
});
