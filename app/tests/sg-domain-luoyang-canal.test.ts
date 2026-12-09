/**
 * 洛阳水渠压低火势阶段（契约 doc/contracts/sgcity-grid.md §18）：
 * 每通一条水渠，董卓攻击降低 12（§15 第一版）＋ 阶段表阈值下移 100‰（本节新增）。
 *
 * 为什么单独测：「首领阶段读取得到同一状态」是路线图对洛阳行的验收要求。
 * 只削攻击的「水渠」和没做没有区别——开渠必须真的让董卓在弱阶段停留更久。
 */
import { describe, expect, it } from 'vitest';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { bossBattleInit, config, newWorld } from './sg-testkit';

const NORTH = 'luoyang-canal-north';
const SOUTH = 'luoyang-canal-south';

function dongZhuoPhaseTable(init: ReturnType<typeof bossBattleInit>) {
    const boss = init.enemies.find((u) => u.name === '董卓')!;
    const basic = boss.skills.find((s) => s.phaseTable)!;
    return basic.phaseTable!;
}

describe('洛阳水渠 · 火势阶段压制', () => {
    it('0 渠：阶段表与配置逐项相等，配置对象不被改动', () => {
        const world = newWorld({ unlockAllMaps: true });
        const init = bossBattleInit('map-04', world);
        // label 是战斗契约 §22 的阶段演出文案，随表带出、不参与下移
        expect(dongZhuoPhaseTable(init)).toEqual([
            { index: 1, hpPermille: 1000 },
            { index: 2, hpPermille: 600, label: '火势渐起' },
            { index: 3, hpPermille: 300, label: '烈焰焚城' },
        ]);
        // 装配不许写穿配置表：共享配置里的阶段表必须还是原值
        const basic = config.skills.find((s) => s.id === 'skill-e0490-basic')!;
        expect(basic.phaseTable!.find((e) => e.index === 2)?.hpPermille).toBe(600);
    });

    it('每渠下移 100‰（index>=2），起始条目不动，100‰ 封底', () => {
        const world = newWorld({ unlockAllMaps: true });
        bossBattleInit('map-04', world);
        const base = world.session.state;
        const withFlags = (flags: string[]) => buildNodeBattle(
            { ...base, expedition: { ...base.expedition!, flags } }, config,
        )!;
        expect(dongZhuoPhaseTable(withFlags([NORTH]))).toEqual([
            { index: 1, hpPermille: 1000 },
            { index: 2, hpPermille: 500, label: '火势渐起' },
            { index: 3, hpPermille: 200, label: '烈焰焚城' },
        ]);
        expect(dongZhuoPhaseTable(withFlags([NORTH, SOUTH]))).toEqual([
            { index: 1, hpPermille: 1000 },
            { index: 2, hpPermille: 400, label: '火势渐起' },
            { index: 3, hpPermille: 100, label: '烈焰焚城' },
        ]);
    });

    it('攻击削弱照旧叠加，与阶段压制同源于一份标记', () => {
        const world = newWorld({ unlockAllMaps: true });
        bossBattleInit('map-04', world);
        const base = world.session.state;
        const atk = (flags: string[]) => buildNodeBattle(
            { ...base, expedition: { ...base.expedition!, flags } }, config,
        )!.enemies.find((u) => u.name === '董卓')!.stats.atk;
        expect(atk([])).toBe(160);
        expect(atk([NORTH])).toBe(148);
        expect(atk([NORTH, SOUTH])).toBe(136);
    });

    it('不外溢：其他地图的首领阶段表不随洛阳标记变化', () => {
        for (const mapId of ['map-05', 'map-08']) {
            // 每图独立 world：一张图的探索还在进行中时不能 startExpedition 另一张
            const world = newWorld({ unlockAllMaps: true });
            const plain = bossBattleInit(mapId, world);
            const base = world.session.state;
            const dirty = buildNodeBattle(
                { ...base, expedition: { ...base.expedition!, flags: [NORTH, SOUTH] } }, config,
            )!;
            const tableOf = (init: ReturnType<typeof bossBattleInit>) => {
                const name = mapId === 'map-05' ? '袁绍' : '司马懿';
                const boss = init.enemies.find((u) => u.name === name)!;
                return boss.skills.find((s) => s.phaseTable)!.phaseTable!;
            };
            expect(tableOf(dirty), `${mapId} 的首领阶段表不该被洛阳标记改动`)
                .toEqual(tableOf(plain));
        }
    });
});
