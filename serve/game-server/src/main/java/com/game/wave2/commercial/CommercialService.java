package com.game.wave2.commercial;

import com.game.biz.IdempotentService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 商业化（充值 / 首充 / 月卡 / VIP / 礼包）的业务层。
 *
 * <p><b>本轮只到「下单 + 模拟发货」，不接任何支付通道</b>（契约 §1.11）：
 * 渠道回调下一轮接，届时与 {@link #mockPay} 走同一条发奖路径，幂等不用重写。
 *
 * <p><b>支付开关默认关</b>（{@code const.payment.enabled=0}）。关闭期间：
 * <ul>
 *   <li>`products` / `createOrder` / `mockPay` 一律 {@code FEATURE_LOCKED}；</li>
 *   <li>`orders`（只读）不拒绝——客诉与对账都要能查"我买过什么"；</li>
 *   <li><b>游戏必须完整可玩</b>：通关、养成、日常、活动都不依赖任何充值内容。</li>
 * </ul>
 *
 * <p><b>开关三级读取</b>（契约 §1.6）：运行时覆盖 > 启动属性 {@code game.commercial.enabled} >
 * {@code const.payment.enabled}。生产常态走第三条（当前 0 = 关闭）。
 *
 * <p><b>幂等三层</b>（契约 §1.5）：rid 层（{@link IdempotentService}）挡客户端重发；
 * {@code order_id} 挡重复下单；{@code rewarded} 标志位挡重复发奖——
 * 判重全靠 <b>条件更新的影响行数</b>，不做「先查再改」（那两步之间会被并发插进来）。
 */
@Profile("!local")
@Service
public class CommercialService {

    private static final Logger log = LoggerFactory.getLogger(CommercialService.class);

    /** 幂等端点标签：下单。与 REST 通道共用 IdempotentService，标签区分用途。 */
    private static final String EP_ORDER = "commercial.order";

    /** 幂等端点标签：模拟发货。 */
    private static final String EP_MOCK_PAY = "commercial.mock-pay";

    /** 结算来源，写进 asset_log.reason，便于日报按来源聚合。 */
    public static final String REASON_COMMERCIAL = "COMMERCIAL";

    /** 我的订单默认条数。 */
    private static final int DEFAULT_ORDER_LIMIT = 50;

    /**
     * 「渠道没上报实付金额」的哨兵值。
     *
     * <p>为什么允许缺省：mock 通道是内部自测用的，老调用方（管理脚本、既有测试）
     * 不带这个字段。带上金额的调用方才走比对——真渠道接入后这个哨兵就不该再出现。
     */
    public static final long AMOUNT_UNSPECIFIED = -1L;

    /** 我的订单最大条数。 */
    private static final int MAX_ORDER_LIMIT = 200;

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final CommercialConfig products;

    /**
     * 领取模板服务（首充 / 月卡每日 / 成长基金 / VIP 权益 / 限时礼包）。
     *
     * <p>发货链路用它做<b>首充自动发放</b>：本单是该账号首笔已支付订单时自动把首充权益发一次，
     * 判重与手动领取共用 {@code commercial_claim} 表的同一行，所以自动发过的手动领只会拿到「已领取」。
     */
    private final CommercialClaimService claims;

    /** 启动属性：支付开关覆盖（留空 = 不覆盖，读 const）。 */
    private final String propertyEnabled;

    /** 模拟发货开关（默认关）。 */
    private final boolean mockPayEnabledProperty;

    /**
     * 运行时覆盖（运维热切 / 测试用）。
     *
     * <p>{@code null} = 不覆盖。生产常态是 null：总开关归 const 表管。
     */
    private volatile Boolean enabledOverride;

    public CommercialService(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                             IdempotentService idem, IdempotentCodec codec,
                             CommercialConfig products,
                             CommercialClaimService claims,
                             @Value("${game.commercial.enabled:}") String propertyEnabled,
                             @Value("${game.commercial.mock-pay-enabled:false}")
                             boolean mockPayEnabledProperty) {
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
        this.idem = idem;
        this.codec = codec;
        this.products = products;
        this.claims = claims;
        this.propertyEnabled = propertyEnabled == null ? "" : propertyEnabled.trim();
        this.mockPayEnabledProperty = mockPayEnabledProperty;
    }

    // ---------------------------------------------------------------- 开关

    /**
     * 支付总开关当前是否打开。
     *
     * @return true = 允许下单
     */
    public boolean paymentEnabled() {
        Boolean o = enabledOverride;
        if (o != null) {
            return o;
        }
        if (!propertyEnabled.isBlank()) {
            return Boolean.parseBoolean(propertyEnabled);
        }
        return config.requireConstInt("payment.enabled") == 1;
    }

    /**
     * 运行时覆盖支付开关（运维热切 / 测试用）。
     *
     * @param value null = 撤销覆盖，回到「启动属性 > const」的常态
     */
    public void setPaymentEnabledOverride(Boolean value) {
        this.enabledOverride = value;
        log.info("支付开关运行时覆盖 = {}", value);
    }

    /** 模拟发货是否开放（默认关；开放前必须先有运营鉴权口径）。 */
    public boolean mockPayEnabled() {
        return mockPayEnabledProperty;
    }

    private void requirePaymentEnabled() {
        if (!paymentEnabled()) {
            throw new BizException(ErrorCode.FEATURE_LOCKED,
                    "支付功能未开启（const.payment.enabled=0，版号与支付资质到位后再打开）");
        }
    }

    // ---------------------------------------------------------------- 商品列表

    /**
     * 商品列表：按限购过滤掉已买满的，并回限购余量与奖励预览。
     *
     * @param playerId 玩家（限购是玩家维度的，首充另按账号维度）
     */
    public Map<String, Object> products(long playerId) {
        requirePaymentEnabled();
        long accountId = accountIdOf(playerId);
        long firstRechargeUsed = firstRechargePaidCount(accountId);
        List<Map<String, Object>> items = new ArrayList<>();
        for (CommercialDef p : products.products()) {
            int limit = p.limit();
            long paid = limit > 0 ? paidCount(playerId, p.id()) : 0L;
            long pending = limit > 0 ? pendingCount(playerId, p.id()) : 0L;
            boolean firstRechargeTaken =
                    CommercialDef.TYPE_FIRST_RECHARGE.equals(p.type()) && firstRechargeUsed > 0;
            boolean soldOut = (limit > 0 && paid + pending >= limit) || firstRechargeTaken;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", p.id());
            m.put("type", p.type());
            m.put("nameTerm", p.nameTerm());
            // 波 4 联调：descTerm 已入 CommercialDef（波 3c），但此前商品列表没有下发，
            // 客户端拿不到 VIP 权益 / 月卡每日奖励 / 基金档位等说明文案。
            m.put("descTerm", p.descTerm());
            m.put("price", p.price());
            m.put("currency", p.currency());
            m.put("limit", limit);
            m.put("limitUsed", paid + pending);
            m.put("limitRemaining", limit > 0 ? Math.max(0L, limit - paid - pending) : -1L);
            m.put("soldOut", soldOut);
            m.put("vipLevel", p.vipLevel());
            m.put("days", p.days());
            m.put("rewards", previewRewards(p.dropId()));
            items.add(m);
        }
        // 响应形状就这两个键，且由测试钉死（CommercialProductsShapeIntegrationTest）。
        // 为什么不给「多一个键方便排查」：商品列表是客户端要长期解析的结构，
        // 多一个字段客户端就得认一个它用不上的字段；排查用的商品表来源走日志，不进协议。
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("paymentEnabled", true);
        // 商品表来源（shared-config 还是 jar 内 provisional 兜底）进日志：
        // 它是排查用的信号，不是客户端要解析的协议字段。
        log.debug("[商品表] 来源={} 商品数={}", products.source(), items.size());
        return out;
    }

    // ---------------------------------------------------------------- 下单

    /**
     * 下单：生成订单流水（PENDING）。
     *
     * <p>顺序是刻意的：<b>开关 → 限购 → 限额 → 落库</b>。
     * 开关在最前面，是因为支付关闭期间<b>连订单都不能落</b>——
     * 落了单就等于在库里堆了一批永远不会被支付的行，对账时说不清。
     *
     * @param playerId 玩家
     * @param productId 商品 id
     * @param rid       客户端请求 id（幂等键，必填）
     */
    @Transactional
    public Map<String, Object> createOrder(long playerId, int productId, String rid) {
        IdempotentService.Claim claim = idem.claim(rid, EP_ORDER, playerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            return codec.readMap(cached);
        }
        try {
            Map<String, Object> data = createOrderLocked(playerId, productId);
            idem.complete(rid, EP_ORDER, playerId, codec.write(data));
            return data;
        } catch (RuntimeException e) {
            // 业务失败必须释放 rid：否则这个请求号被占死，客户端再也重试不了
            idem.release(rid, EP_ORDER, playerId);
            throw e;
        }
    }

    private Map<String, Object> createOrderLocked(long playerId, int productId) {
        // 1) 支付总开关：关了直接拒，且**不落任何订单**
        requirePaymentEnabled();

        CommercialDef p = products.find(productId);
        if (p == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "商品不存在: " + productId);
        }

        long accountId = accountIdOf(playerId);
        long serverId = serverIdOf(playerId);

        // 2) 限购（首充按账号一次；其余按玩家终身限购）
        checkLimit(playerId, accountId, p);

        // 3) 月卡：同一个自然月只能持有一张
        if (CommercialDef.TYPE_MONTH_CARD.equals(p.type())) {
            checkMonthCardNotHeld(playerId);
        }

        // 4) 未成年人单日限额（钩子；限额 0 = 按国家规定动态下发，本轮不拦截）
        checkMinorLimit(accountId, p.price());

        // 5) 落单
        String orderId = newOrderId(playerId);
        jdbc.update("INSERT INTO commercial_order "
                        + "(order_id, player_id, server_id, account_id, product_id, product_type, "
                        + "amount, currency, status, rewarded, created_at) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, '" + CommercialDef.STATUS_PENDING + "', 0, NOW())",
                orderId, playerId, serverId, accountId, p.id(), p.type(),
                p.price(), p.currency() == null || p.currency().isBlank() ? "CNY" : p.currency());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("orderId", orderId);
        out.put("playerId", playerId);
        out.put("productId", p.id());
        out.put("productType", p.type());
        out.put("nameTerm", p.nameTerm());
        out.put("amount", p.price());
        out.put("currency", p.currency());
        out.put("status", CommercialDef.STATUS_PENDING);
        out.put("paymentEnabled", true);
        out.put("createdAt", System.currentTimeMillis());
        return out;
    }

    // ---------------------------------------------------------------- 模拟发货

    /**
     * 模拟发货（管理 / 运营用）：PENDING → PAID → 发奖。
     *
     * <p><b>默认关</b>（{@code game.commercial.mock-pay-enabled=false}）+ 运营令牌（控制器层）。
     * 它是渠道回调的替身：下一轮渠道回调走的是同一段逻辑，幂等口径不用重写。
     *
     * @param playerId 订单所属玩家
     * @param orderId  订单号
     * @param rid      客户端请求 id（幂等键，必填）
     */
    @Transactional
    public Map<String, Object> mockPay(long playerId, String orderId, String rid) {
        return mockPay(playerId, orderId, AMOUNT_UNSPECIFIED, rid);
    }

    /**
     * 模拟发货（带渠道上报的实付金额）。
     *
     * <p><b>为什么要有金额</b>：真渠道回调一定会带「玩家实际付了多少」，
     * 服务端必须拿它跟订单里的金额快照比对——不一致就是少付/多付，不能发货。
     * mock 通道以前不带这个字段（它直接把订单推成 PAID），于是「金额不符」这一类异常
     * 根本没法被表达：负向用例只能被 @Disabled 掉，等于这一类事故没有防线。
     *
     * <p><b>比的是订单快照，不是商品现价</b>：订单创建时把价格快照进了 amount，
     * 回调要比的是「渠道报的数」与「这个快照」是否一致。拿商品现价去比，
     * 会让「下单之后内容线改了价格」的老订单永远发不出货。
     *
     * @param reportedAmount 渠道上报的实付金额（分）；{@link #AMOUNT_UNSPECIFIED} 表示渠道没带，跳过比对
     */
    @Transactional
    public Map<String, Object> mockPay(long playerId, String orderId, long reportedAmount, String rid) {
        if (!mockPayEnabledProperty) {
            throw new BizException(ErrorCode.FEATURE_LOCKED,
                    "模拟发货未开启（game.commercial.mock-pay-enabled=false）");
        }
        return doMockPay(playerId, orderId, reportedAmount, rid);
    }

    /**
     * GM 通道的模拟发货（波 6，{@code POST /api/gm/mock-pay}）。
     *
     * <p><b>只跳过业务开关，不跳过任何业务校验</b>：订单归属、金额比对、
     * 状态迁移、发奖幂等全部与正式回调同一条代码路径。
     * 之所以能跳过 {@code mock-pay-enabled}，是因为那个开关的本意是
     * 「防止误把测试接口暴露给普通玩家」——而 GM 的 {@code MOCK_PAY} 权限
     * 本身就是一道更强的门。让有权限的人还被业务开关挡住，只会逼人去改配置重启。
     *
     * <p>鉴权不在这里做：调用方必须是已通过 {@code GmAuthService} 的控制器。
     */
    @Transactional
    public Map<String, Object> mockPayAsGm(long playerId, String orderId, long reportedAmount,
                                           String rid) {
        return doMockPay(playerId, orderId, reportedAmount, rid);
    }

    private Map<String, Object> doMockPay(long playerId, String orderId, long reportedAmount,
                                          String rid) {
        IdempotentService.Claim claim = idem.claim(rid, EP_MOCK_PAY, playerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            return codec.readMap(cached);
        }
        try {
            Map<String, Object> data = mockPayLocked(playerId, orderId, reportedAmount, rid);
            idem.complete(rid, EP_MOCK_PAY, playerId, codec.write(data));
            return data;
        } catch (RuntimeException e) {
            idem.release(rid, EP_MOCK_PAY, playerId);
            throw e;
        }
    }

    private Map<String, Object> mockPayLocked(long playerId, String orderId, long reportedAmount,
                                              String rid) {
        Map<String, Object> order = findOrder(orderId);
        if (order == null || longOf(order.get("player_id")) != playerId) {
            // 别人的订单与不存在的订单，回同一个错：不然就成了探测他人订单的接口
            throw new BizException(ErrorCode.NOT_FOUND, "订单不存在: " + orderId);
        }
        // 金额比对放在状态迁移之前：被拒的回调不能把订单推成 PAID，也不能留下发奖痕迹。
        long orderAmount = longOf(order.get("amount"));
        if (reportedAmount != AMOUNT_UNSPECIFIED && reportedAmount != orderAmount) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "回调金额与订单金额不符：订单 " + orderAmount + " 分，回调 "
                            + reportedAmount + " 分");
        }
        CommercialDef p = products.find(intOf(order.get("product_id")));
        if (p == null) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "订单 " + orderId + " 的商品在配置表里没有了（product_id="
                            + order.get("product_id") + "）");
        }

        // 1) PENDING → PAID。影响行数**故意不取**：moved==0 有两种含义
        //    （本来就不是 PENDING / 已经是 PAID），拿它判状态会把 CANCELLED 订单也发出去；
        //    下面的「回读状态」才是权威判据。已是 PAID 时靠下面的 rewarded 分支补发奖。
        jdbc.update("UPDATE commercial_order SET status = ?, paid_at = NOW() "
                + "WHERE order_id = ? AND status = ?",
                CommercialDef.STATUS_PAID, orderId, CommercialDef.STATUS_PENDING);
        Map<String, Object> current = findOrder(orderId);
        String status = str(current.get("status"));
        if (!CommercialDef.STATUS_PAID.equals(status)) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "订单状态为 " + status + "，不能发货（只有 PENDING / PAID 能发货）");
        }

        // 2) 发奖。判重靠条件更新的影响行数：并发两个发货只有一个能把 rewarded 推成 1。
        List<DropDef.Item> items = requireRewards(p.dropId());
        int rewarded = jdbc.update("UPDATE commercial_order SET rewarded = 1 "
                + "WHERE order_id = ? AND rewarded = 0", orderId);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("orderId", orderId);
        out.put("playerId", playerId);
        out.put("productId", p.id());
        out.put("productType", p.type());
        out.put("amount", longOf(order.get("amount")));
        out.put("currency", str(order.get("currency")));
        out.put("status", CommercialDef.STATUS_PAID);
        out.put("rewards", rewardRows(items));

        if (rewarded == 1) {
            Map<String, Long> balances = settle.settle(playerId, changes(items, "商品 " + p.id()),
                    REASON_COMMERCIAL, rid);
            out.put("balances", balances);
            out.put("rewarded", true);
            out.put("replayed", false);
            // 3. 类型专属效果：月卡 / VIP（首充与礼包只发奖励，不另建表）
            //    + 首充自动发放：本单是该账号首笔已支付订单时，把首充权益发一次
            out.putAll(applyEffects(playerId, serverIdOf(playerId),
                    longOf(order.get("account_id")), p, rid));
        } else {
            // 已经发过奖了：回放同一份业务结果，绝不二次发奖。余额给当前值——
            // 订单表没存当时的余额快照，还原不出原值，这里写死，别在别处假设它是原值。
            out.put("balances", settle.walletOf(playerId));
            out.put("rewarded", true);
            out.put("replayed", true);
            log.info("订单已发过奖，回放不重复发：orderId={} playerId={}", orderId, playerId);
        }
        return out;
    }


    /**
     * 模拟发货（管理端按订单号发货）：玩家由订单决定。
     *
     * <p>运营手里通常只有订单号，没有玩家 id——所以给一个不要求 playerId 的入口。
     * 订单不存在一律当「不存在」，不区分「订单不存在」与「订单不属于你」。
     *
     * @param orderId 订单号
     * @param rid     客户端请求 id（幂等键，必填）
     */
    public Map<String, Object> mockPay(String orderId, String rid) {
        return mockPay(orderId, AMOUNT_UNSPECIFIED, rid);
    }

    /** 模拟发货（管理端按订单号发货，带渠道上报的实付金额）。 */
    public Map<String, Object> mockPay(String orderId, long reportedAmount, String rid) {
        Map<String, Object> order = findOrder(orderId);
        if (order == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "订单不存在: " + orderId);
        }
        return mockPay(longOf(order.get("player_id")), orderId, reportedAmount, rid);
    }

    // ---------------------------------------------------------------- 我的订单

    /** 我的订单列表（倒序）。支付关闭时也允许查——客诉与对账都要能查。 */
    public Map<String, Object> orders(long playerId) {
        return orders(playerId, DEFAULT_ORDER_LIMIT, 0);
    }

    /**
     * 我的订单列表（倒序）。
     *
     * @param limit  本页条数
     * @param offset 偏移
     */
    public Map<String, Object> orders(long playerId, int limit, int offset) {
        int lim = limit <= 0 ? DEFAULT_ORDER_LIMIT : Math.min(limit, MAX_ORDER_LIMIT);
        int off = Math.max(0, offset);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT order_id, product_id, product_type, amount, currency, status, rewarded, "
                        + "created_at, paid_at FROM commercial_order WHERE player_id = ? "
                        + "ORDER BY created_at DESC, order_id DESC LIMIT ? OFFSET ?",
                playerId, lim, off);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            CommercialDef p = products.find(intOf(row.get("product_id")));
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("orderId", str(row.get("order_id")));
            m.put("productId", intOf(row.get("product_id")));
            m.put("productType", str(row.get("product_type")));
            m.put("nameTerm", p == null ? 0 : p.nameTerm());
            m.put("amount", longOf(row.get("amount")));
            m.put("currency", str(row.get("currency")));
            m.put("status", str(row.get("status")));
            m.put("rewarded", intOf(row.get("rewarded")) == 1);
            m.put("createdAt", millis(row.get("created_at")));
            m.put("paidAt", millis(row.get("paid_at")));
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("total", items.size());
        return out;
    }

    // ---------------------------------------------------------------- 限购 / 限额

    /**
     * 限购校验。
     *
     * <p><b>首充按账号一次</b>（不是按角色）：一个账号在每个服各有一个角色，
     * 按角色算等于每开一服白拿一次首充（契约 §1.9）。
     */
    private void checkLimit(long playerId, long accountId, CommercialDef p) {
        if (CommercialDef.TYPE_FIRST_RECHARGE.equals(p.type())) {
            if (firstRechargePaidCount(accountId) > 0) {
                throw new BizException(ErrorCode.BIZ_ERROR, "首充仅限每个账号一次，已领取");
            }
        }
        int limit = p.limit();
        if (limit > 0) {
            long used = paidCount(playerId, p.id()) + pendingCount(playerId, p.id());
            if (used >= limit) {
                throw new BizException(ErrorCode.BIZ_ERROR,
                        "该商品已达限购上限（" + limit + " 次）");
            }
        }
    }

    /** 月卡：同一个自然月只能持有一张（主键 (player_id, period) 保证）。 */
    private void checkMonthCardNotHeld(long playerId) {
        String period = YearMonth.now(CommercialDef.ZONE).toString();
        List<Long> rows = jdbc.queryForList(
                "SELECT player_id FROM monthly_card WHERE player_id = ? AND period = ?",
                Long.class, playerId, period);
        if (!rows.isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "本月月卡已生效，不能重复购买");
        }
    }

    /**
     * 未成年人单日充值限额（钩子位置：下单时、落单之前）。
     *
     * <p><b>限额值不写死</b>：{@code minor.daily_recharge_limit=0} 表示
     * 「按国家规定动态下发」——此时不拦截，只留钩子。真正的限额等防沉迷系统下发后再启用。
     */
    private void checkMinorLimit(long accountId, long amountFen) {
        long limitYuan = config.requireConst("minor.daily_recharge_limit");
        if (limitYuan <= 0) {
            return;
        }
        if (!isMinor(accountId)) {
            return;
        }
        long limitFen = limitYuan * 100;
        Long spent = jdbc.queryForObject(
                "SELECT COALESCE(SUM(amount), 0) FROM commercial_order "
                        + "WHERE account_id = ? AND status IN (?, ?) AND created_at >= ?",
                Long.class, accountId, CommercialDef.STATUS_PENDING, CommercialDef.STATUS_PAID,
                Timestamp.valueOf(LocalDate.now(CommercialDef.ZONE).atStartOfDay()));
        long today = spent == null ? 0L : spent;
        if (today + amountFen > limitFen) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "未成年人单日充值限额 " + limitYuan + " 元，今日已充值 " + (today / 100) + " 元");
        }
    }

    /** 是否未成年：账号实名出生年月推年龄。没实名的一律按成年处理（实名制另有兜底）。 */
    private boolean isMinor(long accountId) {
        List<String> rows = jdbc.queryForList(
                "SELECT birth_ym FROM account WHERE id = ?", String.class, accountId);
        if (rows.isEmpty() || rows.get(0) == null || rows.get(0).isBlank()) {
            return false;
        }
        String ym = rows.get(0).trim();
        int year;
        int month;
        try {
            year = Integer.parseInt(ym.substring(0, 4));
            month = Integer.parseInt(ym.substring(5, 7));
        } catch (RuntimeException e) {
            return false;
        }
        LocalDate today = LocalDate.now(CommercialDef.ZONE);
        int age = today.getYear() - year;
        if (today.getMonthValue() < month) {
            age--;
        }
        return age < 18;
    }

    // ---------------------------------------------------------------- 类型专属效果

    /**
     * 发奖之后的类型专属效果。
     *
     * @param playerId  玩家
     * @param serverId  区服
     * @param accountId 账号（首充按<b>账号</b>判，所以这里传账号而不是玩家）
     * @param p         商品
     * @param rid       触发本次发货的请求 id（写进资产流水）
     * @return 追加到响应里的效果信息（VIP 等级 / 月卡到期 / 首充自动发放）
     */
    private Map<String, Object> applyEffects(long playerId, long serverId, long accountId,
                                             CommercialDef p, String rid) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (CommercialDef.TYPE_MONTH_CARD.equals(p.type())) {
            Map<String, Object> card = applyMonthCard(playerId, serverId, p);
            out.putAll(card);
        } else if (CommercialDef.TYPE_VIP.equals(p.type())) {
            Map<String, Object> vip = applyVip(playerId, serverId, p);
            out.putAll(vip);
        }
        // 首充自动发放：本单是该账号的首笔已支付订单时发一次。
        // 判重与手动领取共用 commercial_claim 表的同一行（A 主体 + FIRST_RECHARGE 键），
        // 所以自动发过的，手动领取只会拿到「已领取」，反过来也一样——两头互斥。
        out.putAll(claims.grantFirstRechargeIfFirstPaid(playerId, accountId, (int) serverId, rid));
        return out;
    }

    /**
     * 月卡：按自然月开、按自然月到期，续费 = 下个月再买（每期一行，不叠加）。
     */
    private Map<String, Object> applyMonthCard(long playerId, long serverId, CommercialDef p) {
        String period = YearMonth.now(CommercialDef.ZONE).toString();
        LocalDateTime start = LocalDateTime.now();
        LocalDateTime expire = p.days() > 0
                ? start.plusDays(p.days())
                : periodEnd(period);
        try {
            jdbc.update("INSERT INTO monthly_card "
                    + "(player_id, server_id, period, start_at, expire_at, source) "
                    + "VALUES (?, ?, ?, ?, ?, ?)",
                    playerId, serverId, period, Timestamp.valueOf(start),
                    Timestamp.valueOf(expire), CommercialDef.TYPE_MONTH_CARD);
        } catch (DuplicateKeyException e) {
            throw new BizException(ErrorCode.BIZ_ERROR, "本月月卡已生效，不能重复购买");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("monthCardPeriod", period);
        out.put("monthCardExpireAt", expire.atZone(CommercialDef.ZONE).toInstant().toEpochMilli());
        return out;
    }

    /**
     * VIP：等级只升不降，到期只延长不缩短（契约 §1.8）。
     */
    private Map<String, Object> applyVip(long playerId, long serverId, CommercialDef p) {
        // 先分清三件事：**没有行** / **有行且到期为 NULL（永久）** / **有行且有到期时间**。
        // 把「没有行」当成「永久」是错的——新玩家第一次买 VIP 就会变成永久。
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT vip_level, expire_at FROM player_vip WHERE player_id = ?", playerId);
        boolean hasRow = !rows.isEmpty();
        int curLevel = hasRow ? intOf(rows.get(0).get("vip_level")) : 0;
        boolean curPermanent = hasRow && rows.get(0).get("expire_at") == null;
        LocalDateTime curExpire = curPermanent || !hasRow
                ? null
                : timeOf(rows.get(0).get("expire_at"));

        LocalDateTime now = LocalDateTime.now();
        // days = 0 = 永久（NULL 表示永久，到期比较里它是最大的）
        LocalDateTime newExpire = p.days() > 0 ? now.plusDays(p.days()) : null;
        LocalDateTime expireAt;
        if (curPermanent || newExpire == null) {
            expireAt = null;
        } else if (curExpire == null) {
            expireAt = newExpire;
        } else {
            expireAt = curExpire.isAfter(newExpire) ? curExpire : newExpire;
        }
        // 等级只升不降：买低等级 VIP 不会把已有的高等级降回去
        int level = Math.max(curLevel, p.vipLevel());

        jdbc.update("INSERT INTO player_vip (player_id, server_id, vip_level, expire_at) "
                        + "VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE vip_level = ?, expire_at = ?",
                playerId, serverId, level, expireAt == null ? null : Timestamp.valueOf(expireAt),
                level, expireAt == null ? null : Timestamp.valueOf(expireAt));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("vipLevel", level);
        out.put("vipExpireAt", expireAt == null
                ? null : expireAt.atZone(CommercialDef.ZONE).toInstant().toEpochMilli());
        out.put("vipPermanent", expireAt == null);
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /** 订单号：带玩家 id 便于排障，时间戳 + 随机段保证唯一（主键冲突会直接炸出来）。 */
    private static String newOrderId(long playerId) {
        return "CO" + playerId + "-"
                + Long.toString(System.currentTimeMillis(), 36) + "-"
                + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
    }

    /** 取订单。 */
    private Map<String, Object> findOrder(String orderId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT order_id, player_id, server_id, account_id, product_id, product_type, "
                        + "amount, currency, status, rewarded, created_at, paid_at "
                        + "FROM commercial_order WHERE order_id = ?", orderId);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /** 该玩家该商品的已支付订单数（限购计数口径）。 */
    private long paidCount(long playerId, int productId) {
        Long v = jdbc.queryForObject(
                "SELECT COUNT(*) FROM commercial_order WHERE player_id = ? AND product_id = ? "
                        + "AND status = ?", Long.class, playerId, productId, CommercialDef.STATUS_PAID);
        return v == null ? 0L : v;
    }

    /** 该玩家该商品的待支付订单数（占着额度，防止并发下单一口气下很多单）。 */
    private long pendingCount(long playerId, int productId) {
        Long v = jdbc.queryForObject(
                "SELECT COUNT(*) FROM commercial_order WHERE player_id = ? AND product_id = ? "
                        + "AND status = ?", Long.class, playerId, productId, CommercialDef.STATUS_PENDING);
        return v == null ? 0L : v;
    }

    /** 该账号已支付的首充单数（首充按账号一次）。 */
    private long firstRechargePaidCount(long accountId) {
        Long v = jdbc.queryForObject(
                "SELECT COUNT(*) FROM commercial_order WHERE account_id = ? AND product_type = ? "
                        + "AND status = ?",
                Long.class, accountId, CommercialDef.TYPE_FIRST_RECHARGE, CommercialDef.STATUS_PAID);
        return v == null ? 0L : v;
    }

    /** 账号 id（订单要落账号：首充按账号判、限额也按账号判）。 */
    private long accountIdOf(long playerId) {
        List<Long> rows = jdbc.queryForList("SELECT account_id FROM player WHERE id = ?",
                Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    /** 区服 id。 */
    private long serverIdOf(long playerId) {
        List<Long> rows = jdbc.queryForList("SELECT server_id FROM player WHERE id = ?",
                Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    /** 奖励：解不出来就是配置坏了，必须报错，不能发一个没有奖励的商品。 */
    private List<DropDef.Item> requireRewards(int dropId) {
        List<DropDef.Item> items;
        try {
            items = config.dropItems(dropId);
        } catch (RuntimeException e) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "商品奖励配置有问题（dropId=" + dropId + "）：" + e.getMessage());
        }
        if (items.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "商品没有配奖励（dropId=" + dropId + "）");
        }
        return items;
    }

    /** 列表里的奖励预览：解不出来就当无奖励展示，不能让一个坏商品把整个列表拖挂。 */
    private List<Map<String, Object>> previewRewards(int dropId) {
        if (dropId <= 0) {
            return List.of();
        }
        try {
            return rewardRows(config.dropItems(dropId));
        } catch (RuntimeException e) {
            log.warn("商品 dropId={} 解不出奖励，列表按无奖励展示", dropId);
            return List.of();
        }
    }

    private static List<SettleService.Change> changes(List<DropDef.Item> items, String where) {
        List<SettleService.Change> out = new ArrayList<>();
        for (DropDef.Item it : items) {
            if (it == null || it.key() == null || it.key().isBlank() || it.count() <= 0) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        where + " 的奖励项非法：key=" + (it == null ? null : it.key())
                                + " count=" + (it == null ? 0 : it.count()) + "（count 必须为正）");
            }
            out.add(new SettleService.Change(it.key(), it.count()));
        }
        return out;
    }

    private static List<Map<String, Object>> rewardRows(List<DropDef.Item> items) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (items == null) {
            return out;
        }
        for (DropDef.Item it : items) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", it.key());
            m.put("count", it.count());
            out.add(m);
        }
        return out;
    }


    /** 某自然月的最后一秒。 */
    private static LocalDateTime periodEnd(String period) {
        YearMonth ym = YearMonth.parse(period);
        return ym.atEndOfMonth().atTime(23, 59, 59);
    }

    private static Long millis(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof LocalDateTime dt) {
            return dt.atZone(CommercialDef.ZONE).toInstant().toEpochMilli();
        }
        if (v instanceof java.util.Date d) {
            return d.toInstant().toEpochMilli();
        }
        if (v instanceof Number n) {
            return n.longValue();
        }
        return null;
    }

    /** DB 的 DATETIME → LocalDateTime。 */
    private static LocalDateTime timeOf(Object v) {
        if (v instanceof Timestamp ts) {
            return ts.toLocalDateTime();
        }
        if (v instanceof LocalDateTime dt) {
            return dt;
        }
        return null;
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static long longOf(Object v) {
        return v instanceof Number n ? n.longValue() : 0L;
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }
}
