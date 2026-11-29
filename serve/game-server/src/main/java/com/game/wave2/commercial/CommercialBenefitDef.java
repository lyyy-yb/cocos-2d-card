package com.game.wave2.commercial;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;

/**
 * 商业化<b>领取权益</b>配置的一行（{@code commercial-benefit.json} 的形状）。
 *
 * <p><b>它不是商品表</b>：{@link CommercialDef} 回答「能买什么」，本表回答「买了之后能领什么」。
 * 两张表必须分开——商品表归内容线、随大版本改；权益表是服务端的扩展表，
 * 描述的是「谁在什么状态下能领哪份奖励」。合成一张的后果是：每加一个活动就要给商品表加列，
 * 而加列要动迁移、动校验器、动客户端，为一个「发奖励」的动作付结构性的代价。
 *
 * <p><b>类型用字符串</b>（与 {@link CommercialDef} 同一个取舍）：加一种领取模板不用改表、不用改迁移。
 *
 * @param type         模板类型，见 {@link #TYPES}
 * @param refId        关联商品 id；{@link #TYPE_FUND_TIER} 为 0（不关联商品）
 * @param tier         档位序号（{@link #TYPE_FUND_TIER} 用；其它填 0）
 * @param dropId       奖励 drop id；<b>0 = 未配置奖励</b>（领取时必须明确拒绝，不能悄悄发一个空包）
 * @param needLevel    需要的角色等级（{@link #TYPE_FUND_TIER} 用）
 * @param needVipLevel 需要的 VIP 等级（{@link #TYPE_VIP_BENEFIT} 用）
 * @param scope        判重主体：{@link #SCOPE_PLAYER} 按角色 / {@link #SCOPE_ACCOUNT} 按账号
 * @param startAt      领取窗口开始（ISO-8601 带时区；空串 = 不限）
 * @param endAt        领取窗口结束（ISO-8601 带时区；空串 = 不限）
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record CommercialBenefitDef(
        String type,
        int refId,
        int tier,
        int dropId,
        int needLevel,
        int needVipLevel,
        String scope,
        String startAt,
        String endAt) {

    /** 首充权益：账号级终身一次。 */
    public static final String TYPE_FIRST_RECHARGE = "FIRST_RECHARGE";
    /** 月卡每日礼包：每个自然日一次。 */
    public static final String TYPE_MONTH_CARD_DAILY = "MONTH_CARD_DAILY";
    /** 成长基金按等级分档：每档一次。 */
    public static final String TYPE_FUND_TIER = "FUND_TIER";
    /** VIP 等级权益：每档一次。 */
    public static final String TYPE_VIP_BENEFIT = "VIP_BENEFIT";
    /** 限时礼包：每期一次。 */
    public static final String TYPE_GIFT_CLAIM = "GIFT_CLAIM";

    /** 全部模板类型。写了表外的类型要在启动时报出来，不静默当成普通礼包。 */
    public static final Set<String> TYPES = Set.of(
            TYPE_FIRST_RECHARGE, TYPE_MONTH_CARD_DAILY, TYPE_FUND_TIER,
            TYPE_VIP_BENEFIT, TYPE_GIFT_CLAIM);

    /** 判重主体：按角色（player_id）。 */
    public static final String SCOPE_PLAYER = "P";
    /** 判重主体：按账号（account_id）。 */
    public static final String SCOPE_ACCOUNT = "A";

    /** 领取键前缀：首充。键固定为常量——首充终身一次，没有参数。 */
    public static final String KEY_FIRST_RECHARGE = "FIRST_RECHARGE";
    /** 领取键前缀：月卡每日礼包。后面跟商品 id 与自然日，键随自然日变。 */
    public static final String KEY_MONTH_CARD_DAILY = "MONTH_CARD_DAILY";
    /** 领取键前缀：成长基金档位。后面跟档位号。 */
    public static final String KEY_FUND_TIER = "FUND_TIER";
    /** 领取键前缀：VIP 档位。后面跟需要的 VIP 等级。 */
    public static final String KEY_VIP_BENEFIT = "VIP_BENEFIT";
    /** 领取键前缀：限时礼包期次。后面跟商品 id（换一期就是换商品 id）。 */
    public static final String KEY_GIFT_CLAIM = "GIFT_CLAIM";

    /**
     * 领取键（{@code commercial_claim.claim_key}）：模板 + 模板自己的参数，拼成一条稳定键。
     *
     * <p><b>为什么键里带参数</b>：判重要能区分「同一件事的不同次」。
     * 月卡每日礼包每天一次，键里就得带自然日；成长基金三档各一次，键里就得带档位号。
     * 键不含参数就只剩「每模板一次」，月卡第二天就领不到。
     *
     * <p><b>为什么参数用固定顺序、用冒号分隔</b>：键要能被人肉看懂、能手工查库，
     * 也要稳定到「同一天同一档永远算出同一个串」——否则判重会形同虚设。
     *
     * @param today 业务自然日（Asia/Shanghai），只有月卡每日礼包用得上
     */
    public String claimKey(LocalDate today) {
        switch (type) {
            case TYPE_FIRST_RECHARGE:
                return KEY_FIRST_RECHARGE;
            case TYPE_MONTH_CARD_DAILY:
                return KEY_MONTH_CARD_DAILY + ":" + refId + ":" + today;
            case TYPE_FUND_TIER:
                return KEY_FUND_TIER + ":" + tier;
            case TYPE_VIP_BENEFIT:
                return KEY_VIP_BENEFIT + ":" + needVipLevel;
            case TYPE_GIFT_CLAIM:
                return KEY_GIFT_CLAIM + ":" + refId;
            default:
                throw new IllegalStateException("不认识的领取模板类型：" + type);
        }
    }

    /**
     * 配置文件（{@code commercial-benefit.json}）的表形状：{@code {"table":"commercialBenefit","rows":[...]}}。
     *
     * <p>与商品表同形：<b>行在 {@code rows} 里</b>，不是平铺一层。
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Table(List<CommercialBenefitDef> rows) {
        public Table {
            rows = rows == null ? List.of() : List.copyOf(rows);
        }
    }
}
