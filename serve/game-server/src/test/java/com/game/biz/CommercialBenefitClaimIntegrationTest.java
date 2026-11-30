package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.wave2.commercial.CommercialClaimService;
import com.game.wave2.commercial.CommercialService;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 商业化领取模板集成测试（首充 / 月卡每日 / 成长基金分档 / VIP 权益 / 限时礼包）。
 *
 * <p><b>权益配置从哪来</b>：{@code game.commercial.benefit-file=classpath:commercial-benefit-test.json}。
 * jar 内的 provisional 全是 {@code dropId=0}（奖励内容归内容线，还没出），
 * 那样测「领到了」只能测出一个「奖励未配置」。所以测试用一份自己的夹具，
 * 夹具里的 dropId 指向 {@code drop.json} 里真实存在的掉落。
 * 这个入口是<b>读文件</b>级别的（不是测试专用注入口），运维线上临时换一份权益表也能用。
 *
 * <p><b>连哪个库</b>：{@code sanguo_w1}（本线独占）。主库 {@code sanguo} 别人在用，不碰。
 *
 * <p><b>支付开关</b>：与 {@code CommercialIntegrationTest} 同一套口径——
 * 默认态（{@code const.payment.enabled=0}）就是「关」，正向用例用
 * {@link CommercialService#setPaymentEnabledOverride(Boolean)} 在运行时翻开关，测完撤销。
 */
@SpringBootTest(properties = {
        "game.config-dir=../../shared-config",
        "game.commercial.mock-pay-enabled=true",
        "game.commercial.benefit-file=classpath:commercial-benefit-test.json",
        "spring.datasource.url=${game.test.db.w1:jdbc:mysql://127.0.0.1:3306/sanguo_w1}?useUnicode=true"
                + "&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai"
                + "&allowPublicKeyRetrieval=true&useSSL=false"})
@ActiveProfiles("db")
class CommercialBenefitClaimIntegrationTest {

    /** 业务时区：自然日切分与权益配置里的窗口都按它。 */
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    /** 商品 id：6 元充值档（drop 9911）。 */
    private static final int PRODUCT_RECHARGE = 2;
    /** 商品 id：月卡（drop 9913）。 */
    private static final int PRODUCT_MONTH_CARD = 5;
    /** 商品 id：VIP1（drop 9916）。 */
    private static final int PRODUCT_VIP = 7;

    /** 权益模板类型。 */
    private static final String T_FIRST_RECHARGE = "FIRST_RECHARGE";
    private static final String T_MONTH_CARD_DAILY = "MONTH_CARD_DAILY";
    private static final String T_FUND_TIER = "FUND_TIER";
    private static final String T_VIP_BENEFIT = "VIP_BENEFIT";
    private static final String T_GIFT_CLAIM = "GIFT_CLAIM";

    /** 夹具里的礼包期次：11 = 领取窗口内；12 = 窗口已过；13 = 窗口内但没配奖励。 */
    private static final int GIFT_ACTIVE = 11;
    private static final int GIFT_EXPIRED = 12;
    private static final int GIFT_NO_REWARD = 13;

    @Autowired
    private CommercialClaimService claims;

    @Autowired
    private CommercialService commercial;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private SettleService settle;

    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    @BeforeEach
    void resetSwitchBefore() {
        commercial.setPaymentEnabledOverride(null);
    }

    @AfterEach
    void resetSwitchAfter() {
        commercial.setPaymentEnabledOverride(null);
    }

    // ------------------------------------------------------------ 首充

    @Test
    @DisplayName("首充：账号没有已支付订单时领不到，原因是中文")
    void firstRechargeNeedsAPaidOrder() {
        long playerId = newInitializedPlayer();

        BizException e = assertThrows(BizException.class,
                () -> claims.claim(playerId, T_FIRST_RECHARGE, 0, 0, rid("fc-need")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("已支付订单"),
                "没充值过就没有首充资格，原因要说清楚: " + e.getMessage());

        Map<String, Object> row = benefitRow(playerId, T_FIRST_RECHARGE, 0);
        assertEquals("LOCKED", row.get("status"));
        assertTrue(String.valueOf(row.get("reason")).contains("已支付订单"),
                "实际: " + row.get("reason"));
    }

    @Test
    @DisplayName("首充：首笔已支付订单自动发放；手动再领只拿到「已领取」，不二次发奖")
    void firstRechargeIsAutoGrantedOnFirstPaidOrder() {
        long playerId = newInitializedPlayer();
        long accountId = accountIdOf(playerId);
        Map<String, Long> before = settle.walletOf(playerId);

        payOrder(playerId, PRODUCT_RECHARGE);

        // 首充权益 drop 9942 = 钻石 50，由发货链路自动发放
        Map<String, Long> afterPay = settle.walletOf(playerId);
        assertEquals(before.get("diamond") + 50L, afterPay.get("diamond"),
                "首笔已支付订单应该自动发首充权益（钻石 50）");

        // 判重记录落在**账号**名下（A 主体），不是玩家名下
        Map<String, Object> claim = claimRow("A", accountId, "FIRST_RECHARGE");
        assertNotNull(claim, "首充判重必须按 account_id 落（A 主体 + FIRST_RECHARGE 键）");
        assertEquals(T_FIRST_RECHARGE, claim.get("template"));

        // 手动再领：拿到「已领取」，资产不再增加
        Map<String, Object> r = claims.claim(playerId, T_FIRST_RECHARGE, 0, 0, rid("fc-manual"));
        assertEquals("CLAIMED", r.get("status"));
        assertEquals(Boolean.TRUE, r.get("replayed"), "自动发过的，手动领必须是回放");
        assertTrue(((List<?>) r.get("rewards")).isEmpty(), "已领过不能再发奖");
        assertEquals(afterPay.get("diamond"), settle.walletOf(playerId).get("diamond"),
                "首充发两次是这类系统最贵的客诉");
    }

    @Test
    @DisplayName("首充：判重是账号级——同账号在另一个服的角色领不到")
    void firstRechargeIsAccountScoped() {
        String phone = newPhone();
        long playerA = newInitializedPlayer(phone);
        payOrder(playerA, PRODUCT_RECHARGE);
        long accountId = accountIdOf(playerA);

        // 同一个账号在另一个服的角色：账号级首充已经被上面那笔领走了
        long playerB = newInitializedPlayer(phone, secondServerId());
        assertEquals(accountId, accountIdOf(playerB), "同一个手机号应当是同一个账号");

        Map<String, Object> r = claims.claim(playerB, T_FIRST_RECHARGE, 0, 0, rid("fc-acct"));
        assertEquals("CLAIMED", r.get("status"), "首充按账号判，换服不能再领一次");
        assertEquals(Boolean.TRUE, r.get("replayed"));
        assertTrue(((List<?>) r.get("rewards")).isEmpty());
    }

    // ------------------------------------------------------------ 月卡每日

    @Test
    @DisplayName("月卡每日：没有有效月卡时领不到，原因是中文")
    void monthCardDailyNeedsActiveCard() {
        long playerId = newInitializedPlayer();

        BizException e = assertThrows(BizException.class,
                () -> claims.claim(playerId, T_MONTH_CARD_DAILY, 0, 0, rid("mc-need")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("未持有有效月卡"), "实际: " + e.getMessage());

        Map<String, Object> row = benefitRow(playerId, T_MONTH_CARD_DAILY, 0);
        assertEquals("LOCKED", row.get("status"));
        assertEquals("未持有有效月卡", row.get("reason"));
    }

    @Test
    @DisplayName("月卡每日：领到就发奖；同一天第二次领不到（换 rid 也不行）")
    void monthCardDailyGrantsOncePerDay() {
        long playerId = newInitializedPlayer();
        payOrder(playerId, PRODUCT_MONTH_CARD);
        Map<String, Long> before = settle.walletOf(playerId);

        Map<String, Object> first = claims.claim(playerId, T_MONTH_CARD_DAILY, 0, 0, rid("mc-1"));
        assertEquals("CLAIMED", first.get("status"));
        assertEquals(Boolean.FALSE, first.get("replayed"));
        assertEquals("MONTH_CARD_DAILY:5:" + LocalDate.now(ZONE), first.get("claimKey"),
                "月卡每日领取键必须带业务自然日（Asia/Shanghai）");

        // 夹具里月卡权益 drop 9941 = 银两 5000
        Map<String, Long> after = settle.walletOf(playerId);
        assertEquals(before.get("silver") + 5000L, after.get("silver"), "月卡每日礼包没到账");

        // 换 rid 再领一次：回放，不发奖
        Map<String, Object> second = claims.claim(playerId, T_MONTH_CARD_DAILY, 0, 0, rid("mc-2"));
        assertEquals("CLAIMED", second.get("status"));
        assertEquals(Boolean.TRUE, second.get("replayed"), "同一天第二次领必须是回放");
        assertTrue(((List<?>) second.get("rewards")).isEmpty());
        assertEquals(after.get("silver"), settle.walletOf(playerId).get("silver"),
                "月卡每日礼包同一天只能发一次");
    }

    @Test
    @DisplayName("月卡每日：判重键带自然日——昨天的领取记录挡不住今天")
    void monthCardDailyKeyRollsOverByDate() {
        long playerId = newInitializedPlayer();
        payOrder(playerId, PRODUCT_MONTH_CARD);

        // 直接构造「昨天」的领取记录：昨天的领取不该挡住今天（键随自然日变）
        LocalDate today = LocalDate.now(ZONE);
        String yesterdayKey = "MONTH_CARD_DAILY:5:" + today.minusDays(1);
        assertFalse(yesterdayKey.equals("MONTH_CARD_DAILY:5:" + today),
                "两个自然日的领取键必须不同，否则第二天永远领不到");
        insertClaimRow("P", playerId, yesterdayKey, T_MONTH_CARD_DAILY);

        Map<String, Long> before = settle.walletOf(playerId);
        Map<String, Object> r = claims.claim(playerId, T_MONTH_CARD_DAILY, 0, 0, rid("mc-day2"));
        assertEquals("CLAIMED", r.get("status"), "昨天的记录不能挡住今天的领取");
        assertEquals("MONTH_CARD_DAILY:5:" + today, r.get("claimKey"));
        assertEquals(before.get("silver") + 5000L, settle.walletOf(playerId).get("silver"));
        assertNotNull(claimRow("P", playerId, "MONTH_CARD_DAILY:5:" + today),
                "今天的领取记录必须落库");
    }

    // ------------------------------------------------------------ 成长基金

    @Test
    @DisplayName("成长基金：等级不够被拒（带中文原因），够级可领，每档独立")
    void fundTierIsGatedByLevelAndEachTierIsIndependent() {
        long playerId = newInitializedPlayer();
        setLevel(playerId, 1);

        BizException e = assertThrows(BizException.class,
                () -> claims.claim(playerId, T_FUND_TIER, 1, 0, rid("fund-lv1")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("等级不足"), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("10"), "原因里要写清需要多少级: " + e.getMessage());

        // 等级到 10：第一档可领（drop 9911 = 银两 5000 + 元宝 50）
        setLevel(playerId, 10);
        Map<String, Long> before = settle.walletOf(playerId);
        Map<String, Object> r1 = claims.claim(playerId, T_FUND_TIER, 1, 0, rid("fund-t1"));
        assertEquals("CLAIMED", r1.get("status"));
        assertEquals("FUND_TIER:1", r1.get("claimKey"));
        Map<String, Long> after1 = settle.walletOf(playerId);
        assertEquals(before.get("silver") + 5000L, after1.get("silver"));
        assertEquals(before.get("coin") + 50L, after1.get("coin"));

        // 第二档要 20 级：10 级领不了
        BizException e2 = assertThrows(BizException.class,
                () -> claims.claim(playerId, T_FUND_TIER, 2, 0, rid("fund-t2-low")));
        assertTrue(e2.getMessage().contains("20"), "实际: " + e2.getMessage());

        // 等级到 20：第二档可领，且与第一档互不影响
        setLevel(playerId, 20);
        Map<String, Object> r2 = claims.claim(playerId, T_FUND_TIER, 2, 0, rid("fund-t2"));
        assertEquals("CLAIMED", r2.get("status"));
        assertEquals("FUND_TIER:2", r2.get("claimKey"));
        assertNotNull(claimRow("P", playerId, "FUND_TIER:1"));
        assertNotNull(claimRow("P", playerId, "FUND_TIER:2"));

        // 第一档再领一次：回放，不发奖
        Map<String, Long> after2 = settle.walletOf(playerId);
        Map<String, Object> again = claims.claim(playerId, T_FUND_TIER, 1, 0, rid("fund-t1-again"));
        assertEquals(Boolean.TRUE, again.get("replayed"), "同一档只能领一次");
        assertEquals(after2.get("silver"), settle.walletOf(playerId).get("silver"));
    }

    @Test
    @DisplayName("成长基金：不带 tier 直接拒（要领哪一档说不清）")
    void fundTierRequiresTier() {
        long playerId = newInitializedPlayer();

        BizException e = assertThrows(BizException.class,
                () -> claims.claim(playerId, T_FUND_TIER, 0, 0, rid("fund-notier")));
        assertEquals(ErrorCode.PARAM_INVALID, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("tier"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ VIP 权益

    @Test
    @DisplayName("VIP 权益：不是 VIP 领不到；有了 VIP 可领，领取后变 CLAIMED")
    void vipBenefitNeedsVipLevel() {
        long playerId = newInitializedPlayer();

        BizException e = assertThrows(BizException.class,
                () -> claims.claim(playerId, T_VIP_BENEFIT, 0, 0, rid("vip-need")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("VIP"), "实际: " + e.getMessage());

        // 永久 VIP1
        grantVip(playerId, 1, null);
        Map<String, Long> before = settle.walletOf(playerId);
        Map<String, Object> r = claims.claim(playerId, T_VIP_BENEFIT, 0, 0, rid("vip-ok"));
        assertEquals("CLAIMED", r.get("status"));
        assertEquals("VIP_BENEFIT:1", r.get("claimKey"));

        // 夹具里 VIP 权益 drop 9943 = 钻石 150 + 银两 30000
        Map<String, Long> after = settle.walletOf(playerId);
        assertEquals(before.get("diamond") + 150L, after.get("diamond"));
        assertEquals(before.get("silver") + 30000L, after.get("silver"));

        Map<String, Object> row = benefitRow(playerId, T_VIP_BENEFIT, 0);
        assertEquals("CLAIMED", row.get("status"));
    }

    @Test
    @DisplayName("VIP 权益：VIP 已到期领不到")
    void vipBenefitExpiredIsRejected() {
        long playerId = newInitializedPlayer();
        grantVip(playerId, 1, java.sql.Timestamp.valueOf(
                java.time.LocalDateTime.now(ZONE).minusDays(1)));

        BizException e = assertThrows(BizException.class,
                () -> claims.claim(playerId, T_VIP_BENEFIT, 0, 0, rid("vip-expired")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("到期"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 限时礼包

    @Test
    @DisplayName("限时礼包：不在领取窗口内被拒（中文原因），窗口内可领")
    void giftClaimWindowIsEnforced() {
        long playerId = newInitializedPlayer();

        BizException e = assertThrows(BizException.class,
                () -> claims.claim(playerId, T_GIFT_CLAIM, 0, GIFT_EXPIRED, rid("gift-expired")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("不在领取时间内"), "实际: " + e.getMessage());

        Map<String, Object> row = benefitRow(playerId, T_GIFT_CLAIM, GIFT_EXPIRED);
        assertEquals("LOCKED", row.get("status"));
        assertEquals("不在领取时间内", row.get("reason"));

        // 窗口内那一期可以领（drop 9912 = 银两 10000 + 元宝 100）
        Map<String, Long> before = settle.walletOf(playerId);
        Map<String, Object> r = claims.claim(playerId, T_GIFT_CLAIM, 0, GIFT_ACTIVE, rid("gift-ok"));
        assertEquals("CLAIMED", r.get("status"));
        assertEquals("GIFT_CLAIM:" + GIFT_ACTIVE, r.get("claimKey"));
        Map<String, Long> after = settle.walletOf(playerId);
        assertEquals(before.get("silver") + 10000L, after.get("silver"));
        assertEquals(before.get("coin") + 100L, after.get("coin"));
    }

    @Test
    @DisplayName("奖励没配置：明确拒绝，不发空包")
    void benefitWithoutConfiguredRewardIsRejected() {
        long playerId = newInitializedPlayer();

        Map<String, Object> row = benefitRow(playerId, T_GIFT_CLAIM, GIFT_NO_REWARD);
        assertEquals("LOCKED", row.get("status"));
        assertEquals("奖励未配置", row.get("reason"));

        BizException e = assertThrows(BizException.class,
                () -> claims.claim(playerId, T_GIFT_CLAIM, 0, GIFT_NO_REWARD, rid("gift-noreward")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("奖励未配置"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 幂等

    @Test
    @DisplayName("同一个 rid 二次领取：结果相同，资产不重复增加")
    void sameRidReplaysSameResult() {
        long playerId = newInitializedPlayer();
        payOrder(playerId, PRODUCT_MONTH_CARD);
        Map<String, Long> before = settle.walletOf(playerId);
        String rid = rid("idem");

        Map<String, Object> first = claims.claim(playerId, T_MONTH_CARD_DAILY, 0, 0, rid);
        Map<String, Long> afterFirst = settle.walletOf(playerId);
        Map<String, Object> second = claims.claim(playerId, T_MONTH_CARD_DAILY, 0, 0, rid);

        assertEquals(first.get("claimKey"), second.get("claimKey"));
        assertEquals(first.get("template"), second.get("template"));
        // 回放的响应是从 JSON 里读回来的（幂等表存的就是 JSON），数字类型会从 Long 变回 Integer，
        // 所以比内容不比对象：toString 出来两边一样即可
        assertEquals(String.valueOf(first.get("rewards")), String.valueOf(second.get("rewards")),
                "同一个 rid 必须回到同一份结果");
        assertEquals(String.valueOf(first.get("balances")), String.valueOf(second.get("balances")),
                "同一个 rid 必须回到同一份结果");
        assertEquals(afterFirst.get("silver"), settle.walletOf(playerId).get("silver"),
                "同一个 rid 重放不能二次发奖");
    }

    @Test
    @DisplayName("换 rid 二次领取同一权益：拿到「已领取」，资产不重复增加")
    void differentRidDoesNotGrantTwice() {
        long playerId = newInitializedPlayer();
        payOrder(playerId, PRODUCT_MONTH_CARD);

        Map<String, Object> first = claims.claim(playerId, T_MONTH_CARD_DAILY, 0, 0, rid("rid-a"));
        assertEquals("CLAIMED", first.get("status"));
        Map<String, Long> afterFirst = settle.walletOf(playerId);

        Map<String, Object> second = claims.claim(playerId, T_MONTH_CARD_DAILY, 0, 0, rid("rid-b"));
        assertEquals("CLAIMED", second.get("status"));
        assertEquals(Boolean.TRUE, second.get("replayed"), "换了 rid 也要被业务判重挡住");
        assertTrue(((List<?>) second.get("rewards")).isEmpty());
        assertEquals(afterFirst.get("silver"), settle.walletOf(playerId).get("silver"));
    }

    // ------------------------------------------------------------ 支付开关

    @Test
    @DisplayName("支付开关关闭时：领取仍然可用，但下单被拒")
    void claimIsNotBlockedByPaymentSwitch() {
        long playerId = newInitializedPlayer();
        // 先把月卡买到手（开关打开时买）
        commercial.setPaymentEnabledOverride(true);
        payOrder(playerId, PRODUCT_MONTH_CARD);

        // 开关关掉：关的是「卖」，不是「领已买的」
        commercial.setPaymentEnabledOverride(false);
        assertFalse(commercial.paymentEnabled());

        Map<String, Long> before = settle.walletOf(playerId);
        Map<String, Object> r = claims.claim(playerId, T_MONTH_CARD_DAILY, 0, 0, rid("off-claim"));
        assertEquals("CLAIMED", r.get("status"), "月卡玩家在开关关掉后必须还能领每日礼包");
        assertEquals(before.get("silver") + 5000L, settle.walletOf(playerId).get("silver"));

        // 但下单必须被拒
        BizException e = assertThrows(BizException.class,
                () -> commercial.createOrder(playerId, PRODUCT_RECHARGE, rid("off-order")));
        assertEquals(ErrorCode.FEATURE_LOCKED, e.code(), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 权益清单

    @Test
    @DisplayName("权益清单：每个模板都有一行，带状态与中文原因")
    void benefitsListHasStatusAndReason() {
        long playerId = newInitializedPlayer();
        Map<String, Object> list = claims.benefits(playerId);
        List<?> items = (List<?>) list.get("items");
        assertFalse(items.isEmpty(), "权益清单不能是空的");

        // 没充值、没月卡、等级 1、不是 VIP → 除了礼包，其余全是 LOCKED 且带中文原因
        assertEquals("LOCKED", benefitRow(playerId, T_FIRST_RECHARGE, 0).get("status"));
        assertEquals("LOCKED", benefitRow(playerId, T_MONTH_CARD_DAILY, 0).get("status"));
        assertEquals("LOCKED", benefitRow(playerId, T_FUND_TIER, 1).get("status"));
        assertEquals("LOCKED", benefitRow(playerId, T_VIP_BENEFIT, 0).get("status"));
        assertEquals("CLAIMABLE", benefitRow(playerId, T_GIFT_CLAIM, GIFT_ACTIVE).get("status"));

        for (Object o : items) {
            Map<?, ?> row = (Map<?, ?>) o;
            String status = String.valueOf(row.get("status"));
            assertTrue(List.of("CLAIMABLE", "CLAIMED", "LOCKED").contains(status),
                    "状态只能是这三个之一，实际: " + status);
            if ("LOCKED".equals(status)) {
                assertFalse(String.valueOf(row.get("reason")).isBlank(),
                        "LOCKED 必须给中文原因: " + row);
            }
        }
    }

    // ------------------------------------------------------------ 辅助

    /** 下单 + 模拟发货，返回订单号。 */
    private String payOrder(long playerId, int productId) {
        commercial.setPaymentEnabledOverride(true);
        Map<String, Object> order = commercial.createOrder(playerId, productId, rid("place"));
        String orderId = (String) order.get("orderId");
        commercial.mockPay(playerId, orderId, rid("pay"));
        return orderId;
    }

    /** 权益清单里的一行（按模板 + tier / refId 找）。 */
    private Map<String, Object> benefitRow(long playerId, String template, int tierOrRefId) {
        List<?> items = (List<?>) claims.benefits(playerId).get("items");
        for (Object o : items) {
            Map<?, ?> row = (Map<?, ?>) o;
            if (template.equals(row.get("template"))) {
                int tier = intOf(row.get("tier"));
                int refId = intOf(row.get("refId"));
                if (tierOrRefId == tier || tierOrRefId == refId) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> typed = (Map<String, Object>) row;
                    return typed;
                }
            }
        }
        throw new AssertionError("权益清单里没有 " + template + " / " + tierOrRefId);
    }

    /** 领取记录行。 */
    private Map<String, Object> claimRow(String scopeType, long scopeId, String claimKey) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT scope_type, scope_id, claim_key, template, server_id, claimed_at "
                        + "FROM commercial_claim "
                        + "WHERE scope_type = ? AND scope_id = ? AND claim_key = ?",
                scopeType, scopeId, claimKey);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /** 直接插一条领取记录（构造「昨天领过」这种场景用）。 */
    private void insertClaimRow(String scopeType, long scopeId, String claimKey, String template) {
        jdbc.update("INSERT IGNORE INTO commercial_claim "
                        + "(scope_type, scope_id, claim_key, template, server_id, claimed_at) "
                        + "VALUES (?, ?, ?, ?, ?, NOW())",
                scopeType, scopeId, claimKey, template, serverIdOf(scopeId, scopeType));
    }

    private int serverIdOf(long scopeId, String scopeType) {
        Long v = jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?", Long.class, scopeId);
        return v == null ? 1 : v.intValue();
    }

    private void setLevel(long playerId, int level) {
        jdbc.update("UPDATE player SET level = ? WHERE id = ?", level, playerId);
    }

    private void grantVip(long playerId, int level, java.sql.Timestamp expireAt) {
        jdbc.update("INSERT INTO player_vip (player_id, server_id, vip_level, expire_at) "
                        + "VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE vip_level = ?, expire_at = ?",
                playerId, serverIdOf(playerId, "P"), level, expireAt, level, expireAt);
    }

    private long accountIdOf(long playerId) {
        Long v = jdbc.queryForObject("SELECT account_id FROM player WHERE id = ?", Long.class, playerId);
        return v == null ? 0L : v;
    }

    /** 第二个区服：用来验证「首充按账号判」（同账号在另一个服的角色）。 */
    private int secondServerId() {
        List<Integer> ids = jdbc.queryForList(
                "SELECT id FROM server WHERE status = 0 AND seq > 1 ORDER BY seq LIMIT 1",
                Integer.class);
        if (!ids.isEmpty()) {
            return ids.get(0);
        }
        jdbc.update("INSERT INTO server (name, status, recommend, open_at, seq) "
                + "SELECT '领取权益测试专用服', 0, 0, NOW(), 90001 "
                + "WHERE NOT EXISTS (SELECT 1 FROM server WHERE seq = 90001)");
        Integer one = jdbc.queryForObject("SELECT id FROM server WHERE seq = 90001", Integer.class);
        return one == null ? 1 : one;
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static String rid(String tag) {
        return "CLAIM-TEST-" + tag + "-" + SEQ.incrementAndGet();
    }

    private static String newPhone() {
        return "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
    }

    /** 走完登录 + 初始化的新玩家（新手机号）。 */
    private long newInitializedPlayer() {
        return newInitializedPlayer(newPhone());
    }

    /** 走完登录 + 初始化的新玩家（指定手机号 = 指定账号）。 */
    private long newInitializedPlayer(String phone) {
        long playerId = newPlayer(phone);
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    private long newInitializedPlayer(String phone, int serverId) {
        long playerId = newPlayer(phone, serverId);
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    private long newPlayer(String phone) {
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        return newPlayer(phone, one == null ? 1 : one);
    }

    private long newPlayer(String phone, int serverId) {
        Map<String, Object> r = auth.login(phone, serverId, false);
        return ((Number) r.get("playerId")).longValue();
    }
}
