/**
 * 试炼塔边界门禁（基线 §8.1）。
 *
 * <p>原文要求：「第 50 层 Boss、1500 终层和无 1501 层通过配置/测试验证」。
 * 这一条之前只在前 10 层与几个里程碑夹具上有覆盖，1500 终层与「没有 1501 层」
 * 一直没有断言——塔的层数上限是能被命令绕过的，所以必须钉死。
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAIN_KEY } from '../assets/scripts/standalone/save';
import { config, newWorld, reopen } from './sg-testkit';

describe('试炼塔 · 层数上限', () => {
    it('配置声明 1500 层、15 重天、每重天 100 层', () => {
        const cfg = config.towerConfig;
        expect(cfg.maxFloor).toBe(1500);
        expect(cfg.realms).toBe(15);
        expect(cfg.floorsPerRealm).toBe(100);
        expect(cfg.realms * cfg.floorsPerRealm).toBe(cfg.maxFloor);
    });

    it('楼层表里没有任何一层的编号超过 1500（不存在 1501 层）', () => {
        const over = config.towerFloors.filter((f) => f.floor > 1500);
        expect(over).toEqual([]);
        const floors = config.towerFloors.map((f) => f.floor);
        expect(Math.max(...floors)).toBeLessThanOrEqual(1500);
        // 层号不重复。
        expect(new Set(floors).size).toBe(floors.length);
    });

    it('已配置的层号符合 10 层精英、50 层 Boss 的节奏', () => {
        const cfg = config.towerConfig;
        for (const floor of config.towerFloors) {
            if (floor.floor % cfg.bossEvery === 0) {
                expect(floor.kind).toBe('boss');
            } else if (floor.floor % cfg.eliteEvery === 0) {
                expect(floor.kind).toBe('elite');
            } else {
                expect(floor.kind).toBe('normal');
            }
        }
        // 第 50 层是 Boss 层，第 10 层是精英层。
        expect(config.towerFloors.find((f) => f.floor === 50)?.kind).toBe('boss');
        expect(config.towerFloors.find((f) => f.floor === 10)?.kind).toBe('elite');
    });
});

describe('试炼塔 · 命令不能绕过上限', () => {
    it('请求 1501 层被明确拒绝', () => {
        const world = newWorld();
        unlockTower(world);
        const r = world.session.startTowerFloor(1501);
        expect(r.ok).toBe(false);
        if (!r.ok) {
            expect(r.message).toContain('楼层不存在');
        }
    });

    it('请求 1500 终层时不能跳过解锁条件', () => {
        const world = newWorld();
        unlockTower(world);
        const r = world.session.startTowerFloor(1500);
        expect(r.ok).toBe(false);
        if (!r.ok) {
            // M8 之后 1500 层已真实配置，但解锁链仍要求先通关 1499 层。
            expect(r.message).toContain('该层尚未解锁');
        }
    });

    it('塔未开放时任何层都进不去', () => {
        const world = newWorld();
        const r = world.session.startTowerFloor(1);
        expect(r.ok).toBe(false);
        if (!r.ok) {
            expect(r.message).toContain('张角');
        }
    });

    it('塔读模型对外声明的最高层就是 1500', () => {
        const world = newWorld();
        expect(world.session.getTowerView().maxFloor).toBe(1500);
    });
});

/** 通关第一张图，把试炼塔解锁。 */
function unlockTower(world: ReturnType<typeof newWorld>): void {
    const envelope = JSON.parse(world.storage.get(DEFAULT_MAIN_KEY)!);
    const firstMap = config.maps.slice().sort((a, b) => a.order - b.order)[0];
    envelope.state.maps[firstMap.id].firstCleared = true;
    world.storage.set(DEFAULT_MAIN_KEY, JSON.stringify(envelope));
    world.session = reopen(world);
}
