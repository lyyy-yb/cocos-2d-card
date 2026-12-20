/**
 * 路由名与页面导航契约。页面之间不互相 import，也不认识编排器：
 * 打开别的页面一律通过 params 里注入的 {@link PageNav} 回调，路由名常量放这里共享。
 */

export const ROUTE = {
    title: 'title',
    city: 'city',
    tavern: 'tavern',
    heroRoster: 'heroRoster',
    formation: 'formation',
    heroDetail: 'heroDetail',
    profession: 'profession',
    workshop: 'workshop',
    warehouse: 'warehouse',
    manor: 'manor',
    equipmentDetail: 'equipmentDetail',
    quests: 'quests',
    chronicle: 'chronicle',
    tower: 'tower',
    expedition: 'expedition',
    battle: 'battle',
    tactics: 'tactics',
    recover: 'recover',
    settings: 'settings',
} as const;

export type RouteName = (typeof ROUTE)[keyof typeof ROUTE];

/** 跨页返回定位上下文（只读，不写存档、不改追踪）。 */
export interface RouteOrigin {
    route: RouteName;
    objectId?: string;
}

/** 战斗页的打开参数（由探索页/试炼塔组装）。 */
export interface BattlePageParams {
    /** 本次战斗的结算键，打完原样传回领域层 settleBattle */
    settlementKey: string;
    /** 节点显示名，只用于标题 */
    nodeLabel: string;
    /** 战斗来源；塔战不耗粮草、不添持久重伤。缺省为主线探索。 */
    source?: 'expedition' | 'tower';
    /** 塔层号；source='tower' 时用于战后返回。 */
    floor?: number;
    /** 战斗类型；缺省普通战。用于战后返回的节奏与 Boss 诊断。 */
    kind?: 'battle' | 'elite' | 'boss';
}

/** 名册详情切换上下文：同一筛选结果的 uid 顺序与当前位置，不写存档、不参与结算。 */
export interface HeroDetailRosterContext {
    uids: string[];
    index: number;
}

/** 武将详情页参数：从任意来源打开，返回时由 UIManager 回到来源页。 */
export interface HeroDetailPageParams {
    heroUid: string;
    /** 仅从武将名册进入时携带，用于在同一筛选结果内切换上一位/下一位。 */
    rosterContext?: HeroDetailRosterContext;
    from?: RouteOrigin;
}

/** 装备详情页参数：整页展示一件装备的词条、套装、来源与占用。 */
export interface EquipmentDetailPageParams {
    itemUid: string;
    from?: 'workshop' | 'warehouse' | 'heroDetail' | RouteOrigin;
    previewHeroUid?: string;
}

/** 转职页参数：展示该武将的两条职业分支与每一阶的技能、费用与缺口。 */
export interface ProfessionPageParams {
    heroUid: string;
    from?: RouteOrigin;
}

/**
 * 页面导航回调。编排器在打开页面时注入；页面只管调，不知道 uiManager 细节。
 */
export interface PageNav {
    openCity(): void;
    openTavern(): void;
    openHeroRoster(): void;
    openFormation(): void;
    /** 打开工坊；从战后奖励入口进入时可传蓝图 id，工坊会把该蓝图排在最前并标出「已定位」。 */
    openWorkshop(focusBlueprintId?: string, tab?: 'equip' | 'enhance', forgeHeroUid?: string, from?: RouteOrigin): void;
    openEquipmentDetail(params: EquipmentDetailPageParams): void;
    openExpedition(focusMapId?: string, from?: RouteOrigin): void;
    openSettings(): void;
    /** 伤兵恢复页（草药与重伤层数）。 */
    openRecover(): void;
    /** 打开战斗页。battle 结束后由战斗页自行结算并 close 自己，探索页 onShow 刷新。 */
    openBattle(params: BattlePageParams): void;
    /** 战前战术面板：按英雄设置技能始终/关闭、治疗阈值与目标偏好。 */
    openTactics(): void;
    /** 独立武将详情页：不再叠在编队/列表内容上。 */
    openHeroDetail(params: HeroDetailPageParams): void;
    /** 转职页：两条分支对比与 30/60/90 级进阶。 */
    openProfession(params: ProfessionPageParams): void;
    /** 以下入口在对应系统页实现后接线；未实现前城池不显示可点击入口。 */
    openWarehouse(): void;
    openManor(estateMapId?: string, from?: RouteOrigin): void;
    openQuests(): void;
    /** 出征记：八图通关后常驻，只读回顾，不发奖。 */
    openChronicle(): void;
    /** 试炼塔：城池常驻入口，首图 Boss 通关后开放第 1 层。可传 focusFloor 只读定位浏览层。 */
    openTower(focusFloor?: number, from?: RouteOrigin): void;
    /** 关闭最上层功能页（页内返回按钮）。 */
    back(): void;
}
