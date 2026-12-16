import type { GameState } from './types';

export const RESCUE_STORY = 'story:长坂救主';
export const RESCUE_FLAG = 'changban-rescue';
export const GUAN_YU_STORY = 'story:千里走单骑';

export function canRescue(state: Readonly<GameState>): boolean {
    const run = state.expedition;
    return run?.mapId === 'map-06' && run.mode === 'grid'
        && !run.objectiveDone && state.signatureUnlocks.indexOf(RESCUE_STORY) < 0
        && state.formation.some(uid => !!uid && state.heroes[uid]?.heroId === 'h10003'
            && !state.heroes[uid].injured);
}

export function rescueEvent(state: Readonly<GameState>): boolean {
    return canRescue(state) && state.expedition?.pendingEventId === 'event-06-refugees'
        && !state.expedition.flags?.includes(RESCUE_FLAG);
}
