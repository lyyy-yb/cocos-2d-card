package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.wave2.activity.ActivityRegistry;
import com.game.wave2.activity.ActivityService;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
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
 * 活动框架集成测试（连真库）。
 *
 * <p>本轮落地的是<b>七日模板</b>：注册一个活动实例 → 列表能看到 → 进度现查 →
 * 领奖幂等 → 过期不补。
 *
 * <p><b>「建号后第几天」怎么测</b>：直接改 {@code player.created_at}
 * （测试专用的造时间手段——真等 7 天不现实）。改的是玩家自己的建号时间，
 * 不碰任何业务表。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class ActivityFrameworkIntegrationTest {

    @Autowired
    private ActivityService activity;

    @Autowired
    private ActivityRegistry registry;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private FormationService formation;

    @Autowired
    private SettleService settle;

    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    // ------------------------------------------------------------ 列表 / 进度

    @Test
    @DisplayName("注册一个七日活动：列表里能看到，当前第几天与 7 档状态都在")
    void registeredActivityShowsInList() {
        long playerId = newInitializedPlayer();
        String activityId = registerSevenDay(playerId);

        Map<String, Object> list = activity.list(playerId);
        Map<String, Object> item = findActivity(list, activityId);
        assertNotNull(item, "注册的活动必须出现在列表里");
        assertEquals("SEVEN_DAY", item.get("type"));
        assertEquals(1, intOf(item.get("currentDay")), "新建号当天就是第 1 天");
        assertEquals(7, intOf(item.get("maxDay")));

        List<?> targets = (List<?>) item.get("targets");
        assertEquals(7, targets.size(), "七日目标表 7 行，列表就该回 7 档");

        Map<String, Object> day1 = (Map<String, Object>) targets.get(0);
        assertEquals(1, intOf(day1.get("day")));
        assertFalse((Boolean) day1.get("claimable"), "条件没达成时不能能领");
        assertEquals(0L, ((Number) day1.get("progress")).longValue());
    }

    @Test
    @DisplayName("进度是现查的：条件达成后列表立刻变成可领")
    void progressIsQueriedLive() {
        long playerId = newInitializedPlayer();
        String activityId = registerSevenDay(playerId);

        // 第 1 档目标是 LINEUP_SIZE >= 3（阵容上阵 3 人，含君主）
        grantLineupOfThree(playerId);

        Map<String, Object> item = findActivity(activity.list(playerId), activityId);
        List<?> targets = (List<?>) item.get("targets");
        Map<String, Object> day1 = (Map<String, Object>) targets.get(0);
        assertEquals(3L, ((Number) day1.get("progress")).longValue(), "进度必须现查，不是落库的旧值");
        assertTrue((Boolean) day1.get("completed"));
        assertTrue((Boolean) day1.get("claimable"), "条件达成就该能领");
    }

    @Test
    @DisplayName("七日的进度不接受累加（进度是现查的，不另写一套）")
    void progressDeltaIsRejectedForSevenDay() {
        long playerId = newInitializedPlayer();
        String activityId = registerSevenDay(playerId);

        BizException e = assertThrows(BizException.class,
                () -> activity.progress(activityId, playerId, 1L));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("现查"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 领奖

    @Test
    @DisplayName("第 1 天目标可领：奖励到账、位图置位")
    void firstDayTargetCanBeClaimed() {
        long playerId = newInitializedPlayer();
        String activityId = registerSevenDay(playerId);
        grantLineupOfThree(playerId);
        Map<String, Long> before = settle.walletOf(playerId);

        Map<String, Object> r = activity.claim(playerId, activityId, 1, rid("c1"));
        assertEquals(Boolean.TRUE, r.get("claimed"));
        assertEquals(Boolean.FALSE, r.get("replayed"));

        // 奖励到账：seven-day.json 第 1 档 dropId=9911 = 银两 5000 + 元宝 50
        Map<String, Long> after = settle.walletOf(playerId);
        assertEquals(before.get("silver") + 5000L, after.get("silver"), "银两没到账");
        assertEquals(before.get("coin") + 50L, after.get("coin"), "元宝没到账");

        // 领奖位图：第 1 档 = 第 0 位
        Integer claimed = jdbc.queryForObject(
                "SELECT claimed FROM activity_record WHERE player_id = ? AND activity_id = ?",
                Integer.class, playerId, activityId);
        assertEquals(1, claimed, "第 1 档已领的位必须是 1");
    }

    @Test
    @DisplayName("领奖幂等：同一个 rid 两次只发一份")
    void sameRidClaimsOnlyOnce() {
        long playerId = newInitializedPlayer();
        String activityId = registerSevenDay(playerId);
        grantLineupOfThree(playerId);
        String rid = rid("same");

        activity.claim(playerId, activityId, 1, rid);
        long silverAfterFirst = settle.walletOf(playerId).get("silver");
        activity.claim(playerId, activityId, 1, rid);

        assertEquals(silverAfterFirst, settle.walletOf(playerId).get("silver"),
                "同一个 rid 重放不能二次发奖");
    }

    @Test
    @DisplayName("领奖幂等：换了 rid 再领一次也不发第二份（回放同一份结果）")
    void differentRidDoesNotGrantTwice() {
        long playerId = newInitializedPlayer();
        String activityId = registerSevenDay(playerId);
        grantLineupOfThree(playerId);

        activity.claim(playerId, activityId, 1, rid("r1"));
        long silverAfterFirst = settle.walletOf(playerId).get("silver");

        Map<String, Object> again = activity.claim(playerId, activityId, 1, rid("r2"));
        assertEquals(Boolean.TRUE, again.get("replayed"), "已领过的档位必须回放");
        assertEquals(silverAfterFirst, settle.walletOf(playerId).get("silver"),
                "换了 rid 又发了一遍奖励——这是最贵的线上事故");
    }

    // ------------------------------------------------------------ 过期不补

    @Test
    @DisplayName("过期的档位不再补发（第 3 天不能领第 1 天那档）")
    void expiredTargetIsNotGivenBack() {
        long playerId = newInitializedPlayer();
        String activityId = registerSevenDay(playerId);
        grantLineupOfThree(playerId);
        // 造时间：建号 2 天前 = 现在是第 3 天
        setCreatedAtDaysAgo(playerId, 2);

        BizException e = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 1, rid("expired")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("过期"), "实际: " + e.getMessage());

        // 列表里这一档要标成「过期未领」
        Map<String, Object> item = findActivity(activity.list(playerId), activityId);
        List<?> targets = (List<?>) item.get("targets");
        Map<String, Object> day1 = (Map<String, Object>) targets.get(0);
        assertEquals(3, intOf(item.get("currentDay")));
        assertTrue((Boolean) day1.get("expired"), "过期未领的档位必须标出来（客户端据此置灰）");
        assertFalse((Boolean) day1.get("claimable"));
    }

    @Test
    @DisplayName("第 8 天不能再领（活动已结束，未领的档位不补）")
    void dayEightCannotClaim() {
        long playerId = newInitializedPlayer();
        String activityId = registerSevenDay(playerId);
        grantLineupOfThree(playerId);
        // 造时间：建号 7 天前 = 现在是第 8 天（七日已过完）
        setCreatedAtDaysAgo(playerId, 7);

        BizException e = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 1, rid("d8")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("已结束") || e.getMessage().contains("过期"),
                "实际: " + e.getMessage());

        Map<String, Object> item = findActivity(activity.list(playerId), activityId);
        assertEquals(8, intOf(item.get("currentDay")));
    }

    @Test
    @DisplayName("没解锁的档位不能领（第 1 天不能领第 3 天那档）")
    void lockedTargetCannotBeClaimed() {
        long playerId = newInitializedPlayer();
        String activityId = registerSevenDay(playerId);
        grantLineupOfThree(playerId);

        BizException e = assertThrows(BizException.class,
                () -> activity.claim(playerId, activityId, 3, rid("locked")));
        assertEquals(ErrorCode.BIZ_ERROR, e.code(), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("尚未解锁"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 辅助

    /** 注册一个进行中的七日活动（时间窗覆盖现在），返回 activityId。 */
    private String registerSevenDay(long playerId) {
        String activityId = "SEVEN_DAY_TEST_" + SEQ.incrementAndGet();
        registry.register(activityId, serverIdOf(playerId), ActivityRegistry.TYPE_SEVEN_DAY, 1,
                LocalDateTime.now().minusHours(1), LocalDateTime.now().plusDays(7), null);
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

    /** 把玩家的建号时间往前挪若干天（造时间用）。 */
    private void setCreatedAtDaysAgo(long playerId, int days) {
        jdbc.update("UPDATE player SET created_at = ? WHERE id = ?",
                Timestamp.valueOf(LocalDateTime.now().minusDays(days)), playerId);
    }

    /**
     * 给玩家凑出「上阵 3 人」的阵容（第 1 档目标 LINEUP_SIZE >= 3）。
     *
     * <p>君主占 1 格 + 3 张<b>不同人物</b>的卡（同一人物的两个版本不能同时上阵）。
     */
    private void grantLineupOfThree(long playerId) {
        long card1 = onlyCardOf(playerId);
        long card2 = grantCard(playerId, 10002);
        long card3 = grantCard(playerId, 10003);
        List<Object> slots = empty();
        slots.set(0, card1);
        slots.set(1, card2);
        slots.set(2, card3);
        slots.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
    }

    /** 初始化赠送的那张卡。 */
    private long onlyCardOf(long playerId) {
        List<Long> uids = jdbc.queryForList(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid",
                Long.class, playerId);
        assertEquals(1, uids.size(), "初始化后应只有 1 张卡");
        return uids.get(0);
    }

    /** 再给玩家一张指定角色的卡。 */
    private long grantCard(long playerId, int roleId) {
        jdbc.update("INSERT INTO player_card (player_id, server_id, role_id) "
                + "SELECT ?, server_id, ? FROM player WHERE id = ?", playerId, roleId, playerId);
        return jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    }

    private long serverIdOf(long playerId) {
        return jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?",
                Long.class, playerId);
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        return slots;
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static String rid(String tag) {
        return "ACT-TEST-" + tag + "-" + SEQ.incrementAndGet();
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
