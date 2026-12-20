import { heroJobs, type JobId } from '../contract/heroJobs';
import { BlockInputEvents, Color, EditBox, EventTouch, Label, Node } from 'cc';
import {
    accentBar, AptitudeColor, bottomScrimBand, button, cardFrame, chip, FontSize, iconGlyph, label, labelLeft,
    make, Palette, panel, rect, roundRect, Radius,
} from '../../ui/Ui';
import { isDarkTheme, ThemeColors } from '../../ui/framework/Theme';
import { heroPower } from '../domain';
import { TICK_RATE } from '../domain/battle/constants';
export { heroPower };
import type { AptitudeTier, DomainConfig, GameSession, HeroState } from '../domain';
import type { GameState } from '../domain/types';
import { uiManager } from '../../ui/framework/UIManager';
import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { pageSize } from './kit';

/**
 * 共享 UI 组件与统一视图模型（基线 §3.5.6 / M0-5）。
 *
 * <p>基线原文：「英雄卡、技能卡、装备卡、词条行、套装行、费用行、资源缺口、空态、
 * 红点、Toast 全部共享组件和统一视图模型。」原先每个页面各画各的，同一条信息在
 * 酒馆和详情页长得不一样，玩家要重新学一次；这一层把口径收在一处。
 *
 * <p>两条硬约束（§3.5.7）：
 * 1. 文字不是唯一反馈，颜色不是唯一编码——资质、品质、状态都同时写文字；
 * 2. 候选模式与已招募模式共用同一套视图模型（§8.1），候选不伪造装备与状态。
 */

/** 换肤回调：把占位色块换成素材。组件不直接依赖页面实例。 */
export type SkinFn = (node: Node | null, name: string) => void;

// ---------------------------------------------------------------- 统一视图模型

/** 英雄卡的统一视图模型：候选与已招募共用同一份形状。 */
export interface HeroCardModel {
    uid: string;
    heroId: string;
    name: string;
    classId: string;
    level: number;
    aptitudeTier: AptitudeTier;
    aptitudeName: string;
    /** 重伤层数；0 = 健康。候选恒为 0（不伪造状态）。 */
    injured: number;
    /** 是否已在编队里。 */
    onField: boolean;
    /** 战力读数。 */
    power: number;
    /** 是否已拥有（候选模式用）。 */
    owned: boolean;
}

/** 装备卡的统一视图模型。 */
export interface EquipmentCardModel {
    itemUid: string;
    name: string;
    slot: string;
    slotName: string;
    /** 品质：0 奇物（无品质）、1 白、2 蓝、3 紫、4 橙、5 红。 */
    quality: number;
    qualityName: string;
    enhanceLevel: number;
    affixes: Array<{ stat: string; value: number; range?: string }>;
    setId?: string;
    setPieces?: number;
    locked?: boolean;
    /** 穿戴者名字；未穿戴为空。 */
    wearer?: string;
}

/** 技能卡的统一视图模型。 */
export interface SkillCardModel {
    id: string;
    name: string;
    /** true = 手动技（玩家点），false = 自动技。 */
    manual: boolean;
    /** 目标类型：单体 / 群体 / 自身。 */
    target?: string;
    energyCost: number;
    cooldownTicks: number;
    /** 是否属于分支技（转职后才有）。 */
    branch?: boolean;
    /** 机制标签（如：可打断蓄力 / 治疗 / 护盾 / 群体），帮助玩家一眼识别核心战术价值。 */
    tags?: string[];
}

export function effectDurationText(text: string): string {
    return text.replace(/(\d+)\s*(?:刻|ticks?\b)/gi,
        (_, ticks) => Math.round(Number(ticks) * 10 / TICK_RATE) / 10 + ' 秒');
}

export function skillCardInfo(model: SkillCardModel, tickRate = TICK_RATE): string {
    const targets: Record<string,string> = {
        currentTarget:'当前目标', frontEnemy:'敌方前排', backEnemy:'敌方后排',
        lowestHpEnemy:'最弱敌人', lowestHpAlly:'最弱友军', randomEnemy:'随机敌人',
        allEnemies:'敌方全体', allAllies:'己方全体', self:'自身', all:'群体',
    };
    const target = targets[model.target ?? 'currentTarget'] ?? '单体';
    const cd = Math.round(model.cooldownTicks * 10 / tickRate) / 10;
    return `${model.manual ? '手动技' : '自动技'} · ${target} · 消耗 ${model.energyCost}` + (cd > 0 ? ` · 冷却 ${cd} 秒` : '');
}

// ---------------------------------------------------------------- 口径与读数

/**
 * 兵器职业优先。旧数据的战法标签由配置表提供。
 * 传入兜底表避免页面没有 session 上下文时也显示内部键（tab 页、静态预览）。
 */
let classNames: Record<string, string> = {};
export function setClassNameTable(names: Record<string, string>): void { classNames = names; }
export function classNameOf(id: string): string {
    return heroJobs[id as JobId]?.job ?? classNames[id] ?? '';
}

/** 术语表把手：显示名优先来自 term.json；未加载时用内置兜底，不显示内部键。 */
let termTable: import('../data').TermTable | null = null;
export function setTermTable(table: import('../data').TermTable | null): void { termTable = table; }
function term(category: string, id: string | number, fallback: string): string {
    return termTable?.categories[category]?.[String(id)] || fallback;
}

