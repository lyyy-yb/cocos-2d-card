import { Color, EventTouch, Graphics, Node } from 'cc';
import { label, labelLeft } from '../../ui/Ui';
import { Ink, inkButton, inkPanel } from './inkstyle';
import type { EquipmentCardModel, SkillCardModel } from './components';

/**
 * 暖墨主题的页面级组件。
 *
 * <p>components.ts 里的同名组件是冷蓝灰旧色板，被工坊、仓库等 20+ 页面共用，
 * 动一处会波及全站；这里另起一套给武将三页用，两套并存互不影响。
 */

/**
 * 技能卡：名称、手动/自动、目标类型、消耗与冷却。
 *
 * <p>「手动还是自动」「打谁」是玩家最容易误会的两件事，所以都写成文字，不靠图标猜。
 */
export function inkSkillCard(
    parent: Node,
    model: SkillCardModel,
    opts: { x?: number; y: number; width?: number } = { y: 0 },
): void {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const y = opts.y;
    const row = inkPanel(parent, w, 76, x, y, `ink-skill:${model.id}`);
    const kind = model.manual ? '手动技' : '自动技';
    const target = model.target === 'self' ? '自身' : model.target === 'all' ? '群体' : '单体';
    labelLeft(row, `${model.name}${model.branch ? ' · 分支技' : ''}`, w - 40, 24,
        model.manual ? Ink.gold : Ink.paper, -w / 2 + 20, 20);
    labelLeft(row, `${kind} · 目标 ${target} · 消耗 ${model.energyCost}`
        + (model.cooldownTicks > 0 ? ` · 冷却 ${model.cooldownTicks} 回合` : ''),
    w - 40, 19, Ink.dim, -w / 2 + 20, -18);
}

/**
 * 装备卡：名称、品质、槽位、强化等级、两条词条、套装进度与占用状态。
 */
export function inkEquipmentCard(
    parent: Node,
    model: EquipmentCardModel,
    opts: { x?: number; y: number; width?: number; onTap?: () => void } = { y: 0 },
): void {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const y = opts.y;
    const row = inkPanel(parent, w, 130, x, y, `ink-equip:${model.itemUid}`);
    const title = `${model.name}${model.enhanceLevel > 0 ? ` +${model.enhanceLevel}` : ''}`;
    labelLeft(row, title, w - 40, 27, Ink.paper, -w / 2 + 20, 40);
    const flags: string[] = [model.qualityName, model.slotName];
    if (model.locked) flags.push('已锁定');
    if (model.wearer) flags.push(`佩戴中·${model.wearer}`);
    labelLeft(row, flags.join(' · '), w - 40, 19, Ink.dim, -w / 2 + 20, 10);
    if (model.affixes.length > 0) {
        labelLeft(row, `词条 · ${affixText(model.affixes[0])}`, w - 40, 20, Ink.paper, -w / 2 + 20, -20);
    }
    if (model.affixes.length > 1) {
        labelLeft(row, `词条 · ${affixText(model.affixes[1])}`, w - 40, 20, Ink.paper, -w / 2 + 20, -48);
    }
    if (model.setId) {
        inkSetRow(row, model.setId, model.setPieces ?? 0, { x: 0, y: -76, width: w });
    }
    if (opts.onTap) {
        row.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            opts.onTap!();
        });
    }
}

/** 词条文案：属性中文名 + 数值 + 可选取值范围。 */
function affixText(affix: { stat: string; value: number; range?: string }): string {
    const names: Record<string, string> = { hp: '生命', atk: '攻击', def: '防御', spd: '速度' };
    const name = names[affix.stat] ?? affix.stat;
    return `${name} +${affix.value}${affix.range ? `（${affix.range}）` : ''}`;
}

/** 套装行：套装名 + 已集件数 + 2/4 件进度。 */
export function inkSetRow(
    parent: Node,
    setId: string,
    pieces: number,
    opts: { x?: number; y: number; width?: number } = { y: 0 },
): void {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const active2 = pieces >= 2;
    const active4 = pieces >= 4;
    const text = `套装 · ${setId} ${pieces}/4　二件套${active2 ? '已激活' : '未激活'}　四件套${active4 ? '已激活' : '未激活'}`;
    labelLeft(parent, text, w - 40, 20, active2 ? Ink.gold : Ink.dim, x - w / 2 + 20, opts.y);
}

/** 空态：虚线金框 + 说明 + 可选行动按钮。 */
export function inkEmptyState(
    parent: Node,
    text: string,
    opts: { x?: number; y: number; width?: number; action?: string; onAction?: () => void } = { y: 0 },
): void {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const h = opts.action ? 168 : 120;
    const box = inkPanel(parent, w, h, x, opts.y, 'ink-empty');
    labelLeft(box, text, w - 48, 21, Ink.dim, -w / 2 + 24, opts.action ? 24 : 0);
    if (opts.action && opts.onAction) {
        inkButton(box, opts.action, 220, 50, 0, -38, opts.onAction, 'primary', 22);
    }
}

/**
 * 虚线金框：空位与占位用的描边方框。
 *
 * <p>用短段线拼出来，比整圈实线更像「待填」。
 */
export function inkDashedFrame(parent: Node, w: number, h: number, x = 0, y = 0): Node {
    const n = new Node('ink-dashed');
    n.layer = parent.layer;
    parent.addChild(n);
    const g = n.addComponent(Graphics);
    g.lineWidth = 2;
    g.strokeColor = Ink.goldDim;
    const seg = 14;
    const gap = 10;
    const draw = (x1: number, y1: number, x2: number, y2: number): void => {
        const len = Math.abs(x2 - x1) + Math.abs(y2 - y1);
        const steps = Math.max(1, Math.floor(len / (seg + gap)));
        for (let i = 0; i < steps; i += 1) {
            const t0 = (i * (seg + gap)) / len;
            const t1 = (i * (seg + gap) + seg) / len;
            g.moveTo(x1 + (x2 - x1) * t0, y1 + (y2 - y1) * t0);
            g.lineTo(x1 + (x2 - x1) * t1, y1 + (y2 - y1) * t1);
        }
        g.stroke();
    };
    const hw = w / 2;
    const hh = h / 2;
    draw(-hw, -hh, hw, -hh);
    draw(hw, -hh, hw, hh);
    draw(hw, hh, -hw, hh);
    draw(-hw, hh, -hw, -hh);
    return n;
}
