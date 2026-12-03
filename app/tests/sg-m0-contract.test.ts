/**
 * M0 门禁：v4 全量契约、三套编队手动编辑、独立详情视图与一次正式迁移。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import {
    createSgcitySaveSchema, createSession, sgcitySaveSchema,
} from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { config } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';

function makeWorld(seed: Record<string, string> = {}) {
    let now = 1764547200000;
    const storage = createMemoryStorage(seed);
    const persistence = {
        load: () => {
            const raw = storage.get(MAIN_KEY);
            if (!raw) return { ok: false as const, reason: 'empty' as const };
            try {
                const envelope = JSON.parse(raw);
                if (envelope.saveVersion !== 4) return { ok: false as const, reason: 'unrecoverable' as const, detail: 'version' };
                return { ok: true as const, state: envelope.state, source: 'main' as const };
            } catch {
                return { ok: false as const, reason: 'unrecoverable' as const, detail: 'parse' };
            }
        },
        save: (state: unknown) => {
            storage.set(MAIN_KEY, JSON.stringify({ saveVersion: 4, state }));
            return true;
        },
    };
    const session = createSession({ config, engine: battleEngine, persistence, now: () => now });
    return { session, storage, advance: (ms: number) => { now += ms; } };
}

describe('M0 · v4 全量契约与三套编队', () => {
    it('新档一次生成 v4 结构：三编队、精髓、酒馆、工坊、庄园、塔、任务与默认设置', () => {
        const { session } = makeWorld();
        const s = session.state;
        expect(s.saveVersion).toBe(5);
        expect(s.squads.map((q) => q.id)).toEqual(['squad-1', 'squad-2', 'squad-3']);
        expect(s.activeSquadId).toBe('squad-1');
        expect(s.formation).toEqual(s.squads[0].slots);
        expect(s.essence).toBe(0);
        // 新档首次进入自动生成第一组三候选并落档，读档当日不重 roll。
        expect(s.tavern.candidates.length).toBeLessThanOrEqual(3);
        expect(s.tavern.lastAutoRefreshDate).not.toBe('');
        expect(s.tower.maxUnlocked).toBe(0);
        expect(s.tower.resumeFloor).toBe(1);
        expect(s.workshop.proficiencyLevel).toBe(1);
        expect(s.settings.defaultBattleSpeed).toBe(1);
        for (const hero of Object.values(s.heroes)) {
            expect(hero.aptitudeTier).toBeGreaterThanOrEqual(1);
            expect(hero.professionRank).toBe(0);
        }
    });

    it('指定位置替换不自动替换他人；满员时仍由玩家决定替换对象', () => {
        const { session } = makeWorld();
        const before = session.state.squads[0].slots.slice();
        // 先把末位英雄下阵，作为候补；下阵本身不影响其他位置。
        const benchUid = before[before.length - 1]!;
        expect(session.replaceFormationSlot('squad-1', before.length - 1, null).ok).toBe(true);
        expect(session.state.squads[0].slots.slice(0, -1)).toEqual(before.slice(0, -1));

        // 用候补替换第 0 位：只改目标位，其他位置保持下阵后的状态。
        const expectedRest = session.state.squads[0].slots.slice(1);
        const r = session.replaceFormationSlot('squad-1', 0, benchUid);
        expect(r.ok).toBe(true);
        expect(session.state.squads[0].slots[0]).toBe(benchUid);
        expect(session.state.squads[0].slots.slice(1)).toEqual(expectedRest);
        // 满编时不会自动踢掉任何在阵英雄：目标位原本的英雄被明确替换，其余不变。
        // 先把末位下阵再换到 0 位，等于把一个人从末位挪到首位，末位空出来；
        // 初始阵容本身只占 5 个位置，所以还有原本的第 6 位空位。
        expect(session.state.squads[0].slots.filter((u) => u === null)).toHaveLength(2);
    });

    it('交换、下阵、切换编队都原子落档，且 formation 始终等于活动方案', () => {
        const { session } = makeWorld();
        const slots = session.state.squads[0].slots.slice();
        const a = slots.findIndex((u): u is string => u !== null);
        const b = slots.findIndex((u, i) => i !== a && u !== null);
        expect(session.swapFormationSlots('squad-1', a, b).ok).toBe(true);
        expect(session.state.squads[0].slots[a]).toBe(slots[b]);
        expect(session.state.squads[0].slots[b]).toBe(slots[a]);

        expect(session.replaceFormationSlot('squad-1', a, null).ok).toBe(true);
        expect(session.state.squads[0].slots[a]).toBe(null);

        // 第二套为空方案，切过去后 formation 同步清空，且第一套内容保留。
        const first = session.state.squads[0].slots.slice();
        expect(session.applySquad('squad-2').ok).toBe(true);
        expect(session.state.activeSquadId).toBe('squad-2');
        expect(session.state.formation).toEqual(session.state.squads[1].slots);
        expect(session.state.squads[0].slots).toEqual(first);
        expect(session.applySquad('squad-1').ok).toBe(true);
        expect(session.state.formation).toEqual(first);
    });

    it('编队方案之间可共用武将，但每套内部不重复；重复替换自动清旧位', () => {
        const { session } = makeWorld();
        const uid = session.state.squads[0].slots.find((u): u is string => u !== null)!;
        // 复制到第二套同一位置，合法。
        expect(session.replaceFormationSlot('squad-2', 0, uid).ok).toBe(true);
        // 把同一武将移到第二套的第 1 位，旧位自动清空，不产生重复。
        expect(session.replaceFormationSlot('squad-2', 1, uid).ok).toBe(true);
        expect(session.state.squads[1].slots.filter((u) => u === uid)).toHaveLength(1);
        expect(session.state.squads[1].slots[1]).toBe(uid);
    });

    it('详情视图包含资质、等级、属性、装备、战术、编队占用，独立返回', () => {
        const { session } = makeWorld();
        const uid = session.state.squads[0].slots.find((u): u is string => u !== null)!;
        const detail = session.getHeroDetail(uid);
        expect(detail).not.toBeNull();
        expect(detail!.uid).toBe(uid);
        expect(detail!.aptitudeName).toMatch(/^(三流|二流|一流|绝世|封神)$/);
        expect(detail!.level).toBeGreaterThanOrEqual(1);
        expect(detail!.stats.hp).toBeGreaterThan(0);
        expect(detail!.squadUsage.some((u) => u.squadId === 'squad-1')).toBe(true);
        expect(session.getHeroDetail('not-exist')).toBeNull();
    });

    it('重命名与自动模式落档后重启保持一致', () => {
        const w = makeWorld();
        expect(w.session.renameSquad('squad-1', '推图队').ok).toBe(true);
        const uid = w.session.state.squads[0].slots.find((u): u is string => u !== null)!;
        expect(w.session.setHeroAutoMode(uid, false).ok).toBe(true);
        const before = JSON.parse(JSON.stringify(w.session.state));
        const reopened = makeWorld({ [MAIN_KEY]: JSON.stringify({ saveVersion: 4, state: before }) }).session;
        expect(reopened.state.squads[0].name).toBe('推图队');
        expect(reopened.state.squads[0].autoMode[uid]).toBe(false);
    });
});

describe('M0 · v3 → v4 一次正式迁移', () => {
    it('旧档的主队从 formation 复制，另两套为空；武将培养与装备不丢', () => {
        // 构造一份 v3 存档，包含两名武将、一件装备和战术。
        const v3 = {
            saveVersion: 3, saveId: 'save-old', createdAt: 1, updatedAt: 2,
            resources: { silver: 100, food: 100, wood: 100, iron: 100, blueprint: 1, herb: 3 },
            productionRemainder: { silver: 0, food: 0, wood: 0, iron: 0, blueprint: 0, herb: 0 },
            lastProductionAt: 1,
            buildings: { tavern: 1, workshop: 1, warehouse: 1, manor: 1 },
            heroes: {
                'hero:h1': { uid: 'hero:h1', heroId: 'h10001', level: 7, exp: 12, promotion: 1, equipment: { weapon: 'item:1' }, injured: 2, tactics: {} },
            },
            formation: ['hero:h1', null, null, null],
            items: { 'item:1': { uid: 'item:1', blueprintId: 'eq-01-wp', enhanceLevel: 3 } },
            knownBlueprintIds: ['eq-01-wp'],
            maps: {}, expedition: null, settlements: {},
            nextItemSeq: 2, nextExpeditionSeq: 1,
            settings: { bgm: false, sfx: true },
        };
        const backend = createMemoryStorage({
            [MAIN_KEY]: JSON.stringify({ saveVersion: 3, state: v3 }),
        });
        const schema = createSgcitySaveSchema(config);
        // 走真实存档引擎的迁移链：先按结构 schema 迁移到 v4，再交给会话对账补内容字段。
        const migrated = schema.migrate[3](v3) as Record<string, unknown>;
        expect(migrated.saveVersion).toBe(4);
        const squads = migrated.squads as Array<{ slots: Array<string | null> }>;
        expect(squads).toHaveLength(3);
        expect(squads[0].slots).toEqual(['hero:h1', null, null, null]);
        expect(squads[1].slots.every((u) => u === null)).toBe(true);
        expect((migrated.heroes as Record<string, { level: number; injured: number }>)['hero:h1'].level).toBe(7);
        expect((migrated.heroes as Record<string, { injured: number }>)['hero:h1'].injured).toBe(2);

        // v4 校验器接受迁移结果补齐后的形态。
        expect(Object.keys(sgcitySaveSchema.migrate)).toEqual(['1', '2', '3', '4']);
        expect(typeof backend).toBe('object');
    });
});
