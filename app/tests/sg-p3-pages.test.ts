/**
 * P3 门禁：装备详情读模型、仓库读模型、庄园读模型与存档管理命令。
 */
import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { createSaveStore, DEFAULT_BACKUP_KEY, DEFAULT_MAIN_KEY } from '../assets/scripts/standalone/save';
import { createSgcitySaveSchema, createSession } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { config } from './sg-testkit';

function makeWorld(nowValue = 1764547200000) {
    let now = nowValue;
    const storage = createMemoryStorage();
    const persistence = createSaveStore(storage, createSgcitySaveSchema(config));
    const session = createSession({ config, engine: battleEngine, persistence, now: () => now });
    return { session, storage, persistence, advance(ms: number) { now += ms; } };
}

function forgeOne(world: ReturnType<typeof makeWorld>): string {
    const raw = JSON.parse(world.storage.get(DEFAULT_MAIN_KEY)!) as any;
    raw.state.knownBlueprintIds = ['eq-01-wp'];
    raw.state.maps['map-01'].firstCleared = true;
    raw.state.resources.silver = 9999;
    raw.state.resources.iron = 9999;
    world.storage.set(DEFAULT_MAIN_KEY, JSON.stringify(raw));
    // session 持有冻结状态；用公开命令打造需要先有蓝图，这里重新开会话。
    const session = createSession({
        config, engine: battleEngine,
        persistence: createSaveStore(world.storage, createSgcitySaveSchema(config)),
        now: () => 1764547200000,
    });
    const r = session.forge('eq-01-wp');
    expect(r.ok).toBe(true);
    return r.ok ? r.value.uid : '';
}

describe('P3 · 装备详情', () => {
    it('详情给出真实词条、取值范围、强化进度与来源', () => {
        const w = makeWorld();
        const uid = forgeOne(w);
        const session = createSession({
            config, engine: battleEngine,
            persistence: createSaveStore(w.storage, createSgcitySaveSchema(config)),
            now: () => 1764547200000,
        });
        const detail = session.getEquipmentDetail(uid)!;
        expect(detail).toBeTruthy();
        expect(detail.itemUid).toBe(uid);
        expect(detail.maxEnhanceLevel).toBe(20);
        expect(detail.affixes).toHaveLength(2);
        expect(detail.affixes[0].range).toMatch(/\d+～\d+/);
        expect(detail.affixRange.max).toBeGreaterThan(detail.affixRange.min);
        expect(detail.source).toContain('涿郡');
        expect(session.getEquipmentDetail('missing')).toBeNull();
    });
});

describe('P3 · 仓库与庄园', () => {
    it('仓库逐资源给出数量、容量、来源与用途，图纸残页显示名正确', () => {
        const w = makeWorld();
        const rows = w.session.getWarehouseView();
        expect(rows.length).toBeGreaterThanOrEqual(5);
        const blueprint = rows.find((r) => r.id === 'blueprint')!;
        expect(blueprint.name).toBe('图纸残页');
        expect(blueprint.capacity).toBeGreaterThan(0);
        expect(blueprint.source).toContain('蓝图');
    });

    it('庄园读模型覆盖四条生产线与草药保障线，工人上限随等级变化', () => {
        const w = makeWorld();
        const view = w.session.getManorView();
        expect(view.lines.map((l) => l.key)).toEqual(['food', 'silver', 'wood', 'iron', 'herb']);
        expect(view.maxWorkers).toBe(2);
        expect(view.lines.find((l) => l.key === 'herb')!.guarantee).toBe(true);
        expect(view.lines.find((l) => l.key === 'herb')!.workers).toBe(0);
        expect(view.offlineCapSeconds).toBeGreaterThan(0);
    });
});

describe('P3 · 存档管理', () => {
    it('导出信封带校验和，解析摘要不暴露内部状态', () => {
        const w = makeWorld();
        const text = w.session.exportSaveText();
        const parsed = JSON.parse(text);
        expect(parsed.saveVersion).toBe(5);
        expect(parsed.meta.checksum).toMatch(/^[0-9a-f]+$/);
        const preview = w.session.previewImportSave(text);
        expect(preview.ok).toBe(true);
        if (preview.ok) {
            expect(preview.value.heroCount).toBeGreaterThan(0);
            expect((preview.value as any)._state).toBeUndefined();
        }
    });

    it('导入失败时当前档不变；成功导入先备份当前档', () => {
        const w = makeWorld();
        const before = JSON.stringify(w.session.state);
        const bad = w.session.importSave('not-json');
        expect(bad.ok).toBe(false);
        expect(JSON.stringify(w.session.state)).toBe(before);
        const text = w.session.exportSaveText();
        const r = w.session.importSave(text);
        expect(r.ok).toBe(true);
        expect(w.storage.get(DEFAULT_BACKUP_KEY)).toBeTruthy();
    });

    it('恢复备份与安全重开都保留备份，重开后是新档', () => {
        const w = makeWorld();
        const text = w.session.exportSaveText();
        expect(w.session.importSave(text).ok).toBe(true);
        expect(w.session.getBackupPreview()).toBeTruthy();
        expect(w.session.restoreBackup().ok).toBe(true);
        expect(w.session.restartGame().ok).toBe(true);
        expect(Object.keys(w.session.state.heroes).length).toBe(config.balance.initialHeroIds.length);
        expect(w.session.state.quests.completed).toEqual([]);
        expect(w.storage.get(DEFAULT_BACKUP_KEY)).toBeTruthy();
    });

    it('预览导入迁移旧版本只返回摘要，不覆盖当前档', () => {
        const w = makeWorld();
        const raw = JSON.parse(w.session.exportSaveText());
        raw.saveVersion = 3;
        delete raw.state.squads;
        delete raw.meta;
        const preview = w.session.previewImportSave(JSON.stringify(raw));
        expect(preview.ok).toBe(true);
        if (preview.ok) expect(preview.value.migratedFrom).toBe(3);
        expect(w.session.state.saveVersion).toBe(5);
    });
});
