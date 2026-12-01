import { describe, expect, it } from 'vitest';
import { createSaveStore } from '../assets/scripts/standalone/save/index';
import type { SaveSchema } from '../assets/scripts/standalone/save/index';
import { ToyV3, makeFaultyBackend, toySchemaV3, toyValidate, v1ToV2 } from './sg-save-fixtures';

const STATE_A: ToyV3 = { level: 3, tags: ['甲'], note: '一' };
const STATE_B: ToyV3 = { level: 9, tags: ['乙', '丙'], note: '二' };

function dump(backend: { store: Map<string, string> }): string {
    return JSON.stringify(Object.fromEntries(backend.store));
}

describe('sgcity 存档引擎', () => {
    it('掉电模拟：写入过程的每个中间态都能给出完整可用的存档或明确 unrecoverable', () => {
        const schema = toySchemaV3();
        const base = makeFaultyBackend();
        const first = createSaveStore(base, schema);
        expect(first.save(STATE_A)).toBe(true);
        for (const fault of ['throw', 'partial'] as const) {
            for (let at = 1; at <= 2; at++) {
                const backend = makeFaultyBackend(Object.fromEntries(base.store));
                backend.snapshots.length = 0;
                const store = createSaveStore(backend, schema);
                backend.faults.set(at, fault);
                expect(store.save(STATE_B)).toBe(false);
                expect(backend.snapshots.length).toBeGreaterThan(0);
                for (const snapshot of backend.snapshots) {
                    const probe = createSaveStore(makeFaultyBackend(snapshot), schema);
                    const outcome = probe.load();
                    if (outcome.ok) {
                        expect(toyValidate(outcome.state)).toBe(true);
                        expect([STATE_A, STATE_B]).toContainEqual(outcome.state);
                    } else {
                        expect(outcome.reason).toBe('unrecoverable');
                    }
                }
            }
        }
    });

    it('从未存过时返回 empty，存过但两个槽都坏时返回 unrecoverable 且不写默认档', () => {
        const schema = toySchemaV3();
        const empty = createSaveStore(makeFaultyBackend(), schema);
        const emptyOutcome = empty.load();
        expect(emptyOutcome.ok).toBe(false);
        expect(emptyOutcome.ok === false ? emptyOutcome.reason : '').toBe('empty');

        const broken = makeFaultyBackend({
            'sgcity.save.main': '{坏掉',
            'sgcity.save.backup': '也坏',
        });
        const store = createSaveStore(broken, schema);
        const outcome = store.load();
        expect(outcome.ok).toBe(false);
        expect(outcome.ok === false ? outcome.reason : '').toBe('unrecoverable');
        expect(broken.store.get('sgcity.save.main')).toBe('{坏掉');
        expect(broken.store.get('sgcity.save.backup')).toBe('也坏');
    });

    it('主档坏掉时回退备份，并把 source 标成 backup', () => {
        const schema = toySchemaV3();
        const backend = makeFaultyBackend();
        const store = createSaveStore(backend, schema);
        expect(store.save(STATE_A)).toBe(true);
        expect(store.save(STATE_B)).toBe(true);
        backend.store.set('sgcity.save.main', '{坏掉');
        const outcome = store.load();
        expect(outcome.ok).toBe(true);
        expect(outcome.ok && outcome.source).toBe('backup');
        expect(outcome.ok && outcome.state).toEqual(STATE_A);
    });

    it('迁移：v1 存档经 1→2→3 之后，与直接用 v3 新建并做同样操作的结果深相等', () => {
        const schema = toySchemaV3();
        const backend = makeFaultyBackend({
            'sgcity.save.main': JSON.stringify({ saveVersion: 1, state: { level: 7, legacyName: '张三' } }),
        });
        const store = createSaveStore(backend, schema);
        const outcome = store.load();
        expect(outcome.ok).toBe(true);
        expect(outcome.ok ? outcome.migratedFrom : 0).toBe(1);
        // 直接用 v3 新建并做同样操作的结果
        const fresh: ToyV3 = { level: 7, tags: ['张三'], note: '' };
        expect(outcome.ok && outcome.state).toEqual(fresh);
    });

    it('缺某一版迁移时 load 失败，存储内容原样保留', () => {
        const broken: SaveSchema<ToyV3> = {
            saveVersion: 3,
            validate: toyValidate,
            migrate: { 1: v1ToV2 },
        };
        const raw = JSON.stringify({ saveVersion: 1, state: { level: 7, legacyName: '张三' } });
        const backend = makeFaultyBackend({ 'sgcity.save.main': raw });
        const store = createSaveStore(backend, broken);
        const outcome = store.load();
        expect(outcome.ok).toBe(false);
        expect(outcome.ok === false ? outcome.reason : '').toBe('unrecoverable');
        expect(backend.store.get('sgcity.save.main')).toBe(raw);
        expect(backend.store.has('sgcity.save.backup')).toBe(false);
    });

    it('存档版本高于引擎时不降级读', () => {
        const schema = toySchemaV3();
        const backend = makeFaultyBackend({
            'sgcity.save.main': JSON.stringify({ saveVersion: 9, state: { level: 1, tags: [], note: '' } }),
        });
        const store = createSaveStore(backend, schema);
        const outcome = store.load();
        expect(outcome.ok).toBe(false);
        expect(outcome.ok === false ? outcome.reason : '').toBe('unrecoverable');
    });

    it('存储超限：save 返回 false，旧档仍然完整可用', () => {
        const schema = toySchemaV3();
        const backend = makeFaultyBackend();
        const store = createSaveStore(backend, schema);
        expect(store.save(STATE_A)).toBe(true);
        const before = dump(backend);
        backend.faults.set(backend.writeCount + 1, 'throw');
        expect(store.save(STATE_B)).toBe(false);
        expect(dump(backend)).toBe(before);

        backend.faults.clear();
        backend.faults.set(backend.writeCount + 2, 'throw');
        expect(store.save(STATE_B)).toBe(false);
        const outcome = store.load();
        expect(outcome.ok).toBe(true);
        expect(outcome.ok && outcome.state).toEqual(STATE_A);
    });

    it('非法状态：save 返回 false 且一个字节都不写', () => {
        const schema = toySchemaV3();
        const backend = makeFaultyBackend();
        const store = createSaveStore(backend, schema);
        expect(store.save({ level: -1, tags: [], note: '' })).toBe(false);
        expect(backend.store.size).toBe(0);
        expect(backend.snapshots.length).toBe(0);

        expect(store.save(STATE_A)).toBe(true);
        const before = dump(backend);
        expect(store.save({ level: 5, tags: [1 as unknown as string], note: '' })).toBe(false);
        expect(dump(backend)).toBe(before);
        const outcome = store.load();
        expect(outcome.ok && outcome.state).toEqual(STATE_A);
    });

    it('正常读写：保存后读回同一份状态，读到的是主档', () => {
        const schema = toySchemaV3();
        const backend = makeFaultyBackend();
        const store = createSaveStore(backend, schema);
        expect(store.save(STATE_A)).toBe(true);
        const outcome = store.load();
        expect(outcome.ok).toBe(true);
        expect(outcome.ok && outcome.source).toBe('main');
        expect(outcome.ok && outcome.state).toEqual(STATE_A);
        expect(outcome.ok ? outcome.migratedFrom : 0).toBeUndefined();
    });
});
