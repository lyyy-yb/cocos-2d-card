import type { DomainConfig, ResourceBag, ResourceId } from './config';
import type { EstateDraft, EstatePreview, GameState, ProductionResult, Result, SupplyWait } from './types';
import { RESOURCE_KEYS } from './utils';

export const PRODUCTION_SCALE = 1000000;
const QUARTER_SECONDS = 4 * 3600;
const lines = ['silver', 'wood', 'food', 'iron'] as const;
type Amounts = Record<ResourceId, number>;

export function offlineLimit(state: Readonly<GameState>, config: DomainConfig): number {
    return config.balance.offlineBaseSeconds + (state.buildings.warehouse || 1) * config.balance.offlineSecondsPerWarehouseLevel;
}

function transferQuarters(level: number, amount: number): number {
    return amount * (level + 3);
}

/** 所有产线按每小时四分之一单位计。派工先作用于基础产量，分城只在两条产线间等量调配。 */
export function productionRates(state: Readonly<GameState>, config: DomainConfig, draft: EstateDraft = {}): Amounts {
    const level = state.buildings.manor || 1;
    const base = config.buildings.find(b => b.id === 'manor')?.levels[level - 1]?.productionPerHour ?? {};
    const rates = {} as Amounts;
    for (const key of RESOURCE_KEYS) {
        rates[key] = key === 'herb' ? 4 * (base.herb || 2 * level)
            : (base[key] || 0) * (4 + (state.manor.workers[key] || 0));
    }
    for (const map of config.maps) {
        const town = state.maps[map.id];
        if (!town?.firstCleared || !map.estate) continue;
        const mode = draft[map.id] ?? town.decree;
        if (mode !== 'civil' && mode !== 'military') continue;
        const { civil, military, amount } = map.estate;
        const shift = transferQuarters(level, amount) * (mode === 'civil' ? 1 : -1);
        rates[civil] += shift;
        rates[military] -= shift;
    }
    return rates;
}

/** 仅读写产线账目。预览用独立账目运行相同的整秒、余数与仓容计算。 */
type Ledger = Pick<GameState, 'resources' | 'productionFraction' | 'productionRemainder' | 'lastProductionAt'>;

function copyLedger(state: Ledger): Ledger {
    return {
        resources: { ...state.resources }, productionRemainder: { ...state.productionRemainder },
        productionFraction: { ...state.productionFraction }, lastProductionAt: state.lastProductionAt,
    };
}

export function accrue(ledger: Ledger, timestamp: number, rates: Amounts, capacities: Amounts,
    limit: number, overflow?: ResourceBag): ProductionResult {
    const actual = Math.floor((timestamp - ledger.lastProductionAt) / 1000);
    const elapsedSeconds = Math.max(0, Math.min(actual, limit));
    const gained: ResourceBag = {};
    if (elapsedSeconds > 0) {
        for (const key of RESOURCE_KEYS) {
            if (rates[key] <= 0) continue;
            const numerator = rates[key] * elapsedSeconds * PRODUCTION_SCALE + (ledger.productionFraction?.[key] ?? 0);
            const total = Math.floor(numerator / QUARTER_SECONDS) + ledger.productionRemainder[key];
            (ledger.productionFraction ??= {})[key] = numerator % QUARTER_SECONDS;
            ledger.productionRemainder[key] = total % PRODUCTION_SCALE;
            const whole = Math.floor(total / PRODUCTION_SCALE);
            const accepted = Math.min(whole, Math.max(0, capacities[key] - ledger.resources[key]));
            if (accepted > 0) {
                gained[key] = accepted;
                ledger.resources[key] += accepted;
            }
            if (overflow && whole > accepted) overflow[key] = whole - accepted;
        }
        ledger.lastProductionAt = actual > limit ? timestamp : ledger.lastProductionAt + elapsedSeconds * 1000;
    }
    return { elapsedSeconds, gained };
}

