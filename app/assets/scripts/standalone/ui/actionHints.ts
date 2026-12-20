import type { BattleUnitView } from '../contract/battle';
import type { PageNav, RouteOrigin } from '../contract/routes';
import type { campaignAction } from '../domain/unlock';

/** 军令和任务页都只定位到目标，不自动开战、升级或修改追踪。 */
export function openCampaignAction(nav: Pick<PageNav, 'openTower' | 'openWorkshop' | 'openExpedition'>,
    action: ReturnType<typeof campaignAction>, from: RouteOrigin): void {
    if (action.target === 'tower') nav.openTower(undefined, from);
    else if (action.target === 'workshop') nav.openWorkshop(undefined, undefined, undefined, from);
    else nav.openExpedition(action.mapId, from);
}

export function interruptBlock(unit: Pick<BattleUnitView, 'alive' | 'downed' | 'energy' | 'cooldowns'> | undefined,
                               skill: { id: string; energyCost?: number }, fallback: number): string {
    if (!unit?.alive || unit.downed) return '无法行动';
    if ((unit.cooldowns?.[skill.id] ?? fallback) > 0) return '冷却中';
    return unit.energy < (skill.energyCost ?? 0) ? '能量不足' : '';
}

export function marchWarning(rationCost: number, rations: number, risks: readonly string[]): string {
    if (rationCost > rations) return '途中将断粮，请先补给或确认路线';
    if (risks.includes('伏兵遭遇')) return '前方有伏兵，确认后再行军';
    if (risks.includes('事件抉择')) return '前方有奇遇，确认后再行军';
    return '';
}
