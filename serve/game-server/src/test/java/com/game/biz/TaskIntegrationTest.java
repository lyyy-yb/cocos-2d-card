package com.game.biz;

import com.game.common.BizException;
import com.game.config.SharedConfig;
import com.game.config.TaskDef;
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
 * 主线任务（连真库、真实配置）：链式推进、未完成不能领、不能重领、每种条件都按现状算进度。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class TaskIntegrationTest {

    @Autowired
    private TaskService tasks;
    @Autowired
    private IdleService idle;
    @Autowired
    private BattleService battle;
    @Autowired
    private GachaService gacha;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private SettleService settle;
    @Autowired
    private SharedConfig config;
    @Autowired
    private FormationService formation;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    @Test
    @DisplayName("主线链：第一个任务是通关第 1 关；没完成不能领，完成后领一次发奖并出现下一个，不能重领")
    void chain() {
        long p = newPlayer();
        Map<String, Object> m = tasks.main(p);
        assertEquals(1001, m.get("taskId"));
        assertEquals(false, m.get("completed"));
        assertThrows(BizException.class, () -> tasks.claimMain(p, rid()), "没完成不能领");

        clear(p, 101);
        assertEquals(true, tasks.main(p).get("completed"));
        Map<String, Long> before = settle.walletOf(p);
        Map<String, Object> r = tasks.claimMain(p, rid());
        assertEquals(before.get("coin") + 50, (long) settle.walletOf(p).get("coin"));
        assertEquals(before.get("silver") + 1000, (long) settle.walletOf(p).get("silver"));
        assertEquals(1002, ((Map<?, ?>) r.get("next")).get("taskId"), "领完出现下一个");
        assertTrue(jdbc.queryForObject("SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND reason = ?",
                Integer.class, p, SettleService.REASON_TASK) > 0, "领奖必须留流水");

        // 下一个任务（通关第 3 关）没完成，不能把上一个再领一次
        assertThrows(BizException.class, () -> tasks.claimMain(p, rid()));
    }

    @Test
    @DisplayName("链全部领完：allDone，再领拒绝")
    void allDone() {
        long p = newPlayer();
        for (TaskDef t : config.mainTasks()) {
            jdbc.update("INSERT INTO task_record (player_id, task_id, server_id, rid) "
                    + "SELECT id, ?, server_id, 'seed' FROM player WHERE id = ?", t.id(), p);
        }
        assertEquals(true, tasks.main(p).get("allDone"));
        assertThrows(BizException.class, () -> tasks.claimMain(p, rid()));
    }

    @Test
    @DisplayName("每种条件都按现状算：君主等级、累计招募、上阵人数、挂机领取次数、扫荡次数、战力")
    void conditions() {
        long p = newPlayer();
        assertEquals(1, progress(p, TaskDef.LORD_LEVEL));
        jdbc.update("UPDATE player_card c JOIN player_lord l ON c.card_uid = l.linked_card_uid "
                + "SET c.level = 7 WHERE l.player_id = ?", p);
        assertEquals(7, progress(p, TaskDef.LORD_LEVEL), "君主等级实时取自链接卡");

        assertEquals(0, progress(p, TaskDef.GACHA_DRAWS));
        clear(p, 203); // 招募、快速挂机都在第一道墙之后开放
        gacha.draw(p, 1, 1, rid());
        assertEquals(1, progress(p, TaskDef.GACHA_DRAWS));

        clear(p, 101);
        clear(p, 201); // 扫荡开放
        assertEquals(0, progress(p, TaskDef.IDLE_CLAIM));
        idle.quick(p, rid());
        idle.quick(p, rid());
        assertEquals(2, progress(p, TaskDef.IDLE_CLAIM), "按请求计次，不按流水行数");

        assertEquals(0, progress(p, TaskDef.SWEEP));
        battle.sweep(p, 101, 3, rid());
        assertEquals(1, progress(p, TaskDef.SWEEP), "一次扫荡 3 遍算一次操作");

        long linked = jdbc.queryForObject("SELECT linked_card_uid FROM player_lord WHERE player_id = ?", Long.class, p);
        java.util.List<Object> slots = new java.util.ArrayList<>(java.util.Collections.nCopies(9, null));
        slots.set(1, linked);
        slots.set(4, FormationService.LORD_MARK);
        formation.save(p, FormationService.TYPE_MAIN, slots);
        jdbc.update("UPDATE player SET power = 0 WHERE id = ?", p); // 库里是旧值
        assertTrue(progress(p, TaskDef.POWER) > 0, "战力按当前阵容现算，不读库里的旧值");
    }

    // ------------------------------------------------------------ 辅助

    private long progress(long p, String cond) {
        TaskDef t = config.mainTasks().stream().filter(x -> x.cond().equals(cond)).findFirst().orElseThrow();
        return tasks.progress(p, t);
    }

    private void clear(long p, int stageId) {
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                + "SELECT id, server_id, ?, 1 FROM player WHERE id = ?", stageId, p);
    }

    private long newPlayer() {
        String phone = "14" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer server = jdbc.queryForObject("SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        long playerId = ((Number) auth.login(phone, server, false).get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    private static String rid() {
        return "t-task-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
