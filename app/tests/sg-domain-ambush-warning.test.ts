/**
 * 伏兵预警（契约 doc/contracts/sgcity-grid.md §19）：已揭示的事件格里按种子
 * 确定性分配到伏兵模板时，gridView 标 danger、路径预览列「伏兵遭遇」，
 * 且预警与移动落地抽到的事件必须同源（lockstep）。
 *
 * 为什么单独测：预警一旦和落地各写一份分配算法就会说谎——
 * 警告有伏兵、踩下去却是商队，比没有预警更糟。
 */
import { describe, expect, it } from 'vitest';
import { buildGrid } from '../assets/scripts/standalone/domain/grid';
import { config, newWorld, reopen } from './sg-testkit';

const MAP = 'map-01';
const MAIN_KEY = 'sgcity.save.main';

/** 按种子把事件格分成伏兵格与其余事件格（只看扰动格——它们的事件 id 直接在格上）。 */
function splitEventCells(seed: number) {
    const map = config.maps.find((m) => m.id === MAP)!;
    const ambush: string[] = [];
    const calm: string[] = [];
    for (const [key, cell] of buildGrid(map, seed)) {
        if (cell.type !== 'event' || !cell.eventId) continue;
        if (cell.eventId === 'event-01-ambush') ambush.push(key);
        else calm.push(key);
    }
    return { ambush, calm };
}

/** 备好「站在 target 旁、已侦察 targets」的涿郡远征存档。 */
function prepareAt(targets: string[]) {
    const world = newWorld({ unlockAllMaps: true });
    expect(world.session.startExpedition(MAP).ok).toBe(true);
    const seed = world.session.state.expedition!.seed;
    const map = config.maps.find((m) => m.id === MAP)!;
    const runtime = buildGrid(map, seed);
    const [tx, ty] = targets[0].split(',').map(Number);
    let from: { x: number; y: number } | null = null;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (runtime.has(`${tx + dx},${ty + dy}`)) {
            from = { x: tx + dx, y: ty + dy };
            break;
        }
    }
    if (!from) throw new Error(`目标格 ${targets[0]} 没有可立足的邻格`);
    const envelope = JSON.parse(world.storage.get(MAIN_KEY)!);
    envelope.state.expedition.pos = from;
    envelope.state.expedition.visible = [`${from.x},${from.y}`, ...targets];
    envelope.state.expedition.scoutedCells = targets;
    envelope.state.expedition.rations = 60;
    world.storage.set(MAIN_KEY, JSON.stringify(envelope));
    world.session = reopen(world);
    return { world, from, tx, ty, seed };
}

describe('伏兵预警 · 已揭示格的危险标记', () => {
    it('已侦察的伏兵格 danger 为真，其余事件格不标', () => {
        const probe = newWorld({ unlockAllMaps: true });
        expect(probe.session.startExpedition(MAP).ok).toBe(true);
        const seed = probe.session.state.expedition!.seed;
        const { ambush, calm } = splitEventCells(seed);
        expect(ambush.length, '涿郡扰动格里应能抽到伏兵').toBeGreaterThan(0);
        expect(calm.length, '涿郡扰动格里应有非伏兵事件').toBeGreaterThan(0);

        const { world, from } = prepareAt([ambush[0], calm[0]]);
        const view = world.session.gridView()!;
        const byKey = new Map(view.cellStates.map((c) => [`${c.x},${c.y}`, c]));
        expect(byKey.get(ambush[0])?.danger, '伏兵格必须标 danger').toBe(true);
        // 立足格是普通格：不该带任何危险标记
        expect(byKey.get(`${from.x},${from.y}`)?.danger ?? undefined).toBeUndefined();
        const calmView = byKey.get(calm[0])!;
        expect(calmView.type).toBe('event');
        expect(calmView.danger ?? undefined, '非伏兵事件格不该标 danger').toBeUndefined();
    });

    it('lockstep：预警说是伏兵，踩上去抽到的就是伏兵事件', () => {
        const probe = newWorld({ unlockAllMaps: true });
        expect(probe.session.startExpedition(MAP).ok).toBe(true);
        const { ambush } = splitEventCells(probe.session.state.expedition!.seed);
        const { world, tx, ty } = prepareAt([ambush[0]]);
        const move = world.session.moveTo(tx, ty);
        expect(move.ok, `移动失败：${!move.ok ? move.code : ''}`).toBe(true);
        expect(world.session.state.expedition!.pendingEventId).toBe('event-01-ambush');
    });

    it('路径预览把伏兵格列成「伏兵遭遇」，普通事件仍是「事件抉择」', () => {
        const probe = newWorld({ unlockAllMaps: true });
        expect(probe.session.startExpedition(MAP).ok).toBe(true);
        const seed = probe.session.state.expedition!.seed;
        const { ambush, calm } = splitEventCells(seed);

        const ambushRun = prepareAt([ambush[0]]);
        expect(ambushRun.world.session.previewPath(ambushRun.tx, ambushRun.ty)?.risks)
            .toEqual(['伏兵遭遇']);

        const calmKey = calm[0];
        const [cx, cy] = calmKey.split(',').map(Number);
        const calmRun = prepareAt([calmKey]);
        expect(calmRun.world.session.previewPath(cx, cy)?.risks)
            .toEqual(['事件抉择']);
    });

    it('迷雾外不剧透：未侦察的伏兵格不进 cellStates，谈不上预警', () => {
        const probe = newWorld({ unlockAllMaps: true });
        expect(probe.session.startExpedition(MAP).ok).toBe(true);
        const seed = probe.session.state.expedition!.seed;
        const { ambush } = splitEventCells(seed);
        const { world } = prepareAt([ambush[0]]);
        // 只保留脚下可见，取消侦察
        const envelope = JSON.parse(world.storage.get(MAIN_KEY)!);
        envelope.state.expedition.scoutedCells = [];
        envelope.state.expedition.visible = [
            `${envelope.state.expedition.pos.x},${envelope.state.expedition.pos.y}`,
        ];
        world.storage.set(MAIN_KEY, JSON.stringify(envelope));
        world.session = reopen(world);
        const keys = world.session.gridView()!.cellStates.map((c) => `${c.x},${c.y}`);
        expect(keys).not.toContain(ambush[0]);
    });
});
