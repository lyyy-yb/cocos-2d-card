/**
 * 地图解锁前置与双报价取舍（QX1-a/b；接缝契约 2026-12-19 节「共用前置判断」的落点）。
 *
 * 主城军令、选图锁卡、工坊双报价共用同一套前置与缺口判断，不要各页各写一份；
 * 报价由会话 costOf 统一给出，这里只做纯计算与文案组装。纯 TS：无 cc、无时间、全整数。
 */
import type { DomainConfig, ResourceBag, ResourceId } from './config';
import type { GameState, GameSession } from './types';
import { getStory } from './personalStories';
import { RESOURCE_NAMES } from './resource-sources';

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

/** 军令和任务共用同一个下一步。一次性任务的领取状态不参与选图。 */
export function campaignAction(state: Readonly<GameState>, config: DomainConfig): {
    title: string; target: 'expedition' | 'tower' | 'workshop'; mapId?: string;
} {
    if (state.tower.pendingSettlementKey) return { title: '继续守关战', target: 'tower' };
    const exp = state.expedition;
    if (exp) {
        const location = config.maps.find(m => m.id === exp.mapId)?.name;
        const action = exp.pendingSettlementKey ? '继续遭遇战' : exp.pendingEventId ? '处理遭遇'
            : exp.objectiveDone ? '结算带回' : '继续探索';
        return { title: action + (location ? ' · ' + location : ''), target: 'expedition' };
    }
    const next = config.maps.slice().sort((a,b) => a.order - b.order)
        .find(m => state.maps[m.id]?.unlocked && !state.maps[m.id]?.firstCleared);
    if (next) return { title: '出征 · ' + next.name, target: 'expedition', mapId: next.id };
    const gap = nearestUnlockGap(state, config);
    if (gap) return {
        title: gapHeadline(gap), mapId: gap.mapId,
        target: gap.bossOk && gap.building?.id === 'workshop' ? 'workshop' : 'expedition',
    };
    return { title: '挑战试炼塔', target: 'tower' };
}

/**
 * 装备来源短文案（DC1-a：图鉴/仓库/工坊/装备详情共用，勿在页面各写一份）。
 * 绑定专属（hero:*）按剧情登记表给真实去处；塔装给层号；普通图给图名；未知不给内部键。
 */
export function sourceLabelFor(config: DomainConfig, row: { sourceMapId: string; unlockCondition?: { signatureUnlockId?: string } }): string {
    const id = row.sourceMapId;
    const story = getStory(row.unlockCondition?.signatureUnlockId);
    if (id && id.indexOf('hero:') === 0 && story?.status === 'live' && story.mapId) {
        const storyMap = config.maps.find((m) => m.id === story.mapId);
        if (storyMap) return storyMap.name;
    }
    if (id && id.indexOf('hero:') === 0) {
        const hero = config.heroes.find((h) => h.id === id.slice(5));
        return hero ? `需拥有武将「${hero.name}」` : '来源未知';
    }
    if (!id) return '来源未知';
    if (/^tower-[1-9]\d*$/.test(id)) return `试炼塔第 ${id.slice(6)} 层`;
    const map = config.maps.find((m) => m.id === id);
    return map?.name ?? '来源未知';
}


/** 建筑升级行的统一视图模型（QX1-c：下一等级总值与净增分列）。 */
export interface BuildingUpgradeModel {
    id: string;
    name: string;
    level: number;
    hasNext: boolean;
    cost: Record<string, number>;
    effect: string;
}

const QUALITY_NAMES: Record<number, string> = { 0: '唯一奇物', 1: '白', 2: '蓝', 3: '紫', 4: '橙', 5: '红', 6: '彩' };
const resourceName = (k: string) => RESOURCE_NAMES[k] ?? k;

