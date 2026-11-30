package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import com.game.config.SharedConfig;
import com.game.wave1.signin.SigninService;
import com.game.wave2.activity.ActivityRegistry;
import com.game.wave2.activity.ActivityService;
import com.game.wave2.activity.ActivityTemplateBootstrap;
import com.game.wave2.activity.ActivityTemplateConfig;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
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
 * 活动 3 模板（签到 / 累充 / 兑换）的集成测试（连真库 sanguo_w3）。
 *
 * <p><b>测什么</b>：enabled 语义、三类模板的进度口径、位图判重、兑换扣币与发奖、
 * rid 幂等、活动未开始时的拒绝；签到部分测的是<b>合并后的适配层</b>
 * （活动页领取委托波 1 {@code SigninService}，见 {@code doc/contracts/wave5-signin-merge-plan.md}）。
 *
 * <p><b>怎么造时间</b>：活动框架按实例时间窗算 state，所以造一个「从 N 天前开始」的
 * 活动实例就能把窗口拨到过去；签到合并后「第几天」不再看窗口（看权威表的周期口径），
 * 窗口只影响活动在不在列表里、能不能领。
 *
 * <p><b>为什么每个用例自己注册活动实例</b>：内容线的模板表现在只有签到 enabled=1
 * （由 bootstrap 注册成正式实例，窗口按内容线排期）；累充 / 兑换 enabled=0，
 * 库里<b>本来就没有</b>这两类实例（这正是第一条用例在断言的事）。
 * 所以这里用 {@link ActivityRegistry#register} 手工开一期，
 * 参数直接取内容线的模板表，保证测的是「同一份参数」。
 */
@SpringBootTest(properties = {
        "spring.datasource.url=${game.test.db.w3:jdbc:mysql://127.0.0.1:3306/sanguo_w3}?useUnicode=true"
                + "&characterEncoding=UTF-8&serverTimezone=Asia/Shanghai"
                + "&allowPublicKeyRetrieval=true&useSSL=false",
        "game.config-dir=../../shared-config"
})
@ActiveProfiles("db")
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ActivityTemplateIntegrationTest {

    private static final AtomicLong SEQ = new AtomicLong();

    /**
     * 每次 JVM 运行的唯一后缀。
     *
     * <p>同一个库上反复跑测试时，活动 id 与订单号必须跨运行不撞：
     * 用自增序号的话第二次跑就会撞上第一次留下的主键（订单号直接抛 DuplicateKey，
     * 活动 id 会被 upsert 悄悄改掉窗口与参数）。测试自己造的数据也要守这条。
     */
    private static final String RUN = Long.toString(System.nanoTime(), 36);

    /** 运营时区：签到的「第几天」按它算。 */
    private static final java.time.ZoneId ZONE = java.time.ZoneId.of("Asia/Shanghai");

    @Autowired
    private ActivityService activity;

    @Autowired
    private ActivityRegistry registry;

    @Autowired
    private ActivityTemplateConfig templates;

    /** 模板实例注册器（enabled=1 的模板由它注册成正式实例）。 */
    @Autowired
    private ActivityTemplateBootstrap bootstrap;

    @Autowired
    private SettleService settle;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private IdempotentCodec codec;

    /** 签到的唯一发奖权威（波 5 合并后活动页委托到它）。 */
    @Autowired
    private SigninService signin;

    /** 权威表：期望奖励从 drop.json 现解，不写死数值。 */
    @Autowired
    private SharedConfig sharedConfig;

    @Autowired
    private JdbcTemplate jdbc;


    // ------------------------------------------------------------ enabled 语义

    @Test
    @Order(1)
    @DisplayName("enabled：SIGNIN=1（签到合并落地，bootstrap 注册正式实例，窗口按内容线排期）；累充/兑换仍 0 不注册")
    void enabledSemantics() {
        assertEquals(3, templates.rows().size(), "模板表应当恰好 3 行");
        ActivityTemplateConfig.Row signinRow = templates.byType(ActivityRegistry.TYPE_SIGNIN).orElseThrow();
        assertTrue(signinRow.enabled(), "签到合并已落地，SIGNIN 应当 enabled=1");
        // enabled=0 的模板注册不出实例（累充 / 兑换还没联调）
        for (ActivityTemplateConfig.Row row : templates.rows()) {
            if (ActivityRegistry.TYPE_SIGNIN.equals(row.type())) {
                continue;
            }
            assertFalse(row.enabled(), row.type() + " 未联调，仍应 enabled=0");
        }
        // sanguo_w3 是长期复用的真库，这三个 activity_id 可能留着历史运行的实例行。
        // 本条要验的是「注册动作本身不产生实例」，不是「库里从来没出现过」——
        // 所以先清残留，再断言补注册之后 enabled=0 的仍然是 0 行（MiniMax 2a-wave5b）。
        // 合并态（波 6 签到合并）：SIGNIN 已 enabled=1，补注册会注册它——它由下面的正式用例覆盖，这里跳过。
        for (ActivityTemplateConfig.Row row : templates.rows()) {
            jdbc.update("DELETE FROM activity_registry WHERE activity_id = ?", row.activityId());
        }
        bootstrap.ensureRegistered(1L);
        // 模板表里 enabled=0 的实例 id 在 activity_registry 里必须查无此实例
        for (ActivityTemplateConfig.Row row : templates.rows()) {
            if (ActivityRegistry.TYPE_SIGNIN.equals(row.type())) {
                continue;
            }
            Integer n = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM activity_registry WHERE activity_id = ?",
                    Integer.class, row.activityId());
            assertEquals(0, n, row.type() + " 是 enabled=0，不该被注册成实例");
        }

        // SIGNIN enabled=1：ensureRegistered 注册正式实例（幂等 upsert，一个服一行）
        int registered = bootstrap.ensureRegistered(1L);
        assertTrue(registered >= 1, "enabled=1 至少要注册出 SIGNIN 的正式实例");
        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM activity_registry WHERE activity_id = ?",
                Integer.class, signinRow.activityId());
        assertEquals(1, count, "SIGNIN 正式实例在 server 1 恰有一行");
        Integer state = jdbc.queryForObject(
                "SELECT state FROM activity_registry WHERE activity_id = ?",
                Integer.class, signinRow.activityId());
        // state 跟着窗口走：窗口开始前注册出来是「未开始」（列表里不显示），到点自动进入进行中
        int expectedState = LocalDate.now(ZONE).isBefore(signinRow.startAt().toLocalDate())
                ? ActivityRegistry.STATE_NOT_STARTED : ActivityRegistry.STATE_RUNNING;
        assertEquals(expectedState, state, "实例 state 必须按内容线排的窗口算（今天: "
                + LocalDate.now(ZONE) + "，窗口开始: " + signinRow.startAt().toLocalDate() + "）");

        // 参数表本身要读得到（读不到才是问题）
        assertEquals(7, ((List<?>) templates.paramsOf(ActivityRegistry.TYPE_SIGNIN).get("days")).size(),
                "签到模板应有 7 天");
        assertEquals(4, ((List<?>) templates.paramsOf(ActivityRegistry.TYPE_ACCUMULATE).get("tiers")).size(),
                "累充模板应有 4 档");
        assertEquals(3, ((List<?>) templates.paramsOf(ActivityRegistry.TYPE_EXCHANGE).get("tiers")).size(),
                "兑换模板应有 3 档");
    }

    // ------------------------------------------------------------ 签到

    @Test
    @Order(2)
    @DisplayName("签到：第 1 天可领，奖励到账 + 权威表记录落库 + 镜像落库 + 面板同步已签")
    void signinFirstDayCanBeClaimed() {
        long playerId = newInitializedPlayer();
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_SIGNIN,
                LocalDate.now(ZONE).atStartOfDay(), LocalDate.now(ZONE).plusDays(30).atStartOfDay());

        Map<String, Long> before = settle.walletOf(playerId);
        Map<String, Object> r = activity.claim(playerId, activityId, 1, rid("s1"));

        assertEquals(Boolean.FALSE, r.get("replayed"));
        assertEquals(Boolean.TRUE, r.get("claimed"));
        assertEquals(Boolean.FALSE, r.get("makeup"), "活动页领的是今天这一档，不是补签");
        // drop 9901 = 银两 2000 + 元宝 10（权威表 signin.json 第 1 档）
        Map<String, Long> after = settle.walletOf(playerId);
        assertEquals(before.get("silver") + 2000L, after.get("silver"), "银两没到账");
        assertEquals(before.get("coin") + 10L, after.get("coin"), "元宝没到账");

        // 权威逐日记录（signin_day_record）：每日任务的 SIGNIN 条件读它
        assertEquals(1, signinDayRecordCount(playerId, today()), "权威表必须留下今天的签到明细");
        // 镜像（activity_signin_record）：只是兼容镜像，不是判重依据
        assertEquals(1, dayRecordCount(playerId, activityId, 1), "第 1 天的镜像记录必须落库");
        // 兜底位图：第 0 位 = 当日已领
        assertEquals(1, claimedMask(playerId, activityId), "领了当天的档位，兜底位图第 0 位应为 1");
        // 活动页与签到面板同一份状态：面板必须显示「今天已签」
        assertEquals(Boolean.TRUE, signin.state(playerId).get("signedToday"),
                "活动页领过之后，签到面板要显示同一天已签");
    }

    @Test
    @Order(3)
    @DisplayName("签到：同一天再领被拒（与签到面板同口径），换 rid 也不二次发奖")
    void signinSameDayAgainIsRejected() {
        long playerId = newInitializedPlayer();
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_SIGNIN,
                LocalDate.now(ZONE).atStartOfDay(), LocalDate.now(ZONE).plusDays(30).atStartOfDay());

        Map<String, Object> first = activity.claim(playerId, activityId, 1, rid("s-a"));
        assertEquals(Boolean.FALSE, first.get("replayed"));
        Map<String, Long> afterFirst = settle.walletOf(playerId);

        // 活动页换 rid 再领：被拒，与面板对重复签到的回答一致（不再返回 replayed 假成功）
        BizException again = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 1, rid("s-b")));
        assertTrue(again.getMessage().contains("已经签到过"), "实际: " + again.getMessage());
        assertEquals(afterFirst.get("silver"), settle.walletOf(playerId).get("silver"),
                "同一天再领不能二次发奖");
        assertEquals(afterFirst.get("coin"), settle.walletOf(playerId).get("coin"),
                "同一天再领不能二次发奖");

        // 面板同一天再签：同样被拒——两套入口一个口径
        BizException panel = assertThrows(BizException.class, () -> signin.claim(playerId, rid("s-c")));
        assertTrue(panel.getMessage().contains("已经签到过"), "实际: " + panel.getMessage());

        assertEquals(1, dayRecordCount(playerId, activityId, 1), "镜像只能有一条");
        assertEquals(1, signinDayRecordCount(playerId, today()), "权威逐日记录只能有一条");
    }

    @Test
    @Order(4)
    @DisplayName("签到合并：补昨天只扣一次 coin（面板口径），活动页随后发的是下一档而非补签")
    void makeupCostsCoinOnceAndActivityClaimsNextTier() {
        long playerId = newInitializedPlayer();
        LocalDate today = LocalDate.now(ZONE);
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_SIGNIN,
                today.minusDays(2).atStartOfDay(), today.plusDays(30).atStartOfDay());

        // 补昨天走面板口径（SigninService.makeup，只能补昨天）：扣 50 coin、发第 1 档
        Map<String, Long> before = settle.walletOf(playerId);
        Map<String, Object> mk = signin.makeup(playerId, rid("mk"));
        assertEquals(Boolean.TRUE, mk.get("makeup"));
        assertEquals(50, ((Number) mk.get("makeupCost")).intValue(), "补签价取自权威表的 makeupCost");
        Map<String, Long> afterMakeup = settle.walletOf(playerId);
        // 扣 50 元宝，第 1 档奖励（drop 9901）含 10 元宝 → 净变化 -40
        assertEquals(before.get("coin") - 50L + 10L, afterMakeup.get("coin"),
                "元宝净变化 = 补签扣费 -50 + 奖励里的 10");
        assertEquals(before.get("silver") + 2000L, afterMakeup.get("silver"), "银两照发");
        assertEquals(before.get("diamond"), afterMakeup.get("diamond"), "补签不该动钻石");
        assertEquals(before.get("stamina"), afterMakeup.get("stamina"), "补签不该动体力");

        // 扣费与发奖是两笔方向相反的流水，来源要分开（权威口径 SIGNIN_MAKEUP_COST / SIGNIN）
        assertTrue(hasLog(playerId, "coin", -50, SigninService.REASON_SIGNIN_MAKEUP_COST),
                "补签扣费必须有独立来源的流水");
        assertTrue(hasLog(playerId, "silver", 2000, SigninService.REASON_SIGNIN), "签到奖励要有流水");

        // 补签吃掉一个周期档位 → 活动页现在该领下一档；领下一档不扣补签费。
        // 月界注意（2026-12-01 集成实测翻车）：补签记在「昨天的周期」的行；跨周期时
        // 今天的周期重新从第 1 档数起，该领哪档读权威 state，不写死 2。
        int nextDay = ((Number) signin.state(playerId).get("cycleDay")).intValue();
        Map<String, Object> r = activity.claim(playerId, activityId, nextDay, rid("s2"));
        assertEquals(nextDay, ((Number) r.get("day")).intValue(), "活动页领取的是权威表指到的档位");
        assertEquals(Boolean.FALSE, r.get("makeup"), "活动页领今天不扣补签费");
        assertEquals(0, ((Number) r.get("makeupCost")).intValue(), "活动页领取的补签费必须是 0");
        long expectSilver = amountOf("silver", 9900 + nextDay);
        assertEquals(afterMakeup.get("silver") + expectSilver, settle.walletOf(playerId).get("silver"),
                "第 " + nextDay + " 档奖励按权威表 dropId（" + (9900 + nextDay) + "）发");

        // 镜像记的是「领到的档位」，与权威逐日记录（今天的签到）并存
        assertEquals(1, dayRecordCount(playerId, activityId, nextDay), "镜像按领到的档位落库");
        assertEquals(Boolean.TRUE, signin.state(playerId).get("signedToday"), "面板同步已签");
    }

    @Test
    @Order(5)
    @DisplayName("签到：非法天号（>7 或 <=0）与跳档（新号领第 2 天）都被拒")
    void signinRejectsIllegalDay() {
        long playerId = newInitializedPlayer();
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_SIGNIN,
                LocalDate.now(ZONE).atStartOfDay(), LocalDate.now(ZONE).plusDays(30).atStartOfDay());

        BizException tooBig = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 8, rid("d8")));
        assertEquals(ErrorCode.PARAM_INVALID, tooBig.code(), "实际: " + tooBig.getMessage());

        BizException tooSmall = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 0, rid("d0")));
        assertEquals(ErrorCode.PARAM_INVALID, tooSmall.code(), "实际: " + tooSmall.getMessage());

        // 合并后没有「领窗口内任意一天」：新号周期第 1 档还没领，领第 2 天 = 跳档，拒绝
        BizException skip = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 2, rid("skip")));
        assertEquals(ErrorCode.BIZ_ERROR, skip.code(), "实际: " + skip.getMessage());
        assertTrue(skip.getMessage().contains("当前该领第 1 天"), "实际: " + skip.getMessage());

        assertEquals(0, dayRecordCount(playerId, activityId, 8), "被拒的天号不该留下镜像记录");
        assertEquals(0, signinDayRecordCount(playerId, today()), "被拒的领取不该动权威逐日记录");
    }

    @Test
    @Order(6)
    @DisplayName("签到：没轮到的档位不能跳领（第 3 天要等签满前两档）")
    void signinFutureDayCannotBeClaimed() {
        long playerId = newInitializedPlayer();
        LocalDate today = LocalDate.now(ZONE);
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_SIGNIN,
                today.minusDays(1).atStartOfDay(), today.plusDays(30).atStartOfDay());

        // 窗口昨天开始只是框架侧的窗口事实；权威表口径下新号仍从第 1 档领起
        BizException e = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 3, rid("future")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("当前该领第 1 天"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 累充

    @Test
    @Order(7)
    @DisplayName("累充：进度 = 已支付订单金额之和；未达档被拒；达标可领；换 rid 不二次发奖")
    void accumulateProgressAndTiers() {
        long playerId = newInitializedPlayer();
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_ACCUMULATE,
                LocalDateTime.now().minusHours(1), LocalDateTime.now().plusDays(30));

        insertPaidOrder(playerId, 600L);   // 6 元

        // 未达第 2 档（3000 分 = 30 元）
        BizException e = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 2, rid("acc-2")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("30 元"), "实际: " + e.getMessage());

        // 达到第 1 档（600 分 = 6 元）
        Map<String, Long> before = settle.walletOf(playerId);
        Map<String, Object> r = activity.claim(playerId, activityId, 1, rid("acc-1"));
        assertEquals(Boolean.FALSE, r.get("replayed"));
        assertEquals(600L, ((Number) r.get("progress")).longValue(), "进度 = 已支付订单金额之和（分）");
        Map<String, Long> after = settle.walletOf(playerId);
        // drop 9931 = 元宝 60 + 银两 6000
        assertEquals(before.get("coin") + 60L, after.get("coin"), "累充第 1 档的元宝没到账");
        assertEquals(before.get("silver") + 6000L, after.get("silver"), "累充第 1 档的银两没到账");

        // 换 rid 再领同一档：不二次发奖
        Map<String, Object> again = activity.claim(playerId, activityId, 1, rid("acc-1b"));
        assertEquals(Boolean.TRUE, again.get("replayed"), "已领过的档位必须回放");
        assertEquals(after.get("coin"), settle.walletOf(playerId).get("coin"), "换了 rid 不能二次发奖");
        assertEquals(after.get("silver"), settle.walletOf(playerId).get("silver"), "换了 rid 不能二次发奖");

        // 再充到 30 元 → 第 2 档可领，且不影响第 1 档（位图互不干扰）
        insertPaidOrder(playerId, 2400L);
        Map<String, Object> second = activity.claim(playerId, activityId, 2, rid("acc-2b"));
        assertEquals(Boolean.FALSE, second.get("replayed"), "第 2 档没领过");
        assertEquals(3000L, ((Number) second.get("progress")).longValue(), "进度应累加到 3000 分");
        // drop 9932 = 元宝 150 + 银两 15000
        assertEquals(after.get("coin") + 150L, settle.walletOf(playerId).get("coin"), "第 2 档的元宝没到账");

        // 位图：第 1 档（第 0 位）与第 2 档（第 1 位）互不影响 → 0b11
        assertEquals(3, claimedMask(playerId, activityId), "两个档位各占一位");
    }

    @Test
    @Order(8)
    @DisplayName("累充：没付款的订单不计入进度")
    void accumulateIgnoresUnpaidOrders() {
        long playerId = newInitializedPlayer();
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_ACCUMULATE,
                LocalDateTime.now().minusHours(1), LocalDateTime.now().plusDays(30));

        insertOrder(playerId, 9800L, "PENDING");
        Map<String, Object> item = findActivity(activity.list(playerId), activityId);
        assertEquals(0L, ((Number) item.get("progress")).longValue(), "没付款的订单不算进度");

        BizException e = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 1, rid("acc-unpaid")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 兑换

    @Test
    @Order(9)
    @DisplayName("兑换：扣币 + 发奖正确；换 rid 重领不二次扣币")
    void exchangeDeductsAndGrants() {
        long playerId = newInitializedPlayer();
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_EXCHANGE,
                LocalDateTime.now().minusHours(1), LocalDateTime.now().plusDays(30));
        jdbc.update("UPDATE wallet SET coin = 1000 WHERE player_id = ?", playerId);

        Map<String, Long> before = settle.walletOf(playerId);
        Map<String, Object> r = activity.claim(playerId, activityId, 1, rid("ex-1"));
        assertEquals(Boolean.FALSE, r.get("replayed"));
        assertEquals(100, ((Number) r.get("cost")).intValue(), "兑换价取自模板的 cost");

        Map<String, Long> after = settle.walletOf(playerId);
        assertEquals(before.get("coin") - 100L, after.get("coin"), "扣币不对");
        assertEquals(before.get("silver") + 5000L, after.get("silver"), "drop 9941 的银两没到账");
        assertTrue(hasLog(playerId, "coin", -100, "ACTIVITY_EXCHANGE_COST"), "扣币要有独立来源的流水");

        // 换 rid 重领已兑换的档位：不二次扣币、不二次发奖
        Map<String, Object> again = activity.claim(playerId, activityId, 1, rid("ex-1b"));
        assertEquals(Boolean.TRUE, again.get("replayed"), "已兑换的档位必须回放");
        assertEquals(after.get("coin"), settle.walletOf(playerId).get("coin"), "换了 rid 不能二次扣币");
        assertEquals(after.get("silver"), settle.walletOf(playerId).get("silver"), "换了 rid 不能二次发奖");
    }

    @Test
    @Order(10)
    @DisplayName("兑换：余额不足被拒，且失败后 rid 被释放（可以重试）")
    void exchangeRejectsInsufficientBalance() {
        long playerId = newInitializedPlayer();
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_EXCHANGE,
                LocalDateTime.now().minusHours(1), LocalDateTime.now().plusDays(30));
        jdbc.update("UPDATE wallet SET coin = 10 WHERE player_id = ?", playerId);

        BizException e = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 2, rid("ex-poor")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("余额不足"), "实际: " + e.getMessage());
        assertEquals(10L, settle.walletOf(playerId).get("coin"), "失败不能扣币");
        // 位图也不能留下「已兑换」标记：整笔事务要一起回滚，
        // 否则玩家充够钱再来就领不到这一档了（位图已经置上）
        assertEquals(0, claimedMask(playerId, activityId), "失败的兑换不能留下已领标记");

        // 失败必须释放 rid：否则这个请求号被占死，客户端再也重试不了
        Integer still = jdbc.queryForObject(
                "SELECT COUNT(*) FROM idem_record WHERE player_id = ? AND rid = ?",
                Integer.class, playerId, "ex-poor");
        assertEquals(0, still, "业务失败后 rid 必须被释放");
    }

    // ------------------------------------------------------------ 幂等 / 状态

    @Test
    @Order(11)
    @DisplayName("幂等：同一个 rid 二次领奖返回同一份结果，资产不变")
    void sameRidReturnsSameResult() {
        long playerId = newInitializedPlayer();
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_EXCHANGE,
                LocalDateTime.now().minusHours(1), LocalDateTime.now().plusDays(30));
        jdbc.update("UPDATE wallet SET coin = 1000 WHERE player_id = ?", playerId);
        String rid = rid("idem");

        Map<String, Object> first = activity.claim(playerId, activityId, 1, rid);
        Map<String, Long> afterFirst = settle.walletOf(playerId);

        Map<String, Object> second = activity.claim(playerId, activityId, 1, rid);
        assertEquals(afterFirst.get("coin"), settle.walletOf(playerId).get("coin"), "同 rid 不能二次扣币");
        assertEquals(afterFirst.get("silver"), settle.walletOf(playerId).get("silver"), "同 rid 不能二次发奖");

        // 回放的是**同一份响应**：与 idem_record 里存的那份逐字节相同
        String stored = jdbc.queryForObject(
                "SELECT response FROM idem_record WHERE player_id = ? AND rid = ?",
                String.class, playerId, rid);
        assertNotNull(stored, "幂等记录里必须缓存了响应");
        assertEquals(codec.write(first), stored, "同 rid 的第二次调用必须原样回放第一次的响应");
        assertEquals(codec.write(first), codec.write(second), "同 rid 的两次响应必须一致");
    }

    @Test
    @Order(12)
    @DisplayName("活动没在进行中（state != 1）时拒绝领奖")
    void claimRejectedWhenActivityNotRunning() {
        long playerId = newInitializedPlayer();
        // 时间窗在过去 → 注册后 state = 2（已结束）
        String activityId = registerTemplate(playerId, ActivityRegistry.TYPE_ACCUMULATE,
                LocalDateTime.now().minusDays(10), LocalDateTime.now().minusDays(1));
        insertPaidOrder(playerId, 19800L);

        BizException e = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 4, rid("ended")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("未开启") || e.getMessage().contains("已结束"),
                "实际: " + e.getMessage());
    }

    @Test
    @Order(13)
    @DisplayName("活动列表：三类模板各自给出进度与可领档位")
    void listShowsEachTemplateProgress() {
        long playerId = newInitializedPlayer();
        LocalDate today = LocalDate.now(ZONE);
        String signinId = registerTemplate(playerId, ActivityRegistry.TYPE_SIGNIN,
                today.atStartOfDay(), today.plusDays(30).atStartOfDay());
        String accId = registerTemplate(playerId, ActivityRegistry.TYPE_ACCUMULATE,
                LocalDateTime.now().minusHours(1), LocalDateTime.now().plusDays(30));
        String exId = registerTemplate(playerId, ActivityRegistry.TYPE_EXCHANGE,
                LocalDateTime.now().minusHours(1), LocalDateTime.now().plusDays(30));
        insertPaidOrder(playerId, 9800L);

        Map<String, Object> list = activity.list(playerId);

        Map<String, Object> signinItem = findActivity(list, signinId);
        assertNotNull(signinItem, "签到活动必须在列表里");
        assertEquals(1, ((Number) signinItem.get("currentDay")).intValue(), "活动今天开始 → 今天是第 1 天");
        assertEquals(7, ((List<?>) signinItem.get("targets")).size(), "签到列表要给出 7 天");

        Map<String, Object> accItem = findActivity(list, accId);
        assertNotNull(accItem, "累充活动必须在列表里");
        assertEquals(9800L, ((Number) accItem.get("progress")).longValue(), "累充列表要给出现查的进度");
        assertEquals(4, ((List<?>) accItem.get("targets")).size(), "累充列表要给出 4 档");

        Map<String, Object> exItem = findActivity(list, exId);
        assertNotNull(exItem, "兑换活动必须在列表里");
        assertEquals("coin", exItem.get("currencyKey"));
        assertEquals(3, ((List<?>) exItem.get("targets")).size(), "兑换列表要给出 3 档");
    }

    // ------------------------------------------------------------ 辅助

    /** 注册一期活动实例，参数直接取内容线的模板表。 */
    private String registerTemplate(long playerId, String type, LocalDateTime start, LocalDateTime end) {
        String activityId = type + "_TEST_" + RUN + "_" + SEQ.incrementAndGet();
        registry.register(activityId, serverIdOf(playerId), type, 0, start, end,
                templates.paramsJsonOf(type));
        return activityId;
    }

    /** 从活动列表里挑出某个活动。 */
    private Map<String, Object> findActivity(Map<String, Object> list, String activityId) {
        List<?> items = (List<?>) list.get("items");
        for (Object o : items) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (activityId.equals(m.get("activityId"))) {
                return m;
            }
        }
        return null;
    }

    /** 镜像按天记录条数（activity_signin_record，兼容镜像，不是判重依据）。 */
    private int dayRecordCount(long playerId, String activityId, int day) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM activity_signin_record "
                        + "WHERE player_id = ? AND activity_id = ? AND day = ?",
                Integer.class, playerId, activityId, day);
    }

    /** 权威逐日记录条数（signin_day_record，每日任务 SIGNIN 条件的数据源）。 */
    private int signinDayRecordCount(long playerId, String signDate) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM signin_day_record WHERE player_id = ? AND sign_date = ?",
                Integer.class, playerId, signDate);
    }

    /** 某 dropId 里 itemKey 的数量和（从权威 drop.json 现解，不写死数值）。 */
    private long amountOf(String itemKey, int dropId) {
        long sum = 0;
        for (com.game.config.DropDef.Item it : sharedConfig.dropItems(dropId)) {
            if (itemKey.equals(it.key())) {
                sum += it.count();
            }
        }
        return sum;
    }

    /** 今天（运营时区，与 Wave1Time 同口径）。 */
    private static String today() {
        return LocalDate.now(ZONE).toString();
    }

    /** activity_record 的领奖位图。 */
    private int claimedMask(long playerId, String activityId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT claimed FROM activity_record WHERE player_id = ? AND activity_id = ?",
                Integer.class, playerId, activityId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    /** 有没有这一笔资产流水。 */
    private boolean hasLog(long playerId, String itemKey, long delta, String reason) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log "
                        + "WHERE player_id = ? AND item_key = ? AND delta = ? AND reason = ?",
                Integer.class, playerId, itemKey, delta, reason);
        return n != null && n > 0;
    }

    /** 造一笔已支付订单。 */
    private void insertPaidOrder(long playerId, long amountFen) {
        insertOrder(playerId, amountFen, "PAID");
    }

    /** 造一笔订单（测试专用的造数据手段，不走商业化服务）。 */
    private void insertOrder(long playerId, long amountFen, String status) {
        jdbc.update("INSERT INTO commercial_order "
                        + "(order_id, player_id, server_id, account_id, product_id, product_type, "
                        + "amount, currency, status, rewarded, paid_at) "
                        + "SELECT ?, id, server_id, account_id, 1, 'RECHARGE', ?, 'CNY', ?, 0, NOW() "
                        + "FROM player WHERE id = ?",
                "ACC-TEST-ORDER-" + RUN + "-" + SEQ.incrementAndGet(), amountFen, status, playerId);
    }

    private long serverIdOf(long playerId) {
        return jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
    }

    private static String rid(String tag) {
        return "ACT-TPL-TEST-" + tag + "-" + SEQ.incrementAndGet();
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
