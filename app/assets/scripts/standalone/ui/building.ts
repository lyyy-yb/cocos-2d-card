import { Node } from 'cc';
import { button, labelLeft, Palette, rect } from '../../ui/Ui';
import { Ink, inkButton, inkPanel } from './inkstyle';
import type { DomainConfig } from '../domain';
import { equipmentQualityName, resourceName, SkinFn } from './components';
import { cardLines } from './layout';

/** 建筑升级行的统一视图模型。 */
export interface BuildingUpgradeModel {
    id: string;
    name: string;
    /** 当前等级。 */
    level: number;
    /** 是否还有下一级（false = 已满级）。 */
    hasNext: boolean;
    /** 升级费用；没有下一级时为空。 */
    cost: Record<string, number>;
    /** 下一级的效果摘要（产量 / 容量 / 槽位）。 */
    effect: string;
}

/** 建筑中文名。 */
export const BUILDING_NAMES: Record<string, string> = {
    manor: '庄园', tavern: '酒馆', workshop: '工坊', warehouse: '仓库',
};

/** 从配置与存档算出某栋建筑的升级读模型。 */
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
    // levels[level] 是下一级的数据（levels[0] 是 1 级）。
    const next = building.levels[level];
    if (!next) {
        return { id: buildingId, name, level, hasNext: false, cost: {}, effect: '已满级' };
    }
    const production = Object.entries(next.productionPerHour ?? {})
        .filter(([, v]) => v > 0)
        .map(([k, v]) => `${resourceName(k)} +${v}/时`);
    const capacity = Object.entries(next.capacity ?? {})
        .filter(([, v]) => v > 0)
        .map(([k, v]) => `${resourceName(k)} ${v}`);
    const effects: string[] = [];
    if (production.length > 0) {
        effects.push(`下级产量：${production.join(' ')}`);
    }
    if (capacity.length > 0) {
        effects.push(`下级容量 +${capacity.join(' +')}`);
    }
    if (buildingId === 'workshop') {
        effects.push(`可打造至${equipmentQualityName(next.forgeQuality)}装`);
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

/**
 * 建筑升级行：名称、当前等级、下一级效果、费用与升级按钮。
 *
 * <p>基线 §4.1.2 要求「成本、产量、容量进入各自详情，不在主页全部展开」，
 * 所以这条只出现在对应建筑的页面里（庄园 / 酒馆 / 工坊 / 仓库）。
 */
export function buildingUpgradeRow(
    parent: Node,
    model: BuildingUpgradeModel,
    opts: { y: number; width?: number; skin?: SkinFn; onUpgrade: () => void; ink?: boolean },
): void {
    const w = opts.width ?? 690;
    // 暖墨页（酒馆）用暖墨版升级行；其余页仍是原来的冷色版。
    const ink = opts.ink === true;
    const row = ink
        ? inkPanel(parent, w, 96, 0, opts.y, `building:${model.id}`)
        : rect(parent, w, 96, Palette.panel, 0, opts.y, `building:${model.id}`);
    if (!ink) {
        opts.skin?.(row, 'panel-main');
    }
    labelLeft(parent, `${model.name} Lv ${model.level}`, 170, 24, ink ? Ink.gold : Palette.gold, -w / 2 + 16, opts.y + 22);
    // 按词块/标点安全折行，避免把数字（+11/时）或中文词（图纸残页）硬劈成两行。
    const effectLines = cardLines(model.hasNext ? model.effect : '已满级', w - 180, 19);
    effectLines.slice(0, 2).forEach((line, i) => {
        labelLeft(parent, line, w - 170, 19, model.hasNext ? (ink ? Ink.dim : Palette.dim) : (ink ? Ink.jade : Palette.heal),
            -w / 2 + 16, opts.y - 8 - i * 26);
    });
    if (!model.hasNext) {
        return;
    }
    const costText = Object.entries(model.cost)
        .filter(([, v]) => v > 0)
        .map(([k, v]) => `${resourceName(k)} ${v}`)
        .join('　');
    // 费用挪到标题那一行（名称与按钮之间的空档），给效果摘要腾出两行。
    labelLeft(parent, costText ? `费用 · ${costText}` : '费用 · 免费', 310, 19, ink ? Ink.paper : Palette.text,
        -w / 2 + 200, opts.y + 22);
    if (ink) {
        inkButton(parent, '升级', 130, 48, 250, opts.y, opts.onUpgrade, 'primary', 22);
        return;
    }
    const btn = button(parent, '升级', 130, 48, 250, opts.y, opts.onUpgrade, Palette.accent, 22);
    opts.skin?.(btn, 'btn-primary');
}
