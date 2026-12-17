import { describe, expect, it } from 'vitest';
import { createSession, createSgcitySaveSchema } from '../assets/scripts/standalone/domain';
import type { GameState } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { createSaveStore } from '../assets/scripts/standalone/save';
import { config, expectOk, newWorld, reopen } from './sg-testkit';

const MAIN = 'sgcity.save.main';

function afterBoss(edit?: (state: GameState) => void) {
    const world = newWorld();
    expectOk(world.session.startExpedition('map-01'), '出征');
    const envelope = JSON.parse(world.storage.get(MAIN)!);
    Object.assign(envelope.state.expedition, {
        pos: { x: 8, y: 0 }, objectiveDone: true, clearedCells: ['8,0'],
        carried: { silver: 330, wood: 19, iron: 3, ingredient: 2, food: 3 },
        secured: { silver: 40 }, rations: 7, load: 52,
    });
    edit?.(envelope.state);
    world.storage.set(MAIN, JSON.stringify(envelope));
    world.session = reopen(world);
    return world;
}

describe('A · 带奖励回城', () => {
    it('战后重开，携带和粮草只入库一次，不重复发已入库物资', () => {
        const world = afterBoss();
        const s = world.session;
        const before = s.state.resources;
        const preview = expectOk(s.previewRewardReturn(), '战后重开预览');
        const receipt = expectOk(s.returnWithRewards(preview), '战后按钮');
        expect(receipt).toEqual(preview);
        expect(receipt.gained).toEqual({ silver: 330, wood: 19, iron: 3, food: 12 });
        expect(s.returnWithRewards(preview).ok).toBe(false);
        expect(reopen(world).returnWithRewards(preview).ok).toBe(false);
        expect(s.state.resources.silver - before.silver).toBe(330);
        expect(s.state.resources.wood - before.wood).toBe(19);
        expect(s.state.resources.iron - before.iron).toBe(3);
        expect(s.state.resources.food - before.food).toBe(12);
        expect(reopen(world).state.resources).toEqual(s.state.resources);
    });

    it('满仓先预览，可取消；库存变化后必须重新确认', () => {
        const world = afterBoss((st) => { st.resources.silver = 4490; st.resources.food = 219; });
        const s = world.session;
        const initial = world.storage.dump();
        const preview = expectOk(s.previewRewardReturn(), '空间不足');
        expect(preview.gained).toEqual({ silver: 10, food: 1, wood: 19, iron: 3 });
        expect(preview.overflow).toEqual({ silver: 320, food: 11 });
        expect(world.storage.dump()).toEqual(initial);
        world.advanceClock(3600000);
        expectOk(s.collectProduction(), '预览后收菜');
        expect(s.returnWithRewards(preview).ok).toBe(false);
        const fresh = expectOk(s.previewRewardReturn(), '新预览');
        expect(fresh.overflow).toEqual({ silver: 330, food: 12 });
        expectOk(s.returnWithRewards(fresh), '确认舍弃溢出');
        expect(s.state.resources.silver).toBe(4500);
        expect(s.state.resources.food).toBe(220);
    });

    it('保存失败不发奖不结束，恢复后可重试', () => {
        const world = afterBoss();
        const s = world.session;
        const before = s.state;
        const preview = expectOk(s.previewRewardReturn(), '预览');
        const write = world.storage.set;
        world.storage.set = (key, value) => {
            if (key === MAIN) throw new Error('模拟写满');
            write(key, value);
        };
        expect(s.returnWithRewards(preview)).toMatchObject({ ok: false, code: 'PERSISTENCE_FAILED' });
        expect(s.state).toEqual(before);
        world.storage.set = write;
        expectOk(s.returnWithRewards(preview), '重试');
        expect(reopen(world).state.resources.silver).toBe(before.resources.silver + 330);
    });

    it('历史首通、当前待战或待选事件都不能直接领奖', () => {
        const preview = expectOk(afterBoss().session.previewRewardReturn(), '另一场预览');
        for (const pending of [
            { objectiveDone: false }, { pendingNodeId: 'n07', pendingSettlementKey: 'pending' },
            { pendingEventId: config.events[0].id },
        ]) {
            const { session } = afterBoss((st) => {
                st.maps['map-01'].firstCleared = true;
                Object.assign(st.expedition!, pending);
            });
            expect(session.state.expedition).toBeTruthy();
            expect(session.previewRewardReturn().ok).toBe(false);
            expect(session.returnWithRewards(preview).ok).toBe(false);
        }
    });

    it('主目标后继续探索遇到全队重伤，强制回城仍丢弃携带', () => {
        const s = afterBoss((st) => Object.assign(st.expedition!, {
            pendingNodeId: 'n07', pendingSettlementKey: 'loss', pendingGridCell: '8,0',
        })).session;
        const before = s.state.resources.silver;
        expectOk(s.settleBattle('loss', {
            outcome: 'lose', ticks: 30, rounds: 1, allyAlive: 0, allyHpPermille: 0, checksum: 1,
            downedAtEnd: s.state.formation.filter((uid): uid is string => !!uid),
        }, []), '全队重伤');
        expect(s.state.expedition).toBeNull();
        expect(s.state.resources.silver).toBe(before);
        expect(s.previewRewardReturn().ok).toBe(false);
    });

    it('主动撤退仍会放弃携带，回城卷轴仍收一银，断粮仍强制回城', () => {
        const retreat = afterBoss().session;
        const silver = retreat.state.resources.silver;
        expectOk(retreat.retreat(), '非入口撤退');
        expect(retreat.state.resources.silver).toBe(silver);
        const scroll = afterBoss().session;
        expectOk(scroll.useScroll(), '使用卷轴');
        expect(scroll.state.resources.silver).toBe(silver + 329);
        const forced = afterBoss((st) => Object.assign(st.expedition!, {
            pos: { x: 0, y: 11 }, rations: 0, stepsAfterEmpty: config.balance.rationGraceSteps,
        })).session;
        expect(expectOk(forced.moveTo(1, 11), '耗尽粮草').forcedReturn).toBe('ration');
        expect(forced.state.expedition).toBeNull();
        expect(forced.state.resources.silver).toBe(silver);
    });
});

