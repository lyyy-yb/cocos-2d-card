/**
 * 路由名与页面导航契约。页面之间不互相 import，也不认识编排器：
 * 打开别的页面一律通过 params 里注入的 {@link PageNav} 回调，路由名常量放这里共享。
 */

export const ROUTE = {
    title: 'title',
    city: 'city',
    tavern: 'tavern',
    formation: 'formation',
    workshop: 'workshop',
    expedition: 'expedition',
    battle: 'battle',
    tactics: 'tactics',
    recover: 'recover',
    settings: 'settings',
} as const;

export type RouteName = (typeof ROUTE)[keyof typeof ROUTE];

/** 战斗页的打开参数（由探索页组装）。 */
export interface BattlePageParams {
    /** 本次战斗的结算键，打完原样传回领域层 settleBattle */
    settlementKey: string;
    /** 节点显示名，只用于标题 */
    nodeLabel: string;
}

/**
 * 页面导航回调。编排器在打开页面时注入；页面只管调，不知道 uiManager 细节。
 */
export interface PageNav {
    openCity(): void;
    openTavern(): void;
    openFormation(): void;
    openWorkshop(): void;
    openExpedition(): void;
    openSettings(): void;
    /** 伤兵恢复页（草药与重伤层数）。 */
    openRecover(): void;
    /** 打开战斗页。battle 结束后由战斗页自行结算并 close 自己，探索页 onShow 刷新。 */
    openBattle(params: BattlePageParams): void;
    /** 战前战术面板：按英雄设置技能始终/关闭、治疗阈值与目标偏好。 */
    openTactics(): void;
    /** 关闭最上层功能页（页内返回按钮）。 */
    back(): void;
}
