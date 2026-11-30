import { HttpClient, nextRid } from './HttpClient';

/**
 * 波 4 养成接口（MiniMax 2a-wave4）：卡牌升星/突破/碎片合成/分解/锁定 + 装备穿戴/强化。
 *
 * <p>服务端契约（CardGrowthService / EquipmentService）：所有写接口走 rid 幂等；
 * 条件不满足（星级封顶/碎片不足/内容线未出表）返回明确业务错误（BIZ_ERROR），客户端只展示 msg。
 * 数值一律不进客户端：成本、收益、上限全部从 growth/preview 响应读。
 */

export interface Reward { key: string; count: number }
export type Balances = Record<string, number>;

/** GET /api/card/growth?cardUid= —— 一张卡的养成面板全量数据。 */
export interface CardGrowth {
    cardUid: number; roleId: number;
    star: number; breakthrough: number;
    maxStar: number; maxBreakthrough: number;
    locked: boolean;
    /** 内容线未出表时 false（服务端 provisional）：面板显示「未开放」而不是报错。 */
    available: boolean;
    shardKey: string | null;
    shardOwned: number;
    /** 下一档成本，形如 [{key,count}]；封顶为 null。 */
    nextStarCost: Reward[] | null;
    nextBreakthroughCost: Reward[] | null;
    decomposeGain: Reward[] | null;
}

export interface GrowthWrite {
    cardUid: number; roleId: number; star: number; breakthrough: number;
    balances: Balances; power: number;
}
export interface ComposeResult { newCardUid: number; roleId: number; balances: Balances; power: number }
export interface DecomposeResult { cardUid: number; roleId: number; gain: Reward[]; balances: Balances; power: number }

/** GET /api/equip/list —— 背包里的装备（已穿戴的带 cardUid）。 */
export interface EquipItem {
    equipUid: number; itemKey: string; slot: string; tier: number; setId: string | null;
    enhanceLevel: number; maxEnhanceLevel: number;
    equipped: boolean; cardUid: number | null;
    attrs: Record<string, number> | null;
}
/** GET /api/equip/card?cardUid= —— 一张卡已穿戴的装备 + 套装 + 汇总加成（EquipmentService#preview）。
 *  equipped 只含已穿戴行（按 slot 对到四槽位上）；sets 是 setId → {count, bonusTier} 的对象。 */
export interface EquipWorn {
    equipUid: number; itemKey: string; slot: string; tier: number; enhanceLevel: number;
}
export interface EquipCardView {
    cardUid: number;
    equipped: EquipWorn[];
    sets: Record<string, { setId: number; count: number; bonusTier: number }>;
    bonus: Record<string, number>;
}
export interface EquipWrite {
    cardUid?: number; equipUid?: number; enhanceLevel?: number; attrs?: Record<string, number>;
    balances: Balances; power: number;
}

export const growthApi = {
    cardGrowth: (cardUid: number): Promise<CardGrowth> =>
        HttpClient.get<CardGrowth>('/api/card/growth', { cardUid: String(cardUid) }),
    star: (cardUid: number): Promise<GrowthWrite> =>
        HttpClient.post<GrowthWrite>('/api/card/star', { rid: nextRid(), cardUid }),
    breakthrough: (cardUid: number): Promise<GrowthWrite> =>
        HttpClient.post<GrowthWrite>('/api/card/breakthrough', { rid: nextRid(), cardUid }),
    compose: (roleId: number): Promise<ComposeResult> =>
        HttpClient.post<ComposeResult>('/api/card/compose', { rid: nextRid(), roleId }),
    decompose: (cardUid: number): Promise<DecomposeResult> =>
        HttpClient.post<DecomposeResult>('/api/card/decompose', { rid: nextRid(), cardUid }),
    lock: (cardUid: number, locked: boolean): Promise<{ cardUid: number; locked: boolean }> =>
        HttpClient.post<{ cardUid: number; locked: boolean }>('/api/card/lock', { rid: nextRid(), cardUid, locked }),

    equipList: (): Promise<EquipItem[]> =>
        HttpClient.get<EquipItem[]>('/api/equip/list'),
    equipCard: (cardUid: number): Promise<EquipCardView> =>
        HttpClient.get<EquipCardView>('/api/equip/card', { cardUid: String(cardUid) }),
    equip: (equipUid: number, cardUid: number): Promise<EquipWrite> =>
        HttpClient.post<EquipWrite>('/api/equip/equip', { rid: nextRid(), equipUid, cardUid }),
    unequip: (equipUid: number): Promise<EquipWrite> =>
        HttpClient.post<EquipWrite>('/api/equip/unequip', { rid: nextRid(), equipUid }),
    enhance: (equipUid: number): Promise<EquipWrite> =>
        HttpClient.post<EquipWrite>('/api/equip/enhance', { rid: nextRid(), equipUid }),
};

/** 部位/星级展示名。 */
export const SLOT_NAME: Record<string, string> = { WEAPON: '武器', ARMOR: '衣甲', ACCESSORY: '饰品', HELMET: '头盔' };
export const ATTR_NAME: Record<string, string> = {
    hp: '生命', atk: '攻击', pdef: '物防', mdef: '法防', spd: '速度',
};
