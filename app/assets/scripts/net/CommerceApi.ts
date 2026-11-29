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

export interface CommercialList { rows: Commodity[] }

/** 订单（支付开关打开后才会走到"待支付"状态；当前仅用于联调）。 */
export interface OrderInfo {
    orderId: string; commodityId: number; playerId: number;
    amount: number; status: string; createdAt?: string;
}

/** VIP 状态（服务端 /api/vip/state，若未下发则 VIP 页隐藏权益区）。 */
export interface VipState { vipLevel: number; vipExp: number; expireAt?: string }

const yuan = (fen: number): string => (fen % 100 === 0 ? `${fen / 100}` : (fen / 100).toFixed(2));

export const commerceApi = {
    list: (): Promise<CommercialList> =>
        HttpClient.get<CommercialList>('/api/commercial/list').catch(() => ({ rows: [] } as CommercialList)),
    vipState: (): Promise<VipState | null> =>
        HttpClient.get<VipState>('/api/vip/state').catch(() => null),
    /** 联调用：创建订单（不接支付 SDK；支付开关打开后由服务端返回支付参数）。 */
    createOrder: (commodityId: number): Promise<OrderInfo> =>
        HttpClient.post<OrderInfo>('/api/commercial/order', { rid: nextRid(), commodityId }),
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
