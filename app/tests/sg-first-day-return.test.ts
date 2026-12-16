import { expect, it } from 'vitest';
import { expectOk, newWorld, reopen, stepGrid } from './sg-testkit';

it('新档走完涿郡，回城打造并穿戴行军印，隔日重开保留装备和下一件目标', () => {
    const world = newWorld();
    const session = world.session;
    expectOk(session.startExpedition('map-01'), '出征涿郡');
    for (let i = 0; i < 100 && session.state.expedition; i++) {
        expect(stepGrid(session, 'manual').kind).not.toBe('blocked');
    }
    expect(session.state.maps['map-01'].firstCleared).toBe(true);
    expect(session.state.expedition).toBeFalsy();
    const seal = expectOk(session.forge('eq-01-se'), '打造行军印');
    const uid = session.state.formation.find(Boolean)!;
    const preview = session.previewEquipDelta(seal.uid, uid)!;
    expect(preview.problem).toBeFalsy();
    expect(Object.values(preview.target.delta).some(n => n > 0)).toBe(true);
    expectOk(session.equipItem(uid, seal.uid), '穿戴行军印');
    expectOk(session.trackGoal('eq-01-ar'), '追踪皮甲');
    world.advanceClock(24 * 60 * 60 * 1000);
    const dayTwo = reopen(world);
    expect(Object.values(dayTwo.state.heroes[uid].equipment)).toContain(seal.uid);
    expect(dayTwo.getTrackedGoalView()?.blueprintId).toBe('eq-01-ar');
    expectOk(dayTwo.collectProduction(), '收取隔夜产出');
    const resources = { ...dayTwo.state.resources };
    dayTwo.collectProduction();
    expect(dayTwo.state.resources).toEqual(resources);
});
