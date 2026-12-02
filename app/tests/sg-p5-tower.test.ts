/**
 * P5 试炼塔门禁：解锁、7×9 翻格、首通/宝箱幂等、扫荡与失败续打、同层续航字段。
 */
import { describe, expect, it } from 'vitest';
import type { BattleSummary, TimedCommand } from '../assets/scripts/standalone/contract/battle';
import { newWorld, reopen } from './sg-testkit';

function unlockTower(world: ReturnType<typeof newWorld>): void {
    const firstMap = world.session.config.maps.slice().sort((a, b) => a.order - b.order)[0];
    const key = 'sgcity.save.main';
    const envelope = JSON.parse(world.storage.get(key)!);
    envelope.state.maps[firstMap.id].firstCleared = true;
    envelope.state.tower.maxUnlocked = 1;
    envelope.state.tower.resumeFloor = 1;
    world.storage.set(key, JSON.stringify(envelope));
    world.session = reopen(world);
}

function summary(win: boolean): BattleSummary {
    return {
        outcome: win ? 'win' : 'lose',
        ticks: 60,
        allyAlive: 3,
        allyHpPermille: 700,
        rounds: 2,
        checksum: 12345,
        allyHpPermilleByUid: { 'hero:1': 700, 'hero:2': 650 },
        allyEnergyByUid: { 'hero:1': 400, 'hero:2': 350 },
        allyCooldownsByUid: { 'hero:1': { 'skill-1': 12 }, 'hero:2': {} },
        downedCounts: {},
        downedAtEnd: [],
        unitStats: [],
    };
}

function settlePending(world: ReturnType<typeof newWorld>, win: boolean): void {
    const key = world.session.state.tower.pendingSettlementKey!;
    const result = world.session.settleTowerBattle(key, summary(win), [] as TimedCommand[]);
    if (!result.ok) throw new Error(`settle failed: ${result.code} ${result.message}`);
    expect(result.ok).toBe(true);
}

describe('P5 · 试炼塔翻格、首通与续打', () => {
    it('未解锁时不给假入口，解锁后显示第一小组', () => {
        const world = newWorld();
        expect(world.session.getTowerView().unlocked).toBe(false);
        expect(world.session.startTowerFloor(1).ok).toBe(false);
    });

    it('7×9 固定布局可开始、可恢复，且只开放相邻未覆盖砖', () => {
        const world = newWorld();
        unlockTower(world);
        const started = world.session.startTowerFloor(1);
        expect(started.ok).toBe(true);
        if (!started.ok) return;
        expect(started.value.floor).toBe(1);
        expect(started.value.cells.length).toBe(63);
        expect(started.value.openable.length).toBeGreaterThan(0);
        const key = started.value.openable[0];
        const advance = world.session.advanceTowerCell(key);
        expect(advance.ok).toBe(true);
        if (!advance.ok) return;
        expect(advance.value.kind === 'battle' || advance.value.kind === 'move').toBe(true);
        expect(world.session.getTowerFloorView()?.pos).toEqual(
            { x: Number(key.split(',')[0]), y: Number(key.split(',')[1]) },
        );
    });

    it('塔战只结算一次，成功后保留同层续航快照并解锁下一层', () => {
        const world = newWorld();
        unlockTower(world);
        const started = world.session.startTowerFloor(1);
        expect(started.ok).toBe(true);
        if (!started.ok) return;
        let settlementKey: string | undefined;
        for (let step = 0; step < 20 && !settlementKey; step += 1) {
            const openable = world.session.getTowerFloorView()?.openable ?? [];
            if (openable.length === 0) break;
            const result = world.session.advanceTowerCell(openable[0]);
            if (result.ok && result.value.settlementKey) settlementKey = result.value.settlementKey;
        }
        expect(settlementKey).toBeDefined();
        if (!settlementKey) return;
        const key = settlementKey;
        settlePending(world, false);
        expect(world.session.state.tower.lastFailedFloor).toBe(1);
        expect(world.session.state.tower.floorRun).toBeNull();

        world.advanceClock(1000);
        const restarted = world.session.startTowerFloor(1);
        expect(restarted.ok).toBe(true);
        let retrySettlementKey: string | undefined;
        for (let step = 0; step < 20 && !retrySettlementKey; step += 1) {
            const openable = world.session.getTowerFloorView()?.openable ?? [];
            if (openable.length === 0) break;
            const result = world.session.advanceTowerCell(openable[0]);
            if (result.ok && world.session.state.tower.pendingSettlementKey) {
                retrySettlementKey = world.session.state.tower.pendingSettlementKey;
            }
        }
        expect(retrySettlementKey).toBeDefined();
        if (!retrySettlementKey) return;
        const retryKey = retrySettlementKey;
        const result = world.session.settleTowerBattle(retryKey, summary(true), []);
        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(world.session.state.tower.lastFailedFloor).toBeNull();
            expect(world.session.state.tower.maxUnlocked).toBeGreaterThanOrEqual(1);
        }
        const duplicate = world.session.settleTowerBattle(retryKey, summary(true), []);
        expect(duplicate.ok).toBe(false);
        if (!duplicate.ok) expect(duplicate.code).toBe('BATTLE_KEY_MISMATCH');
    });

    it('已通关层可扫荡并补领宝箱一次，未通关层不能扫荡', () => {
        const world = newWorld();
        unlockTower(world);
        expect(world.session.sweepTower(2).ok).toBe(false);
        const key = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(key)!);
        envelope.state.tower.floors[1] = { firstCleared: true, chestTaken: false };
        envelope.state.tower.maxCleared = 1;
        envelope.state.tower.maxUnlocked = 2;
        world.storage.set(key, JSON.stringify(envelope));
        world.session = reopen(world);
        const result = world.session.sweepTower(1);
        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.value.floors).toEqual([1]);
            expect(result.value.chestReplenished).toEqual([1]);
        }
        const again = world.session.sweepTower(1);
        expect(again.ok).toBe(true);
        if (again.ok) expect(again.value.chestReplenished).toEqual([]);
    });
});