/** 五档资质中文名。 */
export function aptitudeName(tier: number): string {
    return term('aptitude', tier,
        ({ 1: '三流', 2: '二流', 3: '一流', 4: '绝世', 5: '封神' } as Record<number, string>)[tier] ?? '未知');
}

/** 阵营中文名：配置里也可能已有中文，这里只兜住内部键。 */
export function campName(camp: string): string {
    return term('camp', camp,
        ({ SHU: '蜀', WEI: '魏', WU: '吴', GOD: '神', DEMON: '魔', 群: '群雄', 晋: '晋' } as Record<string, string>)[camp] ?? camp);
}

/** 五档资质颜色（与 Ui.ts 的 AptitudeColor 同源）。 */
export function aptitudeColor(tier: number): Color {
    return AptitudeColor[Math.min(5, Math.max(1, tier)) - 1] ?? AptitudeColor[0];
}

/** 装备品质中文名。口径与《装备与专武配置总表》一致：0 = 唯一奇物，1 白 2 蓝 3 紫 4 橙 5 红 6 彩。 */
export function equipmentQualityName(quality: number): string {
    return term('quality', quality,
        ({ 0: '唯一奇物', 1: '白', 2: '蓝', 3: '紫', 4: '橙', 5: '红', 6: '彩' } as Record<number, string>)[quality] ?? '白');
}

/** 装备品质颜色（明暗双主题自适应高对比）：颜色只是辅助，名字始终写在卡面上。 */
export function equipmentQualityColor(quality: number): Color {
    const dark = isDarkTheme();
    return ({
        0: dark ? new Color(238, 188, 92, 255) : new Color(164, 108, 28, 255),
        1: dark ? new Color(172, 192, 190, 255) : new Color(76, 94, 92, 255),
        2: dark ? new Color(92, 176, 255, 255) : new Color(36, 110, 184, 255),
        3: dark ? new Color(188, 128, 255, 255) : new Color(128, 66, 186, 255),
        4: dark ? new Color(246, 166, 78, 255) : new Color(196, 102, 24, 255),
        5: dark ? new Color(242, 106, 98, 255) : new Color(200, 56, 48, 255),
        6: dark ? new Color(248, 196, 86, 255) : new Color(184, 114, 16, 255),
    } as Record<number, Color>)[quality] ?? Palette.text;
}

/** 七槽中文名；历史军印槽已归入奇物，只在迁移提示里出现。 */
export const SLOT_NAMES: Record<string, string> = {
    weapon: '武器',
    helmet: '头盔',
    armor: '防具',
    leggings: '绑腿',
    boots: '战靴',
    mount: '战马',
    trinket: '奇物',
};

/** 槽位中文名。 */
export function slotName(slot: string): string {
    return term('slot', slot, SLOT_NAMES[slot] ?? slot);
}

/** 词条属性中文名。 */
export function statName(stat: string): string {
    return ({ hp: '生命', atk: '攻击', def: '防御', spd: '速度' } as Record<string, string>)[stat] ?? stat;
}

/** 候选摘要 / 已招募详情共用的英雄视图模型。 */
export function heroCardModel(
    config: DomainConfig,
    hero: HeroState,
    state: GameSession['state'],
    opts: { onField?: boolean; owned?: boolean } = {},
): HeroCardModel {
    const row = config.heroes.find((h) => h.id === hero.heroId);
    const tier = (hero.aptitudeTier ?? row?.aptitudeTier ?? 1) as AptitudeTier;
    return {
        uid: hero.uid,
        heroId: hero.heroId,
        name: row?.name ?? hero.heroId,
        classId: row?.jobId ?? '',
        level: hero.level,
        aptitudeTier: tier,
        aptitudeName: aptitudeName(tier),
        injured: hero.injured ?? 0,
        onField: opts.onField ?? false,
        power: heroPower(config, hero, state),
        owned: opts.owned ?? true,
    };
}

// ---------------------------------------------------------------- 共享组件

/**
 * 英雄卡：姓名、等级、职业、五档资质、状态。
 *
 * <p>资质用「描边 + 文字」双编码；重伤、已上阵也写文字，不靠颜色说话。
 */
export function heroCard(
    parent: Node,
    model: HeroCardModel,
    opts: { x?: number; y: number; width?: number; skin?: SkinFn; onTap?: () => void } = { y: 0 },
): Node {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const y = opts.y;
    const row = rect(parent, w, 104, Palette.panel, x, y, `hero:${model.uid}`);
    opts.skin?.(row, 'panel-main');
    accentBar(row, w, 104, aptitudeColor(model.aptitudeTier));
    labelLeft(parent, model.name, w - 60, 32, Palette.gold, x - w / 2 + 16, y + 28);
    const state: string[] = [];
    if (model.injured > 0) {
        state.push(`重伤 ${model.injured} 层`);
    }
    if (model.onField) {
        state.push('已上阵');
    }
    if (!model.owned) {
        state.push('未招募');
    }
    const className = classNameOf(model.classId);
    labelLeft(parent, `Lv ${model.level} · ${className} · 资质·${model.aptitudeName}`,
        w - 60, 21, aptitudeColor(model.aptitudeTier), x - w / 2 + 16, y - 2);
    labelLeft(parent, `战力 ${model.power}${state.length > 0 ? ` · ${state.join(' · ')}` : ''}`,
        w - 60, 20, model.injured > 0 ? Palette.hpEnemy : Palette.dim, x - w / 2 + 16, y - 30);
    if (opts.onTap) {
        row.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            opts.onTap!();
        });
    }
    return row;
}

