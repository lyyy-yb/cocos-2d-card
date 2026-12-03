/** 可测试版本整改 v1.3 阶段 A 的确定性用例：CA-01/CA-02/CA-02(save)/F-07b。 */
import { describe, expect, it } from 'vitest';
import * as io from 'node:fs';
import * as path from 'node:path';
import type { BattleInit, BattleSkillSpec, TimedCommand } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { createSaveStore } from '../assets/scripts/standalone/save';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { sgcitySaveSchema } from '../assets/scripts/standalone/domain/schema';
import { basicAttack, makeStats, makeUnit } from './sg-battle-fixtures';
import { newWorld } from './sg-testkit';
import { exportFileName } from '../assets/scripts/standalone/platform/export';
import { validateTermTable } from '../assets/scripts/standalone/data';

function manualNuke(): BattleSkillSpec {
    return {
        id: 'nuke', name: '重击', manual: true, energyCost: 0, cooldownTicks: 0,
        target: 'frontEnemy', effects: [{ type: 'damage', power: 300 }],
    };
}

function battle(heroExtras: Partial<import('../assets/scripts/standalone/contract/battle').BattleUnitSpec> = {}): BattleInit {
    const hero = { ...makeUnit('hero', 'ally', 0, '甲', makeStats(100000, 100, 0, 100), [basicAttack('pa', 100), manualNuke()]), ...heroExtras };
    return {
        seed: 1, maxTicks: 90,
        allies: [hero],
        enemies: [makeUnit('foe', 'enemy', 0, '敌', makeStats(100000, 0, 0, 100), [basicAttack('pa', 1)])],
    };
}

function eventsOf(run: { events: Array<{ type: string; data?: unknown }> }, type: string): unknown[] {
    return run.events.filter((e) => e.type === type).map((e) => e.data);
}

describe('CA-02 本场集火', () => {
    it('集火进入时间线并可用 simulate 复现；非法目标不改状态', () => {
        const init = battle();
        const cmd: TimedCommand = { kind: 'focus', uid: 'hero', targetUid: 'foe', tick: 0 };
        const run = battleEngine.simulate(init, [cmd]);
        expect(eventsOf(run, 'focus')).toEqual([{ uid: 'hero', targetUid: 'foe' }]);
        const replay = battleEngine.simulate(init, [cmd]);
        expect(run.summary.checksum).toBe(replay.summary.checksum);
        expect(eventsOf(replay, 'focus')).toEqual(eventsOf(run, 'focus'));

        const bad = battleEngine.simulate(init, [{ kind: 'focus', uid: 'hero', targetUid: 'hero', tick: 0 }]);
        expect(eventsOf(bad, 'focus')).toEqual([]);
        expect(bad.summary.checksum).toBe(battleEngine.simulate(init, []).summary.checksum);
    });

    it('HUD 读数来自运行时焦点，清除后回退由目标规则决定', () => {
        const session = battleEngine.createSession(battle());
        expect(session.command({ kind: 'focus', uid: 'hero', targetUid: 'foe' }).ok).toBe(true);
        expect(session.view().focusUid).toBe('foe');
        expect(session.command({ kind: 'focus', uid: 'hero', targetUid: null }).ok).toBe(true);
        expect(session.view().focusUid).toBeNull();
        expect(session.command({ kind: 'focus', uid: 'hero', targetUid: 'unknown' })).toEqual({ ok: false, reason: 'target' });
    });
});

describe('CA-01 战前自动/手动默认', () => {
    it('默认 false 只关主动技，普攻照常；战中 auto 覆盖', () => {
        const off = battleEngine.simulate(battle({
            autoModeDefault: false,
            tactics: { skills: { nuke: { mode: 'always' } } },
            startEnergy: 1000,
        }), []);
        expect(eventsOf(off, 'skill').filter((d) => (d as { skillId: string }).skillId === 'nuke')).toEqual([]);
        expect(eventsOf(off, 'attack').length).toBeGreaterThan(0);

        // auto=true 表示按战术规则自动放；没有写规则的手动技仍只由玩家释放，这是既有契约。
        const session = battleEngine.createSession(battle({
            autoModeDefault: false,
            tactics: { skills: { nuke: { mode: 'always' } } },
            startEnergy: 1000,
        }));
        expect(session.command({ uid: 'hero', skillId: 'nuke', auto: true }).ok).toBe(true);
        expect(session.view().units[0].manualOverride).toBe(false);
        let autoSeen = false;
        for (let i = 0; i < 90 && !session.over; i += 1) {
            for (const e of session.advance(1)) {
                if (e.type === 'skill' && (e.data as { skillId?: string }).skillId === 'nuke') autoSeen = true;
            }
        }
        expect(autoSeen).toBe(true);
    });
});