describe('A · 采集只结算一次', () => {
    // 入口旁固定一格，避免随机布局与途中战斗掩盖重复发奖。
    it.each(['herb', 'chest', 'mine', 'forage', 'hidden'] as const)('%s 首采、重开、重访与新出征', (type) => {
        const world = newWorld();
        const map = config.maps[0];
        const grid = map.grid!;
        const slot = { x: 1, y: 11, type, exp: 0, reward: { wood: 2 },
            blueprintIds: ['eq-01-wp'], uniqueItemId: 'uq-march-bag' };
        const custom = { ...config, maps: [{ ...map, grid: { ...grid,
            cells: [...grid.cells.filter((c) => c.x !== 1 || c.y !== 11), slot] } }, ...config.maps.slice(1)] };
        const open = () => createSession({ config: custom, engine: battleEngine, now: world.now,
            persistence: createSaveStore(world.storage, createSgcitySaveSchema(custom)) });
        let s = open();
        for (let run = 0; run < 2; run += 1) {
            expectOk(s.startExpedition('map-01'), '出征');
            expectOk(s.moveTo(1, 11), '首采');
            expectOk(s.moveTo(1, 11), '原地重复命令');
            s = open();
            expectOk(s.moveTo(0, 11), '原路返回');
            expectOk(s.moveTo(1, 11), '重访');
            expect(s.state.expedition!.carried).toEqual({ wood: 2 });
            expect(s.state.expedition!.load).toBe(4);
            expect(s.state.expedition!.takenCells).toEqual(['1,11']);
            expect(s.state.knownBlueprintIds.filter((id) => id === 'eq-01-wp')).toHaveLength(1);
            expect(Object.values(s.state.items).filter((i) => i.blueprintId === 'uq-march-bag')).toHaveLength(1);
            expectOk(s.moveTo(0, 11), '返回入口');
            expectOk(s.retreat(), '回城');
        }
    });

    it('满载采集提示损失，丢弃物资后不能再次领取', () => {
        const world = afterBoss((st) => Object.assign(st.expedition!, {
            pos: { x: 1, y: 11 }, load: 60, carried: { wood: 30 },
        }));
        const s = world.session;
        expect(expectOk(s.moveTo(2, 11), '满载').uncollected).toEqual({ herb: 1 });
        expectOk(s.dropItem('wood', 1), '腾出空间');
        expectOk(s.moveTo(1, 11), '往返');
        expectOk(s.moveTo(2, 11), '重访');
        expect(s.state.expedition!.carried!.herb).toBeUndefined();
    });

    it('涿郡同一个草药格往返三次，中间重开，走回入口后库存只加一', () => {
        const world = newWorld();
        const s = world.session;
        expectOk(s.startExpedition('map-01'), '出征');
        for (let i = 0; i < 3; i += 1) {
            const session = i === 0 ? s : reopen(world);
            expectOk(session.moveTo(1, 11), '经过空格');
            expectOk(session.moveTo(2, 11), '采集');
            expect(session.state.expedition!.carried!.herb).toBe(1);
        }
        const session = reopen(world);
        expectOk(session.moveTo(0, 11), '回入口');
        expectOk(session.retreat(), '撤退');
        expect(session.state.resources.herb).toBe(4);
    });
});
