package com.game.biz;

import com.game.common.BizException;
import com.game.wave1.achievement.AchievementService;
import com.game.wave1.daily.DailyTaskService;
import com.game.wave1.signin.SigninService;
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
 * 每日任务 + 成就（连真库、真实配置）。
 *
 * <p>进度一律现查：这里用「把玩家等级改高」制造进度，断言读到的进度与库里的真实数据一致；
 * 领奖后再断言余额与领奖记录。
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
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private SettleService settle;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    // ------------------------------------------------------------ 每日任务

    @Test
    @DisplayName("每日任务列表：进度现查——没签到时 SIGNIN 类未完成，签到后立刻可领")
    void dailyTaskProgressIsLive() {
        long p = newPlayer();
        Map<String, Object> list = dailyTasks.list(p);
        Map<String, Object> signinTask = taskOfType(list, "SIGNIN");
        assertEquals(0L, signinTask.get("progress"), "还没签到，SIGNIN 类进度是 0");
        assertEquals(false, signinTask.get("completed"));
        assertEquals(false, signinTask.get("claimable"));

        signin.claim(p, rid());

        Map<String, Object> after = dailyTasks.list(p);
        Map<String, Object> t = taskOfType(after, "SIGNIN");
        assertEquals(1L, t.get("progress"), "签到后进度现查应变成 1");
        assertEquals(true, t.get("completed"));
        assertEquals(true, t.get("claimable"));
    }

    @Test
    @DisplayName("每日任务领奖：发奖 + 余额变化 + 落 daily_task_record；同一天再领被拒")
    void dailyTaskClaimPaysOut() {
        long p = newPlayer();
        signin.claim(p, rid());
        Map<String, Object> list = dailyTasks.list(p);
        Map<String, Object> task = taskOfType(list, "SIGNIN");
        int taskId = ((Number) task.get("id")).intValue();
        long expect = amountOf((List<?>) task.get("rewards"), "silver");
        long silverBefore = settle.walletOf(p).get("silver");

        Map<String, Object> r = dailyTasks.claim(p, rid(), taskId);
        assertEquals(taskId, ((Number) r.get("taskId")).intValue());
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"), "银两要按配置增加");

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
        Map<String, Object> task = taskOfType(list, "LEVEL");
        int taskId = ((Number) task.get("id")).intValue();
        assertEquals(false, task.get("completed"), "前置条件：新号等级 1，LEVEL 类任务不该完成");

        BizException e = assertThrows(BizException.class, () -> dailyTasks.claim(p, rid(), taskId));
        assertTrue(e.getMessage().contains("尚未完成"), "实际: " + e.getMessage());
        assertEquals(0, (int) jdbc.queryForObject("SELECT COUNT(*) FROM daily_task_record WHERE player_id = ?",
                Integer.class, p), "被拒的领奖不能留下记录");
    }

    // ------------------------------------------------------------ 成就

    @Test
    @DisplayName("成就列表：LEVEL 类进度按玩家真实等级给；等级升上去后立刻可领")
    void achievementProgressFollowsRealLevel() {
        long p = newPlayer();
        Map<String, Object> list = achievements.list(p);
        Map<String, Object> lv = achievementOfType(list, "LEVEL");
        long target = ((Number) lv.get("target")).longValue();
        assertEquals(1L, lv.get("progress"), "新号等级 1，进度现查应为 1");
        assertEquals(false, lv.get("claimable"));

        jdbc.update("UPDATE player SET level = ? WHERE id = ?", target, p);
        Map<String, Object> after = achievements.list(p);
        Map<String, Object> t = achievementOfType(after, "LEVEL");
        assertEquals(target, t.get("progress"), "等级改了进度要现查跟着变");
        assertEquals(true, t.get("completed"));
        assertEquals(true, t.get("claimable"));
    }

    @Test
    @DisplayName("成就领奖：发奖 + 余额变化 + 落 achievement_record；再领被拒")
    void achievementClaimPaysOut() {
        long p = newPlayer();
        Map<String, Object> list = achievements.list(p);
        Map<String, Object> lv = achievementOfType(list, "LEVEL");
        int achievementId = ((Number) lv.get("id")).intValue();
        long target = ((Number) lv.get("target")).longValue();
        long expect = amountOf((List<?>) lv.get("rewards"), "silver");
        jdbc.update("UPDATE player SET level = ? WHERE id = ?", target, p);

        long silverBefore = settle.walletOf(p).get("silver");
        Map<String, Object> r = achievements.claim(p, rid(), achievementId);
        assertEquals(achievementId, ((Number) r.get("achievementId")).intValue());
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"), "银两要按配置增加");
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
        Map<String, Object> lv = achievementOfType(list, "LEVEL");
        int achievementId = ((Number) lv.get("id")).intValue();
        assertEquals(false, lv.get("completed"), "前置条件：新号等级 1，成就不该达成");
        long silverBefore = settle.walletOf(p).get("silver");

        BizException e = assertThrows(BizException.class, () -> achievements.claim(p, rid(), achievementId));
        assertTrue(e.getMessage().contains("尚未达成"), "实际: " + e.getMessage());
        assertEquals(silverBefore, (long) settle.walletOf(p).get("silver"), "被拒的领奖不能发钱");
        assertEquals(0, (int) jdbc.queryForObject("SELECT COUNT(*) FROM achievement_record WHERE player_id = ?",
                Integer.class, p), "被拒的领奖不能留下记录");
    }

    // ------------------------------------------------------------ 辅助

    /** 从任务列表里挑出某个进度类型的任务（不写死 id：内容线换表时测试不用改）。 */
    @SuppressWarnings("unchecked")
    private Map<String, Object> taskOfType(Map<String, Object> list, String type) {
        for (Object o : (List<?>) list.get("tasks")) {
            Map<?, ?> m = (Map<?, ?>) o;
            if (type.equals(m.get("type"))) {
                return (Map<String, Object>) m;
            }
        }
        throw new AssertionError("dailytask.json 里没有类型为 " + type + " 的任务");
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> achievementOfType(Map<String, Object> list, String type) {
        for (Object o : (List<?>) list.get("achievements")) {
            Map<?, ?> m = (Map<?, ?>) o;
            if (type.equals(m.get("type"))) {
                return (Map<String, Object>) m;
            }
        }
        throw new AssertionError("achievement.json 里没有类型为 " + type + " 的成就");
    }

    private static long amountOf(List<?> rewards, String key) {
        long sum = 0;
        for (Object o : rewards) {
            Map<?, ?> r = (Map<?, ?>) o;
            if (key.equals(r.get("key"))) {
                sum += ((Number) r.get("count")).longValue();
            }
        }
        return sum;
    }

    private long newPlayer() {
        String phone = "19" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject("SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        long playerId = ((Number) auth.login(phone, one, false).get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    private static String rid() {
        return "daily-ach-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
