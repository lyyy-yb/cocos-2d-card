package com.game.wave2.commercial;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.game.ws.WsCmd;
import java.time.ZoneId;
import java.util.List;
import java.util.Set;

/**
 * 商业化商品配置（{@code shared-config/commercial.json} 的一行，形状照契约 §1.1 / §1.2）。
 *
 * <p><b>商品类型用字符串</b>（不是数值枚举）：加一种商品类型不用改表，也不用改迁移。
 * 与 {@code formation.type} 同一个取舍。
 *
 * <p><b>奖励走 {@code dropId}</b>，不在本表内联 items：掉落表只有一份真相
 * （副本 / 塔 / 邮件附件都用它），数值归内容线，内联奖励等于多一种要同步的格式。
 *
 * @param id       商品 id（订单里落这个值）
 * @param type     商品类型，见 {@link #TYPES}
 * @param nameTerm 商品名字条 id（0 = 还没配文案，内容线补）
 * @param descTerm 商品描述词条 id（0 = 无描述；权益说明文案：VIP 权益 / 月卡每日奖励 / 基金档位 / 首充与礼包）。
 *                 波 3c 纳入：此前该字段只在内容线表里、服务端解析时被 {@code ignoreUnknown} 静默丢弃。
 * @param price    支付金额，**单位：分**（600 = 6 元）
 * @param currency 币种（本轮只有 CNY）
 * @param dropId   奖励，引用 drop.json（0 = 无奖励，商业化商品不该为 0）
 * @param limit    该商品对同一玩家的终身限购次数；**0 = 不限**
 * @param vipLevel VIP 等级（仅 {@link #TYPE_VIP} 用）
 * @param days     有效天数（月卡 / VIP 用；0 = 按自然月 / 永久）
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record CommercialDef(
        int id,
        String type,
        int nameTerm,
        int descTerm,
        long price,
        String currency,
        int dropId,
        int limit,
        int vipLevel,
        int days) {

    /** 普通充值档位。 */
    public static final String TYPE_RECHARGE = "RECHARGE";
    /** 首充（每账号一次，见契约 §1.9）。 */
    public static final String TYPE_FIRST_RECHARGE = "FIRST_RECHARGE";
    /** 月卡（按自然月开、按自然月到期）。 */
    public static final String TYPE_MONTH_CARD = "MONTH_CARD";
    /** 礼包。 */
    public static final String TYPE_GIFT_PACK = "GIFT_PACK";
    /** VIP（等级 + 到期）。 */
    public static final String TYPE_VIP = "VIP";

    /** 全部商品类型。配置里写了表外的类型要在启动/下单时报出来，不静默当普通充值。 */
    public static final Set<String> TYPES = Set.of(
            TYPE_RECHARGE, TYPE_FIRST_RECHARGE, TYPE_MONTH_CARD, TYPE_GIFT_PACK, TYPE_VIP);

    /** 订单状态：已下单未支付。 */
    public static final String STATUS_PENDING = "PENDING";
    /** 订单状态：已支付（是否已发奖看 {@code rewarded} 标志位，不是状态）。 */
    public static final String STATUS_PAID = "PAID";
    /** 订单状态：已取消（终态）。 */
    public static final String STATUS_CANCELLED = "CANCELLED";
    /** 订单状态：支付失败（终态，玩家重新下单）。 */
    public static final String STATUS_FAILED = "FAILED";

    /** cmd 号段 1230~1239 的起点（与 {@link WsCmd} 同源）。 */
    public static final int CMD_PRODUCTS = WsCmd.COMMERCIAL_BASE;
    /** 商品列表。 */
    public static final int CMD_ORDER = WsCmd.COMMERCIAL_BASE + 1;
    /** 下单。 */
    public static final int CMD_MOCK_PAY = WsCmd.COMMERCIAL_BASE + 2;
    /** 模拟发货（管理端）。 */
    public static final int CMD_ORDERS = WsCmd.COMMERCIAL_BASE + 3;
    /** 我的订单。 */

    /** 业务时区：订单周期（未成年人限额当日、月卡 period）都按它切。 */
    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    /**
     * 配置文件（{@code shared-config/commercial.json}）的表形状：{@code {"table":"commercial","rows":[...]}}。
     *
     * <p>与服务端其它玩法表（arena / daily-task）同形：<b>行在 {@code rows} 里</b>，不是平铺一层。
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Table(List<CommercialDef> rows) {
        public Table {
            rows = rows == null ? List.of() : List.copyOf(rows);
        }
    }
}
