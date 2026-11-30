import { ApiError } from './ApiEnvelope';
import { HttpClient, nextRid } from './HttpClient';

/**
 * 波 3 商业化接口（商城 / 充值 / VIP）。当前 **支付通道未开放**（const.payment.enabled=0）：
 * 创建订单会成功，但支付回调不会来——客户端在支付按钮上直接提示"通道未开放"，不创建订单。
 * 商品表：shared-config/commercial.json（17 行，price 单位分）。
 */

export type CommodityType = 'RECHARGE' | 'FIRST_RECHARGE' | 'MONTH_CARD' | 'GIFT_PACK' | 'VIP' | string;

export interface Commodity {
    id: number;
    type: CommodityType;
    nameTerm: number;
    /** 支付金额，单位分（600 = 6 元）。 */
    price: number;
    currency: string;
    dropId: number;
    /** 同一玩家终身限购次数；0 = 不限。 */
    limit: number;
    vipLevel: number;
    days: number;
}

export interface CommercialList {
    /** 服务端形状：{ items, paymentEnabled, configSource }（CommercialService#products）。
     *  保留 rows 兼容别名，两处读取都指向同一数组。 */
    items?: Commodity[];
    rows?: Commodity[];
    paymentEnabled?: boolean;
    /** 支付开关关时服务端拒绝列表（40300），客户端据此显示未开放态。 */
    locked?: boolean;
}

/** 归一化：无论服务端给 items 还是旧形状 rows，都拿到数组。 */
function rowsOf(list: CommercialList): Commodity[] {
    return list.items ?? list.rows ?? [];
}

/** 订单（支付开关打开后才会走到"待支付"状态；当前仅用于联调）。 */
export interface OrderInfo {
    orderId: string; commodityId: number; playerId: number;
    amount: number; status: string; createdAt?: string;
}

/** VIP 状态（服务端 /api/vip/state，若未下发则 VIP 页隐藏权益区）。 */
export interface VipState { vipLevel: number; vipExp: number; expireAt?: string }


/** 权益行（服务端 /api/commercial/benefits）：一行 = 一份可领取的权益。 */
export interface BenefitItem {
    template: 'FIRST_RECHARGE' | 'MONTH_CARD_DAILY' | 'FUND_TIER' | 'VIP_BENEFIT' | 'GIFT_CLAIM' | string;
    refId: number;
    /** 档位：FUND_TIER = 第几档；VIP_BENEFIT = VIP 等级；其它模板为 0。 */
    tier: number;
    dropId: number;
    needLevel: number;
    needVipLevel: number;
    /** A = 账号维度（首充），P = 玩家维度。 */
    scope: string;
    startAt?: string;
    endAt?: string;
    /** CLAIMABLE = 可领；CLAIMED = 已领（今日/终身已领按模板定）；LOCKED = 条件未满足。 */
    status: 'CLAIMABLE' | 'CLAIMED' | 'LOCKED' | string;
    /** 锁定原因（服务端文案，直接展示）。 */
    reason?: string;
    /** 领取键：服务端拼好的唯一标识（FUND_TIER 含档位，GIFT_CLAIM 含期号）。 */
    claimKey?: string;
}
export interface BenefitList { items: BenefitItem[] }

export interface BenefitClaimResult {
    template: string; status: string;
    rewards?: { key: string; count: number }[];
    balances?: Record<string, number>;
}

/** 权益模板 → 展示名。 */
export const BENEFIT_NAME: Record<string, string> = {
    FIRST_RECHARGE: '首充礼包',
    MONTH_CARD_DAILY: '月卡 · 每日领取',
    FUND_TIER: '成长基金',
    VIP_BENEFIT: 'VIP 权益',
    GIFT_CLAIM: '限时礼包',
};

const yuan = (fen: number): string => (fen % 100 === 0 ? `${fen / 100}` : (fen / 100).toFixed(2));

export const commerceApi = {
    list: async (): Promise<CommercialList> => {
        try {
            return await HttpClient.get<CommercialList>('/api/commercial/products');
        } catch (e) {
            // 40300 FEATURE_LOCKED = 支付开关关（不是网络错）；其它错误原样抛，让页面提示
            if (e instanceof ApiError && e.code === 40300) {
                return { items: [], paymentEnabled: false, locked: true };
            }
            throw e;
        }
    },
    vipState: (): Promise<VipState | null> =>
        HttpClient.get<VipState>('/api/vip/state').catch(() => null),
    /** 联调用：创建订单（不接支付 SDK；支付开关打开后由服务端返回支付参数）。 */
    createOrder: (commodityId: number): Promise<OrderInfo> =>
        HttpClient.post<OrderInfo>('/api/commercial/order', { rid: nextRid(), commodityId }),
    benefits: (): Promise<BenefitList> =>
        HttpClient.get<BenefitList>('/api/commercial/benefits').catch(() => ({ items: [] } as BenefitList)),
    /** 领权益。FUND_TIER 带 tier，VIP 多档带 tier，GIFT_CLAIM 带 refId（期号）。 */
    claimBenefit: (template: string, tier = 0, refId = 0): Promise<BenefitClaimResult> =>
        HttpClient.post<BenefitClaimResult>('/api/commercial/claim',
            { rid: nextRid(), template, tier, refId }),
};

export const fmtYuan = yuan;

/** 商品类型 → 展示名。 */
export const TYPE_NAME: Record<CommodityType, string> = {
    RECHARGE: '充值',
    FIRST_RECHARGE: '首充',
    MONTH_CARD: '月卡',
    GIFT_PACK: '礼包',
    VIP: 'VIP',
};
