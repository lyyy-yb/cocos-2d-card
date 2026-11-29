package com.game.biz;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.wave1.tower.TowerService;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 试炼塔集成测试（连真库）。
 *
 * <p>覆盖四件必须成立的事：<b>能打</b>（通关后层数推进、战报落库、奖励到账）、
 * <b>不能乱打</b>（非当前层 / 超层数 / 超次数被拒）、<b>重放不重复结算</b>（同一 rid 只算一次）。
 *
 * <p>走的是真实 HTTP 路径（MockMvc）：幂等在控制器层，不走控制器就测不到它。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
@AutoConfigureMockMvc
class TowerServiceIntegrationTest {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private TowerService tower;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private FormationService formation;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ObjectMapper json;

    private static final AtomicLong SEQ = new AtomicLong();

    private static final int GRID = 9;
    private static final String MAIN = FormationService.TYPE_MAIN;

    /** 测试玩家把卡练到这个等级：塔第 1 层的敌人是 6 级，关羽级 1 打不过去。 */
    private static final int TEST_CARD_LEVEL = 40;

    // ------------------------------------------------------------ 正例

    @Test
    @DisplayName("塔信息：当前层 / 历史最高 / 今日次数 / 敌方战力 都是现算的")
    void infoReturnsProgressAndEnemyPower() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);

        mvc.perform(get("/api/tower/info").header("X-Auth-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.currentFloor").value(1))
                .andExpect(jsonPath("$.data.bestFloor").value(0))
                .andExpect(jsonPath("$.data.clearedFloors").value(0))
                .andExpect(jsonPath("$.data.dailyAttemptLimit").value(5))
                .andExpect(jsonPath("$.data.todayAttempts").value(0))
                .andExpect(jsonPath("$.data.maxFloor").value(100));
    }

    @Test
    @DisplayName("打通第 1 层：层数推进、战报落库(battle_mode=5, stage_id=0)、奖励到账、层记录写入")
    void firstFloorClearAdvancesProgressAndStoresReport() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);
        long silverBefore = silverOf(playerId);

        String rid = newRid("win");
        Map<String, Object> resp = challenge(token, rid, 1);

        assertEquals(0, num(resp.get("code")), "挑战应当成功，实际响应: " + resp);
        Map<String, Object> data = map(resp.get("data"));
        assertEquals("WIN", data.get("result"), "第 1 层应当打得过，实际响应: " + resp);
        assertEquals(2, num(data.get("currentFloor")), "通关后当前层应推进到第 2 层");
        assertEquals(1, num(data.get("bestFloor")), "通关后历史最高层应为第 1 层");
        assertEquals(0, num(data.get("stageId")), "非关卡玩法没有主线关卡号");
        assertEquals(5, num(data.get("battleMode")), "试炼塔的战斗模式 id 是 5");

        // 进度表
        Map<String, Object> rec = towerRow(playerId);
        assertEquals(2, num(rec.get("cur_floor")), "tower_record.cur_floor 应推进到 2");
        assertEquals(1, num(rec.get("max_floor")), "tower_record.max_floor 应为 1");
        assertEquals(1, num(rec.get("today_attempts")), "今天挑战次数应为 1");
        assertEquals(1, num(rec.get("today_cleared")), "今天通关层数应为 1");

        // 战报：battle_mode=5（试炼塔）、stage_id=0（非关卡玩法）
        List<Map<String, Object>> reports = jdbc.queryForList(
                "SELECT battle_id, stage_id, battle_mode, result FROM battle_report WHERE player_id = ?",
                playerId);
        assertEquals(1, reports.size(), "应当只落一条战报");
        assertEquals(5, num(reports.get(0).get("battle_mode")), "battle_report.battle_mode 应为 5");
        assertEquals(0, num(reports.get(0).get("stage_id")), "battle_report.stage_id 应为 0");
        assertEquals("WIN", String.valueOf(reports.get(0).get("result")));

        // 层记录
        Map<String, Object> log = floorLog(playerId, 1);
        assertNotNull(log, "tower_floor_log 应有第 1 层的记录");
        assertEquals("WIN", String.valueOf(log.get("result")));
        assertEquals("BR_" + rid, String.valueOf(log.get("battle_id")));

        // 奖励：第 1 层是显式层，配置里写的是 120 银两
        assertEquals(silverBefore + 120, silverOf(playerId), "通关奖励 120 银两应当到账");
    }

    @Test
    @DisplayName("同一 rid 重放只结算一次：不多扣次数、不多发奖励、不多落战报")
    void sameRidIsSettledOnlyOnce() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);
        long silverBefore = silverOf(playerId);

        String rid = newRid("replay");
        Map<String, Object> first = challenge(token, rid, 1);
        assertEquals(0, num(first.get("code")));
        long silverAfterFirst = silverOf(playerId);
        assertTrue(silverAfterFirst > silverBefore, "第一次挑战应当发奖");

        Map<String, Object> second = challenge(token, rid, 1);
        assertEquals(0, num(second.get("code")), "重放应当回放同一份结果，而不是报错");
        assertEquals("WIN", map(second.get("data")).get("result"));

        assertEquals(silverAfterFirst, silverOf(playerId), "重放不得再发一次奖励");
        assertEquals(1, num(towerRow(playerId).get("today_attempts")), "重放不得再扣一次挑战次数");
        assertEquals(2, num(towerRow(playerId).get("cur_floor")), "重放不得再推进一层");
        Integer reports = jdbc.queryForObject(
                "SELECT COUNT(*) FROM battle_report WHERE player_id = ? AND battle_id = ?",
                Integer.class, playerId, "BR_" + rid);
        assertEquals(1, reports, "同一 rid 只应落一条战报");
    }

    // ------------------------------------------------------------ 反例

    @Test
    @DisplayName("挑战非当前层被拒（且不扣次数）")
    void challengeNonCurrentFloorIsRejected() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);

        Map<String, Object> resp = challenge(token, newRid("wrong-floor"), 2);

        assertEquals(50000, num(resp.get("code")), "非当前层应被拒，实际响应: " + resp);
        assertTrue(String.valueOf(resp.get("msg")).contains("当前层"), "报错要说清是层不对: " + resp.get("msg"));
        Map<String, Object> rec = towerRow(playerId);
        assertEquals(1, num(rec.get("cur_floor")), "被拒时当前层不该变");
        assertEquals(0, num(rec.get("today_attempts")), "被拒时不该扣挑战次数");
        assertEquals(0, towerRowCount(playerId), "被拒的请求整个回滚，不该留下进度行");
    }

    @Test
    @DisplayName("楼层超过 maxFloor 被拒")
    void floorBeyondMaxIsRejected() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);

        Map<String, Object> resp = challenge(token, newRid("over-max"), 101);

        assertEquals(40001, num(resp.get("code")), "超层数应被拒，实际响应: " + resp);
        assertTrue(String.valueOf(resp.get("msg")).contains("上限"), "报错要说清是超上限: " + resp.get("msg"));
        assertEquals(0, num(towerRow(playerId).get("today_attempts")), "被拒时不该扣挑战次数");
        assertEquals(0, towerRowCount(playerId), "被拒的请求整个回滚，不该留下进度行");
    }

    @Test
    @DisplayName("每日次数用完被拒（第 6 次打不进去）")
    void dailyAttemptLimitIsEnforced() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);

        // 每一次都打当前层：赢了就往上走，输了层数不变 —— 无论哪种，次数都被消耗。
        for (int i = 0; i < 5; i++) {
            int cur = num(towerRow(playerId).get("cur_floor"));
            Map<String, Object> resp = challenge(token, newRid("limit-" + i), cur);
            assertEquals(0, num(resp.get("code")), "前 5 次应当打得进去: " + resp);
        }
        assertEquals(5, num(towerRow(playerId).get("today_attempts")), "5 次挑战应消耗 5 次次数");

        int cur = num(towerRow(playerId).get("cur_floor"));
        Map<String, Object> resp = challenge(token, newRid("limit-over"), cur);

        assertEquals(50000, num(resp.get("code")), "超次数应被拒，实际响应: " + resp);
        assertTrue(String.valueOf(resp.get("msg")).contains("次数"), "报错要说清是次数用完: " + resp.get("msg"));
        assertEquals(5, num(towerRow(playerId).get("today_attempts")), "被拒时次数不该继续涨");
    }

    @Test
    @DisplayName("没上阵时挑战被拦（阵容未就绪不该消耗次数）")
    void challengeWithoutFormationIsRejected() throws Exception {
        long playerId = newPlayer();
        String token = tokenOf(playerId);

        Map<String, Object> resp = challenge(token, newRid("no-formation"), 1);

        assertEquals(50000, num(resp.get("code")), "没阵容应被拒，实际响应: " + resp);
        assertEquals(0, num(towerRow(playerId).get("today_attempts")), "被拒时不该扣挑战次数");
        assertEquals(0, towerRowCount(playerId), "被拒的请求整个回滚，不该留下进度行");
    }

    // ------------------------------------------------------------ 配置契约

    @Test
    @DisplayName("显式层优先：第 1、2 层按 tower.json 的 floors 走")
    void explicitFloorsWin() {
        TowerService.FloorDef f1 = tower.floorOf(1);
        assertEquals(1, f1.enemies().size(), "第 1 层是显式层，只有 1 个敌人");
        assertEquals(6, f1.enemies().get(0).level(), "第 1 层敌人等级按配置是 6");
        assertEquals(1, f1.enemies().get(0).slot());
        assertEquals(10001, f1.enemies().get(0).roleId());
        assertEquals(120, f1.rewards().get(0).count(), "第 1 层奖励是 120 银两");
        assertEquals("silver", f1.rewards().get(0).key());

        TowerService.FloorDef f2 = tower.floorOf(2);
        assertEquals(2, f2.enemies().size(), "第 2 层是显式层，有 2 个敌人");
        assertEquals(8, f2.enemies().get(0).level());
        assertEquals(150, f2.rewards().get(0).count(), "第 2 层奖励是 150 银两");
    }

    @Test
    @DisplayName("没显式配的层按 pattern 公式推导（第 3 层：3 敌 / 等级 10 / 银两 180）")
    void derivedFloorFollowsPattern() {
        TowerService.FloorDef f3 = tower.floorOf(3);
        assertNotNull(f3, "第 3 层应当能按公式推导出来");
        assertEquals(3, f3.enemies().size(), "pattern.enemySlots 有 3 个槽位");
        assertEquals(1, f3.enemies().get(0).slot());
        assertEquals(4, f3.enemies().get(1).slot());
        assertEquals(7, f3.enemies().get(2).slot());
        assertEquals(10001, f3.enemies().get(0).roleId());
        assertEquals(10002, f3.enemies().get(1).roleId());
        assertEquals(10003, f3.enemies().get(2).roleId());
        // 等级 = baseLevel + (floor-1) * levelStep = 6 + 2*2 = 10
        assertEquals(10, f3.enemies().get(0).level());
        // 银两 = rewardSilverBase + (floor-1) * rewardSilverStep = 120 + 2*30 = 180
        assertEquals(1, f3.rewards().size());
        assertEquals("silver", f3.rewards().get(0).key());
        assertEquals(180, f3.rewards().get(0).count());
    }

    // ------------------------------------------------------------ 辅助

    /**
     * 造一个本次运行内唯一的 rid。
     *
     * <p>rid 必须每次请求都不同（真实客户端是 UUID v4）：{@code battle_report} 的主键
     * 是 battle_id（全局唯一，不分玩家），用固定 rid 跑第二遍时，
     * {@code ON DUPLICATE KEY UPDATE} 只会覆盖内容、不会改 player_id，
     * 于是那一行永远挂在第一次那个玩家名下。
     */
    private static String newRid(String prefix) {
        return prefix + "-" + java.util.UUID.randomUUID();
    }

    /** 打一层，返回解析后的响应体。 */
    private Map<String, Object> challenge(String token, String rid, int floor) throws Exception {
        String body = "{\"rid\":\"" + rid + "\",\"floor\":" + floor + "}";
        String text = mvc.perform(post("/api/tower/challenge")
                        .header("X-Auth-Token", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return map(json.readValue(text, Map.class));
    }

    /** 走完登录 + 初始化 + 上阵的玩家。 */
    private long newInitializedPlayer() {
        long playerId = newPlayer();
        init.init(playerId, "WARRIOR", "SHU");
        long cardUid = onlyCardOf(playerId);
        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cardUid);
        formation.save(playerId, MAIN, slots);
        // 练级：君主的等级取自链接卡，所以改一次两边都生效
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", TEST_CARD_LEVEL, playerId);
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

    private String tokenOf(long playerId) {
        String token = jdbc.queryForObject(
                "SELECT token FROM session WHERE player_id = ? ORDER BY created_at DESC, token DESC LIMIT 1",
                String.class, playerId);
        assertNotNull(token, "玩家应有有效会话");
        return token;
    }

    private long onlyCardOf(long playerId) {
        List<Long> uids = jdbc.queryForList(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid",
                Long.class, playerId);
        assertEquals(1, uids.size(), "初始化后应只有 1 张卡");
        return uids.get(0);
    }

    private long silverOf(long playerId) {
        Long v = jdbc.queryForObject("SELECT silver FROM wallet WHERE player_id = ?", Long.class, playerId);
        return v == null ? 0L : v;
    }

    /**
     * 塔进度行。
     *
     * <p>行是「第一次真的打起来」时才建的：被拒的请求整个事务回滚，不留痕。
     * 所以这里查不到行时按「还没开始」返回（最高 0 层、当前第 1 层、次数 0）。
     */
    private Map<String, Object> towerRow(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT max_floor, cur_floor, period, today_cleared, today_attempts "
                        + "FROM tower_record WHERE player_id = ?", playerId);
        if (rows.isEmpty()) {
            Map<String, Object> empty = new LinkedHashMap<>();
            empty.put("max_floor", 0);
            empty.put("cur_floor", 1);
            empty.put("today_cleared", 0);
            empty.put("today_attempts", 0);
            return empty;
        }
        assertEquals(1, rows.size(), "至多一条 tower_record");
        return rows.get(0);
    }

    /** 塔进度行数：被拒的请求不该留下行。 */
    private int towerRowCount(long playerId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM tower_record WHERE player_id = ?", Integer.class, playerId);
        return n == null ? 0 : n;
    }

    private Map<String, Object> floorLog(long playerId, int floor) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT floor, result, battle_id FROM tower_floor_log WHERE player_id = ? AND floor = ?",
                playerId, floor);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < GRID; i++) {
            slots.add(null);
        }
        return slots;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object o) {
        return (Map<String, Object>) o;
    }

    private static int num(Object o) {
        return o instanceof Number n ? n.intValue() : 0;
    }
}