/** 装备槽位/专武名对应的写实图标资源键（落在 ui/atlas/equip-*.jpg）。 */
export function equipmentIconName(slot: string, itemName?: string): string {
    if (slot === 'weapon' && itemName?.includes('盾')) return 'equip-shield';
    if (slot === 'weapon' && itemName) {
        if (/戟/.test(itemName)) return 'equip-halberd';
        if (/矛|枪/.test(itemName)) return 'equip-spear';
        if (/鞭/.test(itemName)) return 'equip-whip';
        if (/斧/.test(itemName)) return 'equip-axe';
        if (/锤|槌|骨朵/.test(itemName)) return 'equip-heavy';
        if (/针/.test(itemName)) return 'equip-needle';
        if (/羽扇/.test(itemName)) return 'equip-feather';
        if (/长柄刀|大刀|三尖刀/.test(itemName)) return 'equip-guanyu-blade';
        if (/刀|刃/.test(itemName) && !itemName.includes('青龙偃月')) return 'equip-blade';
    }
    if (slot === 'weapon' && itemName?.includes('杖')) return 'equip-staff';
    if (slot === 'armor' && itemName && /衣|袍|氅/.test(itemName)) return 'equip-robe';
    if (slot === 'weapon' && itemName?.includes('扇')) return 'equip-fan';
    if (slot === 'weapon' && itemName && /弓|弩/.test(itemName)) return 'equip-bow';
    if (itemName && itemName.includes('青龙偃月')) return 'equip-guanyu-blade';
    const map: Record<string, string> = {
        weapon: 'equip-weapon',
        armor: 'equip-armor',
        helmet: 'equip-helm',
        helm: 'equip-helm',
        leggings: 'equip-gauntlet',
        gauntlet: 'equip-gauntlet',
        boots: 'equip-boots',
        trinket: 'equip-trinket',
        mount: 'equip-mount',
    };
    return map[slot] ?? 'equip-weapon';
}

/**
 * 装备卡：名称、品质、槽位、强化等级、两条词条、套装进度与占用状态。
 */
export function equipmentCard(
    parent: Node,
    model: EquipmentCardModel,
    opts: { x?: number; y: number; width?: number; skin?: SkinFn; onTap?: () => void } = { y: 0 },
): Node {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const y = opts.y;
    const row = rect(parent, w, 116, Palette.panel, x, y, `equip:${model.itemUid}`);
    opts.skin?.(row, 'panel-main');
    accentBar(row, w, 116, equipmentQualityColor(model.quality));
    const iconBox = roundRect(parent, 82, 82, Radius.avatar, Palette.ink, x - w / 2 + 54, y, `equip-icon:${model.itemUid}`);
    opts.skin?.(iconBox, equipmentIconName(model.slot, model.name));
    const textX = x - w / 2 + 108;
    const title = `${model.name}${model.enhanceLevel > 0 ? ` +${model.enhanceLevel}` : ''}`;
    labelLeft(parent, title, w - 160, 28, equipmentQualityColor(model.quality), textX, y + 34);
    const flags: string[] = [model.qualityName, model.slotName];
    if (model.locked) {
        flags.push('已锁定');
    }
    if (model.wearer) {
        flags.push(`佩戴中·${model.wearer}`);
    }
    labelLeft(parent, flags.join(' · '), w - 160, 19, Palette.dim, textX, y + 6);
    if (model.affixes.length) {
        const summary = model.affixes.map(a => statName(a.stat) + ' +' + a.value).join('  ·  ');
        labelLeft(parent, summary, w - 266, 20, Palette.text, textX, y - 30);
    }
    if (model.setId) {
        setRow(parent, model.setId, model.setPieces ?? 0, { x, y: y - 74, width: w });
    }
    if (opts.onTap) {
        row.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            opts.onTap!();
        });
    }
    return row;
}

/**
 * 技能卡：名称、手动/自动、目标类型、消耗与冷却。
 *
 * <p>「手动还是自动」「打谁」是玩家最容易误会的两件事，所以都写成文字，不靠图标猜。
 */
export function skillCard(
    parent: Node,
    model: SkillCardModel,
    opts: { x?: number; y: number; width?: number; skin?: SkinFn } = { y: 0 },
): Node {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const row = rect(parent, w, 68, Palette.panel, x, opts.y, `skill:${model.id}`);
    opts.skin?.(row, 'panel-main');
    labelLeft(parent, `${model.name}${model.branch ? ' · 分支技' : ''}`, w - 60, 24,
        model.manual ? Palette.gold : Palette.text, x - w / 2 + 16, opts.y + 16);
    labelLeft(parent, skillCardInfo(model), w - 60, 19, Palette.dim, x - w / 2 + 16, opts.y - 14);
    return row;
}

/** 词条行：属性名 + 实际值 + 取值范围。 */
export function affixRow(
    parent: Node,
    affix: { stat: string; value: number; range?: string },
    opts: { x?: number; y: number; width?: number; skin?: SkinFn } = { y: 0 },
): void {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const statName = ({ hp: '生命', atk: '攻击', def: '防御', spd: '速度' } as Record<string, string>)[affix.stat] ?? affix.stat;
    const range = affix.range ? `（${affix.range}）` : '';
    labelLeft(parent, `词条 · ${statName} +${affix.value}${range}`, w - 60, 20, Palette.text,
        x - w / 2 + 30, opts.y);
}

