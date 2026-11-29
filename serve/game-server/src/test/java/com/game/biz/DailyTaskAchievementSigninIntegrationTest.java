package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Progress;
import com.game.wave1.achievement.AchievementService;
import com.game.wave1.daily.DailyPeriod;
import com.game.wave1.daily.DailyTaskService;
import com.game.wave1.signin.SigninService;
import java.time.LocalDateTime;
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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 每日任务 + 成就（连真库、真实配置 {@code daily-task.json} / {@code achievement.json}）。
 *
 * <p>进度一律现查：这里用「把链接卡等级改高」「上阵」制造进度，断言读到的进度与库里的真实数据一致；
 * 领奖后再断言余额（按 dropId 从 drop.json 解）与领奖记录。
 *
 * <p>cond 取值以内容线权威表为准（{@code LORD_LEVEL / LINEUP_SIZE / CLEAR_STAGE / SWEEP …}），
 * 任务按 cond 从列表里挑，不写死 id——内容线换表时测试不用改。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class DailyTaskAchievementSigninIntegrationTest {

    @Autowired
    private DailyTaskService dailyTasks;
    @Autowired
    private AchievementService achievements;
    @Autowired
    private SigninService signin;
    @Autowired
    private Wave1Progress progress;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private FormationService formation;
    @Autowired
    private SettleService settle;
    @Autowired
    private SharedConfig sharedConfig;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    // ------------------------------------------------------------ 每日任务

    @Test
    @DisplayName("每日任务列表：10 条按表下发（cond/goal/activity/dropId）；进度现查——没上阵时 LINEUP_SIZE 未完成，上阵后立刻可领")
    void dailyTaskProgressIsLive() {
        long p = newPlayer();
        Map<String, Object> list = dailyTasks.list(p);
        List<?> tasks = (List<?>) list.get("tasks");
        assertEquals(10, tasks.size(), "权威表 daily-task.json 有 10 条");
        for (Object o : tasks) {
            Map<?, ?> t = (Map<?, ?>) o;
            assertTrue(t.get("cond") != null && t.get("goal") != null && t.get("activity") != null,
                    "每条都要带 cond / goal / activity: " + t);
            assertTrue(t.get("rewards") != null, "奖励按 dropId 解出来下发: " + t);
        }

        Map<String, Object> lineupTask = taskOfCond(list, "LINEUP_SIZE");
        assertEquals(0L, lineupTask.get("progress"), "还没上阵，LINEUP_SIZE 进度是 0");
        assertEquals(false, lineupTask.get("completed"));
        assertEquals(false, lineupTask.get("claimable"));

        saveFormation(p);
        jdbc.update("UPDATE player_card SET level = 5 WHERE player_id = ?", p);

        Map<String, Object> after = dailyTasks.list(p);
        Map<String, Object> t = taskOfCond(after, "LINEUP_SIZE");
        assertEquals(1L, t.get("progress"), "上阵后进度现查应变成 1");
        assertEquals(true, t.get("completed"));
        assertEquals(true, t.get("claimable"));

        // LORD_LEVEL 走链接卡等级（与主线任务同一口径）；表里这条 goal=1，进度按目标封顶后是 1
        Map<String, Object> lord = taskOfCond(after, "LORD_LEVEL");
        assertEquals(1L, ((Number) lord.get("goal")).longValue(), "daily-task.json 里 LORD_LEVEL 的目标是 1");
        assertEquals(1L, lord.get("progress"), "进度按 goal 封顶（与主线任务面板同口径）");
        assertEquals(true, lord.get("completed"));
        assertEquals(true, lord.get("claimable"));
    }

    @Test
    @DisplayName("每日任务领奖：按 dropId 发奖 + 余额变化 + 落 daily_task_record；同一天再领被拒")
    void dailyTaskClaimPaysOut() {
        long p = newPlayer();
        Map<String, Object> list = dailyTasks.list(p);
        Map<String, Object> task = taskOfCond(list, "LORD_LEVEL");
        int taskId = ((Number) task.get("id")).intValue();
        int dropId = ((Number) task.get("dropId")).intValue();
        long expect = amountOf("silver", dropId);
        long silverBefore = settle.walletOf(p).get("silver");

        Map<String, Object> r = dailyTasks.claim(p, rid(), taskId);
        assertEquals(taskId, ((Number) r.get("taskId")).intValue());
        assertEquals(task.get("activity"), r.get("activity"), "领奖响应带活跃度");
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"), "银两要按 dropId 增加");

        assertEquals(1, (int) jdbc.queryForObject("SELECT COUNT(*) FROM daily_task_record "
                + "WHERE player_id = ? AND task_id = ?", Integer.class, p, taskId), "领奖必须落记录");
        assertTrue(jdbc.queryForObject("SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND reason = ?",
                Integer.class, p, DailyTaskService.REASON_DAILY_TASK) > 0, "领奖必须留流水");

        BizException e = assertThrows(BizException.class, () -> dailyTasks.claim(p, rid(), taskId));
        assertTrue(e.getMessage().contains("已经领过"), "实际: " + e.getMessage());
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"), "重复领奖不能再发钱");
    }

    @Test
    @DisplayName("每日任务未完成领奖被拒，且不留领奖记录")
    void dailyTaskNotCompletedIsRejected() {
        long p = newPlayer();
        Map<String, Object> list = dailyTasks.list(p);
        Map<String, Object> task = taskOfCond(list, "SWEEP");
        int taskId = ((Number) task.get("id")).intValue();
        assertEquals(false, task.get("completed"), "前置条件：新号没扫荡过，SWEEP 类任务不该完成");

        BizException e = assertThrows(BizException.class, () -> dailyTasks.claim(p, rid(), taskId));
        assertTrue(e.getMessage().contains("尚未完成"), "实际: " + e.getMessage());
        assertEquals(0, (int) jdbc.queryForObject("SELECT COUNT(*) FROM daily_task_record WHERE player_id = ?",
                Integer.class, p), "被拒的领奖不能留下记录");
    }

    // ------------------------------------------------------------ 成就

    @Test
    @DisplayName("成就列表：20 条按表下发；LORD_LEVEL 进度按链接卡等级给，等级升上去后立刻可领")
    void achievementProgressFollowsRealLevel() {
        long p = newPlayer();
        Map<String, Object> list = achievements.list(p);
        List<?> rows = (List<?>) list.get("achievements");
        assertEquals(20, rows.size(), "权威表 achievement.json 有 20 条");
        for (Object o : rows) {
            Map<?, ?> a = (Map<?, ?>) o;
            assertTrue(a.get("category") != null && a.get("cond") != null && a.get("goal") != null,
                    "每条都要带 category / cond / goal: " + a);
        }

        Map<String, Object> lv = achievementOfCond(list, "LORD_LEVEL");
        long target = ((Number) lv.get("goal")).longValue();
        assertEquals(1L, lv.get("progress"), "新号链接卡 1 级，进度现查应为 1");
        assertEquals(false, lv.get("claimable"));

        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", target, p);
        Map<String, Object> after = achievements.list(p);
        Map<String, Object> t = achievementOfCond(after, "LORD_LEVEL");
        assertEquals(target, t.get("progress"), "等级改了进度要现查跟着变");
        assertEquals(true, t.get("completed"));
        assertEquals(true, t.get("claimable"));

        // CLEAR_STAGE 带 target：新号没通关 101，进度 0
        Map<String, Object> clear = achievementOfCond(after, "CLEAR_STAGE");
        assertEquals(101, ((Number) clear.get("target")).intValue(), "target 原样下发");
        assertEquals(0L, clear.get("progress"));
    }

    @Test
    @DisplayName("成就领奖：按 dropId 发奖 + 余额变化 + 落 achievement_record；再领被拒")
    void achievementClaimPaysOut() {
        long p = newPlayer();
        Map<String, Object> list = achievements.list(p);
        Map<String, Object> lv = achievementOfCond(list, "LORD_LEVEL");
        int achievementId = ((Number) lv.get("id")).intValue();
        int dropId = ((Number) lv.get("dropId")).intValue();
        long target = ((Number) lv.get("goal")).longValue();
        long expect = amountOf("silver", dropId);
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", target, p);

        long silverBefore = settle.walletOf(p).get("silver");
        Map<String, Object> r = achievements.claim(p, rid(), achievementId);
        assertEquals(achievementId, ((Number) r.get("achievementId")).intValue());
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"), "银两要按 dropId 增加");
        assertEquals(1, (int) jdbc.queryForObject("SELECT COUNT(*) FROM achievement_record "
                        + "WHERE player_id = ? AND achievement_id = ? AND claimed = 1",
                Integer.class, p, achievementId), "领奖必须落记录");
        assertTrue(jdbc.queryForObject("SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND reason = ?",
                Integer.class, p, AchievementService.REASON_ACHIEVEMENT) > 0, "领奖必须留流水");

        BizException e = assertThrows(BizException.class, () -> achievements.claim(p, rid(), achievementId));
        assertTrue(e.getMessage().contains("已经领过"), "实际: " + e.getMessage());
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"), "重复领奖不能再发钱");
    }

    @Test
    @DisplayName("成就未达成领奖被拒，且不发奖不落记录")
    void achievementNotReachedIsRejected() {
        long p = newPlayer();
        Map<String, Object> list = achievements.list(p);
        Map<String, Object> lv = achievementOfCond(list, "POWER");
        int achievementId = ((Number) lv.get("id")).intValue();
        assertEquals(false, lv.get("completed"), "前置条件：新号战力不足，成就不该达成");
        long silverBefore = settle.walletOf(p).get("silver");

        BizException e = assertThrows(BizException.class, () -> achievements.claim(p, rid(), achievementId));
        assertTrue(e.getMessage().contains("尚未达成"), "实际: " + e.getMessage());
        assertEquals(silverBefore, (long) settle.walletOf(p).get("silver"), "被拒的领奖不能发钱");
        assertEquals(0, (int) jdbc.queryForObject("SELECT COUNT(*) FROM achievement_record WHERE player_id = ?",
                Integer.class, p), "被拒的领奖不能留下记录");
    }

    // ------------------------------------------------------------ cond 映射

    @Test
    @DisplayName("CLEAR_STAGE 两种用法都按表走：每日任务 target=0 是「当日任意关卡通关次数」，target=关卡 id 是那关当天通了没有；成就是终身累计，不受影响")
    void clearStageProgressSupportsBothTargetForms() {
        long p = newPlayer();

        Map<String, Object> before = dailyTasks.list(p);
        Map<String, Object> anyStage = taskWith(before, "cond", "CLEAR_STAGE", "target", 0);
        assertEquals(3L, ((Number) anyStage.get("goal")).longValue(), "daily-task.json 第 1 行：通关任意关卡 3 次");
        assertEquals(0L, anyStage.get("progress"), "新号今天一关没通");

        // 历史累计通关（player_stage）：每日任务不认它，只认「今天」
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                + "SELECT id, server_id, 101, 1 FROM player WHERE id = ?", p);
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                + "SELECT id, server_id, 102, 1 FROM player WHERE id = ?", p);
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                + "SELECT id, server_id, 103, 2 FROM player WHERE id = ?", p);
        // 今天真打了两场（战报）
        insertBattleReport(p, 101, "WIN", 0);
        insertBattleReport(p, 102, "WIN", 0);

        Map<String, Object> after = dailyTasks.list(p);
        Map<String, Object> t = taskWith(after, "cond", "CLEAR_STAGE", "target", 0);
        assertEquals(2L, t.get("progress"), "每日任务只认今天的 2 场，历史累计 4 次不算");
        assertEquals(false, t.get("completed"), "goal=3，今天只打了 2 场 → 没完成");
        assertEquals(false, t.get("claimable"));

        Map<String, Object> al = achievements.list(p);
        Map<String, Object> a101 = achievementWith(al, "cond", "CLEAR_STAGE", "target", 101);
        assertEquals(1L, a101.get("progress"), "101 通了 → 1（成就走终身累计）");
        assertEquals(true, a101.get("claimable"));
        Map<String, Object> a203 = achievementWith(al, "cond", "CLEAR_STAGE", "target", 203);
        assertEquals(0L, a203.get("progress"), "203 没通 → 0");
    }

    @Test
    @DisplayName("每日任务进度是「当日累计」：今天打的算，前天打的不算（历史累计通关 9 次也不算数）")
    void dailyTaskProgressCountsOnlyToday() {
        long p = newPlayer();

        // 今天：101 通 1 次、102 通 2 次
        insertBattleReport(p, 101, "WIN", 0);
        insertBattleReport(p, 102, "WIN", 0);
        insertBattleReport(p, 102, "WIN", 0);
        // 前天：101 通 5 次——当日累计里不该出现
        insertBattleReport(p, 101, "WIN", 2);
        // 历史累计（终身口径的数据源）也铺上，防止有人把终身累计当成当日进度
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                + "SELECT id, server_id, 101, 9 FROM player WHERE id = ?", p);

        Map<String, Object> list = dailyTasks.list(p);

        Map<String, Object> anyStage = taskWith(list, "cond", "CLEAR_STAGE", "target", 0);
        assertEquals(3L, anyStage.get("progress"),
                "当日累计 = 今天的 3 场；前天的 5 场与历史累计 9 次都不算");

        Map<String, Object> stage101 = taskWith(list, "cond", "CLEAR_STAGE", "target", 101);
        assertEquals(1L, stage101.get("progress"),
                "101 当日只通了 1 次（历史上通了 9 次也不算数）");
    }

    @Test
    @DisplayName("每日任务 05:00 重置：04:59 还属于前一天，05:01 已经翻页（周期口径与内容线权威表一致）")
    void dailyTaskPeriodResetsAtFiveAm() {
        // 05:00 之前算前一天：这条是「凌晨 4 点打的任务不会被 5 点重置清零」的前提
        assertEquals("2026-11-28", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 4, 59)));
        assertEquals("2026-11-29", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 5, 0)));
        assertEquals("2026-11-29", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 5, 1)));
        assertEquals("2026-11-29", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 29, 23, 59)));
        assertEquals("2026-11-29", DailyPeriod.periodOf(LocalDateTime.of(2026, 11, 30, 4, 59)),
                "第二天凌晨 4 点仍属于 11-29 那个周期");

        // 接口下发的 period 与周期口径一致（跨过 5 点时前后两个取值都算通过）
        long p = newPlayer();
        String before = DailyPeriod.today();
        Map<String, Object> list = dailyTasks.list(p);
        String after = DailyPeriod.today();
        Object period = list.get("period");
        assertTrue(before.equals(period) || after.equals(period),
                "列表的 period 必须是 05:00 口径的周期标签，实际 " + period);
    }

    @Test
    @DisplayName("cond → 进度只有一份映射：表外的条件直接报 CONFIG_VERSION_MISMATCH，不静默当 0")
    void unknownCondIsRejected() {
        long p = newPlayer();
        BizException e = assertThrows(BizException.class,
                () -> progress.of(p, "TOTAL_BATTLE", 0, "achievement.json 测试"));
        assertEquals(ErrorCode.CONFIG_VERSION_MISMATCH, e.code());
        assertTrue(e.getMessage().contains("TOTAL_BATTLE"), "报错要点名是哪个条件: " + e.getMessage());
        // 内容线实际用到的全部 cond 都在支持集里
        for (String c : new String[] {"LORD_LEVEL", "POWER", "CLEAR_STAGE", "SWEEP", "GACHA_DRAWS",
                "LINEUP_SIZE", "IDLE_CLAIM", "SIGNIN"}) {
            assertTrue(Wave1Progress.CONDS.contains(c), "cond 应支持: " + c);
        }
    }

    // ------------------------------------------------------------ 辅助

    /** 从任务列表里挑出某个 cond 的第一条任务（不写死 id：内容线换表时测试不用改）。 */
    private static Map<String, Object> taskOfCond(Map<String, Object> list, String cond) {
        return taskWith(list, "cond", cond, null, null);
    }

    /** 从任务列表里挑出 cond + target 都匹配的那条（CLEAR_STAGE 两种 target 用法要分开挑）。 */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> taskWith(Map<String, Object> list, String k1, Object v1, String k2, Object v2) {
        for (Object o : (List<?>) list.get("tasks")) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (v1.equals(m.get(k1)) && (k2 == null || String.valueOf(v2).equals(String.valueOf(m.get(k2))))) {
                return m;
            }
        }
        throw new AssertionError("daily-task.json 里没有 " + k1 + "=" + v1 + (k2 == null ? "" : " " + k2 + "=" + v2) + " 的任务");
    }

    private static Map<String, Object> achievementOfCond(Map<String, Object> list, String cond) {
        return achievementWith(list, "cond", cond, null, null);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> achievementWith(Map<String, Object> list, String k1, Object v1,
                                                        String k2, Object v2) {
        for (Object o : (List<?>) list.get("achievements")) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (v1.equals(m.get(k1)) && (k2 == null || String.valueOf(v2).equals(String.valueOf(m.get(k2))))) {
                return m;
            }
        }
        throw new AssertionError("achievement.json 里没有 " + k1 + "=" + v1 + (k2 == null ? "" : " " + k2 + "=" + v2) + " 的成就");
    }

    private long amountOf(String key, int dropId) {
        long sum = 0;
        for (com.game.config.DropDef.Item it : sharedConfig.dropItems(dropId)) {
            if (key.equals(it.key())) {
                sum += it.count();
            }
        }
        return sum;
    }

    /**
     * 插一条战报（战斗流水）。
     *
     * @param daysAgo created_at 往前推几天（0 = 现在）
     */
    private void insertBattleReport(long playerId, int stageId, String result, int daysAgo) {
        jdbc.update("INSERT INTO battle_report "
                + "(battle_id, player_id, server_id, stage_id, config_version, seed, checksum, result, report, created_at) "
                + "SELECT ?, id, server_id, ?, 'test-cfg', 'seed', 'checksum', ?, '[]', TIMESTAMPADD(DAY, ?, NOW()) "
                + "FROM player WHERE id = ?",
                "battle-" + SEQ.incrementAndGet() + "-" + System.nanoTime(), stageId, result, -daysAgo, playerId);
    }

    private long newPlayer() {
        String phone = "19" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject("SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        long playerId = ((Number) auth.login(phone, one, false).get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    /** 君主 + 初始卡上阵（LINEUP_SIZE = 2）。 */
    private void saveFormation(long playerId) {
        long cardUid = jdbc.queryForObject(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid LIMIT 1",
                Long.class, playerId);
        java.util.List<Object> slots = new java.util.ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cardUid);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
    }

    private static String rid() {
        return "daily-ach-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
