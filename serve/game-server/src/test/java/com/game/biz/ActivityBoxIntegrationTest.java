package com.game.biz;

import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.config.SharedConfig;
import com.game.wave1.activity.ActivityBoxController;
import com.game.wave1.activity.ActivityBoxService;
import com.game.wave1.daily.DailyTaskService;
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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 活跃度宝箱（连真库、真实配置 {@code shared-config/activity-box.json}）。
 *
 * <p><b>活跃度是「当日已领取的每日任务的 activity 之和」</b>，所以本测试先领掉两条每日任务
 * （{@code LORD_LEVEL} 与 {@code LINEUP_SIZE}，各 10 活跃度）凑到 20 活跃度，
 * 再去领第 1 档宝箱（门槛 20）。奖励按权威表的 {@code dropId} 从 drop.json 解，
 * 期望值从 {@link SharedConfig#dropItems} 取，不写死在测试里。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class ActivityBoxIntegrationTest {

    @Autowired
    private ActivityBoxService boxes;
    @Autowired
    private ActivityBoxController boxesController;
    @Autowired
    private DailyTaskService dailyTasks;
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

    /** 新玩家的登录令牌：打控制器层幂等要用同一个玩家的令牌。 */
    private String token;

    @Test
    @DisplayName("宝箱列表：5 档按表下发（门槛 + 奖励预览），新号活跃度 0、一档都不可领")
    void boxListFollowsTable() {
        long p = newPlayer();
        Map<String, Object> list = boxes.list(p);
        List<?> rows = (List<?>) list.get("boxes");
        assertEquals(5, rows.size(), "权威表 activity-box.json 有 5 档");
        assertEquals(0L, list.get("activity"), "新号一条每日任务都没领 → 活跃度 0");
        for (Object o : rows) {
            Map<?, ?> b = (Map<?, ?>) o;
            assertTrue(b.get("activity") != null && b.get("rewards") != null,
                    "每档都要带门槛与奖励预览: " + b);
            assertEquals(false, b.get("reached"), "活跃度 0，谁都没达标: " + b);
            assertEquals(false, b.get("claimed"));
            assertEquals(false, b.get("claimable"));
        }
    }

    @Test
    @DisplayName("活跃度不够：领宝箱被拒，且不发奖、不落 activity_box_record")
    void boxClaimNeedsEnoughActivity() {
        long p = newPlayer();
        long silverBefore = settle.walletOf(p).get("silver");

        BizException e = assertThrows(BizException.class, () -> boxes.claim(p, rid(), 1));
        assertTrue(e.getMessage().contains("活跃度不足"), "实际: " + e.getMessage());
        assertEquals(silverBefore, (long) settle.walletOf(p).get("silver"), "被拒的领奖不能发钱");
        assertEquals(0, (int) jdbc.queryForObject(
                "SELECT COUNT(*) FROM activity_box_record WHERE player_id = ?", Integer.class, p),
                "被拒的领奖不能留下记录");
    }

    @Test
    @DisplayName("达标可领：按 dropId 发奖 + 落 activity_box_record；换 rid 再领回放同一份结果，不再发第二次奖")
    void boxClaimPaysOncePerDay() {
        long p = newPlayer();
        assertEquals(20L, reachActivity20(p), "领两条每日任务 = 20 活跃度");

        long silverBefore = settle.walletOf(p).get("silver");
        long expect = amountOf("silver", 9701);
        Map<String, Object> r = boxes.claim(p, rid(), 1);
        assertEquals(1, r.get("boxId"));
        assertEquals(false, r.get("replayed"), "第一次领是新的");
        assertEquals(silverBefore + expect, (long) settle.walletOf(p).get("silver"), "银两按 dropId=9701 增加");
        assertEquals(1, (int) jdbc.queryForObject(
                "SELECT COUNT(*) FROM activity_box_record WHERE player_id = ? AND box_id = 1",
                Integer.class, p), "领奖必须落记录");

        // 换 rid 再领同一档：回放同一份结果，不发第二次奖
        long silverAfterFirst = settle.walletOf(p).get("silver");
        Map<String, Object> again = boxes.claim(p, rid(), 1);
        assertEquals(true, again.get("replayed"), "这一档今天已经领过 → 回放");
        assertEquals(silverAfterFirst, (long) settle.walletOf(p).get("silver"), "不能发第二次奖");
        assertEquals(1, (int) jdbc.queryForObject(
                "SELECT COUNT(*) FROM activity_box_record WHERE player_id = ?", Integer.class, p),
                "每档每日限领 1 次");

        // 门槛更高的档位：活跃度不够，仍然拒
        BizException e = assertThrows(BizException.class, () -> boxes.claim(p, rid(), 2));
        assertTrue(e.getMessage().contains("活跃度不足"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("同 rid 重放：只发一次奖，第二次回放同一份响应")
    void boxClaimSameRidReplays() {
        long p = newPlayer();
        assertEquals(20L, reachActivity20(p));
        String rid = "box-replay-" + System.nanoTime();
        long silverBefore = settle.walletOf(p).get("silver");

        ApiResponse<Map<String, Object>> first = boxesController.claim(token, Map.of("rid", rid, "boxId", 1));
        assertEquals(0, first.getCode());
        long silverAfterFirst = settle.walletOf(p).get("silver");
        assertTrue(silverAfterFirst > silverBefore, "第一次领奖要发奖");

        ApiResponse<Map<String, Object>> second = boxesController.claim(token, Map.of("rid", rid, "boxId", 1));
        assertEquals(0, second.getCode());
        assertEquals(first.getData().get("boxId"), second.getData().get("boxId"), "重放要回放同一份结果");
        assertEquals(silverAfterFirst, (long) settle.walletOf(p).get("silver"), "重放不能发第二次奖");
        assertEquals(1, (int) jdbc.queryForObject(
                "SELECT COUNT(*) FROM activity_box_record WHERE player_id = ?", Integer.class, p),
                "同 rid 只能留下一条领奖记录");
    }

    // ------------------------------------------------------------ 辅助

    /**
     * 领掉两条每日任务（{@code LORD_LEVEL} + {@code LINEUP_SIZE}），把活跃度凑到 20。
     *
     * <p>活跃度是<b>领</b>每日任务奖励时给的，所以要先把每日任务领掉。
     */
    private long reachActivity20(long playerId) {
        saveFormation(playerId);
        Map<String, Object> list = dailyTasks.list(playerId);
        for (String cond : new String[] {"LORD_LEVEL", "LINEUP_SIZE"}) {
            Map<String, Object> task = taskOfCond(list, cond);
            assertEquals(true, task.get("completed"), cond + " 应该已经完成: " + task);
            dailyTasks.claim(playerId, rid(), ((Number) task.get("id")).intValue());
        }
        return ((Number) boxes.list(playerId).get("activity")).longValue();
    }

    /** 从每日任务列表里挑出某个 cond 的第一条任务。 */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> taskOfCond(Map<String, Object> list, String cond) {
        for (Object o : (List<?>) list.get("tasks")) {
            Map<String, Object> m = (Map<String, Object>) o;
            if (cond.equals(m.get("cond"))) {
                return m;
            }
        }
        throw new AssertionError("daily-task.json 里没有 cond=" + cond + " 的任务");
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

    /** 君主 + 初始卡上阵（LINEUP_SIZE = 2）。 */
    private void saveFormation(long playerId) {
        long cardUid = jdbc.queryForObject(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid LIMIT 1",
                Long.class, playerId);
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cardUid);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
    }

    /** 走完登录 + 初始化的新玩家，同时记下它的登录令牌。 */
    private long newPlayer() {
        String phone = "18" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject("SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> login = auth.login(phone, one, false);
        long playerId = ((Number) login.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        token = String.valueOf(login.get("token"));
        return playerId;
    }

    private static String rid() {
        return "activity-box-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