/** 套装行：套装名 + 已集件数 + 2/4 件进度。 */
export function setRow(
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
    labelLeft(parent, text, w - 60, 20, active2 ? Palette.gold : Palette.dim, x - w / 2 + 30, opts.y);
}

/** 费用行：资源名 + 数量。数量为 0 的费用不显示。 */
export function costRow(
    parent: Node,
    cost: Record<string, number>,
    opts: { x?: number; y: number; width?: number; affordable?: boolean } = { y: 0 },
): void {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const parts = Object.entries(cost)
        .filter(([, v]) => v > 0)
        .map(([k, v]) => `${resourceName(k)} ${v}`);
    if (parts.length === 0) {
        return;
    }
    const ok = opts.affordable ?? true;
    labelLeft(parent, `费用 · ${parts.join('　')}`, w - 60, 21, ok ? Palette.text : Palette.hpEnemy,
        x - w / 2 + 16, opts.y);
}

/**
 * 资源缺口：写清缺什么、缺多少，而不是只说「材料不足」。
 *
 * <p>入参是领域层给的「缺口表」（资源 id → 还缺多少），这里翻译成中文名。
 */
export function resourceGap(
    parent: Node,
    missing: Record<string, number>,
    opts: { x?: number; y: number; width?: number } = { y: 0 },
): void {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const parts = Object.entries(missing)
        .filter(([, v]) => v > 0)
        .map(([k, v]) => `缺 ${missingName(k)} ${v}`);
    if (parts.length === 0) {
        return;
    }
    labelLeft(parent, parts.join('　'), w - 60, 20, Palette.hpEnemy, x - w / 2 + 16, opts.y);
}

/** 编队占用的统一文案（契约 session §11）：详情页与转职页共用，别改出两份。 */
export function squadUsageText(
    squads: Array<{ id: string; name?: string }>,
    usage: Array<{ squadId: string; slotIndex: number }>,
): string {
    return usage.map((u) => {
        const squad = squads.find((s) => s.id === u.squadId);
        return `${squad?.name ?? u.squadId}·${u.slotIndex < 3 ? '前' : '后'}${u.slotIndex % 3 + 1}`;
    }).join('  ');
}

/**
 * 空态：没有内容时说清楚为什么空、下一步做什么。
 * 描金虚线框 + 引导语 + 可选行动按钮，替掉原来的一行居中灰字。
 */
export function emptyState(
    parent: Node,
    text: string,
    opts: {
        x?: number; y: number; width?: number;
        action?: string; onAction?: () => void;
        /** 行动按钮的换肤名；传了才走主按钮素材，未传仍有高对比底色兜底。 */
        actionSkin?: string; skin?: SkinFn;
    } = { y: 0 },
): void {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const h = opts.action ? 168 : 120;
    const box = panel(parent, w, h, x, opts.y, 'empty');
    labelLeft(box, text, w - 48, 21, Palette.dim, -w / 2 + 24, opts.action ? 24 : 0);
    if (opts.action && opts.onAction) {
        const btn = button(box, opts.action, 220, 50, 0, -38, opts.onAction, Palette.vermilion, 22);
        btn.name = 'empty-action';
        if (opts.skin) opts.skin(btn, opts.actionSkin ?? 'btn-primary');
    }
}

/**
 * 红点：只表示「现在可执行且有收益」。
 *
 * <p>§3.5.8：不可领取、仅未读说明不长期亮红点。调用方要自己判断该不该亮。
 */
export function redDot(parent: Node, opts: { x: number; y: number; size?: number; skin?: SkinFn }): Node {
    const size = opts.size ?? 20;
    const dot = rect(parent, size, size, Palette.accent, opts.x, opts.y, 'red-dot');
    opts.skin?.(dot, 'red-dot');
    return dot;
}

/** 小标签：状态、进度、提示都用它，保证全站同一种视觉。 */
export function tag(
    parent: Node,
    text: string,
    opts: { x: number; y: number; color?: Color; size?: number; width?: number } = { x: 0, y: 0 },
): Node {
    const w = opts.width ?? Math.max(60, text.length * (opts.size ?? 18) + 16);
    const box = rect(parent, w, 32, Palette.panelLight, opts.x, opts.y, `tag:${text}`);
    // 标签文字要在色块里居中，所以给一个确定宽度再居中对齐（label() 的自动宽度做不到）。
    const textNode = make('tag-text', box, w - 12, 32, 0, 0);
    const textLabel = textNode.addComponent(Label);
    textLabel.string = text;
    textLabel.fontSize = opts.size ?? 18;
    textLabel.lineHeight = (opts.size ?? 18) + 6;
    textLabel.color = opts.color ?? Palette.text;
    textLabel.horizontalAlign = Label.HorizontalAlign.CENTER;
    textLabel.verticalAlign = Label.VerticalAlign.CENTER;
    textLabel.overflow = Label.Overflow.SHRINK;
    return box;
}

/** 资源中文名。 */
export function resourceName(id: string): string {
    return ({
        silver: '银两', food: '食物', wood: '木材', iron: '精铁',
        blueprint: '图纸残页', herb: '草药', essence: '精髓',
    } as Record<string, string>)[id] ?? id;
}

/**
 * 缺口键的中文名：资源 id 与「锁定原因」键都走这里，
 * 免得玩家在工坊看到「缺 blueprintLocked 1」这种内部键（U-09 / F-13）。
 */
