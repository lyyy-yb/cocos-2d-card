/**
 * 荆州迷阵符文顺序（契约 doc/contracts/sgcity-grid.md §17）：
 * 三处符文按北→中→南激活；错序只传送回入口、不写标记、不扣粮草；
 * 按序集齐写入图鉴，末位符文开启两道阵门。
 *
 * 为什么单独测：顺序规则落在 moveTo 的逐格结算里，与战斗装配是两套数据。
 * 这组断言把「地图上的顺序」钉成可复核的状态变化，而不只是目标文案。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import type { DomainConfig } from '../assets/scripts/standalone/domain/config';
import { passable } from '../assets/scripts/standalone/domain/grid';
import { bossBattleInit, config, newWorld } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';
const NORTH = 'jingzhou-rune-north';
const MID = 'jingzhou-rune-mid';
const SOUTH = 'jingzhou-rune-south';
const CODEX = 'map:jingzhou-rune-order';
const MAP = 'map-06';

function makeWorld(activeConfig: DomainConfig = config) {
    let now = 1764547200000;
    const storage = createMemoryStorage({});
    const persistence = {
        load: () => {
            const raw = storage.get(MAIN_KEY);
            if (!raw) return { ok: false as const, reason: 'empty' as const };
            return { ok: true as const, state: JSON.parse(raw), source: 'main' as const };
        },
        save: (s: unknown) => { storage.set(MAIN_KEY, JSON.stringify(s)); return true; },
    };
    let session = createSession({ config: activeConfig, engine: battleEngine, persistence, now: () => now });
    return {
        get session() { return session; },
        raw: () => JSON.parse(storage.get(MAIN_KEY)!) as Record<string, any>,
        setRaw(s: unknown) { storage.set(MAIN_KEY, JSON.stringify(s)); session = createSession({ config: activeConfig, engine: battleEngine, persistence, now: () => now }); return session; },
    };
}

/** 备好一张有远征、站在符文格旁的荆州存档，并把粮草固定为 60。 */
function nearRune(flag: string) {
    const world = newWorld({ unlockAllMaps: true });
    expect(world.session.startExpedition(MAP).ok).toBe(true);
    const map = config.maps.find((row) => row.id === MAP)!;
    const cell = map.grid!.cells.find((c) => c.flagOnTake === flag)!;
    const raw = JSON.parse(world.storage.get(MAIN_KEY)!).state;
    const from = { x: cell.x + 1, y: cell.y };
    raw.expedition.pos = from;
    raw.expedition.visible = [`${from.x},${from.y}`, `${cell.x},${cell.y}`];
    raw.expedition.rations = 60;
    return { cell, from, raw };
}

/** 把存档搬回另一处符文格旁，保留 flags 与图鉴，只重置位置与视野。 */
function moveNear(state: Record<string, any>, flag: string) {
    const map = config.maps.find((row) => row.id === MAP)!;
    const cell = map.grid!.cells.find((c) => c.flagOnTake === flag)!;
    const from = { x: cell.x + 1, y: cell.y };
    return {
        ...state,
        expedition: {
            ...state.expedition,
            pos: from,
            visible: [`${from.x},${from.y}`, `${cell.x},${cell.y}`],
            rations: 60,
            pendingNodeId: null,
            pendingEventId: null,
            pendingSettlementKey: null,
        },
    };
}

