package com.game.biz;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.wave2.commercial.CommercialService;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 订单回调（模拟发货）的<b>幂等与负向路径</b>集成测试。
 *
 * <p><b>被测对象</b>：{@code POST /api/commercial/mock-pay}——真接支付渠道之前，
 * 它是<b>唯一的回调入口</b>（契约 §1.11 里的 {@code /api/commercial/channel/callback}
 * 本轮还不存在）。所以这批用例钉的是「回调进来以后会发生什么」，
 * 而不是「下单接口通不通」。
 *
 * <p><b>三层幂等各挡什么</b>（契约 §1.5）：
 * <ol>
 *   <li><b>rid 层</b>（{@code IdempotentService}，主键 {@code (player_id, rid)}）：
 *       同一个 rid 重放 → 回放同一份响应，不再走业务；</li>
 *   <li><b>订单层</b>（{@code commercial_order.rewarded} 位）：
 *       换 rid 打同一笔订单 → 条件更新影响行数为 0 → 不发第二次奖；</li>
 *   <li><b>资产层</b>（{@code SettleService.settle}）：发奖只有这一个入口，
 *       并且每次都写 {@code asset_log} 流水——本测试用<b>流水条数</b>当「发了几次」的铁证。</li>
 * </ol>
 *
 * <p><b>为什么断言要落到具体数值</b>：这批测试的全部意义是分清
 * 「发了一次」与「发了两次」。只断言 {@code assertNotNull} 的用例，
 * 发两次也是绿的；所以每条用例都钉死
 * <b>银两 / 元宝 / coin 的具体数量</b>与 <b>{@code asset_log} 的条数</b>。
 *
 * <p><b>开关怎么控制的</b>（契约 §1.6 的三级读取）：
 * <ul>
 *   <li>默认态：{@code const.payment.enabled=0}（内容线权威表，当前就是关的），
 *       所以「支付开关关闭」这条负向用例<b>不需要任何覆盖</b>——它测的就是生产常态；</li>
 *   <li>打开态：{@code CommercialService#setPaymentEnabledOverride(Boolean)} 运行时翻转，
 *       测完在 {@code @AfterEach} 里撤销。</li>
 * </ul>
 *
 * <p><b>库</b>：本类把数据源钉在 {@code sanguo_w2}（独立库），不碰主库 {@code sanguo}。
 */
@SpringBootTest(properties = {
        "game.config-dir=../../shared-config",
        // 模拟发货默认关（game.commercial.mock-pay-enabled=false）：本类要测回调，必须打开
        "game.commercial.mock-pay-enabled=true",
        // 运营令牌：mock-pay 的第二道门（没配 = 接口完全关闭）
        "game.ops-token=ops-token-commercial-callback-test",
        // 独立测试库：不碰主库 sanguo。库名可用系统属性覆盖（-Dgame.test.db.w2=完整 URL）：
        // 多线并行时别的分支可能把钉库迁到自己的 Flyway 版本（如 GM 线 V27 把 sanguo_w2 迁到
        // v27，而 main 只有 V26——Flyway validate 拒绝启动，整类全错）。覆盖后集成/CI
        // 可以指向全新库名，互不干扰（2026-12-01 波 6 集成实测）。
        "spring.datasource.url=${game.test.db.w2:jdbc:mysql://127.0.0.1:3306/sanguo_w2}"
                + "?useUnicode=true&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai"
                + "&allowPublicKeyRetrieval=true&useSSL=false"})
@ActiveProfiles("db")
@AutoConfigureMockMvc
class CommercialCallbackIdempotencyNegativeTest {

    /** 运营令牌（与 {@code game.ops-token} 一致）。 */
    private static final String OPS_TOKEN = "ops-token-commercial-callback-test";

    /** 商品 id：6 元充值档（drop 9911 = 银两 5000 + 元宝 50，limit=0 不限购）。 */
    private static final int PRODUCT_RECHARGE = 2;

    /** drop 9911 的两个奖励项与数量（写死在断言里，改配置就会红——这是故意的）。 */
    private static final long DROP_SILVER = 5000L;
    private static final long DROP_COIN = 50L;

    /** 一笔发奖应当产生的 asset_log 条数：银两 1 条 + 元宝 1 条。 */
    private static final int GRANT_LOG_ROWS = 2;

    @Autowired
    private MockMvc mvc;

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

    @Autowired
    private ObjectMapper json;

    private static final AtomicLong SEQ = new AtomicLong();

    /** 本类新建的玩家 / 账号：测完清掉，不给别的用例留垃圾。 */
    private final List<Long> createdPlayers = new ArrayList<>();
    private final List<Long> createdAccounts = new ArrayList<>();

    // ------------------------------------------------------------ 清理

    @BeforeEach
    void cleanBefore() {
        commercial.setPaymentEnabledOverride(null);
        purge();
    }

    @AfterEach
    void cleanAfter() {
        commercial.setPaymentEnabledOverride(null);
        purge();
    }

    /**
     * 清掉本类产生的订单 / 幂等记录 / 玩家资产。
     *
     * <p>{@code commercial_order} 没有到 player 的外键，删玩家不会带走它，得单独删。
     */
    private void purge() {
        if (!createdPlayers.isEmpty()) {
            String pids = join(createdPlayers);
            jdbc.update("DELETE FROM commercial_order WHERE player_id IN (" + pids + ")");
            jdbc.update("DELETE FROM player WHERE id IN (" + pids + ")");
            String aids = join(createdAccounts);
            jdbc.update("DELETE FROM account WHERE id IN (" + aids + ")");
            createdPlayers.clear();
            createdAccounts.clear();
        }
        // 上一次跑崩了留下的孤儿订单（玩家已不存在）：只清这种，不动别人的
        jdbc.update("DELETE FROM commercial_order WHERE player_id NOT IN (SELECT id FROM player)");
    }

    // ------------------------------------------------------------ 用例 1：同 rid 二次回调

    @Test
    @DisplayName("用例1：同一 rid 二次回调——返回结果与第一次一致，资产只增加一次（银两 +5000、元宝 +50，发奖流水仍只有 2 条）")
    void sameRidCallbackReplaysAndGrantsOnlyOnce() throws Exception {
        Player p = newPlayer();
        commercial.setPaymentEnabledOverride(true);
        String orderId = placeOrder(p.playerId(), PRODUCT_RECHARGE);

        long silverBefore = silverOf(p.playerId());
        long coinBefore = coinOf(p.playerId());

        String rid = rid("same-rid-callback");
        Map<String, Object> first = mockPayHttp(p.token(), rid, orderId, 0L);
        assertEquals(0, code(first), "第一次回调应当成功: " + first);
        Map<String, Object> d1 = data(first);
        assertEquals("PAID", d1.get("status"));
        assertEquals(Boolean.TRUE, d1.get("rewarded"));
        assertEquals(Boolean.FALSE, d1.get("replayed"), "第一次回调不是回放");

        assertEquals(silverBefore + DROP_SILVER, silverOf(p.playerId()), "银两应当到账 5000");
        assertEquals(coinBefore + DROP_COIN, coinOf(p.playerId()), "元宝应当到账 50");
        long silverAfterFirst = silverOf(p.playerId());
        long coinAfterFirst = coinOf(p.playerId());

        // 同一个 rid 再回调一次
        Map<String, Object> second = mockPayHttp(p.token(), rid, orderId, 0L);
        assertEquals(0, code(second), "同一 rid 二次回调应当回放成功，而不是报错: " + second);
        Map<String, Object> d2 = data(second);
        assertEquals(d1.get("orderId"), d2.get("orderId"), "同一 rid 必须回到同一笔订单");
        assertEquals("PAID", d2.get("status"));
        assertEquals(Boolean.TRUE, d2.get("rewarded"));
        assertEquals(Boolean.FALSE, d2.get("replayed"),
                "rid 层回放返回的是首次那份响应体，里面的 replayed 仍是首次的 false");

        // 关键断言：资产没有第二次增加
        assertEquals(silverAfterFirst, silverOf(p.playerId()), "二次回调把银两又发了一遍");
        assertEquals(coinAfterFirst, coinOf(p.playerId()), "二次回调把元宝又发了一遍");
        assertEquals(GRANT_LOG_ROWS, grantLogCount(p.playerId()),
                "发奖流水应当仍是 2 条（银两+元宝）；发了两次会是 4 条");
        assertEquals(1, rewardedOf(orderId), "rewarded 必须还是 1");
        assertEquals("PAID", statusOf(orderId));
    }

    // ------------------------------------------------------------ 用例 2：换 rid 重放已支付订单

    @Test
    @DisplayName("用例2：换 rid 重放已支付订单——不重复发奖（replayed=true），订单仍 PAID、资产不变、发奖流水仍 2 条")
    void differentRidOnPaidOrderDoesNotGrantAgain() throws Exception {
        Player p = newPlayer();
        commercial.setPaymentEnabledOverride(true);
        String orderId = placeOrder(p.playerId(), PRODUCT_RECHARGE);

        long silverBefore = silverOf(p.playerId());
        long coinBefore = coinOf(p.playerId());

        Map<String, Object> first = mockPayHttp(p.token(), rid("paid-first"), orderId, 0L);
        assertEquals(0, code(first), "第一次回调应当成功: " + first);
        long silverAfterFirst = silverOf(p.playerId());
        long coinAfterFirst = coinOf(p.playerId());
        assertEquals(silverBefore + DROP_SILVER, silverAfterFirst, "银两应当到账 5000");
        assertEquals(coinBefore + DROP_COIN, coinAfterFirst, "元宝应当到账 50");

        // 换一个 rid 打同一笔已支付订单
        Map<String, Object> second = mockPayHttp(p.token(), rid("paid-replay"), orderId, 0L);
        assertEquals(0, code(second), "换 rid 重放已支付订单应当成功（幂等回放）: " + second);
        Map<String, Object> d2 = data(second);
        assertEquals(orderId, d2.get("orderId"));
        assertEquals("PAID", d2.get("status"), "状态必须仍是 PAID");
        assertEquals(Boolean.TRUE, d2.get("rewarded"));
        assertEquals(Boolean.TRUE, d2.get("replayed"),
                "换了 rid 命中的是订单层 rewarded 位，必须回放（replayed=true）而不是二次发货");

        // 关键断言：没有第二次发奖
        assertEquals(silverAfterFirst, silverOf(p.playerId()), "换 rid 重放把银两又发了一遍");
        assertEquals(coinAfterFirst, coinOf(p.playerId()), "换 rid 重放把元宝又发了一遍");
        assertEquals(GRANT_LOG_ROWS, grantLogCount(p.playerId()),
                "发奖流水应当仍是 2 条；发了两次会是 4 条");
        assertEquals(1, rewardedOf(orderId));
        assertEquals("PAID", statusOf(orderId));

        // 回放时 balances 给的是当前余额（不是首次的快照）
        Map<String, Object> balances = map(d2.get("balances"));
        assertEquals(silverAfterFirst, num64(balances.get("silver")),
                "回放的 balances 应当是当前余额");
    }

    // ------------------------------------------------------------ 用例 3：回调金额与订单金额不符

    @Test
    @DisplayName("用例3：回调金额与订单金额不符——必须拒绝，订单状态不变、资产不变")
    void mismatchedAmountCallbackMustBeRejected() {
        Player p = newPlayer();
        commercial.setPaymentEnabledOverride(true);
        String orderId = placeOrder(p.playerId(), PRODUCT_RECHARGE);

        // 渠道上报「只付了 300 分」，而订单快照是 600 分：少付必须拒，不能发货。
        // 比的是**订单行里的 amount**（下单时的价格快照），不是商品现价——
        // 拿现价比会让「下单之后内容线改了价格」的老订单永远发不出货。

        long silverBefore = silverOf(p.playerId());
        long coinBefore = coinOf(p.playerId());

        BizException e = assertThrows(BizException.class,
                () -> commercial.mockPay(p.playerId(), orderId, 300L, rid("amount-mismatch")),
                "金额不符必须被拒，不能发货");
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "金额不符应当被拒，实际: " + e.getMessage());

        assertEquals("PENDING", statusOf(orderId), "被拒后订单状态不得改变");
        assertEquals(0, rewardedOf(orderId), "被拒后不得标记已发奖");
        assertEquals(silverBefore, silverOf(p.playerId()), "被拒后银两不得变化");
        assertEquals(coinBefore, coinOf(p.playerId()), "被拒后元宝不得变化");
        assertEquals(0, grantLogCount(p.playerId()), "被拒后不得有发奖流水");
    }

    // ------------------------------------------------------------ 用例 4：回调不存在的订单号

    @Test
    @DisplayName("用例4：回调不存在的订单号——40400，不创建订单、不发奖")
    void callbackOnMissingOrderIsNotFound() throws Exception {
        Player p = newPlayer();
        commercial.setPaymentEnabledOverride(true);

        long silverBefore = silverOf(p.playerId());
        long coinBefore = coinOf(p.playerId());

        Map<String, Object> resp = mockPayHttp(p.token(), rid("missing-order"), "CO-NOT-EXIST-0001", 0L);
        assertEquals(ErrorCode.NOT_FOUND.code(), code(resp),
                "回调不存在的订单必须回 40400（NOT_FOUND）: " + resp);

        assertEquals(0, orderCount(p.playerId()), "被拒时不得创建订单");
        assertEquals(silverBefore, silverOf(p.playerId()), "被拒时银两不得变化");
        assertEquals(coinBefore, coinOf(p.playerId()), "被拒时元宝不得变化");
        assertEquals(0, grantLogCount(p.playerId()), "被拒时不得有发奖流水");

        // 服务层同口径：玩家维度也必须是 NOT_FOUND
        BizException e = assertThrows(BizException.class,
                () -> commercial.mockPay(p.playerId(), "CO-NOT-EXIST-0002", rid("missing-order-2")));
        assertEquals(ErrorCode.NOT_FOUND, e.code(), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 用例 5：非法状态迁移

    @Test
    @DisplayName("用例5a：订单已是 CANCELLED 时回调——拒绝（50000），状态不变、资产不变")
    void cancelledOrderCannotBeDelivered() {
        assertIllegalStateCannotBeDelivered("CANCELLED");
    }

    @Test
    @DisplayName("用例5b：订单已是 FAILED 时回调——拒绝（50000），状态不变、资产不变")
    void failedOrderCannotBeDelivered() {
        assertIllegalStateCannotBeDelivered("FAILED");
    }

    /** 非法状态迁移的共同断言：拒绝 + 状态不变 + 资产不变。 */
    private void assertIllegalStateCannotBeDelivered(String illegalStatus) {
        Player p = newPlayer();
        commercial.setPaymentEnabledOverride(true);
        String orderId = placeOrder(p.playerId(), PRODUCT_RECHARGE);

        jdbc.update("UPDATE commercial_order SET status = ? WHERE order_id = ?", illegalStatus, orderId);

        long silverBefore = silverOf(p.playerId());
        long coinBefore = coinOf(p.playerId());

        BizException e = assertThrows(BizException.class,
                () -> commercial.mockPay(p.playerId(), orderId, rid("illegal-" + illegalStatus)),
                illegalStatus + " 的订单不得发货");
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());

        assertEquals(illegalStatus, statusOf(orderId), "被拒后订单状态不得改变");
        assertEquals(0, rewardedOf(orderId), "被拒后不得标记已发奖");
        assertEquals(silverBefore, silverOf(p.playerId()), "被拒后银两不得变化");
        assertEquals(coinBefore, coinOf(p.playerId()), "被拒后元宝不得变化");
        assertEquals(0, grantLogCount(p.playerId()), "被拒后不得有发奖流水");
    }

    // ------------------------------------------------------------ 用例 6：支付总开关关闭时下单

    @Test
    @DisplayName("用例6：支付总开关关闭时下单——40300，且不落任何订单（生产常态回归护栏）")
    void orderIsRejectedWhenPaymentSwitchOff() {
        Player p = newPlayer();

        // 前置：const.payment.enabled 当前就是 0（生产常态），不需要任何覆盖
        assertFalse(commercial.paymentEnabled(), "const.payment.enabled 应当是 0（支付总开关默认关）");

        long silverBefore = silverOf(p.playerId());
        long coinBefore = coinOf(p.playerId());

        BizException e = assertThrows(BizException.class,
                () -> commercial.createOrder(p.playerId(), PRODUCT_RECHARGE, rid("switch-off")));
        assertEquals(ErrorCode.FEATURE_LOCKED, e.code(), "实际: " + e.getMessage());

        assertEquals(0, orderCount(p.playerId()),
                "开关关闭时不能落任何订单——落了单就是库里一堆永远不会被支付的行");
        assertEquals(silverBefore, silverOf(p.playerId()));
        assertEquals(coinBefore, coinOf(p.playerId()));
        assertEquals(0, grantLogCount(p.playerId()));
    }

    // ------------------------------------------------------------ 用例 7：正向基线

    @Test
    @DisplayName("用例7：开关打开→下单→回调——订单变 PAID、rewarded=1、奖励到账（正向基线：证明负向用例不是被开关挡掉的）")
    void happyPathOrderThenCallbackGrants() {
        Player p = newPlayer();
        commercial.setPaymentEnabledOverride(true);

        long silverBefore = silverOf(p.playerId());
        long coinBefore = coinOf(p.playerId());

        String orderId = placeOrder(p.playerId(), PRODUCT_RECHARGE);
        assertEquals("PENDING", statusOf(orderId), "刚下单应当是 PENDING");
        assertEquals(0, rewardedOf(orderId), "刚下单还没发奖");

        // 带上渠道上报的实付金额（= 订单快照 600 分）：金额对得上才放行。
        Map<String, Object> r = commercial.mockPay(p.playerId(), orderId, 600L, rid("happy-path"));
        assertEquals("PAID", r.get("status"));
        assertEquals(Boolean.TRUE, r.get("rewarded"));
        assertEquals(Boolean.FALSE, r.get("replayed"));

        assertEquals(silverBefore + DROP_SILVER, silverOf(p.playerId()), "银两应当到账 5000");
        assertEquals(coinBefore + DROP_COIN, coinOf(p.playerId()), "元宝应当到账 50");
        assertEquals(GRANT_LOG_ROWS, grantLogCount(p.playerId()), "一次发奖就是 2 条流水");

        List<?> rewards = (List<?>) r.get("rewards");
        assertNotNull(rewards);
        assertEquals(2, rewards.size(), "drop 9911 是两个奖励项");
        assertEquals("silver", map(rewards.get(0)).get("key"));
        assertEquals(DROP_SILVER, num64(map(rewards.get(0)).get("count")));
        assertEquals("coin", map(rewards.get(1)).get("key"));
        assertEquals(DROP_COIN, num64(map(rewards.get(1)).get("count")));

        assertEquals("PAID", statusOf(orderId));
        assertEquals(1, rewardedOf(orderId));
    }

    // ------------------------------------------------------------ 用例 8：并发同 rid 双回调

    @Test
    @DisplayName("用例8：并发同 rid 双回调——只发一次奖（银两 +5000、元宝 +50、流水 2 条），两边都不报错")
    void concurrentSameRidCallbackGrantsOnlyOnce() throws Exception {
        Player p = newPlayer();
        commercial.setPaymentEnabledOverride(true);
        String orderId = placeOrder(p.playerId(), PRODUCT_RECHARGE);

        long silverBefore = silverOf(p.playerId());
        long coinBefore = coinOf(p.playerId());
        String rid = rid("concurrent-same-rid");

        CountDownLatch gate = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Future<Map<String, Object>>> futures = new ArrayList<>();
            for (int i = 0; i < 2; i++) {
                futures.add(pool.submit(() -> {
                    gate.await();
                    return commercial.mockPay(p.playerId(), orderId, rid);
                }));
            }
            gate.countDown();

            Map<String, Object> a = futures.get(0).get(30, TimeUnit.SECONDS);
            Map<String, Object> b = futures.get(1).get(30, TimeUnit.SECONDS);

            assertEquals("PAID", a.get("status"), "第一个线程应当发货成功");
            assertEquals("PAID", b.get("status"), "第二个线程也应当拿到成功结果");
            assertEquals(a.get("orderId"), b.get("orderId"), "两个线程必须处理同一笔订单");
            assertEquals(Boolean.TRUE, a.get("rewarded"));
            assertEquals(Boolean.TRUE, b.get("rewarded"));
        } finally {
            pool.shutdownNow();
        }

        assertEquals(silverBefore + DROP_SILVER, silverOf(p.playerId()), "并发双回调只发一次奖");
        assertEquals(coinBefore + DROP_COIN, coinOf(p.playerId()), "并发双回调只发一次奖");
        assertEquals(GRANT_LOG_ROWS, grantLogCount(p.playerId()),
                "并发双回调的发奖流水应当只有 2 条；发了两次会是 4 条");
        assertEquals(1, rewardedOf(orderId));
        assertEquals("PAID", statusOf(orderId));
    }

    // ------------------------------------------------------------ 用例 9（附加）：回调他人的订单

    @Test
    @DisplayName("用例9：回调别人的订单（请求里带别人的 playerId）——40400，订单主人与回调方的资产都不变")
    void callbackOnAnotherPlayersOrderIsNotFound() throws Exception {
        Player owner = newPlayer();
        Player other = newPlayer();
        commercial.setPaymentEnabledOverride(true);
        String orderId = placeOrder(owner.playerId(), PRODUCT_RECHARGE);

        long ownerSilver = silverOf(owner.playerId());
        long otherSilver = silverOf(other.playerId());

        Map<String, Object> resp = mockPayHttp(other.token(), rid("other-order"), orderId, other.playerId());
        assertEquals(ErrorCode.NOT_FOUND.code(), code(resp),
                "订单不属于该玩家时必须回 40400（不区分「不存在」与「不是你的」）: " + resp);

        assertEquals("PENDING", statusOf(orderId), "订单状态不得改变");
        assertEquals(0, rewardedOf(orderId));
        assertEquals(ownerSilver, silverOf(owner.playerId()), "订单主人的资产不得被动");
        assertEquals(otherSilver, silverOf(other.playerId()), "回调方的资产不得被动");
        assertEquals(0, grantLogCount(owner.playerId()));
    }

    // ------------------------------------------------------------ 辅助

    /** 一个测试玩家（登录 + 初始化）。 */
    private record Player(long playerId, long accountId, String token) {
    }

    private Player newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer serverId = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        assertNotNull(serverId, "V1__init.sql 应已插入首个区服");
        Map<String, Object> r = auth.login(phone, serverId, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        long accountId = ((Number) r.get("accountId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        createdPlayers.add(playerId);
        createdAccounts.add(accountId);
        return new Player(playerId, accountId, (String) r.get("token"));
    }

    /** 下单并返回订单号。 */
    private String placeOrder(long playerId, int productId) {
        Map<String, Object> r = commercial.createOrder(playerId, productId, rid("order"));
        return (String) r.get("orderId");
    }

    /**
     * 打一次回调（HTTP 层，走真实路径）。
     *
     * @param playerId 0 = 不带 playerId（由订单反查玩家，服务端按订单发货）
     */
    private Map<String, Object> mockPayHttp(String token, String rid, String orderId, long playerId)
            throws Exception {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("rid", rid);
        body.put("orderId", orderId);
        if (playerId > 0) {
            body.put("playerId", playerId);
        }
        String text = mvc.perform(post("/api/commercial/mock-pay")
                        .header("X-Auth-Token", token)
                        .header("X-Ops-Token", OPS_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return map(json.readValue(text, Map.class));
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
    private String statusOf(String orderId) {
        Map<String, Object> row = orderRow(orderId);
        return row == null ? null : String.valueOf(row.get("status"));
    }

    /** 订单的 rewarded 位（1 = 奖励已发放）。 */
    private int rewardedOf(String orderId) {
        Map<String, Object> row = orderRow(orderId);
        return row == null ? -1 : (int) num64(row.get("rewarded"));
    }

    /** 发奖流水条数（reason=COMMERCIAL）：一笔发奖 = 银两 1 条 + 元宝 1 条 = 2 条。 */
    private int grantLogCount(long playerId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND reason = ?",
                Integer.class, playerId, CommercialService.REASON_COMMERCIAL);
        return n == null ? 0 : n;
    }

    /** 银两余额。 */
    private long silverOf(long playerId) {
        return settle.walletOf(playerId).get("silver");
    }

    /** 元宝余额。 */
    private long coinOf(long playerId) {
        return settle.walletOf(playerId).get("coin");
    }

    /** 响应里的错误码。 */
    private static int code(Map<String, Object> resp) {
        Object v = resp.get("code");
        return v instanceof Number n ? n.intValue() : -1;
    }

    /** 响应里的 data。 */
    private static Map<String, Object> data(Map<String, Object> resp) {
        return map(resp.get("data"));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object v) {
        return (Map<String, Object>) v;
    }

    /** 数值（long）。JSON 往返后整数会变成 Integer，所以统一按 long 取。 */
    private static long num64(Object v) {
        if (v instanceof Number n) {
            return n.longValue();
        }
        if (v == null) {
            return 0L;
        }
        try {
            return Long.parseLong(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    private static String join(List<Long> ids) {
        StringBuilder sb = new StringBuilder();
        for (Long id : ids) {
            if (sb.length() > 0) {
                sb.append(',');
            }
            sb.append(id);
        }
        return sb.toString();
    }

    private static String rid(String tag) {
        return "CBN-" + tag + "-" + SEQ.incrementAndGet();
    }
}