export function validateDecrees(state: Readonly<GameState>, config: DomainConfig, draft: EstateDraft): Result<number> {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
        return { ok: false, code: 'INVALID_ARGUMENT', message: '政令格式错误' };
    }
    let changes = 0;
    for (const [id, mode] of Object.entries(draft)) {
        const map = config.maps.find(m => m.id === id);
        if (!map?.estate || !['balanced', 'civil', 'military'].includes(mode)) {
            return { ok: false, code: 'INVALID_ARGUMENT', message: '分城或政令不存在' };
        }
        const town = state.maps[id];
        if (!town?.firstCleared) return { ok: false, code: 'INVALID_STATE', message: '请先通关' + map.name };
        if (mode !== (town.decree ?? 'balanced')) changes++;
    }
    return { ok: true, value: changes };
}

/** 复用结算的整秒刻度求最早备齐时刻与并列瓶颈资源。多种材料同时生产，取最晚或阻断项。 */
function supplyDetail(ledger: Ledger, timestamp: number, rates: Amounts, capacities: Amounts,
    limit: number, cost: ResourceBag): { wait: SupplyWait; bottlenecks: Array<{ key: ResourceId; wait: SupplyWait }> } {
    const entries: Array<{ key: ResourceId; wait: SupplyWait; seconds: number }> = [];
    for (const key of RESOURCE_KEYS) {
        const required = cost[key] ?? 0;
        const shortage = required - ledger.resources[key];
        if (shortage <= 0) continue;
        if (required > capacities[key]) { entries.push({ key, wait: 'capacity', seconds: Infinity }); continue; }
        if (rates[key] <= 0) { entries.push({ key, wait: 'source', seconds: Infinity }); continue; }
        const missing = (shortage * PRODUCTION_SCALE - ledger.productionRemainder[key]) * QUARTER_SECONDS
            - (ledger.productionFraction?.[key] ?? 0);
        const secs = Math.ceil(missing / (rates[key] * PRODUCTION_SCALE));
        if (secs > limit) { entries.push({ key, wait: 'limit', seconds: secs }); continue; }
        const mins = Math.ceil((ledger.lastProductionAt + secs * 1000 - timestamp) / 60000);
        entries.push({ key, wait: mins, seconds: secs });
    }
    if (!entries.length) return { wait: 0, bottlenecks: [] };
    for (const kind of ['capacity', 'source', 'limit'] as const) {
        const matched = entries.filter(e => e.wait === kind);
        if (matched.length) {
            return { wait: kind, bottlenecks: matched.map(({ key, wait }) => ({ key, wait })) };
        }
    }
    const maxMin = Math.max(...entries.map(e => Number(e.wait)));
    const bottlenecks = entries.filter(e => e.wait === maxMin).map(({ key, wait }) => ({ key, wait }));
    return { wait: maxMin, bottlenecks };
}

/** 只在玩家请求时搜索。固定同一份旧政令结余，各分支只改两项时产，避免反复复制存档。 */
export function fastestSupply(state: Readonly<GameState>, config: DomainConfig, timestamp: number,
    capacities: Amounts, cost: ResourceBag): EstateDraft {
    const rates = productionRates(state, config);
    const limit = offlineLimit(state, config);
    const ledger = copyLedger(state);
    accrue(ledger, timestamp, rates, capacities, limit);
    const missing = (key: ResourceId) => (cost[key] ?? 0) > ledger.resources[key];
    const wait = () => supplyDetail(ledger, timestamp, rates, capacities, limit, cost).wait;
    const initial = wait();
    if (!initial || initial === 'capacity' || initial === 'source') return {};
    let bestTime = initial === 'limit' ? Infinity : initial;
    let bestChanges = 0;
    let best: EstateDraft = {};
    const draft: EstateDraft = {};
    const towns = config.maps.filter(m => state.maps[m.id]?.firstCleared && m.estate &&
        (missing(m.estate.civil) || missing(m.estate.military)));
    const search = (index: number, changes: number) => {
        if (index === towns.length) {
            const minutes = wait();
            if (typeof minutes === 'number' && (minutes < bestTime || minutes === bestTime && changes < bestChanges)) {
                bestTime = minutes;
                bestChanges = changes;
                best = { ...draft };
            }
            return;
        }
        const town = towns[index];
        const { civil, military, amount } = town.estate!;
        const current = state.maps[town.id].decree ?? 'balanced';
        const step = transferQuarters(state.buildings.manor || 1, amount);
        const bias = { balanced: 0, civil: 1, military: -1 };
        search(index + 1, changes);
        for (const mode of ['balanced', 'civil', 'military'] as const) {
            const shift = (bias[mode] - bias[current]) * step;
            if (!shift || !missing(shift > 0 ? civil : military)) continue;
            draft[town.id] = mode;
            rates[civil] += shift;
            rates[military] -= shift;
            search(index + 1, changes + 1);
            rates[civil] -= shift;
            rates[military] += shift;
            delete draft[town.id];
        }
    };
    search(0, 0);
    return best;
}

