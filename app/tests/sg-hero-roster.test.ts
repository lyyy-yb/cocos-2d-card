/** H1/H2：名册筛选、分页与详情切换上下文的纯函数验证。 */
import { describe, expect, it } from 'vitest';
import { createInitialState } from '../assets/scripts/standalone/domain';
import type { DomainConfig, GameState } from '../assets/scripts/standalone/domain';
import {
    clampRosterPage, emptyRosterFilter, filterRosterHeroes, resetRosterUi,
    rosterCampOptions, rosterClassOptions, rosterUiState, syncRosterPageToUid,
} from '../assets/scripts/standalone/ui/heroRoster';
import { config, newWorld } from './sg-testkit';

function stateWith(config: DomainConfig, rows: Array<{ id: string }>): GameState {
    const state = createInitialState(config, 1764547200000);
    state.heroes = {};
    rows.forEach((row, i) => {
        const uid = `hero:${row.id}`;
        const hero = config.heroes.find((h) => h.id === row.id)!;
        state.heroes[uid] = {
            uid, heroId: row.id, level: 1 + (i % 20), exp: 0, promotion: 0, equipment: {},
            aptitudeTier: hero.aptitudeTier ?? 1, professionId: hero.classId, professionRank: 0,
        };
    });
    state.formation = rows.slice(0, 2).map((r) => `hero:${r.id}`);
    while (state.formation.length < config.balance.maxFormation) state.formation.push(null);
    return state;
}

describe('H1 · 名册筛选', () => {
    it('五人小样本：姓名、阵营、职业、资质、出战状态各自生效', () => {
        const rows = config.heroes.slice(0, 5);
        const state = stateWith(config, rows);
        const base = emptyRosterFilter();

        expect(filterRosterHeroes(config, state, base).map((e) => e.name))
            .toEqual([rows[0].name, rows[1].name, rows[4].name, rows[3].name, rows[2].name]);
        expect(filterRosterHeroes(config, state, { ...base, name: rows[2].name }).map((e) => e.uid))
            .toEqual([`hero:${rows[2].id}`]);
        expect(filterRosterHeroes(config, state, { ...base, camp: rows[0].camp ?? '' }).length).toBeGreaterThan(0);
        expect(filterRosterHeroes(config, state, { ...base, classId: rows[1].classId }).length).toBeGreaterThan(0);
        expect(filterRosterHeroes(config, state, { ...base, aptitude: 1 }).every((e) => e.aptitudeTier === 1)).toBe(true);
        expect(filterRosterHeroes(config, state, { ...base, onField: 'yes' }).map((e) => e.uid))
            .toEqual(rows.slice(0, 2).map((h) => `hero:${h.id}`));
        expect(filterRosterHeroes(config, state, { ...base, onField: 'no' }).map((e) => e.uid))
            .toEqual([rows[4], rows[3], rows[2]].map((h) => `hero:${h.id}`));
    });

    it('筛选无结果时返回空表，重置回到全部', () => {
        const rows = config.heroes.slice(0, 5);
        const state = stateWith(config, rows);
        const filtered = filterRosterHeroes(config, state, { ...emptyRosterFilter(), name: '不存在的人物' });
        expect(filtered).toEqual([]);
        expect(filterRosterHeroes(config, state, emptyRosterFilter())).toHaveLength(rows.length);

        const session = newWorld().session;
        const ui = rosterUiState(session);
        ui.filter.name = '关羽';
        ui.nameDraft = '关羽';
        ui.pageIndex = 3;
        resetRosterUi(session);
        expect(rosterUiState(session)).toEqual({ filter: emptyRosterFilter(), nameDraft: '', pageIndex: 0 });
    });

    it('180 人全量：每档、每阵营、每职业都能筛出真实配置行', () => {
        const state = stateWith(config, config.heroes);
        expect(config.heroes).toHaveLength(180);
        expect(filterRosterHeroes(config, state, emptyRosterFilter())).toHaveLength(180);
        for (const camp of rosterCampOptions(config).filter(Boolean)) {
            const got = filterRosterHeroes(config, state, { ...emptyRosterFilter(), camp });
            expect(got.length, camp).toBe(config.heroes.filter((h) => h.camp === camp).length);
        }
        for (const classId of rosterClassOptions(config).filter(Boolean)) {
            expect(filterRosterHeroes(config, state, { ...emptyRosterFilter(), classId }).length, classId)
                .toBeGreaterThan(0);
        }
        for (const aptitude of [1, 2, 3, 4, 5]) {
            expect(filterRosterHeroes(config, state, { ...emptyRosterFilter(), aptitude }).length, String(aptitude))
                .toBe(config.heroes.filter((h) => (h.aptitudeTier ?? 1) === aptitude).length);
        }
    });
});

describe('H2 · 名册页与详情联动', () => {
    it('跨页结果按站位优先、等级降序，页码夹在合法区间', () => {
        const rows = config.heroes.slice(0, 20);
        const state = stateWith(config, rows);
        const entries = filterRosterHeroes(config, state, emptyRosterFilter());
        expect(entries).toHaveLength(20);
        expect(entries[0].uid).toBe(`hero:${rows[0].id}`);
        expect(entries.slice(0, 2).every((e) => e.onField)).toBe(true);
        expect(entries.slice(2).every((e) => !e.onField)).toBe(true);

        const session = newWorld().session;
        const ui = rosterUiState(session);
        ui.pageIndex = 99;
        expect(clampRosterPage(ui, entries.length)).toBe(2);
        ui.pageIndex = 1;
        syncRosterPageToUid(session, entries[9].uid, entries.map((e) => e.uid));
        expect(ui.pageIndex).toBe(1);
        syncRosterPageToUid(session, entries[8].uid, entries.map((e) => e.uid));
        expect(ui.pageIndex).toBe(1);
        expect(clampRosterPage(ui, 5)).toBe(0);
    });

    it('不同会话的名册状态互不串味', () => {
        const first = newWorld().session;
        const second = newWorld().session;
        rosterUiState(first).filter.name = '关羽';
        rosterUiState(first).pageIndex = 2;
        expect(rosterUiState(second)).toEqual({ filter: emptyRosterFilter(), nameDraft: '', pageIndex: 0 });
    });
});
