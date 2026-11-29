package com.game.biz;

import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.wave1.Wave1Time;
import com.game.wave1.dungeon.DungeonController;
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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link DungeonService} 集成测试（连真库、真实配置）。
 *
 * <p>断言打在"数据真的变了 / 真的没变"上：只断言接口返回 code=0，
 * 证明不了体力扣了、次数记了、战报落了库、首通奖励只发一次。
 *
 * <p>副本的数值平衡不在这里测：这里要验的是流程（校验 → 开战 → 结算 → 记账）。
 * 所以阵容卡等级抬到 {@link #CARD_LEVEL}，让"打赢"成为确定事件，
 * 断言才能稳定地打在流程而不是概率上。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class DungeonServiceIntegrationTest {

    @Autowired
    private DungeonService dungeon;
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
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    /** 经验副本（modeId=2）。 */
    private static final int MODE_EXP = 2;
    /** 经验副本每日次数上限（见 provisional dungeon.json）。 */
    private static final int EXP_DAILY_LIMIT = 3;
    /** 经验副本第 1 层的体力开销。 */
    private static final int EXP_STAMINA_COST = 5;
    /** 经验副本第 1 层给的玩家经验。 */
    private static final long EXP_L1_EXP = 50;
    /** 经验副本第 1 层的常规奖励（银两）。首通额外再发一份，所以实际到账是 2 倍。 */
    private static final long EXP_L1_SILVER = 200;

    /** 阵容卡等级：抬到 10 让第 1 层必胜，断言打在流程上而不是数值曲线上。 */
    private static final int CARD_LEVEL = 10;

    // ------------------------------------------------------------ 正向

    @Test
    @DisplayName("新号打一次经验副本：code=0、战报落库（battle_mode=2 / stage_id=0）、次数 +1、经验与体力对账")
    void newPlayerChallengesExpDungeon() {
        TestPlayer p = readyPlayer();
        Map<String, Long> before = settle.walletOf(p.playerId());

        ApiResponse<Map<String, Object>> resp =
                controller.challenge(p.token(), body(rid(), MODE_EXP, 1));

        assertEquals(0, resp.getCode(), "业务成功必须走统一外壳的 code=0");
        Map<String, Object> data = resp.getData();
        assertEquals("WIN", data.get("result"), "第 1 层必须打得过：打不赢就没有奖励可验");
        assertEquals(2, ((Number) data.get("battleMode")).intValue());
        assertEquals(1, ((Number) data.get("level")).intValue());
        assertEquals(true, data.get("firstClear"), "第一次打这一层就是首通");
        assertEquals(EXP_L1_EXP, ((Number) data.get("expGained")).longValue());

        // 战报：非关卡玩法没有主线关卡号，stage_id=0、battle_mode=副本 id
        List<Map<String, Object>> reports = jdbc.queryForList(
                "SELECT stage_id, battle_mode, result FROM battle_report WHERE player_id = ?",
                p.playerId());
        assertEquals(1, reports.size(), "打完必须落一份战报");
        assertEquals(0, ((Number) reports.get(0).get("stage_id")).intValue());
        assertEquals(MODE_EXP, ((Number) reports.get(0).get("battle_mode")).intValue());
        assertEquals("WIN", reports.get(0).get("result"));

        // 次数与通关数
        assertEquals(1, attempts(p.playerId(), MODE_EXP));
        assertEquals(1, clears(p.playerId(), MODE_EXP));
        assertEquals(1, floorLogCount(p.playerId(), MODE_EXP, 1), "首通必须写一行楼层记录");

        // 经验：exp 不是结算资产，走 player.exp
        assertEquals(EXP_L1_EXP, expOf(p.playerId()));
        assertEquals(EXP_L1_EXP, ((Number) data.get("exp")).longValue());

        // 体力与奖励：首通 = 常规奖励 + 一份首通奖励（配置没写 firstRewards，按常规发）
        Map<String, Long> after = settle.walletOf(p.playerId());
        assertEquals(before.get("stamina") - EXP_STAMINA_COST, after.get("stamina"), "赢了才扣体力");
        assertEquals(before.get("silver") + EXP_L1_SILVER * 2, after.get("silver"),
                "首通发两份（常规 200 + 首通额外 200）");
    }

    @Test
    @DisplayName("副本面板：三种副本都在，今日已用次数与每层首通是真读库")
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
        assertTrue(ids.containsAll(List.of(2, 3, 4)), "三种副本的 modeId 都要在，实际 " + ids);

        Map<String, Object> exp = modes.get(ids.indexOf(MODE_EXP));
        assertEquals(1, ((Number) exp.get("attempts")).intValue(), "今日已用次数必须真读库");
        assertEquals(EXP_DAILY_LIMIT - 1, ((Number) exp.get("remaining")).intValue());
        assertEquals(EXP_DAILY_LIMIT, ((Number) exp.get("dailyLimit")).intValue());

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> levels = (List<Map<String, Object>>) exp.get("levels");
        assertEquals(1, levels.size(), "provisional 表里经验副本只有第 1 层");
        assertEquals(true, levels.get(0).get("firstClear"), "打过的那一层要标首通");
        assertEquals(EXP_L1_EXP, ((Number) levels.get(0).get("exp")).longValue(),
                "层要带上经验值，客户端才知道这一层给什么");
    }

    @Test
    @DisplayName("三种副本都接得上：各自落一份战报（battle_mode = 2/3/4）、各自记今日次数")
    void allThreeModesAreWired() {
        TestPlayer p = readyPlayer();
        for (int modeId : new int[] {2, 3, 4}) {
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

            // 装备副本打赢后装备要真的进背包（不是四种货币的 key 一律落 player_item）。
            // 只查装备副本：经验 / 金币副本发的是货币，不该进背包。
            // 条件断言：数值平衡由内容线定，这里只在打赢时校验发货路径，不把平衡写进测试。
            if (modeId == 4 && "WIN".equals(data.get("result"))) {
                Integer items = jdbc.queryForObject(
                        "SELECT COUNT(*) FROM player_item WHERE player_id = ? AND `count` > 0",
                        Integer.class, p.playerId());
                assertTrue(items != null && items > 0, "modeId=" + modeId + " 打赢后背包里要有东西");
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
        assertEquals(0, expOf(p.playerId()));
        assertEquals(0L, settle.walletOf(p.playerId()).get("stamina").longValue());
    }

    @Test
    @DisplayName("层号不存在被拒：不占次数、不落战报")
    void levelNotExistsIsRejected() {
        TestPlayer p = readyPlayer();

        BizException e = assertThrows(BizException.class,
                () -> dungeon.challenge(p.playerId(), MODE_EXP, 99, rid()));

        assertTrue(e.getMessage().contains("层"), "实际: " + e.getMessage());
        assertEquals(0, attempts(p.playerId(), MODE_EXP));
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
        long silverAfterFirst = settle.walletOf(p.playerId()).get("silver");

        ApiResponse<Map<String, Object>> second = controller.challenge(p.token(), body);

        assertEquals(0, second.getCode(), "重放不是失败：拿回的还是同一份结果");
        assertEquals(checksumOf(first.getData()), checksumOf(second.getData()),
                "同一 rid 必须回放同一份战报");
        assertEquals(silverAfterFirst, settle.walletOf(p.playerId()).get("silver").longValue(),
                "同一 rid 不能重复发奖");
        assertEquals(EXP_L1_EXP, expOf(p.playerId()), "同一 rid 不能重复发经验");
        assertEquals(1, attempts(p.playerId(), MODE_EXP), "同一 rid 不能重复占次数");
        assertEquals(1, reportCount(p.playerId()), "同一 rid 不能落两份战报");
    }

    // ------------------------------------------------------------ 辅助

    /** 测试玩家：id + 会话令牌。 */
    private record TestPlayer(long playerId, String token) {
    }

    /** 新号 + 合法阵容（君主 + 1 张卡），卡等级抬到必赢线。 */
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

    private long expOf(long playerId) {
        Long exp = jdbc.queryForObject("SELECT exp FROM player WHERE id = ?", Long.class, playerId);
        return exp == null ? 0L : exp;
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