export function missingName(id: string): string {
    return ({
        silver: '银两', food: '食物', wood: '木材', iron: '精铁',
        blueprint: '图纸残页', herb: '草药', essence: '精髓',
        blueprintLocked: '蓝图未解锁',
        qualityLocked: '工坊品质等级不足', tavernLevel: '酒馆等级不足',
        level: '等级',
        workshopLevelLocked: '工坊等级不足', professionRankLocked: '转职阶数不足',
        ownerHeroLocked: '未拥有绑定武将', uniqueOwned: '同款彩色专属已拥有',
        storyLocked: '专属剧情未解锁',
    } as Record<string, string>)[id] ?? id;
}

/** 某个武将是否已经在任何一套编队里。 */
export function isOnField(session: GameSession, heroUid: string): boolean {
    return session.state.squads.some((s) => s.slots.some((uid) => uid === heroUid));
}

// ---------------------------------------------------------------- 真机 UI 优化新增基元

const RESOURCE_ICONS: Record<string, string> = {
    silver: 'silver', food: 'food', wood: 'wood', iron: 'iron', blueprint: 'blueprint',
};

/**
 * 资源条：5 块无边线独立圆角色块（上行图标 + 名称，下行醒目数值），用留白与色阶代替竖细线。
 */
export function resourceBar(
    parent: Node, session: GameSession, opts: { x?: number; y: number; width?: number } = { y: 0 },
): void {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const y = opts.y;
    const resources = session.state.resources;
    const entries: Array<[keyof GameState['resources'], string]> = [
        ['silver', '银两'], ['food', '食物'], ['wood', '木材'], ['iron', '精铁'], ['blueprint', '蓝图'],
    ];
    const gap = 8;
    const cellW = (w - gap * (entries.length - 1)) / entries.length;
    const bar = make('resource-bar', parent, w, 62, x, y);
    entries.forEach(([key, name], index) => {
        const cx = -w / 2 + cellW / 2 + index * (cellW + gap);
        const tile = roundRect(bar, cellW, 62, Radius.button, Palette.panel, cx, 0, `res-cell:${key}`);
        const glyph = iconGlyph(tile, RESOURCE_ICONS[key] ?? 'silver', -22, 13, 18, Palette.gold);
        const iconSlot = make(`res-icon:${key}`, tile, 24, 24, -22, 13);
        void assetRepo.uiFrame(`res-${key}`).then((frame) => {
            if (!iconSlot.isValid || !frame) return;
            attachSprite(iconSlot, frame, 24, 24, `res-sp:${key}`, 0, 0);
            if (glyph.isValid) glyph.active = false;
        });
        labelLeft(tile, name, 54, 17, Palette.dim, -8, 13);
        label(tile, String(resources[key]), 22, Palette.gold, 0, -13);
    });
}

/** 区块标题：左侧 6×22 碧玉竖胶囊 + 标题 + 可选右侧胶囊文字（与 v3 视觉规范对齐）。 */
export function sectionTitle(
    parent: Node, text: string, opts: { x?: number; y: number; width?: number; right?: string } = { y: 0 },
): Node {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const row = make(`section:${text}`, parent, w, 40, x, opts.y);
    roundRect(row, 6, 22, 3, Palette.jade, -w / 2 + 3, 0, `seal:${text}`);
    labelLeft(row, text, w - 60, 24, Palette.jade, -w / 2 + 16, 0);
    if (opts.right) {
        chip(row, opts.right, w / 2 - 60, 0, { color: Palette.silkLight, textColor: Palette.dim });
    }
    return row;
}

/** 数值网格：2×2 / 3×2 的无边线独立圆角色块网格，用色阶与间距分隔，告别 1px 细线。 */
export function statGrid(
    parent: Node,
    items: Array<{ value: string | number; label: string; color?: Color }>,
    opts: { x?: number; y: number; width?: number; columns?: number; cellHeight?: number } = { y: 0 },
): Node {
    const w = opts.width ?? 690;
    const x = opts.x ?? 0;
    const columns = opts.columns ?? items.length;
    const rows = Math.ceil(items.length / columns);
    const gap = 8;
    const cellW = (w - gap * (columns - 1)) / columns;
    const cellH = opts.cellHeight ?? 72;
    const grid = make('stat-grid', parent, w, rows * cellH, x, opts.y);
    items.forEach((item, index) => {
        const col = index % columns;
        const row = Math.floor(index / columns);
        const cx = -w / 2 + cellW / 2 + col * (cellW + gap);
        const cy = (rows - 1) * cellH / 2 - row * cellH;
        const color = item.color ?? Palette.gold;
        const compact = cellH < 56;
        const box = roundRect(grid, cellW, cellH - 6, Radius.chip, ThemeColors.insetBg, cx, cy, `stat-cell:${index}`);
        label(box, String(item.value), compact ? 22 : 28, color, 0, compact ? 9 : 12);
        label(box, item.label, compact ? 17 : 17, Palette.dim, 0, compact ? -11 : -16);
    });
    return grid;
}

