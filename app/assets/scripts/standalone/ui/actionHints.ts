import type { BattleUnitView } from '../contract/battle';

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
