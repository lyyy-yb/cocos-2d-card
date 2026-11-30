package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.wave2.commercial.CommercialService;
import java.util.List;
import java.util.Map;
import java.util.Set;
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
 * 商业化集成测试（连真库）。
 *
 * <p><b>支付开关怎么覆盖的</b>（这是本文件最需要说清的一件事）：
 * <ul>
 *   <li><b>默认态</b>：{@code const.payment.enabled=0}（内容线的权威表，当前就是关的），
 *       所以「支付开关关闭」这个负向用例<b>不需要任何覆盖</b>——它测的就是生产常态；</li>
 *   <li><b>打开态</b>：用 {@link CommercialService#setPaymentEnabledOverride(Boolean)}
 *       在运行时把开关翻成 true（契约 §1.6 的三级读取口径：运行时覆盖 > 启动属性 > const），
 *       测完在 {@code @AfterEach} 里撤销覆盖。</li>
 * </ul>
 * 之所以不靠改配置表：{@code const.json} 是内容线的表、启动期加载后不可变，
 * 「线上临时开一次」不能靠改文件表达——但**默认读 const** 这条没变。
 *
 * <p><b>模拟发货</b>：本测试类把 {@code game.commercial.mock-pay-enabled} 打开
 * （默认关；生产不开，另需 {@code X-Ops-Token}）。
 */
@SpringBootTest(properties = {
        "game.config-dir=../../shared-config",
        "game.commercial.mock-pay-enabled=true"})
@ActiveProfiles("db")
class CommercialIntegrationTest {

    /** 商品 id：首充（limit=1，drop 9911 = 银两 5000 + 元宝 50）。 */
    private static final int PRODUCT_FIRST_RECHARGE = 1;

    /** 商品 id：6 元充值档（drop 9911）。 */
    private static final int PRODUCT_RECHARGE = 2;

    /** 商品 id：月卡（drop 9913）。 */
    private static final int PRODUCT_MONTH_CARD = 5;

    /** 商品 id：VIP1（drop 9916）。 */
    private static final int PRODUCT_VIP = 7;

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

    // ------------------------------------------------------------ 负向：支付开关关闭

    @Test
    @DisplayName("支付开关关闭时下单被拒（FEATURE_LOCKED），且**没有任何订单落库**")
    void orderIsRejectedWhenPaymentDisabled() {
        long playerId = newInitializedPlayer();

        // 前置：const.payment.enabled 当前就是 0（生产常态），不需要任何覆盖
        assertFalse(commercial.paymentEnabled(), "const.payment.enabled 应该是 0（支付总开关默认关）");

        BizException e = assertThrows(BizException.class,
                () -> commercial.createOrder(playerId, PRODUCT_RECHARGE, rid("off")));
        assertEquals(ErrorCode.FEATURE_LOCKED, e.code(), "实际: " + e.getMessage());

        assertEquals(0, orderCount(playerId),
                "开关关闭时不能落任何订单——落了单就是库里一堆永远不会被支付的行，对账说不清");

        // 商品列表同样拒绝：客户端据此把整个充值入口藏掉，而不是让玩家点进去再吃一个错
        BizException e2 = assertThrows(BizException.class, () -> commercial.products(playerId));
        assertEquals(ErrorCode.FEATURE_LOCKED, e2.code(), "实际: " + e2.getMessage());
    }

    @Test
    @DisplayName("支付总开关关掉后，已存在的订单仍要能发货（关的是「卖」，不是「履约」）")
    void existingOrderCanStillBeDeliveredWhenPaymentDisabled() {
        long playerId = newInitializedPlayer();
        commercial.setPaymentEnabledOverride(true);
        String orderId = placeOrder(playerId, PRODUCT_RECHARGE);
        commercial.setPaymentEnabledOverride(null);

        Map<String, Object> r = commercial.mockPay(playerId, orderId, rid("deliver"));
        assertEquals("PAID", r.get("status"),
                "支付总开关关的是「卖」；已存在的订单不发货就是玩家付了钱拿不到货");
        assertEquals("PAID", orderStatus(orderId));
    }

    // ------------------------------------------------------------ 正向：下单

    @Test
    @DisplayName("开关打开后下单成功，订单落库是 PENDING 且未发奖")
    void orderSucceedsWhenSwitchEnabled() {
        commercial.setPaymentEnabledOverride(true);
        long playerId = newInitializedPlayer();

        Map<String, Object> r = commercial.createOrder(playerId, PRODUCT_RECHARGE, rid("order"));
        String orderId = (String) r.get("orderId");
        assertNotNull(orderId);
        assertEquals("PENDING", r.get("status"));
        assertEquals("RECHARGE", r.get("productType"));
        assertEquals(600L, ((Number) r.get("amount")).longValue(), "金额单位是分（600 = 6 元）");

        Map<String, Object> row = orderRow(orderId);
        assertNotNull(row, "订单必须落库");
        assertEquals("PENDING", row.get("status"));
        assertEquals(0, intOf(row.get("rewarded")), "刚下单还没发奖");
        assertEquals(1, orderCount(playerId));

        // 商品列表这时能看到商品，并带上限购余量
        Map<String, Object> list = commercial.products(playerId);
        // 响应形状钉死（波 4b：客户端只读 items + paymentEnabled，形状不能再漂）：
        // 多一个键客户端就得多认一个字段，少一个键要等它真去读才炸。
        assertEquals(Set.of("items", "paymentEnabled"), list.keySet(),
                "商品列表的响应键必须恰好是 {items, paymentEnabled}，实际: " + list.keySet());
        List<?> items = (List<?>) list.get("items");
        assertFalse(items.isEmpty(), "开关打开后商品列表不能是空的");
    }

    @Test
    @DisplayName("商品列表下发 descTerm（18801+ 权益文案词条，波 4 联调）")
    void productsExposeDescTerm() {
        commercial.setPaymentEnabledOverride(true);
        long playerId = newInitializedPlayer();

        Map<String, Object> list = commercial.products(playerId);
        List<?> items = (List<?>) list.get("items");
        Map<?, ?> firstRecharge = items.stream()
                .map((Object o) -> (Map<?, ?>) o)
                .filter((Map<?, ?> m) -> intOf(m.get("id")) == PRODUCT_FIRST_RECHARGE)
                .findFirst().orElseThrow();
        Map<?, ?> vip = items.stream()
                .map((Object o) -> (Map<?, ?>) o)
                .filter((Map<?, ?> m) -> intOf(m.get("id")) == PRODUCT_VIP)
                .findFirst().orElseThrow();

        assertEquals(18808, intOf(firstRecharge.get("descTerm")), "首充文案词条必须下发");
        assertEquals(18801, intOf(vip.get("descTerm")), "VIP1 权益文案词条必须下发");
    }

    @Test
    @DisplayName("同一个 rid 重放下单：同一份结果、只落一个订单")
    void sameRidReplaysSameOrder() {
        commercial.setPaymentEnabledOverride(true);
        long playerId = newInitializedPlayer();
        String rid = rid("replay");

        Map<String, Object> first = commercial.createOrder(playerId, PRODUCT_RECHARGE, rid);
        Map<String, Object> second = commercial.createOrder(playerId, PRODUCT_RECHARGE, rid);

        assertEquals(first.get("orderId"), second.get("orderId"), "同一个 rid 必须回到同一笔订单");
        assertEquals(1, orderCount(playerId), "同一个 rid 只能下一单");
    }

    // ------------------------------------------------------------ 发货

    @Test
    @DisplayName("模拟发货：订单变 PAID、奖励到账、rewarded=1")
    void mockPayDeliversReward() {
        commercial.setPaymentEnabledOverride(true);
        long playerId = newInitializedPlayer();
        Map<String, Long> before = settle.walletOf(playerId);
        String orderId = placeOrder(playerId, PRODUCT_RECHARGE);

        Map<String, Object> r = commercial.mockPay(playerId, orderId, rid("pay"));
        assertEquals("PAID", r.get("status"));
        assertEquals(Boolean.TRUE, r.get("rewarded"));
        assertEquals(Boolean.FALSE, r.get("replayed"));

        // 奖励到账：drop 9911 = 银两 5000 + 元宝 50
        Map<String, Long> after = settle.walletOf(playerId);
        assertEquals(before.get("silver") + 5000L, after.get("silver"), "银两没到账");
        assertEquals(before.get("coin") + 50L, after.get("coin"), "元宝没到账");

        Map<String, Object> row = orderRow(orderId);
        assertEquals("PAID", row.get("status"));
        assertEquals(1, intOf(row.get("rewarded")), "rewarded 必须置 1");
    }

    @Test
    @DisplayName("重复发货不重复发奖（换了 rid 也一样）")
    void repeatedMockPayDoesNotGrantTwice() {
        commercial.setPaymentEnabledOverride(true);
        long playerId = newInitializedPlayer();
        String orderId = placeOrder(playerId, PRODUCT_RECHARGE);
        commercial.mockPay(playerId, orderId, rid("pay-1"));
        long silverAfterFirst = settle.walletOf(playerId).get("silver");

        Map<String, Object> again = commercial.mockPay(playerId, orderId, rid("pay-2"));
        assertEquals(Boolean.TRUE, again.get("replayed"), "第二次发货必须回放，不该再发一次奖");
        assertEquals(silverAfterFirst, settle.walletOf(playerId).get("silver"),
                "重复发货把奖励又发了一遍——这是最贵的线上事故");
    }

    @Test
    @DisplayName("同一个 rid 重放发货：同一份结果，奖励只发一次")
    void sameRidReplaysSameMockPay() {
        commercial.setPaymentEnabledOverride(true);
        long playerId = newInitializedPlayer();
        String orderId = placeOrder(playerId, PRODUCT_RECHARGE);
        String rid = rid("pay-replay");

        Map<String, Object> first = commercial.mockPay(playerId, orderId, rid);
        long silverAfterFirst = settle.walletOf(playerId).get("silver");
        Map<String, Object> second = commercial.mockPay(playerId, orderId, rid);

        assertEquals(first.get("orderId"), second.get("orderId"));
        assertEquals(silverAfterFirst, settle.walletOf(playerId).get("silver"),
                "同一个 rid 重放不能二次发奖");
    }

    // ------------------------------------------------------------ 负向：首充限购

    @Test
    @DisplayName("首充限购：第二次下单被拒（首充每账号一次）")
    void firstRechargeIsLimitedToOnePerAccount() {
        commercial.setPaymentEnabledOverride(true);
        long playerId = newInitializedPlayer();
        String orderId = placeOrder(playerId, PRODUCT_FIRST_RECHARGE);
        commercial.mockPay(playerId, orderId, rid("fc-pay"));

        BizException e = assertThrows(BizException.class,
                () -> commercial.createOrder(playerId, PRODUCT_FIRST_RECHARGE, rid("fc-again")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("首充"), "实际: " + e.getMessage());
        assertEquals(1, orderCount(playerId), "被拒的首充不能落单");
    }

    // ------------------------------------------------------------ 月卡 / VIP

    @Test
    @DisplayName("月卡：发货后落 monthly_card，本月不能再买")
    void monthCardIsRecordedAndLimitedToOnePerMonth() {
        commercial.setPaymentEnabledOverride(true);
        long playerId = newInitializedPlayer();
        String orderId = placeOrder(playerId, PRODUCT_MONTH_CARD);
        commercial.mockPay(playerId, orderId, rid("mc-pay"));

        Integer rows = jdbc.queryForObject(
                "SELECT COUNT(*) FROM monthly_card WHERE player_id = ?", Integer.class, playerId);
        assertEquals(1, rows, "月卡必须落 monthly_card");

        BizException e = assertThrows(BizException.class,
                () -> commercial.createOrder(playerId, PRODUCT_MONTH_CARD, rid("mc-again")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("月卡"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("VIP：发货后落 player_vip，等级与到期都在")
    void vipIsRecorded() {
        commercial.setPaymentEnabledOverride(true);
        long playerId = newInitializedPlayer();
        String orderId = placeOrder(playerId, PRODUCT_VIP);
        Map<String, Object> r = commercial.mockPay(playerId, orderId, rid("vip-pay"));

        assertEquals(1, ((Number) r.get("vipLevel")).intValue());
        Map<String, Object> row = jdbc.queryForList(
                "SELECT vip_level, expire_at FROM player_vip WHERE player_id = ?", playerId).get(0);
        assertEquals(1, intOf(row.get("vip_level")));
        assertNotNull(row.get("expire_at"), "VIP 有到期时间（商品 days=30）");
    }

    // ------------------------------------------------------------ 辅助

    /** 下单成功并返回订单号。 */
    private String placeOrder(long playerId, int productId) {
        Map<String, Object> r = commercial.createOrder(playerId, productId, rid("place"));
        return (String) r.get("orderId");
    }

    /** 某玩家的订单数。 */
    private int orderCount(long playerId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM commercial_order WHERE player_id = ?", Integer.class, playerId);
        return n == null ? 0 : n;
    }

    /** 订单行。 */
    private Map<String, Object> orderRow(String orderId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT order_id, player_id, product_id, product_type, amount, currency, status, rewarded "
                        + "FROM commercial_order WHERE order_id = ?", orderId);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /** 订单状态。 */
    private String orderStatus(String orderId) {
        Map<String, Object> row = orderRow(orderId);
        return row == null ? null : String.valueOf(row.get("status"));
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static String rid(String tag) {
        return "COM-TEST-" + tag + "-" + SEQ.incrementAndGet();
    }

    /** 走完登录 + 初始化的新玩家。 */
    private long newInitializedPlayer() {
        long playerId = newPlayer();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    private long newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, one, false);
        return ((Number) r.get("playerId")).longValue();
    }
}
