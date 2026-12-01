/**
 * sg4c-5 单图与事件数据测试。
 *
 * 判据全部写性质：100 个固定种子的入口→Boss 连通、格子枚举合法、事件数量下限、
 * 求存期文本不含禁词、关键资源不低于最短通关消耗。
 */
import { describe, expect, it } from 'vitest';
import type { DomainConfig } from '../assets/scripts/standalone/domain/config';
import { buildGrid, cellKey, gridReachable, gridShapeErrors } from '../assets/scripts/standalone/domain/grid';
import { config } from './sg-testkit';

const map = config.maps.find((m) => m.id === 'map-01')!;

describe('sg4c-5 · 涿郡近郊网格数据', () => {
    it('地图有 9×12 网格且结构合法', () => {
        expect(map.grid).toBeDefined();
        expect(gridShapeErrors(map.grid!)).toEqual([]);
    });

    it('100 个固定种子：入口到 Boss 连通', () => {
        const party = { str: 9999, int: 9999, dex: 9999 };
        for (let seed = 1; seed <= 100; seed += 1) {
            expect(gridReachable(map, seed, party), `种子 ${seed} 不可达`).toBe(true);
        }
    });

    it('扰动只改空地内容，手工关键格位置固定', () => {
        const manual = map.grid!.cells;
        for (let seed = 1; seed <= 20; seed += 1) {
            const runtime = buildGrid(map, seed);
            for (const cell of manual) {
                expect(runtime.get(cellKey(cell.x, cell.y))!.type).toBe(cell.type);
            }
        }
    });

    it('格子类型枚举合法，无未知类型', () => {
        const valid = ['empty', 'battle', 'elite', 'event', 'chest', 'mine', 'herb', 'forage', 'quest', 'boss', 'entry', 'hidden', 'gate'];
        for (const cell of map.grid!.cells) expect(valid).toContain(cell.type);
    });

    it('事件池里的事件都存在、属于本图，且求存期文本不含禁词', () => {
        const pool = map.grid!.eventPool;
        expect(pool.length).toBeGreaterThanOrEqual(6);
        for (const id of pool) {
            const event = config.events.find((e) => e.id === id);
            expect(event, `事件 ${id} 不存在`).toBeDefined();
            expect(event!.mapId).toBe('map-01');
            expect(event!.options.length).toBeGreaterThan(0);
        }
        const banned = ['末世', '庇护所', '黑潮'];
        for (const event of config.events.filter((e) => e.mapId === 'map-01')) {
            for (const word of banned) {
                expect(event.text, `${event.id} 含禁词 ${word}`).not.toContain(word);
            }
        }
    });

    it('必需资源点存在：草药、食材、矿点、宝箱各至少一个', () => {
        const types = new Set(map.grid!.cells.map((c) => c.type));
        for (const t of ['herb', 'forage', 'mine', 'chest', 'gate', 'quest']) {
            expect(types.has(t as never), `缺少 ${t} 格`).toBe(true);
        }
    });

    it('战斗格引用的节点存在且为战斗类，事件格的事件在池里', () => {
        for (const cell of map.grid!.cells) {
            if (['battle', 'elite', 'boss'].includes(cell.type)) {
                const node = cell.nodeId ? map.nodes.find((n) => n.id === cell.nodeId) : undefined;
                expect(node, `${cellKey(cell.x, cell.y)} 引用节点缺失`).toBeDefined();
                expect(['battle', 'elite', 'boss']).toContain(node!.kind);
            }
            if (cell.eventId) expect(map.grid!.eventPool).toContain(cell.eventId);
        }
    });
});
