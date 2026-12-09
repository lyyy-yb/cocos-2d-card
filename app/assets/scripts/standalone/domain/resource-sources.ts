/**
 * 资源来源提示（契约 sgcity-session.md §11）。
 *
 * 「养成收益能比较」要求缺料提示定位到对应产出：玩家看到「还缺精铁 15」时
 * 能知道去庄园哪条生产线、或者去哪里采集。来源知识集中在这里，
 * 转职页与后续其他缺料入口共用，不要在各页面各写一份。
 *
 * 庄园时速按当前庄园等级与 building.json 现算，与 getManorView 同一公式；
 * 探索侧只写格型来源（矿点/草药格/食材格/宝箱事件），不保证具体坐标。
 */
import type { DomainConfig } from './config';
import type { GameState } from './types';

/** 各资源的中文显示名（与 getManorView 的容量清单同表，勿改出两份）。 */
export const RESOURCE_NAMES: Record<string, string> = {
    silver: '银两', food: '食物', wood: '木材', iron: '精铁',
    blueprint: '图纸残页', herb: '草药', essence: '武魂精髓',
};

/** 庄园生产线名（getManorView 的 line.name 同口径）。 */
const MANOR_LINE_NAMES: Record<string, string> = {
    silver: '银两生产线', food: '食物生产线', wood: '木材生产线', iron: '精铁生产线',
    herb: '草药（保障线）',
};

/** 探索侧来源短语（不写具体坐标，地图上按格型找）。 */
const EXPEDITION_SOURCES: Record<string, string> = {
    food: '探索食材格',
    iron: '探索矿点',
    herb: '探索草药格',
    blueprint: '探索宝箱与事件',
    essence: '分解重复武将',
};

/** 庄园某资源当前时速。与 getManorView 的 rate 公式同源：表值优先，草药按等级兜底。 */
export function manorRatePerHour(state: GameState, config: DomainConfig, key: string): number {
    const level = state.buildings.manor || 1;
    const levelRow = config.buildings.find((b) => b.id === 'manor')?.levels[level - 1];
    if (key === 'herb') return levelRow?.productionPerHour.herb || 2 * level;
    return levelRow?.productionPerHour[key as 'silver' | 'food' | 'wood' | 'iron'] || 0;
}

/**
 * 缺料来源短语：资源 id → 「庄园·XX生产线（时速 N）或探索矿点」。
 * 只对有产线的资源写时速；探索来源与专属来源（分解/宝箱）拼在后面。
 */
export function resourceSourceHints(state: GameState, config: DomainConfig, keys: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const key of keys) {
        const parts: string[] = [];
        const rate = manorRatePerHour(state, config, key);
        if (MANOR_LINE_NAMES[key]) {
            parts.push(rate > 0 ? `庄园·${MANOR_LINE_NAMES[key]}（时速 ${rate}）` : `庄园·${MANOR_LINE_NAMES[key]}`);
        }
        const extra = EXPEDITION_SOURCES[key];
        if (extra) parts.push(extra);
        if (parts.length > 0) out[key] = parts.join('或');
    }
    return out;
}
