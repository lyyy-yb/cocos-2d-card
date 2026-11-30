package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.wave2.commercial.CommercialService;
import java.util.ArrayList;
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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 商品列表的<b>响应形状契约</b>（2026-11-30 拍板：{@code {items, paymentEnabled}}）。
 *
 * <p><b>为什么要单独钉</b>：商品列表是客户端要长期解析的结构，
 * 它一旦悄悄多一个键、或者少一个键，客户端的解析就会在某个版本里对不上——
 * 而且这种不一致很难在联调时发现（多出来的键没人用，少掉的键要等客户端真去读才炸）。
 * 所以形状进测试：{@code keySet} 断言<b>恰好</b>等于 {@code {items, paymentEnabled}}。
 *
 * <p><b>两个态都要钉</b>：
 * <ul>
 *   <li><b>开关打开</b>：返回载荷，形状是 {@code {items, paymentEnabled}}；</li>
 *   <li><b>开关关闭</b>（生产常态，{@code const.payment.enabled=0}）：
 *       返回 {@code FEATURE_LOCKED}、<b>没有载荷</b>——客户端据此把整个充值入口藏掉，
 *       而不是让玩家点进去再吃一个错。</li>
 * </ul>
 *
 * <p>开关的翻法：运行时覆盖（{@code setPaymentEnabledOverride}），
 * 测完在 {@code @AfterEach} 里撤销——不靠改配置表（{@code const.json} 是内容线的表、启动后不可变）。
 *
 * <p>商品表的来源（{@code shared-config} 还是 jar 内 provisional 兜底）<b>不在响应里</b>，
 * 走日志：它是排查信号，不是客户端要解析的协议字段。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class CommercialProductsShapeIntegrationTest {

    @Autowired
    private CommercialService commercial;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    /** 本类造出来的玩家：测完删掉，不给共享库留残留。 */
    private final List<Long> createdPlayers = new ArrayList<>();

    @BeforeEach
    void resetSwitchBefore() {
        commercial.setPaymentEnabledOverride(null);
    }

    @AfterEach
    void resetSwitchAfter() {
        commercial.setPaymentEnabledOverride(null);
        for (Long pid : createdPlayers) {
            jdbc.update("DELETE FROM player_card WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM player_lord WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM player_item WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM asset_log WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM idem_record WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM wallet WHERE player_id = ?", pid);
            List<Long> accounts = jdbc.queryForList(
                    "SELECT account_id FROM player WHERE id = ?", Long.class, pid);
            jdbc.update("DELETE FROM player WHERE id = ?", pid);
            for (Long acc : accounts) {
                jdbc.update("DELETE FROM account WHERE id = ?", acc);
            }
        }
        createdPlayers.clear();
    }

    // ------------------------------------------------------------ 形状

    @Test
    @DisplayName("商品列表的响应形状恰好是 {items, paymentEnabled}——多一个键客户端就得认一个字段")
    void productsShapeIsExactlyItemsAndPaymentEnabled() {
        long playerId = newInitializedPlayer();
        commercial.setPaymentEnabledOverride(true);

        Map<String, Object> data = commercial.products(playerId);

        assertEquals(Set.of("items", "paymentEnabled"), data.keySet(),
                "商品列表的响应键必须恰好是 {items, paymentEnabled}，实际: " + data.keySet());
        assertTrue(data.get("paymentEnabled") instanceof Boolean,
                "paymentEnabled 必须是布尔，不能是字符串——客户端要直接判断真假");
        assertEquals(Boolean.TRUE, data.get("paymentEnabled"), "开关打开时 paymentEnabled=true");
        assertTrue(data.get("items") instanceof List, "items 必须是数组，实际: " + data.get("items"));
        List<?> items = (List<?>) data.get("items");
        assertFalse(items.isEmpty(), "商品列表不能是空的");

        // 商品项的形状也钉一下：客户端要靠这几个字段渲染商店
        Map<?, ?> first = (Map<?, ?>) items.get(0);
        assertTrue(first.keySet().containsAll(
                        Set.of("id", "type", "nameTerm", "price", "currency", "soldOut", "rewards")),
                "商品项必须带 id/type/nameTerm/price/currency/soldOut/rewards，实际: " + first.keySet());
    }

    @Test
    @DisplayName("支付开关关闭时商品列表是 FEATURE_LOCKED 且没有载荷（客户端据此藏掉整个充值入口）")
    void productsAreLockedWhenPaymentDisabled() {
        long playerId = newInitializedPlayer();
        assertFalse(commercial.paymentEnabled(),
                "const.payment.enabled 应当是 0（支付总开关默认关），生产常态就是关的");

        BizException e = assertThrows(BizException.class, () -> commercial.products(playerId));
        assertEquals(ErrorCode.FEATURE_LOCKED, e.code(), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 辅助

    /** 走完登录 + 初始化的新玩家。 */
    private long newInitializedPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer serverId = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, serverId, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        createdPlayers.add(playerId);
        return playerId;
    }
}