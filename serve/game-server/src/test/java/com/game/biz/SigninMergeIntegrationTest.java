package com.game.biz;

import com.game.common.BizException;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Time;
import com.game.wave1.daily.DailyPeriod;
import com.game.wave1.daily.DailyTaskProgress;
import com.game.wave1.signin.SigninService;
import com.game.wave2.activity.ActivityRegistry;
import com.game.wave2.activity.ActivityService;
import com.game.wave2.activity.ActivityTemplateConfig;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 签到合并的集成测试（连真库、真实配置）：方案 §5 第 4 条的五条负向用例。
 *
 * <p><b>合并后的架构</b>（{@code doc/contracts/wave5-signin-merge-plan.md}）：
 * 波 1 {@link SigninService} 是签到发奖的<b>唯一权威</b>，活动页的 SIGNIN
 * 只是适配层（{@code SigninTemplate} 委托到它）。这组用例守的就是合并的承诺：
 * <ol>
 *   <li>同一自然日重复领取只发一次（活动页、面板两边口径一致）；</li>
 *   <li>00:30 签到计入前一每日任务周期（05:00 口径不被合并改动）；</li>
 *   <li>补昨天只扣一次 50 coin（补签只有面板一条路，不重复扣费）；</li>
 *   <li>活动页与签到面板并行打开时状态一致；</li>
 *   <li>{@code activity_signin_record} 镜像写失败不影响发奖（镜像不是真相）。</li>
 * </ol>
 *
 * <p><b>时间怎么造</b>：签到按自然日切天（{@code Wave1Time}），每日任务按 05:00 切周期
 * （{@code DailyPeriod}，可注入时钟）。真实签到走的日期就是今天的日期；
 * 把每日任务的时钟拨到「今天 00:30」即可复现凌晨签到落在前一周期的事实——
 * 两者拼起来正是「00:30 领取：面板记今天、任务记昨天周期」。用例不 sleep、不受墙上时间影响。
 *
 * <p><b>奖励期望值</b>一律从权威表 {@code drop.json} 现解，不写死内容数值。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class SigninMergeIntegrationTest {

    private static final AtomicLong SEQ = new AtomicLong();

    /** 每次 JVM 运行的唯一后缀：活动 id 跨运行不撞（重复注册会悄悄改掉窗口与参数）。 */
    private static final String RUN = Long.toString(System.nanoTime(), 36);

    /** 运营时区：签到的「今天」按它算。 */
    private static final ZoneId ZONE = Wave1Time.ZONE;

    @Autowired
    private ActivityService activity;

    @Autowired
    private ActivityRegistry registry;

    @Autowired
    private ActivityTemplateConfig templates;

    @Autowired
    private SigninService signin;

    @Autowired
    private DailyTaskProgress progress;

    @Autowired
    private SettleService settle;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private SharedConfig sharedConfig;

    @Autowired
    private JdbcTemplate jdbc;

    /** 拨动的时钟：每日任务周期的「现在」由它给（用例 2 专用）。 */
    private MutableClock clock;

    @BeforeEach
    void installClock() {
        clock = new MutableClock();
        DailyPeriod.useClock(clock);
    }

    @AfterEach
    void restoreClock() {
        DailyPeriod.resetClock();
    }

    // ------------------------------------------------------------ 1. 同日只发一次

    @Test
    @DisplayName("同日重复领取只发一次：活动页换 rid 再领被拒，面板再签也被拒，权威与镜像都只有一条")
    void duplicateClaimSameDayGrantsOnce() {
        long p = newPlayer();
        String activityId = registerSignin(p);

        Map<String, Long> before = settle.walletOf(p);
        Map<String, Object> first = activity.claim(p, activityId, 1, rid("dup-1"));
        assertEquals(Boolean.FALSE, first.get("replayed"));
        Map<String, Long> afterFirst = settle.walletOf(p);
        assertEquals(before.get("silver") + amountOf("silver", 9901), afterFirst.get("silver"),
                "第一次领取要按第 1 档发奖");

        // 活动页换 rid 再领：被拒（合并后不再有 replayed 假成功），不二次发奖
        BizException again = assertThrows(BizException.class,
                () -> activity.claim(p, activityId, 1, rid("dup-2")));
        assertTrue(again.getMessage().contains("已经签到过"), "实际: " + again.getMessage());
        assertEquals(afterFirst, settle.walletOf(p), "被拒的领取不能动钱包");

        // 面板同一天再签：同样被拒——两套入口一个口径，这是合并的核心承诺
        BizException panel = assertThrows(BizException.class, () -> signin.claim(p, rid("dup-3")));
        assertTrue(panel.getMessage().contains("已经签到过"), "实际: " + panel.getMessage());
        assertEquals(afterFirst, settle.walletOf(p), "面板被拒也不能动钱包");

        // 权威逐日记录与镜像都只能有一条；发奖流水按 rid 去重只有一笔
        assertEquals(1, countAuthorityDayRows(p), "权威表一天只能有一条签到明细");
        assertEquals(1, countMirrorRows(p, activityId), "镜像一天只能落一条");
        assertEquals(1, countSigninRewardRids(p), "同一天只能有一笔签到发奖流水");
    }

    // ------------------------------------------------------------ 2. 00:30 与每日任务周期

    @Test
    @DisplayName("00:30 签到计入前一每日任务周期：活动页领取同样按 05:00 口径算，面板仍是自然日今天")
    void claimAtHalfPastMidnightCountsIntoPreviousDailyPeriod() {
        long p = newPlayer();
        String activityId = registerSignin(p);

        // 真实路径签到（活动页入口）；签到落库的自然日就是今天的日期
        LocalDate realToday = LocalDate.now(ZONE);
        activity.claim(p, activityId, 1, rid("midnight"));

        // 把每日任务的时钟拨到「今天 00:30」：模拟凌晨领取那一刻的周期归属
        clock.setTo(realToday.atTime(0, 30));
        assertEquals(realToday.minusDays(1).toString(), DailyPeriod.today(),
                "05:00 前每日任务仍属前一天的周期");
        assertEquals(1L, progress.of(p, "SIGNIN", 0, "SigninMergeIntegrationTest"),
                "00:30 的签到要计入前一每日任务周期（signedSince 口径不动）");

        // 面板与活动页都按自然日历：今天已签，period 是自然月（合并不改面板口径）
        Map<String, Object> st = signin.state(p);
        assertEquals(Boolean.TRUE, st.get("signedToday"));
        assertEquals(7, ((String) st.get("period")).length(), "面板 period 是自然月 yyyy-MM");

        // 活动页状态与面板一致（都显示今天已签），周期翻页后进度不重复计（按天粒度的已知边界）
        Map<String, Object> item = findSigninItem(activity.list(p), activityId);
        assertEquals(Boolean.TRUE, item.get("todayClaimed"), "活动页与面板同一天只能领一份");
        clock.setTo(realToday.atTime(12, 0));
        assertEquals(realToday.toString(), DailyPeriod.today());
        assertEquals(1L, progress.of(p, "SIGNIN", 0, "SigninMergeIntegrationTest"),
                "同一次签到（按天粒度）在当天周期里也只有这一笔");
    }

    // ------------------------------------------------------------ 3. 补昨天只扣一次

    @Test
    @DisplayName("补昨天只扣一次 50 coin：补签只有面板一条路，第二次补被拒；活动页随后只发奖不扣费")
    void makeupChargesCoinOnlyOnce() {
        long p = newPlayer();
        String activityId = registerSignin(p);

        Map<String, Long> before = settle.walletOf(p);
        Map<String, Object> mk = signin.makeup(p, rid("mk-1"));
        assertEquals(Boolean.TRUE, mk.get("makeup"));
        long coinAfterMakeup = settle.walletOf(p).get("coin");
        assertEquals(before.get("coin") - 50L + amountOf("coin", 9901), coinAfterMakeup,
                "补签扣 50 coin，第 1 档奖励里的 coin 另算");
        assertEquals(1, countMakeupCostRows(p), "补签扣费流水只能有一笔");

        // 第二次补（同一天只能补昨天，昨天已补）：拒绝，不再扣钱
        BizException again = assertThrows(BizException.class, () -> signin.makeup(p, rid("mk-2")));
        assertTrue(again.getMessage().contains("已经签过"), "实际: " + again.getMessage());
        assertEquals(coinAfterMakeup, settle.walletOf(p).get("coin"), "被拒的补签不能扣钱");
        assertEquals(1, countMakeupCostRows(p), "补签扣费流水仍然只能有一笔");

        // 活动页领取「今天这一档」（只发奖，不再扣补签费）。
        // 月界注意（2026-12-01 集成实测翻车）：补签消耗的是「昨天的周期」的档位；
        // 跨周期时今天的周期重新从第 1 档数起（面板口径：周期=自然月），
        // 所以下一个可领档位读今天的 state，不写死 2。
        int nextDay = ((Number) signin.state(p).get("cycleDay")).intValue();
        Map<String, Object> r = activity.claim(p, activityId, nextDay, rid("mk-3"));
        assertEquals(Boolean.FALSE, r.get("makeup"), "活动页领取是今天这一档，不止补签");
        assertEquals(0, ((Number) r.get("makeupCost")).intValue(), "活动页领取不扣补签费");
        assertEquals(coinAfterMakeup + amountOf("coin", 9900 + nextDay), settle.walletOf(p).get("coin"),
                "活动页领取只加第 " + nextDay + " 档奖励，不再扣 50");
        assertEquals(1, countMakeupCostRows(p), "全程补签扣费只能有一笔");
    }

    // ------------------------------------------------------------ 4. 两个入口状态一致

    @Test
    @DisplayName("活动页与签到面板并行打开状态一致：档位/已签/奖励表同源，任一入口领取两边立刻可见，同一天两边合起来只有一份")
    void activityPageAndPanelAgree() {
        long p = newPlayer();
        String activityId = registerSignin(p);

        // 新号：两边都说「第 1 档、今天没签、第 1 档可领」，奖励表同源（权威 signin.json）
        Map<String, Object> st0 = signin.state(p);
        Map<String, Object> item0 = findSigninItem(activity.list(p), activityId);
        assertEquals(st0.get("cycleDay"), item0.get("currentDay"), "两边指到的档位要一致");
        assertEquals(st0.get("signedToday"), item0.get("todayClaimed"), "两边「今天签没签」要一致");
        assertEquals(1, ((Number) st0.get("cycleDay")).intValue());
        assertEquals(Boolean.TRUE, targetOf(item0, 1).get("claimable"), "第 1 档可领");
        assertSameRewardsAsAuthority(item0);

        // 面板先签：活动页立刻看到今天已签、当前档位推进
        signin.claim(p, rid("agree-1"));
        Map<String, Object> st1 = signin.state(p);
        Map<String, Object> item1 = findSigninItem(activity.list(p), activityId);
        assertEquals(Boolean.TRUE, st1.get("signedToday"));
        assertEquals(Boolean.TRUE, item1.get("todayClaimed"), "面板签过，活动页必须显示同一天已签");
        assertEquals(2, ((Number) item1.get("currentDay")).intValue(), "当前档位推进到第 2 档");
        assertEquals(Boolean.TRUE, targetOf(item1, 1).get("claimed"), "第 1 档标已领");
        assertEquals(Boolean.FALSE, targetOf(item1, 1).get("claimable"), "已领的档不可再领");

        // 活动页同一天再领（领新的当前档）：同样被拒——面板→活动页方向也只有一个口径
        BizException page = assertThrows(BizException.class,
                () -> activity.claim(p, activityId, 2, rid("agree-2")));
        assertTrue(page.getMessage().contains("已经签到过"), "实际: " + page.getMessage());

        // 面板补昨天（新号昨天没签，可补；补签吃下一个周期档位=第 2 档）：
        // 活动页立刻看到 makeupAvailable 翻 false、signDays 与档位同步推进
        assertEquals(Boolean.TRUE, signin.state(p).get("makeupAvailable"), "前置：新号昨天没签，可补");
        assertEquals(Boolean.TRUE, item1.get("makeupAvailable"), "补签可补状态两边也要一致");
        signin.makeup(p, rid("agree-3"));
        Map<String, Object> st2 = signin.state(p);
        assertEquals(Boolean.FALSE, st2.get("makeupAvailable"), "补过后不能再补");
        // 月界注意（2026-12-01 集成实测翻车）：补签记在「昨天的周期」的行；
        // 今天的周期的 signDays/cycleDay 只含今天的签到。同周期 2/3，跨周期（每月 1 号）1/2。
        boolean samePeriod = YearMonth.from(LocalDate.now(ZONE).minusDays(1))
                .equals(YearMonth.now(ZONE));
        int signed = samePeriod ? 2 : 1;
        assertEquals(signed, ((Number) st2.get("signDays")).intValue(),
                "面板签 1 次" + (samePeriod ? " + 补签 1 次（同周期）" : "（补签记在上月周期）"));
        assertEquals(signed + 1, ((Number) st2.get("cycleDay")).intValue(), "档位随周期内签到数推进");
        Map<String, Object> item2 = findSigninItem(activity.list(p), activityId);
        assertEquals(st2.get("makeupAvailable"), item2.get("makeupAvailable"), "补签状态两边一致");
        assertEquals(st2.get("cycleDay"), item2.get("currentDay"), "两边指到的档位仍然一致");
        assertEquals(Boolean.TRUE, targetOf(item2, 1).get("claimed"), "面板签的第 1 档");
        if (samePeriod) {
            assertEquals(Boolean.TRUE, targetOf(item2, 2).get("claimed"), "补签吃掉的第 2 档");
            assertEquals(Boolean.FALSE, targetOf(item2, 2).get("claimable"), "已消耗的档不可领");
        } else {
            // 跨周期：补签吃的是上月的档，本月第 2 档未消耗；且今天已从面板签过，
            // claimable = current && !signedToday = false——第 2 档明天才开放
            assertEquals(Boolean.FALSE, targetOf(item2, 2).get("claimed"), "本月第 2 档未被补签消耗");
            assertEquals(Boolean.FALSE, targetOf(item2, 2).get("claimable"), "今天已签，第 2 档明天才开放");
        }
    }

    // ------------------------------------------------------------ 5. 镜像失败不影响发奖

    @Test
    @DisplayName("镜像写失败不影响发奖：activity_signin_record 不可用时照样发奖落账，权威状态完好")
    void mirrorFailureDoesNotBreakGrant() {
        long p = newPlayer();
        String activityId = registerSignin(p);
        String shadow = "activity_signin_record_shadow_" + RUN;

        // 把镜像表挪走：模拟镜像层故障（表不可写）
        jdbc.execute("RENAME TABLE activity_signin_record TO " + shadow);
        try {
            Map<String, Long> before = settle.walletOf(p);
            Map<String, Object> r = activity.claim(p, activityId, 1, rid("mirror"));
            // 发奖不受影响：奖励照发、权威表照写
            assertEquals(Boolean.FALSE, r.get("replayed"));
            assertEquals(before.get("silver") + amountOf("silver", 9901),
                    settle.walletOf(p).get("silver"), "镜像挂了奖励必须照发");
            assertEquals(1, countAuthorityDayRows(p), "权威逐日记录照写");
            assertEquals(Boolean.TRUE, signin.state(p).get("signedToday"), "面板状态照常");
            assertTrue(hasLog(p, "silver", amountOf("silver", 9901), SigninService.REASON_SIGNIN),
                    "发奖流水照留");
        } finally {
            jdbc.execute("RENAME TABLE " + shadow + " TO activity_signin_record");
        }

        // 镜像确实没写上（那一笔失败被吞掉）：镜像缺行不改变任何判定
        assertEquals(0, countMirrorRows(p, activityId), "失败的镜像不该留下半条记录");
        // 权威照常判重：同一天再领（镜像已经回来了）仍被拒
        BizException again = assertThrows(BizException.class,
                () -> activity.claim(p, activityId, 1, rid("mirror-2")));
        assertTrue(again.getMessage().contains("已经签到过"), "实际: " + again.getMessage());
        assertEquals(1, countAuthorityDayRows(p), "权威记录不受镜像故障影响");
    }

    // ------------------------------------------------------------ 辅助

    /** 注册一期签到活动实例，参数取内容线的模板表（与 bootstrap 注册的实例同参）。 */
    private String registerSignin(long playerId) {
        String activityId = "SIGNIN_MERGE_" + RUN + "_" + SEQ.incrementAndGet();
        registry.register(activityId, serverIdOf(playerId), ActivityRegistry.TYPE_SIGNIN, 0,
                LocalDate.now(ZONE).atStartOfDay(), LocalDate.now(ZONE).plusDays(30).atStartOfDay(),
                templates.paramsJsonOf(ActivityRegistry.TYPE_SIGNIN));
        return activityId;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> findSigninItem(Map<String, Object> list, String activityId) {
        for (Object o : (List<?>) list.get("items")) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (activityId.equals(m.get("activityId"))) {
                return m;
            }
        }
        throw new AssertionError("活动列表里没有签到活动 " + activityId);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> targetOf(Map<String, Object> item, int day) {
        for (Object o : (List<?>) item.get("targets")) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (((Number) m.get("day")).intValue() == day) {
                return m;
            }
        }
        throw new AssertionError("签到活动没有第 " + day + " 档");
    }

    /** 活动页每一档的 dropId 必须与权威表 signin.json 同源（合并后不允许第二份奖励表）。 */
    private void assertSameRewardsAsAuthority(Map<String, Object> item) {
        List<com.game.wave1.signin.SigninDef.Day> days = signin.days();
        List<?> targets = (List<?>) item.get("targets");
        assertEquals(days.size(), targets.size(), "档位数与权威表一致");
        for (int i = 0; i < days.size(); i++) {
            @SuppressWarnings("unchecked")
            Map<String, Object> t = (Map<String, Object>) targets.get(i);
            assertEquals(days.get(i).dropId(), ((Number) t.get("dropId")).intValue(),
                    "第 " + days.get(i).day() + " 档的 dropId 必须来自权威表");
            assertEquals(days.get(i).nameTerm(), ((Number) t.get("nameTerm")).intValue(),
                    "第 " + days.get(i).day() + " 档的词条必须来自权威表");
        }
    }

    /** 权威逐日记录条数（signin_day_record）。 */
    private int countAuthorityDayRows(long playerId) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM signin_day_record WHERE player_id = ?", Integer.class, playerId);
    }

    /** 镜像记录条数（activity_signin_record）。 */
    private int countMirrorRows(long playerId, String activityId) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM activity_signin_record WHERE player_id = ? AND activity_id = ?",
                Integer.class, playerId, activityId);
    }

    /** 签到发奖流水的笔数（按 rid 去重：一次发多种资源也是一笔）。 */
    private int countSigninRewardRids(long playerId) {
        return jdbc.queryForObject(
                "SELECT COUNT(DISTINCT rid) FROM asset_log WHERE player_id = ? AND reason = ?",
                Integer.class, playerId, SigninService.REASON_SIGNIN);
    }

    /** 补签扣费流水的行数（每次补签一笔 -50）。 */
    private int countMakeupCostRows(long playerId) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND reason = ?",
                Integer.class, playerId, SigninService.REASON_SIGNIN_MAKEUP_COST);
    }

    /** 有没有这一笔资产流水。 */
    private boolean hasLog(long playerId, String itemKey, long delta, String reason) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log "
                        + "WHERE player_id = ? AND item_key = ? AND delta = ? AND reason = ?",
                Integer.class, playerId, itemKey, delta, reason);
        return n != null && n > 0;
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

    private long serverIdOf(long playerId) {
        return jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
    }

    private static String rid(String tag) {
        return "SIGNIN-MERGE-" + tag + "-" + SEQ.incrementAndGet();
    }

    /** 走完登录 + 初始化的新玩家。 */
    private long newPlayer() {
        String phone = "15" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, one, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    /**
     * 可拨动的时钟（沿用 {@code SigninPeriodIntegrationTest} 的做法）：
     * 改的是时钟，不是系统时间，用例不 sleep、不受墙上时间影响。
     */
    static final class MutableClock extends Clock {

        private Instant now;

        MutableClock() {
            this.now = Instant.now();
        }

        /** 把时钟拨到运营时区的某个时刻。 */
        void setTo(LocalDateTime localDateTime) {
            this.now = localDateTime.atZone(Wave1Time.ZONE).toInstant();
        }

        @Override
        public ZoneId getZone() {
            return Wave1Time.ZONE;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
