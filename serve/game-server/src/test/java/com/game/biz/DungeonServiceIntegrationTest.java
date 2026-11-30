package com.game.biz;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Config;
import com.game.wave1.Wave1Time;
import com.game.wave1.dungeon.DungeonController;
import com.game.wave1.dungeon.DungeonDef;
import com.game.wave1.dungeon.DungeonService;
import java.util.ArrayList;
import java.util.HashMap;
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
 * {@link DungeonService} 集成测试（连真库、真实配置 {@code shared-config/dungeon.json}）。
 *
 * <p>断言打在"数据真的变了 / 真的没变"上：只断言接口返回 code=0，
 * 证明不了体力扣了、次数记了、战报落了库、首通奖励只发一次。
 *
 * <p>副本的数值平衡不在这里测：这里要验的是流程（校验 → 开战 → 结算 → 记账）。
 * 所以阵容卡等级抬到 {@link #CARD_LEVEL}，让第 1 档大概率打赢，
 * 断言才能稳定地打在流程而不是数值曲线上；胜负相关的断言都做成条件断言。
 *
 * <p>期望值不再写死在测试里：奖励从 {@link SharedConfig#dropItems} 按表里的 dropId 取，
 * 内容线调数值时测试不用改；只锚定几个"契约级"的数（modeId 11/12/13、每日 3 次）。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class DungeonServiceIntegrationTest {

    @Autowired
    private DungeonService dungeon;

    /**
     * 自清理：本类用固定 battle_id 造扫荡前置行。
     *
     * <p>{@code dungeon_floor_log} 的 battle_id 是固定字面量（BR_test_sweep），
     * 不删就一直留在共享库里：既占行，也会让别的用例看到「这一档已经打过」。
     */
    @org.junit.jupiter.api.AfterEach
    void cleanup() {
        jdbc.update("DELETE FROM dungeon_floor_log WHERE battle_id = ?", "BR_test_sweep");
    }
    @Autowired
    private DungeonController controller;
    @Autowired
    private FormationService formation;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private SettleService settle;
    @Autowired
    private SharedConfig sharedConfig;
    @Autowired
    private Wave1Config wave1Config;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    /** 内容线冻结口径：11 经验 / 12 金币 / 13 装备。 */
    private static final int MODE_EXP = 11;
    private static final int MODE_COIN = 12;
    private static final int MODE_EQUIP = 13;

    /** 经验副本每日次数上限（dungeon.json type=EXP 的 dailyCount）。 */
    private static final int EXP_DAILY_LIMIT = 3;

    /** 经验副本第 1 档的体力开销 / 常规与首通 dropId（dungeon.json id=101）。 */
    private static final int EXP_T1_STAMINA = 6;
    private static final int EXP_T1_DROP = 9201;
    private static final int EXP_T1_FIRST_DROP = 9202;

    /** 阵容卡等级：抬到 10 让第 1 档大概率打赢，断言打在流程上而不是数值曲线上。 */
    private static final int CARD_LEVEL = 10;

    // ------------------------------------------------------------ 正向

    @Test
    @DisplayName("新号打一次经验副本第 1 档：code=0、战报落库（battle_mode=11 / stage_id=0）、次数 +1、体力与奖励按 dropId 对账")
    void newPlayerChallengesExpDungeon() {
        TestPlayer p = readyPlayer();
        Map<String, Long> before = settle.walletOf(p.playerId());

        ApiResponse<Map<String, Object>> resp =
                controller.challenge(p.token(), body(rid(), MODE_EXP, 1));

        assertEquals(0, resp.getCode(), "业务成功必须走统一外壳的 code=0");
        Map<String, Object> data = resp.getData();
        assertEquals(11, ((Number) data.get("battleMode")).intValue());
        assertEquals(1, ((Number) data.get("level")).intValue());
        assertEquals("EXP", data.get("type"), "type 按权威表的列下发");
        assertEquals(101, ((Number) data.get("dungeonId")).intValue(), "档位对应权威表的行 id");
        assertEquals(true, data.get("firstClear"), "第一次打这一档就是首通");

        boolean won = "WIN".equals(data.get("result"));
        assertEquals(won, data.get("firstClear"), "首通只在打赢时成立");

        // 战报：非关卡玩法没有主线关卡号，stage_id=0、battle_mode=副本 modeId
        List<Map<String, Object>> reports = jdbc.queryForList(
                "SELECT stage_id, battle_mode, result FROM battle_report WHERE player_id = ?",
                p.playerId());
        assertEquals(1, reports.size(), "打完必须落一份战报");
        assertEquals(0, ((Number) reports.get(0).get("stage_id")).intValue());
        assertEquals(MODE_EXP, ((Number) reports.get(0).get("battle_mode")).intValue());

        // 次数与通关数
        assertEquals(1, attempts(p.playerId(), MODE_EXP));
        assertEquals(won ? 1 : 0, clears(p.playerId(), MODE_EXP), "打赢才算通关");
        assertEquals(won ? 1 : 0, floorLogCount(p.playerId(), MODE_EXP, 1), "首通才写楼层记录，输了要撤掉占位");

        // 体力与奖励：全部按表里的 dropId 走（首通 = 常规 + 首通 drop，同 key 合并）
        Map<String, Long> after = settle.walletOf(p.playerId());
        if (won) {
            assertEquals(before.get("stamina") - EXP_T1_STAMINA, after.get("stamina"), "赢了才扣体力");
            assertEquals(before.get("silver") + amountOf("silver", EXP_T1_DROP, EXP_T1_FIRST_DROP),
                    after.get("silver"), "首通发常规 + 首通两份 drop");
            assertEquals(before.get("coin") + amountOf("coin", EXP_T1_DROP, EXP_T1_FIRST_DROP),
                    after.get("coin"));
        } else {
            assertEquals(before.get("stamina"), after.get("stamina"), "输了不扣体力");
            assertEquals(before.get("silver"), after.get("silver"), "输了不发奖");
        }
    }

    @Test
    @DisplayName("副本面板：三种副本（11/12/13）都在、经验副本 3 档按表、今日次数与每档首通是真读库")
    void listShowsTodayUsageAndFirstClear() {
        TestPlayer p = readyPlayer();
        dungeon.challenge(p.playerId(), MODE_EXP, 1, rid());

        Map<String, Object> list = dungeon.list(p.playerId());
        assertEquals(Wave1Time.todayPeriod(), list.get("period"));

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> modes = (List<Map<String, Object>>) list.get("modes");
        assertEquals(3, modes.size(), "经验 / 金币 / 装备三种副本都要在");
        List<Integer> ids = new ArrayList<>();
        for (Map<String, Object> m : modes) {
            ids.add(((Number) m.get("modeId")).intValue());
        }
        assertTrue(ids.containsAll(List.of(MODE_EXP, MODE_COIN, MODE_EQUIP)), "三种副本的 modeId 都要在，实际 " + ids);

        Map<String, Object> exp = modes.get(ids.indexOf(MODE_EXP));
        assertEquals("EXP", exp.get("type"));
        assertEquals(1, ((Number) exp.get("attempts")).intValue(), "今日已用次数必须真读库");
        assertEquals(EXP_DAILY_LIMIT - 1, ((Number) exp.get("remaining")).intValue());
        assertEquals(EXP_DAILY_LIMIT, ((Number) exp.get("dailyLimit")).intValue());

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> levels = (List<Map<String, Object>>) exp.get("levels");
        assertEquals(3, levels.size(), "权威表里经验副本有 3 档（id 101/102/103）");
        Map<String, Object> t1 = levels.get(0);
        assertEquals(1, ((Number) t1.get("level")).intValue(), "档位号从 1 起");
        assertEquals(101, ((Number) t1.get("id")).intValue());
        assertEquals(EXP_T1_STAMINA, ((Number) t1.get("staminaCost")).intValue(), "体力逐档配置");
        assertEquals(true, t1.get("firstClear"), "打赢过的那一档要标首通");
        assertEquals(rows(sharedConfig.dropItems(EXP_T1_DROP)), t1.get("rewards"), "常规奖励按 dropId 解");
        assertEquals(rows(sharedConfig.dropItems(EXP_T1_FIRST_DROP)), t1.get("firstRewards"), "首通奖励按 firstDropId 解");
        assertEquals(9, ((Number) levels.get(1).get("staminaCost")).intValue(), "第 2 档体力按表是 9");
        assertNotNull(t1.get("enemyPowerCalc"), "真实敌方战力要现算下发");
    }

    @Test
    @DisplayName("三种副本都接得上：各自落一份战报（battle_mode = 11/12/13）、各自记今日次数、奖励按各自 dropId 对账")
    void allThreeModesAreWired() {
        TestPlayer p = readyPlayer();
        for (int modeId : new int[] {MODE_EXP, MODE_COIN, MODE_EQUIP}) {
            Map<String, Long> before = settle.walletOf(p.playerId());
            ApiResponse<Map<String, Object>> resp =
                    controller.challenge(p.token(), body(rid(), modeId, 1));

            assertEquals(0, resp.getCode(), "modeId=" + modeId + " 必须能开打");
            Map<String, Object> data = resp.getData();
            assertEquals(modeId, ((Number) data.get("battleMode")).intValue());
            assertEquals(1, attempts(p.playerId(), modeId), "modeId=" + modeId + " 的次数要各记各的");
            List<Map<String, Object>> reports = jdbc.queryForList(
                    "SELECT battle_mode FROM battle_report WHERE player_id = ? AND battle_mode = ?",
                    p.playerId(), modeId);
            assertEquals(1, reports.size(), "modeId=" + modeId + " 必须落一份自己的战报");

            // 数值平衡由内容线定：打赢就按 dropId 对账（常规 + 首通），打输什么都不发。
            int drop = dropIdsOf(modeId, 1)[0];
            int firstDrop = dropIdsOf(modeId, 1)[1];
            Map<String, Long> after = settle.walletOf(p.playerId());
            if ("WIN".equals(data.get("result"))) {
                assertEquals(before.get("silver") + amountOf("silver", drop, firstDrop), after.get("silver"),
                        "modeId=" + modeId + " 打赢发常规 + 首通 drop");
            } else {
                assertEquals(before.get("silver"), after.get("silver"), "modeId=" + modeId + " 打输不发奖");
                assertEquals(List.of(), data.get("rewards"), "打输时奖励清单必须清空");
            }
        }
    }

    // ------------------------------------------------------------ 负例

    @Test
    @DisplayName("每日次数用完被拒：被拒的请求不占次数、也不发奖")
    void dailyLimitExceededIsRejected() {
        TestPlayer p = readyPlayer();
        for (int i = 0; i < EXP_DAILY_LIMIT; i++) {
            dungeon.challenge(p.playerId(), MODE_EXP, 1, rid());
        }
        long silverBefore = settle.walletOf(p.playerId()).get("silver");

        BizException e = assertThrows(BizException.class,
                () -> dungeon.challenge(p.playerId(), MODE_EXP, 1, rid()));

        assertTrue(e.getMessage().contains("次数"), "实际: " + e.getMessage());
        assertEquals(EXP_DAILY_LIMIT, attempts(p.playerId(), MODE_EXP), "被拒的请求不该占次数");
        assertEquals(silverBefore, settle.walletOf(p.playerId()).get("silver"), "被拒不该发奖");
    }

    @Test
    @DisplayName("体力不足被拒：什么都不变（不扣体力、不占次数、不落战报）")
    void notEnoughStaminaIsRejected() {
        TestPlayer p = readyPlayer();
        jdbc.update("UPDATE wallet SET stamina = 0 WHERE player_id = ?", p.playerId());

        BizException e = assertThrows(BizException.class,
                () -> dungeon.challenge(p.playerId(), MODE_EXP, 1, rid()));

        assertTrue(e.getMessage().contains("体力不足"), "实际: " + e.getMessage());
        assertEquals(0, attempts(p.playerId(), MODE_EXP));
        assertEquals(0, reportCount(p.playerId()));
        assertEquals(0L, settle.walletOf(p.playerId()).get("stamina").longValue());
    }

    @Test
    @DisplayName("档位号不存在被拒：不占次数、不落战报")
    void levelNotExistsIsRejected() {
        TestPlayer p = readyPlayer();

        BizException e = assertThrows(BizException.class,
                () -> dungeon.challenge(p.playerId(), MODE_EXP, 99, rid()));

        assertTrue(e.getMessage().contains("档位"), "实际: " + e.getMessage());
        assertEquals(0, attempts(p.playerId(), MODE_EXP));
        assertEquals(0, reportCount(p.playerId()));
    }

    @Test
    @DisplayName("塔 / 世界 Boss 的 modeId 不能从副本口子进来")
    void nonDungeonModeIdIsRejected() {
        TestPlayer p = readyPlayer();
        for (int modeId : new int[] {21, 31, 2}) {
            BizException e = assertThrows(BizException.class,
                    () -> dungeon.challenge(p.playerId(), modeId, 1, rid()));
            assertTrue(e.getMessage().contains("副本不存在"), "modeId=" + modeId + " 实际: " + e.getMessage());
        }
        assertEquals(0, reportCount(p.playerId()));
    }

    @Test
    @DisplayName("同一 rid 重放：只结算一次——同一份战报、不重复发奖、不重复占次数")
    void sameRidReplayDoesNotDoubleReward() {
        TestPlayer p = readyPlayer();
        String rid = rid();
        Map<String, Object> body = body(rid, MODE_EXP, 1);

        ApiResponse<Map<String, Object>> first = controller.challenge(p.token(), body);
        assertEquals(0, first.getCode());
        Map<String, Long> afterFirst = settle.walletOf(p.playerId());

        ApiResponse<Map<String, Object>> second = controller.challenge(p.token(), body);

        assertEquals(0, second.getCode(), "重放不是失败：拿回的还是同一份结果");
        assertEquals(checksumOf(first.getData()), checksumOf(second.getData()),
                "同一 rid 必须回放同一份战报");
        assertEquals(afterFirst, settle.walletOf(p.playerId()), "同一 rid 不能重复发奖 / 扣体力");
        assertEquals(1, attempts(p.playerId(), MODE_EXP), "同一 rid 不能重复占次数");
        assertEquals(1, reportCount(p.playerId()), "同一 rid 不能落两份战报");
    }

    // ------------------------------------------------------------ 等级门槛

    @Test
    @DisplayName("等级不足：挑战被拒（FEATURE_LOCKED），不占次数、不扣体力、不落战报")
    void challengeBelowUnlockLevelIsRejected() {
        TestPlayer p = readyPlayer();
        // 经验副本第 2 档的门槛取自权威表，不写死数字（内容线改表时测试不用改）。
        int unlockLevel = tierOf(MODE_EXP, 2).unlockLevel();
        int playerLevel = lordLevel(p.playerId());
        assertTrue(playerLevel < unlockLevel, "本用例的前提：玩家 " + playerLevel
                + " 级 < 门槛 " + unlockLevel + " 级");

        BizException e = assertThrows(BizException.class,
                () -> dungeon.challenge(p.playerId(), MODE_EXP, 2, rid()));

        assertEquals(ErrorCode.FEATURE_LOCKED, e.code(),
                "等级不足要用 FEATURE_LOCKED，客户端据此把按钮置灰");
        assertTrue(e.getMessage().contains("需要 " + unlockLevel + " 级"), "实际: " + e.getMessage());
        assertEquals(0, attempts(p.playerId(), MODE_EXP), "被拒的请求不该占次数");
        assertEquals(0, reportCount(p.playerId()), "被拒的请求不该落战报");
        assertEquals(0, floorLogCount(p.playerId(), MODE_EXP, 2), "被拒的请求不该占首通");
    }

    // ------------------------------------------------------------ 扫荡

    @Test
    @DisplayName("扫荡成功：体力一次扣齐、掉落一次发齐、attempts 按次数增加、不落战报")
    void sweepSettlesInOneBatch() {
        TestPlayer p = readyPlayer();
        int dungeonId = tierOf(MODE_EXP, 1).id();
        int dropId = dropIdsOf(MODE_EXP, 1)[0];
        jdbc.update("UPDATE wallet SET stamina = 60 WHERE player_id = ?", p.playerId());
        markCleared(p.playerId(), MODE_EXP, 1);

        Map<String, Long> before = settle.walletOf(p.playerId());
        int times = 2;

        ApiResponse<Map<String, Object>> resp =
                controller.sweep(p.token(), sweepBody(rid(), dungeonId, times));

        assertEquals(0, resp.getCode(), "业务成功必须走统一外壳的 code=0");
        Map<String, Object> data = resp.getData();
        assertEquals(dungeonId, ((Number) data.get("dungeonId")).intValue());
        assertEquals(times, ((Number) data.get("times")).intValue());

        Map<String, Long> after = settle.walletOf(p.playerId());
        assertEquals(before.get("stamina") - EXP_T1_STAMINA * times, after.get("stamina"),
                "体力要一次扣齐（不是扣一次）");
        assertEquals(before.get("silver") + amountOf("silver", dropId) * times, after.get("silver"),
                "掉落要一次发齐，且只发常规 drop——首通 drop 不发（首通奖励通关时才有）");

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rewards = (List<Map<String, Object>>) data.get("rewards");
        assertEquals(List.of(Map.of("key", "silver", "count", amountOf("silver", dropId) * times)), rewards,
                "响应里的奖励清单也要一次发齐");

        assertEquals(times, attempts(p.playerId(), MODE_EXP), "扫荡次数照扣：按次数增加");
        assertEquals(0, reportCount(p.playerId()), "扫荡不产生战报");
    }

    @Test
    @DisplayName("扫荡次数超出今日上限被拒：不扣体力、不占次数、不发奖")
    void sweepBeyondDailyCountIsRejected() {
        TestPlayer p = readyPlayer();
        int dungeonId = tierOf(MODE_EXP, 1).id();
        jdbc.update("UPDATE wallet SET stamina = 60 WHERE player_id = ?", p.playerId());
        markCleared(p.playerId(), MODE_EXP, 1);
        // 今日已用 2 次（上限 3），再扫 2 次就超了。
        jdbc.update("INSERT INTO dungeon_record (player_id, server_id, mode_id, period, attempts, clears) "
                + "SELECT id, server_id, ?, ?, 2, 2 FROM player WHERE id = ?",
                MODE_EXP, Wave1Time.todayPeriod(), p.playerId());
        Map<String, Long> before = settle.walletOf(p.playerId());

        BizException e = assertThrows(BizException.class,
                () -> dungeon.sweep(p.playerId(), dungeonId, 2, rid()));

        assertTrue(e.getMessage().contains("次数"), "实际: " + e.getMessage());
        assertEquals(2, attempts(p.playerId(), MODE_EXP), "被拒不占次数");
        assertEquals(before.get("stamina"), settle.walletOf(p.playerId()).get("stamina"), "被拒不扣体力");
        assertEquals(before.get("silver"), settle.walletOf(p.playerId()).get("silver"), "被拒不发奖");
    }

    @Test
    @DisplayName("扫荡体力不足被拒：不扣体力、不占次数、不发奖")
    void sweepWithoutEnoughStaminaIsRejected() {
        TestPlayer p = readyPlayer();
        int dungeonId = tierOf(MODE_EXP, 1).id();
        markCleared(p.playerId(), MODE_EXP, 1);
        jdbc.update("UPDATE wallet SET stamina = 0 WHERE player_id = ?", p.playerId());

        BizException e = assertThrows(BizException.class,
                () -> dungeon.sweep(p.playerId(), dungeonId, 2, rid()));

        assertTrue(e.getMessage().contains("体力不足"), "实际: " + e.getMessage());
        assertEquals(0, attempts(p.playerId(), MODE_EXP), "被拒不占次数");
        assertEquals(0L, settle.walletOf(p.playerId()).get("stamina").longValue());
    }

    @Test
    @DisplayName("没通关过就扫荡：被拒（先去打一次），不扣体力、不占次数、不发奖")
    void sweepBeforeFirstClearIsRejected() {
        TestPlayer p = readyPlayer();
        int dungeonId = tierOf(MODE_EXP, 1).id();
        Map<String, Long> before = settle.walletOf(p.playerId());

        BizException e = assertThrows(BizException.class,
                () -> dungeon.sweep(p.playerId(), dungeonId, 1, rid()));

        assertTrue(e.getMessage().contains("先去打一次"), "实际: " + e.getMessage());
        assertEquals(0, attempts(p.playerId(), MODE_EXP), "被拒不占次数");
        assertEquals(before.get("stamina"), settle.walletOf(p.playerId()).get("stamina"), "被拒不扣体力");
        assertEquals(before.get("silver"), settle.walletOf(p.playerId()).get("silver"), "被拒不发奖");
        assertEquals(0, reportCount(p.playerId()));
    }

    @Test
    @DisplayName("同一 rid 重放扫荡：只结算一次——不重复扣体力、不重复发奖、不重复占次数")
    void sweepSameRidReplayDoesNotDoubleReward() {
        TestPlayer p = readyPlayer();
        int dungeonId = tierOf(MODE_EXP, 1).id();
        jdbc.update("UPDATE wallet SET stamina = 60 WHERE player_id = ?", p.playerId());
        markCleared(p.playerId(), MODE_EXP, 1);

        String rid = rid();
        Map<String, Object> body = sweepBody(rid, dungeonId, 2);

        ApiResponse<Map<String, Object>> first = controller.sweep(p.token(), body);
        assertEquals(0, first.getCode());
        Map<String, Long> afterFirst = settle.walletOf(p.playerId());

        ApiResponse<Map<String, Object>> second = controller.sweep(p.token(), body);

        assertEquals(0, second.getCode(), "重放不是失败：拿回的还是同一份结果");
        assertEquals(afterFirst, settle.walletOf(p.playerId()), "同一 rid 不能重复扣体力 / 重复发奖");
        assertEquals(2, attempts(p.playerId(), MODE_EXP), "同一 rid 不能重复占次数");
        assertEquals(0, reportCount(p.playerId()));
    }

    // ------------------------------------------------------------ 面板与配置契约

    @Test
    @DisplayName("副本面板：下发「是否已解锁 + 差几级」，并把已配经验的档位标出来")
    void listCarriesUnlockAndExpFlags() {
        TestPlayer p = readyPlayer();
        int playerLevel = lordLevel(p.playerId());

        Map<String, Object> list = dungeon.list(p.playerId());
        assertEquals(playerLevel, ((Number) list.get("playerLevel")).intValue(), "面板要下发玩家等级");

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> modes = (List<Map<String, Object>>) list.get("modes");
        Map<String, Object> exp = modes.stream()
                .filter(m -> ((Number) m.get("modeId")).intValue() == MODE_EXP)
                .findFirst().orElseThrow();
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> levels = (List<Map<String, Object>>) exp.get("levels");

        Map<String, Object> t1 = levels.get(0);
        Map<String, Object> t2 = levels.get(1);
        assertEquals(true, t1.get("unlocked"), "等级够的档位要标已解锁");
        assertEquals(0, ((Number) t1.get("levelGap")).intValue(), "已解锁就不差级");
        assertEquals(false, t2.get("unlocked"), "等级不够的档位要标未解锁");
        assertEquals(tierOf(MODE_EXP, 2).unlockLevel() - playerLevel,
                ((Number) t2.get("levelGap")).intValue(), "要下发差几级，客户端据此显示灰按钮");

        // exp：波 2b 起权威表已配经验（101=300）→ 面板回读表值且不再标「未配经验」。
        // 这里随内容表从「验证缺口」改为「验证闭合」，业务实现未动。
        assertEquals(300L, ((Number) t1.get("exp")).longValue());
        assertEquals(true, t1.get("expConfigured"));
        assertFalse(t1.containsKey("expNote"));
    }

    @Test
    @DisplayName("DungeonDef：exp 是可选字段——表里没写按 0，写了按值取")
    void expFieldIsOptional() throws Exception {
        ObjectMapper json = new ObjectMapper();
        DungeonDef withoutExp = json.readValue(
                "{\"rows\":[{\"id\":101,\"type\":\"EXP\",\"unlockLevel\":5,\"stamina\":6}]}",
                DungeonDef.class);
        assertEquals(0L, withoutExp.rows().get(0).exp(), "表里没写 exp 时按 0（= 不发经验）");

        DungeonDef withExp = json.readValue(
                "{\"rows\":[{\"id\":101,\"type\":\"EXP\",\"unlockLevel\":5,\"stamina\":6,\"exp\":250}]}",
                DungeonDef.class);
        assertEquals(250L, withExp.rows().get(0).exp(), "表里写了 exp 就按值取");
    }

    // ------------------------------------------------------------ 辅助

    /** 测试玩家：id + 会话令牌。 */
    private record TestPlayer(long playerId, String token) {
    }

    /** 新号 + 合法阵容（君主 + 1 张卡），卡等级抬到大概率赢线。 */
    private TestPlayer readyPlayer() {
        TestPlayer p = newPlayer();
        long cardUid = jdbc.queryForObject(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid LIMIT 1",
                Long.class, p.playerId());
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", CARD_LEVEL, p.playerId());
        List<Object> slots = empty();
        slots.set(1, cardUid);
        slots.set(4, FormationService.LORD_MARK);
        formation.save(p.playerId(), FormationService.TYPE_MAIN, slots);
        return p;
    }

    /** 走完登录 + 初始化的新玩家。 */
    private TestPlayer newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, one, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return new TestPlayer(playerId, String.valueOf(r.get("token")));
    }

    private static Map<String, Object> body(String rid, int modeId, int level) {
        Map<String, Object> body = new HashMap<>();
        body.put("rid", rid);
        body.put("modeId", modeId);
        body.put("level", level);
        return body;
    }

    private static String checksumOf(Map<String, Object> data) {
        @SuppressWarnings("unchecked")
        Map<String, Object> report = (Map<String, Object>) data.get("report");
        return String.valueOf(report.get("checksum"));
    }

    /** 某副本第 n 档在权威表里的 {dropId, firstDropId}：按 modeId 找 type，再按 id 升序取第 n 行。 */
    private int[] dropIdsOf(int modeId, int level) {
        DungeonDef.Row tier = tierOf(modeId, level);
        return new int[] {tier.dropId(), tier.firstDropId()};
    }

    /** 直接读权威表（与服务同一读取器）：modeId → type，再按 id 升序取第 n 档。 */
    private DungeonDef.Row tierOf(int modeId, int level) {
        List<DungeonDef.Row> tiers = new ArrayList<>();
        for (DungeonDef.Row r : wave1Config.read("dungeon", DungeonDef.class).rows()) {
            if (r.modeId() == modeId) {
                tiers.add(r);
            }
        }
        tiers.sort(java.util.Comparator.comparingInt(DungeonDef.Row::id));
        return tiers.get(level - 1);
    }

    /** 某几个 drop 里某 key 的总量。 */
    private long amountOf(String key, int... dropIds) {
        long sum = 0;
        for (int id : dropIds) {
            for (DropDef.Item it : sharedConfig.dropItems(id)) {
                if (key.equals(it.key())) {
                    sum += it.count();
                }
            }
        }
        return sum;
    }

    private static List<Map<String, Object>> rows(List<DropDef.Item> items) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (DropDef.Item it : items) {
            out.add(Map.of("key", it.key(), "count", it.count()));
        }
        return out;
    }

    /**
     * 今日已挑战次数。
     *
     * <p>用 queryForList 而不是 queryForObject：查不到行时后者抛
     * EmptyResultDataAccessException（"expected 1, actual 0"），而"今天还没打过"
     * 恰恰是最常见的正常状态，不该以异常的形式出现。
     */
    private int attempts(long playerId, int modeId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT attempts FROM dungeon_record WHERE player_id = ? AND mode_id = ? AND period = ?",
                Integer.class, playerId, modeId, Wave1Time.todayPeriod());
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    private int clears(long playerId, int modeId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT clears FROM dungeon_record WHERE player_id = ? AND mode_id = ? AND period = ?",
                Integer.class, playerId, modeId, Wave1Time.todayPeriod());
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    private int floorLogCount(long playerId, int modeId, int level) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM dungeon_floor_log WHERE player_id = ? AND mode_id = ? AND level = ?",
                Integer.class, playerId, modeId, level);
        return n == null ? 0 : n;
    }

    private int reportCount(long playerId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM battle_report WHERE player_id = ?", Integer.class, playerId);
        return n == null ? 0 : n;
    }

    /**
     * 把某一档标成「已通关」：直接写首通行。
     *
     * <p>扫荡的前置就是"这一档打过"，这里把前置造出来，断言才不会挂在数值平衡上
     * （第 1 档今天能不能打赢是内容线的事，扫荡的账不该跟着它一起飘）。
     */
    private void markCleared(long playerId, int modeId, int level) {
        jdbc.update("INSERT IGNORE INTO dungeon_floor_log (player_id, server_id, mode_id, level, battle_id) "
                + "SELECT id, server_id, ?, ?, 'BR_test_sweep' FROM player WHERE id = ?",
                modeId, level, playerId);
    }

    /** 扫荡请求体：{rid, dungeonId, times}。 */
    private static Map<String, Object> sweepBody(String rid, int dungeonId, int times) {
        Map<String, Object> body = new HashMap<>();
        body.put("rid", rid);
        body.put("dungeonId", dungeonId);
        body.put("times", times);
        return body;
    }

    /** 君主等级（= 链接卡等级，与 TaskService 的 LORD_LEVEL 同一条口径）。 */
    private int lordLevel(long playerId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT COALESCE(MAX(c.level), 0) FROM player_lord l "
                        + "JOIN player_card c ON c.card_uid = l.linked_card_uid WHERE l.player_id = ?",
                Integer.class, playerId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        return slots;
    }

    private static String rid() {
        return "t-dungeon-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