/** 武将小格：头像占位（阵营色底 + 姓名首字）+ 等级 + 前后排角标。 */
export function heroChip(
    parent: Node,
    opts: {
        name: string; level?: number; camp?: string; role: string; index: number;
        x: number; y: number; width?: number; height?: number; injured?: number;
    },
): Node {
    const w = opts.width ?? 200;
    const h = opts.height ?? 78;
    const cell = roundRect(parent, w, h, Radius.avatar, Palette.silkLight, opts.x, opts.y, `hero-chip:${opts.name}`);
    const campColors: Record<string, Color> = {
        蜀: new Color(58, 96, 66, 255), 魏: new Color(56, 78, 104, 255),
        吴: new Color(120, 66, 62, 255), 神: new Color(128, 110, 58, 255),
    };
    const avatarColor = campColors[opts.camp ?? ''] ?? Palette.goldDim;
    const avatar = roundRect(cell, 48, 48, Radius.avatar, avatarColor, -w / 2 + 32, 0, 'avatar');
    label(avatar, opts.name.slice(0, 1), 28, Palette.text);
    labelLeft(cell, opts.name, w - 66, 22, Palette.text, -w / 2 + 62, 16);
    labelLeft(cell, opts.level ? `Lv ${opts.level}` : '待上阵', w - 66, 17,
        opts.injured ? Palette.hpEnemy : Palette.dim, -w / 2 + 62, -12);
    chip(cell, opts.role, -w / 2 + 26, -h / 2 + 12, {
        color: Palette.silk, textColor: Palette.goldDim, size: 15, width: 40,
    });
    return cell;
}

/** 功能入口格：图标 + 名称 + 状态胶囊 + 可选红点。 */
export function entryTile(
    parent: Node,
    opts: {
        name: string; tip: string; icon: string; status?: string; dot?: boolean;
        x: number; y: number; width?: number; height?: number; onTap: () => void;
    },
): Node {
    const w = opts.width ?? 330;
    const h = opts.height ?? 104;
    const tile = panel(parent, w, h, opts.x, opts.y, `entry:${opts.name}`);
    iconGlyph(tile, opts.icon, -w / 2 + 42, 8, 40, Palette.gold);
    labelLeft(tile, opts.name, 200, 24, Palette.gold, -w / 2 + 74, 16);
    labelLeft(tile, opts.tip, 200, 17, Palette.dim, -w / 2 + 74, -6);
    if (opts.status) {
        chip(tile, opts.status, w / 2 - 62, -h / 2 + 22, {
            color: Palette.silkLight, textColor: Palette.jade, size: 17, width: 108,
        });
    }
    if (opts.dot) {
        redDot(tile, { x: w / 2 - 18, y: h / 2 - 18, size: 16 });
    }
    tile.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        opts.onTap();
    });
    return tile;
}

/** 供组件复用的空节点工具（带名字，便于调试）。 */
export function section(parent: Node, name: string, y: number, width = 690): Node {
    return make(name, parent, width, 40, 0, y);
}

// ---------------------------------------------------------------- 文本输入基元（F-14）

export interface TextFieldHandle {
    node: Node;
    /** 取当前文本；EditBox 不在线时返回上一次已知值。 */
    value(): string;
    setValue(text: string): void;
    focus(): void;
    blur(): void;
    /** 清空文本并同步内部缓存，避免旧值被误提交。 */
    clear(): void;
}

/**
 * 统一文本输入：单行用于编队重命名，多行用于存档粘贴。
 *
 * <p>EditBox 在微信小游戏与浏览器下都由引擎创建原生输入控件：中文输入法、粘贴、
 * 键盘避让由平台提供；这里负责可见的标签/占位符、长度上限、错误提示与清空按钮，
 * 页面只拿 {@link TextFieldHandle.value} 提交，不用自己管理原生输入状态。
 */
export function textField(
    parent: Node,
    opts: {
        name: string; y: number; width?: number; height?: number; x?: number;
        placeholder: string; value?: string; multiline?: boolean; maxLength?: number;
        error?: string; onFocus?: () => void; onBlur?: () => void; onChange?: (value: string) => void;
    },
): TextFieldHandle {
    const w = opts.width ?? 690;
    const h = opts.height ?? (opts.multiline ? 220 : 72);
    const x = opts.x ?? 0;
    const box = roundRect(parent, w, h, Radius.card, Palette.silkLight, x, opts.y, opts.name);
    const textLabel = labelLeft(box, opts.value ?? '', w - 32, opts.multiline ? FontSize.H3 : FontSize.H2,
        Palette.text, -w / 2 + 16, opts.multiline ? h / 2 - 24 : 0);
    textLabel.node.name = 'input-text';
    textLabel.overflow = opts.multiline ? Label.Overflow.RESIZE_HEIGHT : Label.Overflow.SHRINK;
    if (opts.multiline) {
        textLabel.horizontalAlign = Label.HorizontalAlign.LEFT;
        textLabel.verticalAlign = Label.VerticalAlign.TOP;
    }
    const placeholder = labelLeft(box, opts.placeholder, w - 32, FontSize.S,
        Palette.faint, -w / 2 + 16, opts.multiline ? h / 2 - 24 : 0);
    placeholder.node.name = 'input-placeholder';
    placeholder.overflow = opts.multiline ? Label.Overflow.RESIZE_HEIGHT : Label.Overflow.SHRINK;
    if (opts.multiline) {
        placeholder.horizontalAlign = Label.HorizontalAlign.LEFT;
        placeholder.verticalAlign = Label.VerticalAlign.TOP;
    }
    placeholder.node.active = !(opts.value ?? '');

    const edit = box.addComponent(EditBox);
    edit.textLabel = textLabel;
    edit.placeholderLabel = placeholder;
    edit.placeholder = opts.placeholder;
    edit.string = opts.value ?? '';
    // Cocos 的 EditBox 会自建 PLACEHOLDER_LABEL / TEXT_LABEL，默认文案是 "label"。
    // 它们不在我们替换的标签节点上，真机里会从输入框左上角露出半截；清空并隐藏。
    const silenceEngineLabels = (): void => {
        for (const name of ['PLACEHOLDER_LABEL', 'TEXT_LABEL']) {
            const node = box.getChildByName(name);
            if (!node) continue;
            node.active = false;
            const builtIn = node.getComponent(Label);
            if (builtIn) builtIn.string = '';
        }
    };
    silenceEngineLabels();
    edit.maxLength = opts.maxLength ?? (opts.multiline ? 100000 : 24);
    edit.inputMode = opts.multiline ? EditBox.InputMode.ANY : EditBox.InputMode.SINGLE_LINE;
    edit.returnType = EditBox.KeyboardReturnType.DONE;
    let latest = edit.string;
    edit.node.on(EditBox.EventType.TEXT_CHANGED, () => {
        latest = edit.string;
        textLabel.string = latest;
        placeholder.node.active = !latest;
        silenceEngineLabels();
        opts.onChange?.(latest);
    }, edit);
    if (opts.onFocus) edit.node.on(EditBox.EventType.EDITING_DID_BEGAN, opts.onFocus, edit);
    if (opts.onBlur) edit.node.on(EditBox.EventType.EDITING_DID_ENDED, opts.onBlur, edit);
    if (opts.error) {
        labelLeft(parent, opts.error, w, FontSize.S, Palette.hpEnemy, x - w / 2, opts.y - h / 2 - 28);
    }
    return {
        node: box,
        value: () => latest,
        setValue: (value) => {
            latest = value;
            edit.string = value;
            textLabel.string = value;
            placeholder.node.active = !value;
            silenceEngineLabels();
        },
        focus: () => edit.focus(),
        blur: () => edit.blur(),
        clear: () => {
            latest = '';
            edit.string = '';
            textLabel.string = '';
            placeholder.node.active = true;
            silenceEngineLabels();
        },
    };
}

