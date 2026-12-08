/**
 * M4 配置契约门禁：13 款唯一奇物无品质、固定来源，目标/机制文案入表，
 * 奇物不可打造/强化/分解，固定来源只发一件。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { cellKey } from '../assets/scripts/standalone/domain/grid';
import { config } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';

function makeWorld() {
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
    const open = () => createSession({ config, engine: battleEngine, persistence, now: () => now });
    let session = open();
    return {
        get session() { return session; },
        raw: () => JSON.parse(storage.get(MAIN_KEY)!) as Record<string, any>,
        setRaw(s: unknown) { storage.set(MAIN_KEY, JSON.stringify(s)); session = open(); return session; },
    };
}

describe('M4 · 地图目标与奇物配置契约', () => {
    it('13 款奇物无品质、全档唯一，且都有固定装备 id', () => {
        const curios = config.equipment.filter((e) => e.quality === 0);
        expect(curios).toHaveLength(13);
        expect(curios.every((e) => e.unique)).toBe(true);
        expect(curios.every((e) => e.slot === 'trinket')).toBe(true);
        expect(curios.every((e) => !!e.equipmentId)).toBe(true);
        expect(new Set(curios.map((e) => e.equipmentId)).size).toBe(13);
    });

    it('13 款奇物都有非空固定来源，且来源格真实存在', () => {
        const curios = config.equipment.filter((e) => e.quality === 0);
        for (const curio of curios) {
            const sourceId = curio.sourceMapId as string;
            expect(sourceId, `${curio.id} 缺固定来源`).toBeTruthy();
            const sourceMap = config.maps.find((m) => m.id === sourceId);
            expect(sourceMap, `${curio.id} 来源地图不存在`).toBeTruthy();
            const sourceCells = (sourceMap?.grid?.cells ?? []).filter((c) => c.uniqueItemId === curio.id);
            expect(sourceCells.length, `${curio.id} 在 ${sourceId} 没有来源格`).toBeGreaterThan(0);
        }
    });

    it('南中毒林配置孟获与祝融双首领', () => {
        const map = config.maps.find((m) => m.id === 'map-07');
        const bossCell = map?.grid?.cells.find((c) => c.type === 'boss');
        expect(bossCell?.enemyIds).toContain('e0790');
        expect(bossCell?.enemyIds).toContain('e0791');
        for (const id of bossCell?.enemyIds ?? []) {
            const enemy = config.enemies.find((e) => e.id === id);
            expect(enemy?.kind, `${id} 不是首领`).toBe('boss');
        }
    });

    it('赤壁样板有两座互斥风向台、两艘火船和弱化技能', () => {
        const map = config.maps.find((m) => m.id === 'map-03');
        expect(map).toBeTruthy();
        const wind = map!.grid!.cells.filter((c) => c.type === 'wind');
        const ships = map!.grid!.cells.filter((c) => c.type === 'fireShip');
        expect(wind.map((c) => `${c.x},${c.y}`).sort()).toEqual(['3,3', '6,6']);
        expect(ships.map((c) => `${c.x},${c.y}`).sort()).toEqual(['5,5', '8,7']);
        for (const cell of wind) {
            expect(cell.flagOnTake, `${cell.x},${cell.y} 缺风向令牌`).toBeTruthy();
            expect(cell.flagClears?.length, `${cell.x},${cell.y} 缺对立风向清除`).toBeGreaterThan(0);
        }
        for (const cell of ships) expect(cell.flagOnTake, '火船缺清除令牌').toBeTruthy();
        for (const id of ['skill-e0390-fire-east', 'skill-e0390-phase-cleared']) {
            const spec = config.skills.find((s) => s.id === id);
            expect(spec, `${id} 不在技能表`).toBeTruthy();
            expect(spec!.charge?.ticks, `${id} 丢了可打断窗口`).toBeGreaterThan(0);
        }
    });

    it('每张已实装图都有主目标、全探索与机制文案', () => {
        for (const map of config.maps) {
            expect(map.objective, `${map.id} 缺目标配置`).toBeTruthy();
            expect(map.objective!.main.text.length).toBeGreaterThan(0);
            expect(map.objective!.main.hint.length).toBeGreaterThan(0);
            expect(map.objective!.full.text.length).toBeGreaterThan(0);
            expect(map.objective!.mechanic?.name.length).toBeGreaterThan(0);
            expect(map.objective!.mechanic?.text.length).toBeGreaterThan(0);
        }
    });

    it('奇物不能被打造、强化或分解', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.resources.silver = 99999;
        raw.resources.iron = 99999;
        raw.knownBlueprintIds = ['uq-march-bag'];
        raw.maps['map-01'].firstCleared = true;
        raw.items['item:uq'] = {
            uid: 'item:uq', blueprintId: 'uq-march-bag', enhanceLevel: 0,
            affixes: [], equipmentId: 'uq-march-bag', createdSeq: 1,
        };
        raw.nextItemSeq = 2;
        const s = w.setRaw(raw);
        expect(s.forge('uq-march-bag').ok).toBe(false);
        expect(s.enhanceEquipment('item:uq').ok).toBe(false);
        expect(s.decomposeEquipment('item:uq').ok).toBe(false);
        expect(s.decomposeItems(['item:uq']).ok && s.decomposeItems(['item:uq']).value.decomposed.length).toBe(0);
    });

    it('固定来源格只发一件奇物：重复踩格与重启都不复制', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.resources.food = 500;
        let s = w.setRaw(raw);
        expect(s.startExpedition('map-01').ok).toBe(true);
        // 把队伍放到行军囊宝箱格旁边，直接一步踩上去。
        const withPos = w.raw();
        withPos.expedition.pos = { x: 4, y: 10 };
        withPos.expedition.visible = ['4,10', '3,10', '5,10', '4,9', '4,11'];
        withPos.expedition.visited = ['4,10'];
        s = w.setRaw(withPos);
        const moved = s.moveTo(3, 10);
        expect(moved.ok).toBe(true);
        expect(s.state.ownedUniqueEquipment).toContain('uq-march-bag');
        const items = Object.values(s.state.items).filter((i) => i.blueprintId === 'uq-march-bag');
        expect(items).toHaveLength(1);
        const reopened = w.setRaw(w.raw());
        expect(reopened.state.ownedUniqueEquipment).toContain('uq-march-bag');
        expect(Object.values(reopened.state.items).filter((i) => i.blueprintId === 'uq-march-bag')).toHaveLength(1);
        expect(cellKey(3, 10)).toBe('3,10');
    });
});
