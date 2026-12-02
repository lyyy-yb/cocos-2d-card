/**
 * 集成评审补的测试：存档引擎 × 领域存档描述 × 平台存储接起来之后的行为。
 *
 * 两类问题单线测试覆盖不到：
 * - 存档引擎的单测用玩具状态，不知道“存档引用了对不上的内容”这种真实故障；
 * - 领域测试用内存替身当持久化，从不经过真实的主档 / 备份槽。
 */
import { describe, expect, it } from 'vitest';
import type { StorageBackend } from '../assets/scripts/standalone/contract/storage';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import {
    SaveUnrecoverableError,
    SaveWriteError,
    createSgcitySaveSchema,
    createSession,
    sgcitySaveSchema,
} from '../assets/scripts/standalone/domain';
import type { GameState } from '../assets/scripts/standalone/domain';
import { createSaveStore } from '../assets/scripts/standalone/save';
import { asLinearExpedition, config, expectOk, newWorld, reopen } from './sg-testkit';

const MAIN = 'sgcity.save.main';
const BACKUP = 'sgcity.save.backup';

function envelope(state: unknown): string {
    return JSON.stringify({ saveVersion: 1, state });
}

/** 可注入故障的存储：failKey 上的写入抛异常，模拟缓存写满。 */
function faulty(base: StorageBackend): StorageBackend & { failKey: string | null } {
    const f: StorageBackend & { failKey: string | null } = {
        failKey: null,
        get: (k) => base.get(k),
        remove: (k) => base.remove(k),
        set: (k, v) => {
            if (f.failKey === k) throw new Error('exceed storage quota');
            base.set(k, v);
        },
    };
    return f;
}

describe('集成 · 存档引擎 × 领域存档描述', () => {
    it('从备份恢复后的第一次保存不会用坏主档冲掉备份（评审修复的回归）', () => {
        const w = newWorld();
        const good = w.storage.get(MAIN)!;
        // 主档损坏，备份里是上一次的好档
        w.storage.set(BACKUP, good);
        w.storage.set(MAIN, '{"saveVersion":1,"state":{"broken":');
        expect(w.storage.get(BACKUP)).toBe(good);

        const f = faulty(w.storage);
        const store = createSaveStore(f, createSgcitySaveSchema(config));
        const loaded = store.load();
        expect(loaded.ok && loaded.source === 'backup').toBe(true);

        // 恢复后存一次，但这次主档写入失败：备份必须原样还在
        f.failKey = MAIN;
        const state = loaded.ok ? loaded.state : (undefined as never);
        expect(store.save({ ...state, resources: { ...state.resources, silver: 7 } })).toBe(false);
        f.failKey = null;
        expect(w.storage.get(BACKUP)).toBe(good);
        const again = store.load();
        expect(again.ok && again.source === 'backup').toBe(true);
    });

    it('从备份恢复后保存成功：主档是新状态，备份是上一个好档', () => {
        const w = newWorld();
        const good = w.storage.get(MAIN)!;
        w.storage.set(BACKUP, good);
        w.storage.set(MAIN, 'not json');
        const store = createSaveStore(w.storage, createSgcitySaveSchema(config));
        const loaded = store.load();
        if (!loaded.ok) throw new Error('应从备份恢复');
        const next: GameState = JSON.parse(JSON.stringify(loaded.state));
        next.resources.silver = 7;
        expect(store.save(next)).toBe(true);
        expect(w.storage.get(BACKUP)).toBe(good);
        expect(JSON.parse(w.storage.get(MAIN)!).state.resources.silver).toBe(7);
    });

    it('主档引用了表里已不存在的英雄：自动回退备份，而不是把坏档交给启动流程', () => {
        const w = newWorld();
        const good = w.storage.get(MAIN)!;
        const stale = JSON.parse(good);
        stale.state.heroes['hero:removed-in-update'] = { uid: 'hero:removed-in-update', heroId: 'gone', level: 1, exp: 0, promotion: 0, equipment: {} };
        w.storage.set(MAIN, JSON.stringify(stale));
        w.storage.set(BACKUP, good);

        const plain = createSaveStore(w.storage, sgcitySaveSchema).load();
        expect(plain.ok && plain.source === 'main').toBe(true);
        expect(() => createSession({ config, engine: { createSession: () => { throw new Error('不该到这里'); }, simulate: () => { throw new Error('不该到这里'); } },
            persistence: createSaveStore(w.storage, sgcitySaveSchema), now: w.now })).toThrow(SaveUnrecoverableError);

        const withConfig = createSaveStore(w.storage, createSgcitySaveSchema(config)).load();
        expect(withConfig.ok && withConfig.source === 'backup').toBe(true);
        const session = createSession({ config, engine: { createSession: () => { throw new Error('不该到这里'); }, simulate: () => { throw new Error('不该到这里'); } },
            persistence: createSaveStore(w.storage, createSgcitySaveSchema(config)), now: w.now });
        expect(session.loadInfo.source).toBe('backup');
        expect(Object.keys(session.state.heroes)).toHaveLength(config.balance.initialHeroIds.length);
    });

    it('两槽都坏：抛可识别的 SaveUnrecoverableError，且不覆盖存储里的任何东西', () => {
        const storage = createMemoryStorage({ [MAIN]: 'garbage', [BACKUP]: '{"saveVersion":1,"state":{}}' });
        let caught: unknown;
        try {
            createSession({ config, engine: { createSession: () => { throw new Error('不该到这里'); }, simulate: () => { throw new Error('不该到这里'); } },
                persistence: createSaveStore(storage, createSgcitySaveSchema(config)), now: () => 0 });
        } catch (e) {
            caught = e;
        }
        expect(caught).toBeInstanceOf(SaveUnrecoverableError);
        expect((caught as SaveUnrecoverableError).code).toBe('SAVE_UNRECOVERABLE');
        expect(storage.dump()).toEqual({ [MAIN]: 'garbage', [BACKUP]: '{"saveVersion":1,"state":{}}' });
    });

    it('空档但存储写不进去：抛 SaveWriteError', () => {
        const storage = faulty(createMemoryStorage());
        storage.failKey = MAIN;
        let caught: unknown;
        try {
            createSession({ config, engine: { createSession: () => { throw new Error('不该到这里'); }, simulate: () => { throw new Error('不该到这里'); } },
                persistence: createSaveStore(storage, createSgcitySaveSchema(config)), now: () => 0 });
        } catch (e) {
            caught = e;
        }
        expect(caught).toBeInstanceOf(SaveWriteError);
    });

    it('整条链重启不丢：玩几步后用同一份存储重开，状态深相等', () => {
        const w = newWorld();
        expectOk(w.session.collectProduction(), '收菜');
        expectOk(w.session.startExpedition('map-01'), '进入');
        asLinearExpedition(w);
        expectOk(w.session.advanceNode(), '推进');
        expectOk(w.session.retreat(), '撤退');
        expectOk(w.session.setSetting('bgm', false), '设置');
        const reopened = reopen(w);
        expect(reopened.state).toEqual(w.session.state);
        expect(reopened.loadInfo).toEqual({ source: 'main' });
    });
});
