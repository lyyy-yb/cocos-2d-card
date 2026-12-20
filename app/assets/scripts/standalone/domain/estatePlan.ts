import type { ResourceBag, ResourceId } from './config';
import type { EstateDraft, EstatePlan, EstatePriority, GameSession, Result } from './types';
import { fastestSupply, forecastEstates } from './production';
import { RESOURCE_NAMES } from './resource-sources';
import { BUILDING_NAMES, missingOfCost } from './unlock';
import { RESOURCE_KEYS } from './utils';

type ProductionGoal = { name: string; cost?: ResourceBag; blocked?: string };

function goalOf(session: GameSession, priority: EstatePriority): ProductionGoal {
    if (priority === 'balanced') return { name: '全部恢复均衡' };
    if (priority === 'tracked') {
        const tracked = session.getTrackedGoalView();
        if (!tracked) return { name: '打造装备', blocked: '先在装备详情中追踪一件装备' };
        const { name, blueprintId, missingText, done } = tracked;
        const quote = session.costOf('forge', blueprintId);
        if (done || !quote.ok || Object.keys(quote.value.missing).some(k => !RESOURCE_KEYS.includes(k as ResourceId))) {
            return { name, blocked: missingText };
        }
        return { name, cost: quote.value.cost };
    }
    if (priority === 'food' || priority === 'silver' || priority === 'wood' || priority === 'iron') {
        return { name: priority === 'food' ? '备战 · 增产食物' : '增产' + RESOURCE_NAMES[priority] };
    }
    const quote = session.costOf('building', priority);
    const name = BUILDING_NAMES[priority];
    return quote.ok ? { name: name + '升至' + (session.state.buildings[priority] + 1) + '级', cost: quote.value.cost }
        : { name, blocked: name + '已满级，可改选其他建筑' };
}

export function planEstates(session: GameSession, priority: EstatePriority, hours: 1 | 8, timestamp: number,
    capacities: Record<ResourceId, number>, manual?: EstateDraft): Result<EstatePlan> {
    const { state, config } = session;
    const target = goalOf(session, priority);
    const { name, cost } = target;
    let blocked = target.blocked;
    const cities = config.maps.filter(m => m.estate && state.maps[m.id]?.firstCleared);
    if (!cities.length) blocked = '先通关涿郡近郊，收复第一座分城';
    let draft: EstateDraft = manual ? { ...manual } : {};
    if (!blocked && !manual && cost) {
        draft = fastestSupply(state, config, timestamp, capacities, cost);
    } else if (!blocked && !manual) {
        let supported = false;
        for (const city of cities) {
            const { civil, military } = city.estate!;
            const mode = priority === 'balanced' ? 'balanced'
                : priority === civil ? 'civil' : priority === military ? 'military' : null;
            if (!mode) continue;
            supported = true;
            if (mode !== (state.maps[city.id].decree ?? 'balanced')) draft[city.id] = mode;
        }
        if (!supported) blocked = '已收复的分城无法增产该资源';
    }
    const goal = cost ? { name, cost } : undefined;
    const result = forecastEstates(state, config, draft, hours, timestamp, capacities, goal);
    if (!result.ok) return result;
    let preview = result.value;
    const line = preview.lines.find(l => l.key === priority);
    if (!blocked && line && line.stock >= line.capacity) {
        blocked = RESOURCE_NAMES[line.key] + '已满仓，先使用库存或提升仓容';
        if (!manual && preview.changes) {
            draft = {};
            const unchanged = forecastEstates(state, config, draft, hours, timestamp, capacities);
            if (!unchanged.ok) return unchanged;
            preview = unchanged.value;
        }
    }
    // 预览假设此刻收取，缺口也要减去同一笔已计入预计时间的待领收入。
    const stock = { ...state.resources };
    for (const key of RESOURCE_KEYS) stock[key] += preview.pending[key] ?? 0;
    const shortage = cost ? missingOfCost(cost, stock) : {};
    const needsCollection = !!cost && preview.supply?.current === 0 && Object.keys(missingOfCost(cost, state.resources)).length > 0;
    return { ok: true, value: { priority, name, blocked, needsCollection, shortage, draft, preview } };
}
