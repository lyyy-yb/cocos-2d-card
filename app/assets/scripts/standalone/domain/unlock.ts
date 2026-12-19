/**
 * 地图解锁前置与双报价取舍（QX1-a/b；接缝契约 2026-12-19 节「共用前置判断」的落点）。
 *
 * 主城军令、选图锁卡、工坊双报价共用同一套前置与缺口判断，不要各页各写一份；
 * 报价由会话 costOf 统一给出，这里只做纯计算与文案组装。纯 TS：无 cc、无时间、全整数。
 */
import type { DomainConfig, ResourceBag, ResourceId } from './config';
import type { GameState } from './types';

export const BUILDING_NAMES: Record<string, string> = {
    manor: '庄园', tavern: '酒馆', workshop: '工坊', warehouse: '仓库',
};

/** 一张未解锁图的缺口。bossOk=false 时玩家该去 bossMapName 打前置。 */
export interface MapUnlockGap {
    mapId: string;
    mapName: string;
    bossOk: boolean;
    bossMapName?: string;
    /** 差建筑时的缺口；建筑已达标或无建筑前置时为 null。 */
    building: { id: string; name: string; need: number; current: number } | null;
}

/** 全部未解锁且未首通的图，按 campaign 顺序（order 字段）排列。 */
export function mapUnlockGaps(state: Readonly<GameState>, config: DomainConfig): MapUnlockGap[] {
    return config.maps
        .slice()
        .sort((a, b) => a.order - b.order)
        .filter((m) => !state.maps[m.id]?.unlocked)
        .map((m) => {
            const bossRow = m.unlock.bossMapId ? config.maps.find((x) => x.id === m.unlock.bossMapId) : undefined;
            const bossOk = !m.unlock.bossMapId || !!state.maps[m.unlock.bossMapId]?.firstCleared;
            const need = m.unlock.buildingLevel ?? 1;
            const current = m.unlock.buildingId ? state.buildings[m.unlock.buildingId] ?? 0 : 0;
            const building = m.unlock.buildingId && current < need
                ? { id: m.unlock.buildingId, name: BUILDING_NAMES[m.unlock.buildingId] ?? m.unlock.buildingId, need, current }
                : null;
            return {
                mapId: m.id,
                mapName: m.name,
                bossOk,
                ...(bossRow ? { bossMapName: bossRow.name } : {}),
                building,
            };
        });
}

/** 最近一张「有缺口」的锁图（campaign 顺序第一张：前置未通指前置，差建筑指建筑）。 */
export function nearestUnlockGap(state: Readonly<GameState>, config: DomainConfig): MapUnlockGap | null {
    return mapUnlockGaps(state, config).find((g) => !g.bossOk || g.building !== null) ?? null;
}

/** 军令/锁卡的缺口标题：已通且只差建筑 → 「升级工坊 · 解锁赤壁水寨」；前置未通 → 指向前置图。 */
export function gapHeadline(gap: MapUnlockGap): string {
    if (!gap.bossOk) return `先通${gap.bossMapName ?? '前置图'} · 解锁${gap.mapName}`;
    if (gap.building) return `升级${gap.building.name} · 解锁${gap.mapName}`;
    return `${gap.mapName} · 待解锁`;
}

/** 单项报价的可付性：缺额逐项 max(0, 费用 − 库存)。 */
export function missingOfCost(cost: ResourceBag, resources: Readonly<Record<ResourceId, number>>): ResourceBag {
    const missing: ResourceBag = {};
    for (const [key, amount] of Object.entries(cost) as Array<[ResourceId, number | undefined]>) {
        const lack = (amount ?? 0) - (resources[key] ?? 0);
        if (lack > 0) missing[key] = lack;
    }
    return missing;
}

export interface QuoteTradeOff {
    /** 建筑升级报价（会话 costOf('building') 的 cost）；null = 无升级报价。 */
    upgradeCost: ResourceBag | null;
    /** 打造报价（会话 costOf('forge') 的 cost）；null = 该配方当前打造被锁（品质/图纸等）。 */
    forgeCost: ResourceBag | null;
    /** 打造被锁的原因短语（品质/蓝图锁时给出，配 null 的 forgeCost）。 */
    forgeLockedReason?: string;
    /** 原缺口（升级 / 打造各自按当前库存的缺额）。 */
    upgradeMissing: ResourceBag;
    forgeMissing: ResourceBag;
    /** 两项分别可付。 */
    bothPayable: boolean;
    /** 分别可付但合计不够：QX1-b 要突出取舍的情形。 */
    tradeOff: boolean;
    /** 先升级后打造的缺额（upgradeCost 为 null 或升级不可付时为 null）。 */
    forgeAfterUpgrade: ResourceBag | null;
    /** 先打造后升级的缺额（forgeCost 为 null 或打造不可付时为 null）。 */
    upgradeAfterForge: ResourceBag | null;
}

function subMissing(cost: ResourceBag, minus: ResourceBag, resources: Readonly<Record<ResourceId, number>>): ResourceBag {
    const out: ResourceBag = {};
    for (const [key, amount] of Object.entries(cost) as Array<[ResourceId, number | undefined]>) {
        const need = amount ?? 0;
        if (need <= 0) continue;
        const have = (resources[key] ?? 0) - (minus[key] ?? 0);
        const lack = need - have;
        if (lack > 0) out[key] = lack;
    }
    return out;
}

const isEmptyBag = (bag: ResourceBag): boolean => Object.values(bag).every((n) => !n);

/**
 * QX1-b：工坊升级与配方打造的双报价取舍。报价由页面经 costOf 取好后传入；
 * 「两项分别可付、合计不够」时 tradeOff=true，两个顺序的缺额分开给，
 * 原本就缺料时用 upgradeMissing/forgeMissing 单列原缺口。
 */
export function quoteTradeOff(
    upgradeCost: ResourceBag | null,
    forgeCost: ResourceBag | null,
    forgeLockedReason: string | undefined,
    resources: Readonly<Record<ResourceId, number>>,
): QuoteTradeOff {
    const upgradeMissing = upgradeCost ? missingOfCost(upgradeCost, resources) : {};
    const forgeMissing = forgeCost ? missingOfCost(forgeCost, resources) : {};
    const upgradePayable = !!upgradeCost && isEmptyBag(upgradeMissing);
    const forgePayable = !!forgeCost && isEmptyBag(forgeMissing);
    const bothPayable = upgradePayable && forgePayable;
    // 分别可付但合计不够：任一资源的两项费用之和超出现有库存。
    let tradeOff = false;
    if (bothPayable && upgradeCost && forgeCost) {
        const keys = new Set([...Object.keys(upgradeCost), ...Object.keys(forgeCost)] as ResourceId[]);
        for (const key of keys) {
            const total = (upgradeCost[key] ?? 0) + (forgeCost[key] ?? 0);
            if (total > 0 && total > (resources[key] ?? 0)) { tradeOff = true; break; }
        }
    }
    return {
        upgradeCost, forgeCost, ...(forgeLockedReason ? { forgeLockedReason } : {}),
        upgradeMissing, forgeMissing, bothPayable, tradeOff,
        forgeAfterUpgrade: upgradePayable && forgeCost ? subMissing(forgeCost, upgradeCost, resources) : null,
        upgradeAfterForge: forgePayable && upgradeCost ? subMissing(upgradeCost, forgeCost, resources) : null,
    };
}