/** 从配置与存档算出某栋建筑的升级读模型。levels[level] 是下一级（levels[0] 是 1 级）。 */
export function buildingUpgradeModel(
    config: DomainConfig,
    buildings: Record<string, number>,
    buildingId: string,
): BuildingUpgradeModel {
    const building = config.buildings.find((b) => b.id === buildingId);
    const level = buildings[buildingId] ?? 1;
    const name = BUILDING_NAMES[buildingId] ?? buildingId;
    if (!building) {
        return { id: buildingId, name, level, hasNext: false, cost: {}, effect: '' };
    }
    const next = building.levels[level];
    if (!next) {
        return { id: buildingId, name, level, hasNext: false, cost: {}, effect: '已满级' };
    }
    // QX1-c：下一等级总值与本次净增分列（当前 → 下级总值（+净增）），不再把总值写成「+N」。
    const currentValues = building.levels[level - 1] ?? {};
    const production = Object.entries(next.productionPerHour ?? {})
        .filter(([, v]) => v > 0)
        .map(([k, v]) => {
            const cur = (currentValues.productionPerHour as Record<string, number> | undefined)?.[k] ?? 0;
            return `${resourceName(k)} ${cur}→${v}（+${v - cur}/时）`;
        });
    const capacity = Object.entries(next.capacity ?? {})
        .filter(([, v]) => v > 0)
        .map(([k, v]) => {
            const cur = (currentValues.capacity as Record<string, number> | undefined)?.[k] ?? 0;
            return `${resourceName(k)} ${cur}→${v}（+${v - cur}）`;
        });
    const effects: string[] = [];
    if (production.length > 0) {
        effects.push(`下级产量：${production.join(' ')}`);
    }
    if (capacity.length > 0) {
        effects.push(`下级容量：${capacity.join(' ')}`);
    }
    if (buildingId === 'workshop') {
        effects.push(`可打造至${QUALITY_NAMES[next.forgeQuality] ?? next.forgeQuality}装`);
    }
    if (buildingId === 'tavern') {
        const count = config.heroes.filter((hero) => hero.acquire === 'tavern' && hero.requiredTavernLevel === level + 1).length;
        effects.push(`新增 ${count} 名可招募武将`);
    }
    return {
        id: buildingId,
        name,
        level,
        hasNext: true,
        cost: (next.cost ?? {}) as Record<string, number>,
        effect: effects.join(' · ') || '下一级可用',
    };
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

function fmtBag(bag: ResourceBag | Record<string, number | undefined> | null | undefined): string {
    if (!bag) return '—';
    const parts = Object.entries(bag)
        .filter(([, n]) => (n ?? 0) > 0)
        .map(([k, n]) => `${resourceName(k)}${n}`);
    return parts.join(' · ') || '无';
}

/** 主线被工坊挡住时，仅从已通关且能调整缺料产出的分城中选择入口。 */
export function workshopSupply(session: Pick<GameSession, 'state' | 'costOf'>, config: DomainConfig) {
    const gap = nearestUnlockGap(session.state, config);
    if (!gap?.bossOk || gap.building?.id !== 'workshop') return null;
    const quote = session.costOf('building', 'workshop');
    if (!quote.ok) return null;
    const missing = quote.value.missing;
    const keys = Object.keys(missing).filter(k => missing[k] > 0);
    const city = config.maps.find(m => session.state.maps[m.id]?.firstCleared && m.estate &&
        (keys.includes(m.estate.civil) || keys.includes(m.estate.military)));
    const note = keys.length ? '还缺' + keys.map(k => resourceName(k) + missing[k]).join('、') : '材料已齐';
    return { text: `${gap.mapName}需工坊 ${gap.building.need} 级 · ${note}`, cityId: city?.id };
}

/** 升一级只会解除对应的工坊门槛，不能代替图纸、剧情、绑定武将或转职。 */
export function workshopQuoteLines(session: Pick<GameSession, 'state' | 'costOf'>,
    config: DomainConfig, recipeId: string): string[] {
    const gap = nearestUnlockGap(session.state, config);
    const row = config.equipment.find(e => e.id === recipeId);
    if (!row || !gap?.bossOk || gap.building?.id !== 'workshop') return [];
    const building = gap.building;
    const up = session.costOf('building', 'workshop');
    const forge = session.costOf('forge', recipeId);
    if (!up.ok || !forge.ok) return [];
    const { cost, missing } = forge.value;
    const blocked = missing.uniqueOwned ? '已拥有，无需重复打造'
        : missing.storyLocked ? '请先完成专属剧情或领取凭证'
        : missing.ownerHeroLocked ? '请先招募绑定武将'
        : missing.professionRankLocked ? `绑定武将还需转职 ${missing.professionRankLocked} 阶`
        : missing.blueprintLocked ? '尚未获得图纸' : '';
    if (blocked) return [`「${row.name}」${blocked}`];
    const need = missing.workshopLevelLocked ? building.current + missing.workshopLevelLocked
        : missing.qualityLocked ? config.buildings.find(b => b.id === 'workshop')
            ?.levels.find(l => l.forgeQuality >= row.quality)?.level : undefined;
    if (missing.qualityLocked && !need) return [`「${row.name}」超出工坊可打造品质`];
    if (need && need > building.current + 1) {
        return [`「${row.name}」需要工坊 ${need} 级，升一级后仍无法打造`];
    }
    const lock = need ? `工坊 ${need} 级才解锁` : undefined;
    const trade = quoteTradeOff(up.value.cost, lock ? null : cost, lock, session.state.resources);
    return dualQuoteLines(building, row.name, trade, lock ? cost : null, session.state.resources);
}

/**
 * QX1-b 取舍文案：
 * - 仅差一级工坊（600/120/72 样例）→ 展示升级后余料能否打造；
 * - 分别可付合计不够（420/120/30 样例）→ 两个顺序的缺额并列；
 * - 单项缺料或仅一项可付（490/59/33、485/145/1 样例）→ 单列原缺口及操作后新增缺口；
 * - 两项合计够（460/120/48 样例）→ 返回空数组（无冲突警告）。
 */
export function dualQuoteLines(
    building: { name: string; need: number; current: number },
    recipeName: string,
    trade: QuoteTradeOff,
    lockedForgeCost?: ResourceBag | null,
    resources?: Readonly<Record<ResourceId, number>>,
): string[] {
    if (!trade.upgradeCost) return [];
    const upgradeText = `升${building.name}${building.need}级需 ${fmtBag(trade.upgradeCost)}`;
    if (trade.forgeLockedReason) {
        const costAfter = lockedForgeCost ?? trade.forgeCost;
        if (isEmptyBag(trade.upgradeMissing) && costAfter && resources) {
            const rem: ResourceBag = {};
            for (const k of Object.keys(costAfter) as ResourceId[]) {
                const left = (resources[k] ?? 0) - (trade.upgradeCost[k] ?? 0);
                if (left > 0) rem[k] = left;
            }
            const shortAfter = missingOfCost(costAfter, rem as Readonly<Record<ResourceId, number>>);
            const detail = isEmptyBag(shortAfter)
                ? `升级后余 ${fmtBag(rem)} 可造（需 ${fmtBag(costAfter)}）`
                : `升级后余 ${fmtBag(rem)}，打造仍缺 ${fmtBag(shortAfter)}`;
            return [
                `${upgradeText}；「${recipeName}」${trade.forgeLockedReason}，必须先升工坊。`,
                detail,
            ];
        }
        return [
            `${upgradeText}；「${recipeName}」${trade.forgeLockedReason}。`,
            costAfter ? `需先升工坊（打造需 ${fmtBag(costAfter)}）。` : '需先解锁配方与工坊等级。',
        ];
    }
    if (trade.tradeOff && trade.forgeAfterUpgrade && trade.upgradeAfterForge) {
        return [
            `工坊升级与「${recipeName}」（需 ${fmtBag(trade.forgeCost)}）分别可付、合计不够：`,
            `先升工坊则打造缺 ${fmtBag(trade.forgeAfterUpgrade)}；先打造则升级缺 ${fmtBag(trade.upgradeAfterForge)}。`,
            `只查看，不扣款。`,
        ];
    }
    if (!trade.bothPayable) {
        const upOk = isEmptyBag(trade.upgradeMissing);
        const forgeOk = !!trade.forgeCost && isEmptyBag(trade.forgeMissing);
        if (forgeOk && !upOk && trade.upgradeAfterForge) {
            const extra: ResourceBag = {};
            for (const [k, v] of Object.entries(trade.upgradeAfterForge) as Array<[ResourceId, number | undefined]>) {
                const diff = (v ?? 0) - (trade.upgradeMissing[k] ?? 0);
                if (diff > 0) extra[k] = diff;
            }
            const extraText = !isEmptyBag(extra) ? `（新增缺 ${fmtBag(extra)}）` : '';
            return [
                `仅够造「${recipeName}」（需 ${fmtBag(trade.forgeCost)}）；升工坊原缺 ${fmtBag(trade.upgradeMissing)}。`,
                `先造「${recipeName}」后，升工坊缺 ${fmtBag(trade.upgradeAfterForge)}${extraText}。`,
            ];
        }
        if (upOk && !forgeOk && trade.forgeAfterUpgrade) {
            return [
                `${upgradeText}（可付）；造「${recipeName}」原缺 ${fmtBag(trade.forgeMissing)}。`,
                `先升工坊后，打造缺 ${fmtBag(trade.forgeAfterUpgrade)}。`,
            ];
        }
        return [`升工坊缺 ${fmtBag(trade.upgradeMissing)}；造「${recipeName}」缺 ${fmtBag(trade.forgeMissing)}。`];
    }
    return [];
}
