import type { GameState } from './types';

export const RESCUE_STORY = 'story:长坂救主';
export const RESCUE_FLAG = 'changban-rescue';
export const GUAN_YU_STORY = 'story:千里走单骑';

/** 专属剧情绑定的出征地图：常驻目标提示据此告诉玩家「去哪张图」。 */
export const RESCUE_MAP_ID = 'map-06';
export const GUAN_YU_MAP_ID = 'map-02';
/** 剧情 id → 地图 id。绑定专属装备的 sourceMapId 写成 'hero:<id>' 占位，真正要去的图由剧情决定。 */
export const STORY_SOURCE_MAP: Record<string, string> = {
    [RESCUE_STORY]: RESCUE_MAP_ID,
    [GUAN_YU_STORY]: GUAN_YU_MAP_ID,
};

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