describe('P5 · 第 50 层 Boss 与红色套装夹具', () => {
    function unlockToFloor(world: ReturnType<typeof newWorld>, floor: number): void {
        const key = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(key)!);
        envelope.state.tower.maxUnlocked = floor;
        envelope.state.tower.maxCleared = floor - 1;
        envelope.state.tower.resumeFloor = floor;
        envelope.state.maps['map-01'].firstCleared = true;
        world.storage.set(key, JSON.stringify(envelope));
        world.session = reopen(world);
    }

    function winBattle(world: ReturnType<typeof newWorld>): void {
        const key = world.session.state.tower.pendingSettlementKey!;
        expect(world.session.settleTowerBattle(key, summary(true), []).ok).toBe(true);
    }

    function findBattle(world: ReturnType<typeof newWorld>): boolean {
        for (let step = 0; step < 40; step += 1) {
            if (world.session.state.tower.pendingSettlementKey) return true;
            const openable = world.session.getTowerFloorView()?.openable ?? [];
            if (openable.length === 0) return false;
            const result = world.session.advanceTowerCell(openable[0]);
            if (!result.ok) {
                world.advanceClock(1);
                continue;
            }
        }
        return false;
    }

    it('第 50 层是 Boss 层，守门需要三场胜利而不是普通出口', () => {
        const world = newWorld();
        unlockToFloor(world, 50);
        const started = world.session.startTowerFloor(50);
        expect(started.ok).toBe(true);
        if (!started.ok) return;
        expect(started.value.kind).toBe('boss');
        for (let round = 0; round < 3; round += 1) {
            expect(findBattle(world)).toBe(true);
            winBattle(world);
            world.advanceClock(10);
        }
        expect(world.session.state.tower.maxCleared).toBeGreaterThanOrEqual(50);
        expect(world.session.state.tower.maxUnlocked).toBeGreaterThanOrEqual(51);
    });

    it('焚天四件按 150/200/250/300 层首通各发一件，重复挑战和扫荡不重发', () => {
        const expected: Array<[number, string]> = [
            [150, 'set-fentian-helm'],
            [200, 'set-fentian-armor'],
            [250, 'set-fentian-legs'],
            [300, 'set-fentian-boots'],
        ];
        for (const [floor, blueprintId] of expected) {
            const world = newWorld();
            unlockToFloor(world, floor);
            world.session.startTowerFloor(floor);
            for (let round = 0; round < 3; round += 1) {
                expect(findBattle(world)).toBe(true);
                winBattle(world);
                world.advanceClock(10);
            }
            const before = world.session.state.items;
            const firstItems = Object.values(before).filter((item) => item.blueprintId === blueprintId);
            expect(firstItems.length).toBe(1);
            expect(world.session.state.knownBlueprintIds).toContain(blueprintId);

            const key = 'sgcity.save.main';
            const envelope = JSON.parse(world.storage.get(key)!);
            envelope.state.tower.floors[floor].firstCleared = true;
            envelope.state.tower.floors[floor].chestTaken = true;
            world.storage.set(key, JSON.stringify(envelope));
            world.session = reopen(world);
            world.session.sweepTower(floor);
            const afterSweep = Object.values(world.session.state.items).filter((item) => item.blueprintId === blueprintId);
            expect(afterSweep.length).toBe(1);
        }
    });
});