// ---------------------------------------------------------------- 模态确认框（F-11 / U-12）

/** 战后和继续探索共用同一份入库预览。仓库有损失时不能一键丢弃。 */
export function offerRewardReturn(parent: Node, session: GameSession, onReturned: () => void, fromMap = false): void {
    const preview = session.previewRewardReturn();
    if (!preview.ok) { uiManager.toast(preview.message); return; }
    const { gained, overflow } = preview.value;
    const hasLoss = Object.keys(overflow).length > 0;
    const submit = (): void => {
        const result = session.returnWithRewards(preview.value);
        if (!result.ok) { uiManager.toast(result.message); return; }
        const items = Object.entries(result.value.gained).map(([key, n]) => resourceName(key) + n);
        onReturned();
        const lines = [items.slice(0, 3), items.slice(3)].filter((line) => line.length);
        uiManager.toast(lines.length ? lines.map((line, i) => (i ? '' : '入仓 ') + line.join(' ')).join('\n') : '已回城，本次无新增物资');
    };
    if (!fromMap && !hasLoss) { submit(); return; }
    const keys = new Set([...Object.keys(gained), ...Object.keys(overflow)] as Array<keyof typeof gained>);
    confirmOverlay(parent, {
        title: '带奖励回城',
        message: hasLoss ? '仓库空间不足，确认后将舍弃溢出物资。' : '主目标已达成，免费回城。食物含剩余粮草。',
        detail: Array.from(keys, (key) => resourceName(key) + '　入仓 ' + (gained[key] || 0)
            + (overflow[key] ? '　溢出 ' + overflow[key] : '')),
        danger: hasLoss, confirmText: hasLoss ? '舍弃溢出并回城' : '确认回城', cancelText: '继续探索',
        onConfirm: submit,
    });
}

export interface ConfirmOptions {
    title: string;
    message: string;
    /** 明细行：危险操作必须逐条列出影响范围，不能只给一句「确定吗」。 */
    detail?: string[];
    confirmText?: string;
    cancelText?: string;
    /** 危险操作：确认按钮用红色，并额外提示后果。 */
    danger?: boolean;
    onConfirm: () => void;
    onCancel?: () => void;
}

/**
 * 全屏模态确认框：遮罩覆盖整屏、底层不可点，确认与取消都是真按钮。
 *
 * <p>微信小游戏没有 `window.confirm`，危险操作（强化、批量分解、覆盖导入、
 * 重开存档）一律走这里：既有二次确认，也有可核对的明细，失败时还能说明原因。
 */