export function forecastEstates(state: Readonly<GameState>, config: DomainConfig, draft: EstateDraft,
    hours: 1 | 8, timestamp: number, capacities: Amounts, goal?: {name: string; cost: ResourceBag}): Result<EstatePreview> {
    const changes = validateDecrees(state, config, draft);
    if (!changes.ok) return changes;
    if (hours !== 1 && hours !== 8) return { ok: false, code: 'INVALID_ARGUMENT', message: '请选择一小时或八小时' };
    const oldRates = productionRates(state, config);
    const rates = productionRates(state, config, draft);
    const limit = offlineLimit(state, config);
    const ledger = copyLedger(state);
    const pending = accrue(ledger, timestamp, oldRates, capacities, limit).gained;
    const until = timestamp + hours * 3600000;
    const old = accrue(copyLedger(ledger), until, oldRates, capacities, limit);
    // QX2-c：另一条回执路径——「不领直接离开」。整段一次结算，离线上限约束整段跨度，
    // 所以通常少于「现在收后离开」（后者把已积压部分先入仓，上限只管离开后那段）。
    const noCollect = accrue(copyLedger(state), until, oldRates, capacities, limit);
    const overflow: ResourceBag = {};
    const next = accrue(copyLedger(ledger), until, rates, capacities, limit, overflow);
    const cities: EstatePreview['cities'] = [];
    for (const map of config.maps.slice().sort((a,b) => a.order - b.order)) {
        if (!map.estate) continue;
        const town = state.maps[map.id];
        const { civil, military, amount, name } = map.estate;
        cities.push({ id: map.id, mapName: map.name, name, civil, military,
            amount: transferQuarters(state.buildings.manor || 1, amount) / 4,
            cleared: !!town?.firstCleared, decree: town?.decree ?? 'balanced' });
    }
    const curSupply = goal ? supplyDetail(ledger, timestamp, oldRates, capacities, limit, goal.cost) : null;
    const nextSupply = goal ? supplyDetail(ledger, timestamp, rates, capacities, limit, goal.cost) : null;
    return { ok: true, value: {
        changes: changes.value, pending, seconds: next.elapsedSeconds, cities,
        supply: goal && curSupply && nextSupply ? {
            name: goal.name,
            current: curSupply.wait,
            proposed: nextSupply.wait,
        } : undefined,
        ...(goal && curSupply && nextSupply ? {
            supplyBottlenecks: {
                current: curSupply.bottlenecks,
                proposed: nextSupply.bottlenecks,
            },
        } : {}),
        lines: lines.map(key => ({ key, stock: ledger.resources[key], capacity: capacities[key],
            before: oldRates[key] / 4, after: rates[key] / 4,
            currentGain: old.gained[key] ?? 0, proposedGain: next.gained[key] ?? 0, overflow: overflow[key] ?? 0,
            noCollectGain: noCollect.gained[key] ?? 0 })),
    } };
}
