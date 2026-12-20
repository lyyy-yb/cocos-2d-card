import { Node } from 'cc';
import { labelLeft } from '../../ui/Ui';
import { Ink, inkButton, inkPanel } from './inkstyle';
import { cardLines } from './layout';
import { resourceName, type SkinFn } from './components';
import { BUILDING_NAMES, buildingUpgradeModel, type BuildingUpgradeModel } from '../domain/unlock';

export { BUILDING_NAMES, buildingUpgradeModel } from '../domain/unlock';
export type { BuildingUpgradeModel } from '../domain/unlock';
/**
 * 建筑升级行：名称、当前等级、下一级效果、费用与升级按钮。
 *
 * <p>统一使用 v3 无边线色块风格，并按实际效果折行数动态撑开卡片高度，禁止静默截断。
 */
export function buildingUpgradeRow(
    parent: Node,
    model: BuildingUpgradeModel,
    opts: { y: number; width?: number; skin?: SkinFn; onUpgrade: () => void; ink?: boolean },
): number {
    const w = opts.width ?? 690;
    const effectLines = cardLines(model.hasNext ? model.effect : '已满级', w - 180, 19);
    const linesCount = Math.max(1, effectLines.length);
    const h = Math.max(96, 52 + linesCount * 26);
    const top = h / 2;
    inkPanel(parent, w, h, 0, opts.y, `building:${model.id}`);
    labelLeft(parent, `${model.name} Lv ${model.level}`, 170, 24, Ink.gold, -w / 2 + 16, opts.y + top - 26);
    effectLines.forEach((line, i) => {
        labelLeft(parent, line, w - 170, 19, model.hasNext ? Ink.dim : Ink.jade,
            -w / 2 + 16, opts.y + top - 56 - i * 26);
    });
    if (!model.hasNext) {
        return h;
    }
    const costText = Object.entries(model.cost)
        .filter(([, v]) => v > 0)
        .map(([k, v]) => `${resourceName(k)} ${v}`)
        .join('　');
    labelLeft(parent, costText ? `费用 · ${costText}` : '费用 · 免费', 310, 19, Ink.paper,
        -w / 2 + 200, opts.y + top - 26);
    inkButton(parent, '升级', 130, 48, 250, opts.y, opts.onUpgrade, 'primary', 22);
    return h;
}
