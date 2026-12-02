/**
 * sg4c-8 · 草药经济：连续两场败仗之后还治得起（不出现「打输两次就再也出征不了」的死档）。
 *
 * 重伤按每个英雄「被击倒次数，1~3」计价，4 人满编一次团灭最多 12 份草药；
 * 新档只有 3 份，草药只能靠地图上的草药节点与回城生产补。
 * 这条测试不钉具体产量，只钉性质：两场败仗之后玩家一定还能凑出一支能出征的队伍，
 * 且凑的方式有限（应急救助不能变成无限供应）。
 */
import { describe, expect, it } from 'vitest';
import { asLinearExpedition, config, expectOk, newWorld, playBattle } from './sg-testkit';
import type { World } from './sg-testkit';

const MAIN = 'sgcity.save.main';
const MAP = 'map-01';

/** 直接落到 Boss 节点打一场必输的仗（1 级阵容全自动打不过首图 Boss，见哨兵）。 */
function loseToBoss(world: World): { outcome: string; injuredTotal: number } {
    const map = config.maps.find((m) => m.id === MAP)!;
    expectOk(world.session.startExpedition(MAP), `进入 ${MAP}`);
    const envelope = JSON.parse(world.storage.get(MAIN)!);
    envelope.state.expedition.nextNodeIndex = map.nodes.length - 1;
    world.storage.set(MAIN, JSON.stringify(envelope));
    asLinearExpedition(world);
    const advance = expectOk(world.session.advanceNode(), '推进到 Boss');
    const played = playBattle(world.session.nodeBattle()!, 'auto');
    expectOk(world.session.settleBattle(advance.settlementKey!, played.summary, played.timeline), '结算');
    const injuredTotal = Object.values(world.session.state.heroes)
        .reduce((sum, hero) => sum + (hero.injured || 0), 0);
    return { outcome: played.summary.outcome, injuredTotal };
}

/** 用草药治 + 急救兜底，直到凑出至少一名健康英雄；返回是否成功与花掉的草药。 */
function recoverOne(world: World): { healed: boolean; herbSpent: number; reliefGranted: number } {
    const session = world.session;
    const herbBefore = session.state.resources.herb || 0;
    let reliefGranted = 0;
    for (const hero of Object.values(session.state.heroes)) {
        if ((hero.injured || 0) > 0) session.recoverHero(hero.uid);
    }
    const anyHealthy = () => Object.values(session.state.heroes).some((h) => (h.injured || 0) === 0);
    if (!anyHealthy()) {
        const relief = session.emergencyRelief();
        if (relief.ok) {
            reliefGranted = relief.value.herbGranted;
            for (const hero of Object.values(session.state.heroes)) {
                if ((hero.injured || 0) > 0) session.recoverHero(hero.uid);
            }
        }
    }
    session.autoFormation();
    return { healed: anyHealthy(), herbSpent: herbBefore + reliefGranted - (session.state.resources.herb || 0), reliefGranted };
}

describe('sg4c-8 · 草药经济', () => {
    it('连续两场败仗之后仍然治得起一支能出征的队伍', () => {
        const world = newWorld();
        // 先把时间推到「玩了两个小时」：粮草要够走到 Boss，才谈得上连输两场。
        for (let hour = 0; hour < 3; hour += 1) {
            world.advanceClock(60 * 60 * 1000);
            world.session.collectProduction();
        }
        const herbStart = world.session.state.resources.herb || 0;

        const first = loseToBoss(world);
        expect(first.outcome, '全自动本该打不过首图 Boss，这条经济模拟就不成立了').not.toBe('win');
        const firstRecovery = recoverOne(world);
        expect(firstRecovery.healed, '第一场败仗之后就治不起人了').toBe(true);

        const second = loseToBoss(world);
        expect(second.outcome).not.toBe('win');
        const secondRecovery = recoverOne(world);
        expect(secondRecovery.healed, '第二场败仗之后治不起人了：玩家会以为打输两次就废档').toBe(true);

        // 出征校验必须放行：编队里至少一名健康英雄。
        const formation = world.session.state.formation;
        const healthyInFormation = formation.filter((uid) => uid && (world.session.state.heroes[uid].injured || 0) === 0);
        expect(healthyInFormation.length, '编队里凑不出健康英雄').toBeGreaterThan(0);

        // 应急救助是兜底，不是供给：一次授予不超过「一人所需」，
        // 否则草药就不再是资源，重伤也就没有代价。
        expect(secondRecovery.reliefGranted).toBeLessThanOrEqual(3);

        console.log('[草药模拟]', JSON.stringify({
            herbStart,
            firstLossInjured: first.injuredTotal,
            firstLossHerbSpent: firstRecovery.herbSpent,
            firstLossRelief: firstRecovery.reliefGranted,
            secondLossInjured: second.injuredTotal,
            secondLossHerbSpent: secondRecovery.herbSpent,
            secondLossRelief: secondRecovery.reliefGranted,
            herbEnd: world.session.state.resources.herb || 0,
            healthyInFormation: healthyInFormation.length,
        }));
    });
});