export function confirmOverlay(parent: Node, opts: ConfirmOptions): void {
    const lines = opts.detail ?? [];
    // 长屏探索页的回城与撤退按钮在顶部，确认期间也要被遮罩挡住。
    const { w, h } = pageSize(parent);
    const modal = make('confirm-modal', parent, w, Math.max(h, 2400), 0, 0);
    const mask = rect(modal, w, Math.max(h, 2400), ThemeColors.modalMask, 0, 0, 'confirm-mask');
    mask.addComponent(BlockInputEvents);
    const close = (): void => {
        if (modal.isValid) modal.destroy();
    };
    mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        close();
        opts.onCancel?.();
    });
    const sheetH = 260 + lines.length * 38;
    const sheet = make('confirm-sheet', modal, 620, sheetH, 0, -40);
    sheet.addComponent(BlockInputEvents);
    sheet.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
    });
    panel(sheet, 620, sheetH, 0, 0);
    roundRect(sheet, 592, 5, 2.5, opts.danger ? Palette.vermilion : Palette.gold, 0, sheetH / 2 - 2.5, 'confirm-ribbon');
    labelLeft(sheet, opts.title, 560, FontSize.H2, opts.danger ? Palette.hpEnemy : Palette.gold,
        -280, sheetH / 2 - 54);
    labelLeft(sheet, opts.message, 560, FontSize.S, Palette.text, -280, sheetH / 2 - 100);
    let y = sheetH / 2 - 146;
    for (const line of lines) {
        labelLeft(sheet, line, 560, FontSize.XS, Palette.dim, -280, y);
        y -= 38;
    }
    const cancel = button(sheet, opts.cancelText ?? '取消', 240, 52, -130, -sheetH / 2 + 54, () => {
        close();
        opts.onCancel?.();
    }, Palette.panelLight, FontSize.S);
    cancel.name = 'confirm-cancel';
    const ok = button(sheet, opts.confirmText ?? '确认', 240, 52, 130, -sheetH / 2 + 54, () => {
        close();
        opts.onConfirm();
    }, opts.danger ? Palette.vermilion : Palette.accent, FontSize.S);
    ok.name = 'confirm-ok';
}

export interface QuickJumpItem {
    label: string;
    active?: boolean;
    onTap: () => void;
}

/**
 * 关联系统顶部/底部直跳条：无需反复退回主城即可在「名册 / 编队 / 酒馆 / 医帐」或「工坊 / 仓库 / 封地」之间一键切换。
 */
export function quickJumpBar(
    parent: Node,
    items: readonly QuickJumpItem[],
    opts: { x?: number; y: number; width?: number } = { y: 0 },
): Node {
    const w = opts.width ?? 696;
    const x = opts.x ?? 0;
    const bar = make('quick-jump-bar', parent, w, 46, x, opts.y);
    if (!items.length) return bar;
    const gap = 8;
    const cellW = (w - gap * (items.length - 1)) / items.length;
    items.forEach((item, index) => {
        const cx = -w / 2 + cellW / 2 + index * (cellW + gap);
        const pill = cardFrame(bar, cellW, 44, cx, 0, {
            fill: item.active ? ThemeColors.tabActiveBg : ThemeColors.btnNormalBg,
            accent: item.active ? ThemeColors.tabActiveBg : undefined,
            radius: Radius.button,
            name: `jump:${item.label}`,
            onClick: item.active ? () => undefined : item.onTap,
        });
        label(pill, item.label, 19, item.active ? ThemeColors.white : ThemeColors.btnNormalText, 0, 0);
    });
    return bar;
}

export interface EquipIconTileOpts {
    itemUid: string;
    slot: string;
    name: string;
    quality: number;
    enhanceLevel?: number;
    wearer?: string;
    locked?: boolean;
    selected?: boolean;
    x: number;
    y: number;
    width?: number;
    height?: number;
    badgeRight?: string;
    onTap: () => void;
}

/**
 * 商业化装备/图纸格子（4 列主从工作台用）：大图底纹 + 品质光晕框 + +Lv / 穿戴角标 + 底部半透明铭牌。
 */
export function equipIconTile(parent: Node, opts: EquipIconTileOpts): Node {
    const w = opts.width ?? 164;
    const h = opts.height ?? 156;
    const qColor = equipmentQualityColor(opts.quality);
    const tile = cardFrame(parent, w, h, opts.x, opts.y, {
        fill: opts.selected ? ThemeColors.insetBg : ThemeColors.cardBg,
        accent: opts.selected ? Palette.gold : qColor,
        topRibbon: Boolean(opts.selected || opts.quality >= 3),
        radius: Radius.card,
        name: `equip-tile:${opts.itemUid}`,
        onClick: opts.onTap,
    });
    const artSize = Math.min(w - 40, h - 56);
    const iconBg = roundRect(tile, artSize, artSize, Radius.avatar, Palette.ink, 0, 14, 'tile-icon-bg');
    const iconKey = equipmentIconName(opts.slot, opts.name);
    void assetRepo.uiFrame(iconKey).then((frame) => {
        if (!iconBg.isValid || !frame) return;
        attachSprite(iconBg, frame, artSize, artSize, `tile-sp:${opts.itemUid}`, 0, 0);
    });
    if ((opts.enhanceLevel ?? 0) > 0) {
        const lvTag = roundRect(tile, 48, 26, Radius.chip, Palette.accent, -w / 2 + 30, h / 2 - 20, 'tile-lv');
        label(lvTag, `+${opts.enhanceLevel}`, 17, ThemeColors.white, 0, 0);
    }
    const rightText = opts.badgeRight ?? (opts.wearer ? '穿' : opts.locked ? '锁' : '');
    if (rightText) {
        const bg = opts.wearer ? ThemeColors.tabActiveBg : Palette.gold;
        const rTag = roundRect(tile, rightText.length > 1 ? 54 : 34, 26, Radius.chip, bg,
            w / 2 - (rightText.length > 1 ? 32 : 22), h / 2 - 20, 'tile-tag');
        label(rTag, rightText, 17, ThemeColors.white, 0, 0);
    }
    bottomScrimBand(tile, w - 12, 38, 0, -h / 2 + 23, Radius.chip, 'tile-scrim');
    const shortName = opts.name.length > 6 ? opts.name.slice(0, 6) + '…' : opts.name;
    label(tile, shortName, 18, ThemeColors.white, 0, -h / 2 + 23);
    return tile;
}