describe('荆州迷阵 · 符文顺序与错序传送', () => {
    it('按北→中→南激活，三处齐全才写入图鉴', () => {
        let state: Record<string, any> = nearRune(NORTH).raw;
        const w = makeWorld();
        for (const flag of [NORTH, MID, SOUTH]) {
            state = moveNear(state, flag);
            const session = w.setRaw(state);
            const map = config.maps.find((row) => row.id === MAP)!;
            const cell = map.grid!.cells.find((c) => c.flagOnTake === flag)!;
            const res = session.moveTo(cell.x, cell.y);
            expect(res.ok).toBe(true);
            state = w.raw();
            expect(state.expedition.flags).toContain(flag);
        }
        expect(state.collection.discovered).toContain(CODEX);
        expect(state.collection.discovered.filter((k: string) => k === CODEX)).toHaveLength(1);
    });

    it('错序踩南阵眼：传回入口、不写标记、粮草不扣', () => {
        const { cell, raw } = nearRune(SOUTH);
        const entry = raw.expedition.entry;
        const w = makeWorld();
        const session = w.setRaw(raw);
        const res = session.moveTo(cell.x, cell.y);
        expect(res.ok).toBe(true);
        const moved = res.value as { teleported?: boolean; runeNotice?: string };
        expect(moved.teleported).toBe(true);
        expect(moved.runeNotice).toContain(NORTH);
        const after = w.raw();
        expect(after.expedition.pos).toEqual(entry);
        expect(after.expedition.rations).toBe(60);
        expect(after.expedition.flags ?? []).not.toContain(SOUTH);
        expect(after.collection.discovered ?? []).not.toContain(CODEX);
    });

    it('重复踩已按序激活的符文不重复写图鉴', () => {
        const { raw } = nearRune(NORTH);
        raw.expedition.flags = [NORTH, MID, SOUTH];
        raw.collection.discovered = [CODEX];
        const w = makeWorld();
        const map = config.maps.find((row) => row.id === MAP)!;
        const cell = map.grid!.cells.find((c) => c.flagOnTake === NORTH)!;
        const session = w.setRaw(raw);
        expect(session.moveTo(cell.x, cell.y).ok).toBe(true);
        const after = w.raw();
        expect(after.collection.discovered.filter((k: string) => k === CODEX)).toHaveLength(1);
    });

    it('两道阵门随末位符文开启', () => {
        const map = config.maps.find((row) => row.id === MAP)!;
        const gates = map.grid!.cells.filter((c) => c.type === 'gate' && c.gate?.requiresFlag === SOUTH);
        expect(gates).toHaveLength(2);
        const party = { str: 999, dex: 999, int: 999 };
        const gateStatMap = { str: 'str', int: 'int', dex: 'dex' };
        for (const gate of gates) {
            expect(passable(gate, party, gateStatMap, new Set([NORTH, MID]))).toBe(false);
            expect(passable(gate, party, gateStatMap, new Set([NORTH, MID, SOUTH]))).toBe(true);
        }
    });

    it('符文齐全使诸葛亮速度按三处叠加降低', () => {
        const world = newWorld({ unlockAllMaps: true });
        const plain = bossBattleInit(MAP, world);
        const base = world.session.state;
        const spd = (flags: string[]) => buildNodeBattle(
            { ...base, expedition: { ...base.expedition!, flags } }, config,
        )!.enemies[0].stats.spd;
        expect(plain.enemies[0].stats.spd - spd([NORTH])).toBe(6);
        expect(plain.enemies[0].stats.spd - spd([NORTH, MID, SOUTH])).toBe(18);
    });

    it('错序后仍可按序完成；旧档无顺序表时不拦路', () => {
        const { cell, raw } = nearRune(SOUTH);
        const w = makeWorld();
        let state: Record<string, any> = w.setRaw(raw).moveTo(cell.x, cell.y).ok ? w.raw() : raw;
        expect(state.expedition.flags ?? []).not.toContain(SOUTH);

        for (const flag of [NORTH, MID, SOUTH]) {
            state = moveNear(state, flag);
            const map = config.maps.find((row) => row.id === MAP)!;
            const target = map.grid!.cells.find((c) => c.flagOnTake === flag)!;
            const session = w.setRaw(state);
            expect(session.moveTo(target.x, target.y).ok).toBe(true);
            state = w.raw();
        }
        expect(state.collection.discovered).toContain(CODEX);

        // 旧档：配置缺 runeOrder 时，符文格退化为普通地标，踩上去仍写标记。
        const legacyConfig: DomainConfig = {
            ...config,
            maps: config.maps.map((m) => m.id === MAP && m.grid
                ? { ...m, grid: { ...m.grid, runeOrder: undefined } }
                : m),
        };
        const legacy = nearRune(SOUTH).raw;
        const lw = makeWorld(legacyConfig);
        const map = legacyConfig.maps.find((row) => row.id === MAP)!;
        const target = map.grid!.cells.find((c) => c.flagOnTake === SOUTH)!;
        expect(lw.setRaw(legacy).moveTo(target.x, target.y).ok).toBe(true);
        expect(lw.raw().expedition.flags).toContain(SOUTH);
    });
});