describe('CA-02 存档导入校验', () => {
    it('存在校验和但被篡改的文本被明确拒绝，且不覆盖当前档', () => {
        const { session } = newWorld();
        const text = session.exportSaveText();
        const parsed = JSON.parse(text);
        parsed.state.heroCountHack = 1;
        const preview = session.previewImportSave(JSON.stringify(parsed));
        expect(preview.ok).toBe(false);
        if (!preview.ok) expect(preview.message).toContain('checksum-mismatch');
        expect(session.state.heroCountHack).toBeUndefined();
    });

    it('没有校验和的旧导出文本仍可导入', () => {
        const { session } = newWorld();
        const parsed = JSON.parse(session.exportSaveText());
        delete parsed.meta;
        expect(session.previewImportSave(JSON.stringify(parsed)).ok).toBe(true);
    });
});

describe('F-07b 旧槽迁移', () => {
    it('旧档 equipment.seal 归入 trinket，旧战术补齐编队方案', () => {
        const { session, storage } = newWorld();
        const raw = JSON.parse(session.exportSaveText());
        const heroUid = Object.keys(raw.state.heroes)[0];
        raw.state.heroes[heroUid].equipment = { weapon: 'item:old', seal: 'item:seal' };
        raw.state.heroes[heroUid].tactics = { 'skill-h1-basic': { mode: 'off' } };
        raw.state.squads[0].tactics = {};
        raw.saveVersion = 4;
        delete raw.meta;
        storage.set('sgcity.save.main', JSON.stringify(raw));
        storage.set('sgcity.save.backup', JSON.stringify(raw));

        const store = createSaveStore(storage, sgcitySaveSchema);
        const loaded = store.load();
        expect(loaded.ok).toBe(true);
        if (!loaded.ok) return;
        expect(loaded.state.heroes[heroUid].equipment.seal).toBeUndefined();
        expect(loaded.state.heroes[heroUid].equipment.trinket).toBe('item:seal');
        expect(loaded.state.squads[0].tactics[heroUid]).toEqual({ 'skill-h1-basic': { mode: 'off' } });
        expect(loaded.migratedFrom).toBe(4);
    });
});

describe('CA-06 战中战术指令', () => {
    it('仅替换本场规则；进入时间线且复现一致；非法单位被拒', () => {
        const init = battle({ tactics: { nuke: { mode: 'off' } } });
        const cmd: TimedCommand = {
            kind: 'tactics', uid: 'hero', tick: 0,
            tactics: { skills: { nuke: { mode: 'always' } } },
        };
        const run = battleEngine.simulate(init, [cmd]);
        expect(eventsOf(run, 'tactics')).toEqual([{ uid: 'hero', count: 1 }]);
        expect(battleEngine.simulate(init, [cmd]).summary.checksum).toBe(run.summary.checksum);
        // 同一 init 未被污染：不带指令时仍是战前的 off 规则。
        expect(eventsOf(battleEngine.simulate(init, []), 'tactics')).toEqual([]);

        const session = battleEngine.createSession(init);
        expect(session.command({ kind: 'tactics', uid: 'foe', tactics: {} })).toEqual({ ok: false, reason: 'unknown-unit' });
        expect(session.command({ kind: 'tactics', uid: 'hero', tactics: {} })).toEqual({ ok: true });
    });
});

describe('设置与编队方案写入', () => {
    it('设置项持久化并影响读模型；battle-only 战术仍明确拒绝', () => {
        const { session } = newWorld();
        expect(session.setNumericSetting('mapSpeed', 4).ok).toBe(true);
        expect(session.setSetting('largeFont', true).ok).toBe(true);
        expect(session.state.settings.mapSpeed).toBe(4);
        expect(session.state.settings.largeFont).toBe(true);

        const squad = session.state.squads[0];
        const heroUid = squad.slots.find((uid): uid is string => !!uid)!;
        expect(session.setSquadTactics(squad.id, heroUid, {}, 'battle-only')).toMatchObject({
            ok: false, code: 'BATTLE_STATE_INVALID',
        });
        expect(session.setSquadTactics(squad.id, heroUid, {}, 'preset').ok).toBe(true);
        expect(session.getSquadPreview(squad.id)?.tacticsCount).toBeGreaterThanOrEqual(0);
    });
});

describe('F-12 导出文件名', () => {
    it('存档与诊断分开命名', () => {
        const now = Date.UTC(2026, 11, 3);
        expect(exportFileName('save', now)).toBe('sgcity-save-2026-12-03.txt');
        expect(exportFileName('diagnostic', now)).toBe('sgcity-diag-2026-12-03.txt');
    });
});

describe('F-15 术语映射表', () => {
    it('真实 term.json 校验通过，缺映射与孤儿子被拦截', () => {
        const raw = JSON.parse(io.readFileSync(path.resolve(__dirname, '../../shared-config/sgcity/term.json'), 'utf8'));
        const result = validateTermTable(raw, { quality: [0, 1, 2, 3, 4, 5], slot: ['weapon', 'helmet', 'armor', 'leggings', 'boots', 'mount', 'trinket'] });
        expect(result.ok).toBe(true);
        const broken = JSON.parse(JSON.stringify(raw));
        delete broken.categories.slot.trinket;
        expect(validateTermTable(broken).ok).toBe(true);
        expect(validateTermTable(broken, { slot: ['trinket'] }).ok).toBe(false);
        broken.categories.slot.extra = '额外';
        expect(validateTermTable(broken, { slot: ['trinket'] }).ok).toBe(false);
    });
});
