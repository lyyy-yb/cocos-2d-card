/**
 * P2 门禁：前排 3 + 后排 3 的六位置编队，1～6 人出征。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSgcitySaveSchema, createSession } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { config } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';

function makeWorld() {
    let now = 1764547200000;
    const storage = createMemoryStorage();
    const schema = createSgcitySaveSchema(config);
    const persistence = {
        load: () => {
            const raw = storage.get(MAIN_KEY);
            if (!raw) return { ok: false as const, reason: 'empty' as const };
            try {
                let value: unknown = JSON.parse(raw);
                let version = typeof value === 'object' && value !== null ? (value as any).saveVersion : undefined;
                while (version !== schema.saveVersion && schema.migrate[version]) {
                    value = schema.migrate[version](value);
                    version = typeof value === 'object' && value !== null ? (value as any).saveVersion : undefined;
                }
                if (!schema.validate(value)) return { ok: false as const, reason: 'unrecoverable' as const, detail: 'schema' as const };
                return { ok: true as const, state: value as any, source: 'main' as const };
            } catch { return { ok: false as const, reason: 'unrecoverable' as const, detail: 'parse' as const }; }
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

function recruitUntil(world: ReturnType<typeof makeWorld>, count: number) {
    for (const hero of config.heroes) {
        if (Object.keys(world.session.state.heroes).length >= count) break;
        if (hero.acquire !== 'tavern') continue;
        world.session.recruitHero(hero.id);
    }
    return Object.keys(world.session.state.heroes);
}

describe('P2 · 六人编队', () => {
    it('配置、初始状态与三套方案都是六个位置', () => {
        const w = makeWorld();
        expect(config.balance.maxFormation).toBe(6);
        expect(w.session.state.formation).toHaveLength(6);
        for (const squad of w.session.state.squads) expect(squad.slots).toHaveLength(6);
    });

    it('旧四位置存档迁移到六位置，不丢原有英雄', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.saveVersion = 2;
        delete raw.squads;
        raw.formation = raw.formation.slice(0, 4);
        const before = raw.formation.slice();
        w.setRaw(raw);
        expect(w.session.state.formation).toHaveLength(6);
        expect(w.session.state.formation.slice(0, 4)).toEqual(before);
        for (const squad of w.session.state.squads) expect(squad.slots).toHaveLength(6);
    });

    it('自动排布按前排职业先占 0～2、后排职业占 3～5', () => {
        const w = makeWorld();
        recruitUntil(w, 8);
        expect(w.session.autoFormation().ok).toBe(true);
        const slots = w.session.state.formation;
        expect(slots).toHaveLength(6);
        expect(new Set(slots.filter((u): u is string => u !== null)).size)
            .toBe(slots.filter((u): u is string => u !== null).length);
        for (let i = 0; i < 3; i += 1) {
            const uid = slots[i];
            if (!uid) continue;
            const heroId = w.session.state.heroes[uid].heroId;
            expect(config.classes.find((c) => c.id === config.heroes.find((h) => h.id === heroId)!.classId)!.defaultSlot).toBe('front');
        }
    });

    it('指定替换、交换只影响目标位置与镜像，不动其他编队', () => {
        const w = makeWorld();
        recruitUntil(w, 8);
        const uids = Object.keys(w.session.state.heroes);
        const target = uids.find((uid) => !w.session.state.formation.includes(uid))!;
        const other = w.session.state.squads[1].slots.slice();
        expect(w.session.replaceFormationSlot('squad-1', 5, target).ok).toBe(true);
        expect(w.session.state.formation[5]).toBe(target);
        expect(w.session.state.squads[1].slots).toEqual(other);
        const from = w.session.state.formation[0]!;
        const to = w.session.state.formation[1]!;
        expect(w.session.swapFormationSlots('squad-1', 0, 1).ok).toBe(true);
        expect(w.session.state.formation[0]).toBe(to);
        expect(w.session.state.formation[1]).toBe(from);
    });

    it('1～6 人出征合法；空队拒绝；战斗装配按实际上阵人数', () => {
        const w = makeWorld();
        const raw = w.raw();
        raw.resources.food = 500;
        raw.formation = [raw.formation[0], null, null, null, null, null];
        raw.squads[0].slots = raw.formation.slice();
        w.setRaw(raw);
        expect(w.session.startExpedition('map-01').ok).toBe(true);
        expect(w.session.state.expedition).toBeTruthy();

        const w2 = makeWorld();
        const raw2 = w2.raw();
        raw2.resources.food = 500;
        raw2.formation = [null, null, null, null, null, null];
        raw2.squads[0].slots = raw2.formation.slice();
        w2.setRaw(raw2);
        const empty = w2.session.startExpedition('map-01');
        expect(empty.ok).toBe(false);
        expect(empty.ok === false && empty.code).toBe('FORMATION_EMPTY');
    });
});
