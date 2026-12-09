/**
 * 官渡粮营机关（契约 doc/contracts/sgcity-grid.md §16）：
 * 粮营存活时袁绍带护盾技，两座全破则断掉护盾；每破一座给一次性补给。
 *
 * 为什么单独测：上一轮给五位首领补了差异化技能，但技能与地图机关仍是两套数据。
 * 这一组断言把它们接起来——「先破粮营再打袁绍」必须是真的战斗差异，
 * 而不只是地图目标里的一句提示。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSession } from '../assets/scripts/standalone/domain';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import type { DomainConfig } from '../assets/scripts/standalone/domain/config';
import { bossBattleInit, config, newWorld } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';
const SHIELD = 'skill-e0590-shield';
const WEST = 'guandu-camp-west';
const EAST = 'guandu-camp-east';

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

function campCell(flag: string) {
    const map = config.maps.find((row) => row.id === 'map-05')!;
    return map.grid!.cells.find((cell) => cell.flagOnTake === flag)!;
}

describe('官渡粮营 · 护盾机关', () => {
    it('未破与破一座时袁绍带护盾技，两座全破才移除', () => {
        const world = newWorld({ unlockAllMaps: true });
        const plain = bossBattleInit('map-05', world);
        expect(plain.enemies[0].skills.some((s) => s.id === SHIELD)).toBe(true);

        const withFlags = (flags: string[]) => {
            const base = world.session.state;
            return buildNodeBattle({ ...base, expedition: { ...base.expedition!, flags } }, config)!;
        };
        expect(withFlags([WEST]).enemies[0].skills.some((s) => s.id === SHIELD)).toBe(true);
        const fullyBroken = withFlags([WEST, EAST]);
        expect(fullyBroken.enemies[0].skills.some((s) => s.id === SHIELD)).toBe(false);
        // 只摘护盾，不动蓄力与变阵——机制差异不该把 Boss 改成另一个敌人。
        expect(fullyBroken.enemies[0].skills.some((s) => s.id === 'skill-e0590-phase')).toBe(true);
        expect(fullyBroken.enemies[0].skills.some((s) => s.charge)).toBe(true);
    });

    it('防御削弱随粮营数量叠加，全破时仍保留', () => {
        const world = newWorld({ unlockAllMaps: true });
        const plain = bossBattleInit('map-05', world);
        const base = world.session.state;
        const def = (flags: string[]) => buildNodeBattle(
            { ...base, expedition: { ...base.expedition!, flags } }, config,
        )!.enemies[0].stats.def;
        expect(plain.enemies[0].stats.def - def([WEST])).toBe(9);
        expect(plain.enemies[0].stats.def - def([WEST, EAST])).toBe(18);
    });

    it('首次破粮营发放补给，已有标记的粮营不再重复领', () => {
        const marker = campCell(WEST);
        const world = newWorld({ unlockAllMaps: true });
        expect(world.session.startExpedition('map-05').ok).toBe(true);
        const w = makeWorld();
        const raw = JSON.parse(world.storage.get(MAIN_KEY)!).state;
        raw.expedition.pos = { x: marker.x + 1, y: marker.y };
        raw.expedition.visible = [`${marker.x + 1},${marker.y}`, `${marker.x},${marker.y}`];
        raw.expedition.rations = 60;

        const session = w.setRaw(raw);
        const foodBefore = session.state.resources.food;
        expect(session.moveTo(marker.x, marker.y).ok).toBe(true);
        const first = w.raw();
        expect(first.expedition.flags).toContain(WEST);
        expect(first.resources.food).toBe(foodBefore + (marker.reward.food || 0));

        // 同一座粮营已有标记：再踩一次不再发补给。
        const again = w.setRaw(first);
        const foodAfterFirst = again.state.resources.food;
        expect(again.moveTo(marker.x, marker.y).ok).toBe(true);
        expect(w.raw().resources.food).toBe(foodAfterFirst);
    });

    it('粮营格被路过时补给也随标记入账', () => {
        const marker = campCell(EAST);
        const world = newWorld({ unlockAllMaps: true });
        expect(world.session.startExpedition('map-05').ok).toBe(true);
        const w = makeWorld();
        const raw = JSON.parse(world.storage.get(MAIN_KEY)!).state;
        raw.expedition.pos = { x: marker.x - 1, y: marker.y };
        raw.expedition.visible = [`${marker.x - 1},${marker.y}`, `${marker.x},${marker.y}`, `${marker.x + 1},${marker.y}`];
        raw.expedition.rations = 60;
        const session = w.setRaw(raw);
        const foodBefore = session.state.resources.food;
        // 落点在粮营格之后一格，粮营只是路径中途经过。
        expect(session.moveTo(marker.x + 1, marker.y).ok).toBe(true);
        const moved = w.raw();
        expect(moved.expedition.flags).toContain(EAST);
        expect(moved.resources.food).toBe(foodBefore + (marker.reward.food || 0));
    });
});
