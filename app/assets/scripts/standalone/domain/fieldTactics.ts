import type { ArrayStyle, BattleDamageEventData, BattleEvent, BattleInit, Cooperation, Troop } from '../contract/battle';
import type { JobId } from '../contract/heroJobs';
import type { GameState } from './types';

export const troopName = { foot: '步', horse: '骑', bow: '弓', plan: '策' };
export const beats: Partial<Record<Troop, Troop>> = { foot: 'horse', horse: 'bow', bow: 'foot' };
export const styles = {
    plain: { name: '平阵', desc: '各排攻守不变，保留兵种克制与同列协同' },
    scale: { name: '鱼鳞', desc: '前排受普攻减 12%，后排受普攻增 12%' },
    arrow: { name: '锋矢', desc: '前排普攻增 12%，所受普攻也增 12%' },
    wing:  { name: '雁行', desc: '后排普攻增 15%，前排受普攻增 10%' },
};
export const styleIds = Object.keys(styles) as ArrayStyle[];
export function validStyle(style: unknown): style is ArrayStyle {
    return styleIds.includes(style as ArrayStyle);
}
export function squadStyle(state: Readonly<GameState>, squadId = state.activeSquadId): ArrayStyle {
    return state.squads.find(s => s.id === squadId)?.arrayStyle ?? 'plain';
}

// 领兵和武器解耦。例如关羽、赵云、吕布分别用刀、枪、戟，均可领骑。
const horseLeaders = new Set([
    'h10002','h10001','h10091','h10092','h10003','H027','h10006','h10014','H045','H046','h10005','H062',
    'H097','H110','H112','H113','H114','H115','H116','H117','H118','H119','H134','H151',
]);
export function heroTroop(row: {id: string; jobId: JobId}): Troop {
    if (horseLeaders.has(row.id)) return 'horse';
    if (row.jobId === 'bow') return 'bow';
    if (['feather','fan','staff','needle'].includes(row.jobId)) return 'plan';
    return 'foot';
}
export const enemyTroop: Readonly<Record<string, Troop>> = {
    e0101:'foot', e0102:'bow', e0103:'foot', e0190:'plan',
    e0201:'foot', e0202:'horse', e0203:'foot', e0290:'horse',
    e0301:'foot', e0302:'bow', e0303:'plan', e0390:'plan',
    e0401:'foot', e0402:'bow', e0403:'horse', e0490:'horse',
    e0501:'foot', e0502:'bow', e0503:'foot', e0590:'horse',
    e0601:'foot', e0602:'foot', e0603:'plan', e0690:'plan',
    e0701:'foot', e0702:'bow', e0703:'foot', e0790:'foot', e0791:'bow',
    e0801:'foot', e0802:'plan', e0803:'foot', e0890:'plan',
    e0591:'plan', e0792:'foot', e0891:'plan', e0892:'plan',
};
export const links = {
    coverFire: { name: '掩射', desc: '后排普攻 +10%' },
    counsel: { name: '军谋', desc: '前排受伤 −8%' },
    pincer: { name: '夹击', desc: '后排攻残敌 +18%' },
    relief: { name: '接防', desc: '前排残血减伤 15%' },
};
const linkByRear: Record<Troop, Cooperation> = { bow:'coverFire', plan:'counsel', horse:'pincer', foot:'relief' };
export function columnLink(front?: Troop, rear?: Troop): Cooperation | undefined {
    return (front === 'foot' || front === 'horse') && rear ? linkByRear[rear] : undefined;
}

export function tacticReport(init: BattleInit, events: readonly BattleEvent[]) {
    const mine = new Set(init.allies.map(a => a.uid));
    const activity = new Map<Cooperation, number>();
    let dealt = 0, taken = 0;
    for (const event of events) {
        if (event.type !== 'damage' || !event.data) continue;
        const d = event.data as BattleDamageEventData;
        if (d.counter && d.source) {
            if (mine.has(d.source)) dealt++;
            else taken++;
        }
        if (d.cooperation) activity.set(d.cooperation, (activity.get(d.cooperation) ?? 0) + 1);
    }
    return { dealt, taken, activity };
}
