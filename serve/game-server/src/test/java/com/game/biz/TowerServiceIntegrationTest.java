package com.game.biz;

import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.config.DropDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import com.game.wave1.Wave1Time;
import com.game.wave1.tower.TowerDef;
import com.game.wave1.tower.TowerService;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 试炼塔集成测试（连真库、真实配置 {@code shared-config/tower.json}）。
 *
 * <p>覆盖四件必须成立的事：<b>能打</b>（通关后层数推进、战报落库、奖励到账）、
 * <b>不能乱打</b>（非当前层 / 超层数 / 超次数被拒）、<b>重放不重复结算</b>（同一 rid 只算一次），
 * 以及<b>层表按权威表读</b>（敌人 / 奖励 / 回合上限都来自 tower.json 的行）。
 *
 * <p>走的是真实 HTTP 路径（MockMvc）：幂等在控制器层，不走控制器就测不到它。
 *
 * <p>另外覆盖波 1 对齐遗留包 D 的两件事：<b>敌人超出九宫格</b>（第 91~100 层配了 10 个
 * enemyRoles，九宫格只有 9 格——不能报错、也不能静默丢）与<b>敌方阵营统一</b>
 * （君主模板 90001~90003 的 camp=ANY，落到敌方一律按 DEMON 计，不会分裂成两个阵营组）。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
@AutoConfigureMockMvc
class TowerServiceIntegrationTest {

    /** 内容线冻结口径：试炼塔 modeId。 */
    private static final int MODE_TOWER = 21;

    /** 第 1 层在权威表里的 dropId。 */
    private static final int FLOOR_1_DROP = 9301;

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
    private SharedConfig sharedConfig;

    @Autowired
    private LineupService lineups;

    @Autowired
    private BattleSnapshotService snapshots;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ObjectMapper json;

    private static final AtomicLong SEQ = new AtomicLong();

    private static final int GRID = 9;
    private static final String MAIN = FormationService.TYPE_MAIN;

    /** 测试玩家把卡练到这个等级：塔第 1 层的敌人是 1 级，但前几层要连着打，抬到稳赢线。 */
    private static final int TEST_CARD_LEVEL = 40;

    // ------------------------------------------------------------ 正例

    @Test
    @DisplayName("塔信息：当前层 / 历史最高 / 今日次数 / 敌方战力 都是现算的；层数与 modeId 按权威表")
    void infoReturnsProgressAndEnemyPower() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);

        mvc.perform(get("/api/tower/info").header("X-Auth-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.modeId").value(MODE_TOWER))
                .andExpect(jsonPath("$.data.currentFloor").value(1))
                .andExpect(jsonPath("$.data.bestFloor").value(0))
                .andExpect(jsonPath("$.data.clearedFloors").value(0))
                .andExpect(jsonPath("$.data.dailyAttemptLimit").value(TowerService.DEFAULT_DAILY_ATTEMPT_LIMIT))
                .andExpect(jsonPath("$.data.todayAttempts").value(0))
                .andExpect(jsonPath("$.data.maxFloor").value(100))
                .andExpect(jsonPath("$.data.maxRounds").value(20))
                .andExpect(jsonPath("$.data.enemies.length()").value(2))
                .andExpect(jsonPath("$.data.enemyPowerInTable").value(120000));
    }

    @Test
    @DisplayName("打通第 1 层：层数推进、战报落库(battle_mode=21, stage_id=0)、奖励按 dropId 到账、层记录写入")
    void firstFloorClearAdvancesProgressAndStoresReport() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);
        long silverBefore = silverOf(playerId);
        long expectSilver = amountOf("silver", FLOOR_1_DROP);

        String rid = newRid("win");
        Map<String, Object> resp = challenge(token, rid, 1);

        assertEquals(0, num(resp.get("code")), "挑战应当成功，实际响应: " + resp);
        Map<String, Object> data = map(resp.get("data"));
        assertEquals("WIN", data.get("result"), "第 1 层应当打得过，实际响应: " + resp);
        assertEquals(2, num(data.get("currentFloor")), "通关后当前层应推进到第 2 层");
        assertEquals(1, num(data.get("bestFloor")), "通关后历史最高层应为第 1 层");
        assertEquals(0, num(data.get("stageId")), "非关卡玩法没有主线关卡号");
        assertEquals(MODE_TOWER, num(data.get("battleMode")), "试炼塔的战斗模式 id 是 21");
        assertRewardRows(sharedConfig.dropItems(FLOOR_1_DROP), data.get("rewards"), "奖励按 tower.json 的 dropId 解");

        // 进度表
        Map<String, Object> rec = towerRow(playerId);
        assertEquals(2, num(rec.get("cur_floor")), "tower_record.cur_floor 应推进到 2");
        assertEquals(1, num(rec.get("max_floor")), "tower_record.max_floor 应为 1");
        assertEquals(1, num(rec.get("today_attempts")), "今天挑战次数应为 1");
        assertEquals(1, num(rec.get("today_cleared")), "今天通关层数应为 1");

        // 战报：battle_mode=21（试炼塔）、stage_id=0（非关卡玩法）
        List<Map<String, Object>> reports = jdbc.queryForList(
                "SELECT battle_id, stage_id, battle_mode, result FROM battle_report WHERE player_id = ?",
                playerId);
        assertEquals(1, reports.size(), "应当只落一条战报");
        assertEquals(MODE_TOWER, num(reports.get(0).get("battle_mode")), "battle_report.battle_mode 应为 21");
        assertEquals(0, num(reports.get(0).get("stage_id")), "battle_report.stage_id 应为 0");
        assertEquals("WIN", String.valueOf(reports.get(0).get("result")));

        // 层记录
        Map<String, Object> log = floorLog(playerId, 1);
        assertNotNull(log, "tower_floor_log 应有第 1 层的记录");
        assertEquals("WIN", String.valueOf(log.get("result")));
        assertEquals("BR_" + rid, String.valueOf(log.get("battle_id")));

        // 奖励：第 1 层 dropId=9301
        assertEquals(silverBefore + expectSilver, silverOf(playerId), "通关奖励（按 dropId）应当到账");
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
    @DisplayName("层表按 tower.json 读：第 1 层 2 个敌人（80001/80003，1 级，0/1 号槽）、奖励 = dropId 9301、回合上限 20")
    void floorsComeFromAuthoritativeTable() {
        TowerService.FloorDef f1 = tower.floorOf(1);
        assertEquals(2, f1.enemies().size(), "tower.json 第 1 层 enemyRoles 有 2 个");
        assertEquals(80001, f1.enemies().get(0).roleId());
        assertEquals(80003, f1.enemies().get(1).roleId());
        assertEquals(1, f1.enemies().get(0).level(), "敌人等级取该层的 level 列");
        assertEquals(0, f1.enemies().get(0).slot(), "权威表没给站位，按顺序落 0 号槽");
        assertEquals(1, f1.enemies().get(1).slot());
        assertEquals(sharedConfig.dropItems(FLOOR_1_DROP), f1.rewards(), "第 1 层奖励 = drop 9301");
        assertEquals(20, f1.maxRounds());
        assertEquals(120000L, f1.enemyPowerInTable(), "表里的 enemyPower 原样给内容线对账");

        TowerService.FloorDef f100 = tower.floorOf(100);
        assertEquals(25, f100.maxRounds(), "第 100 层回合上限按表是 25");
        assertEquals(100, f100.enemies().get(0).level());
    }

    @Test
    @DisplayName("第 91~100 层权威表给了 10 个 enemyRoles：九宫格只放得下 9 个，截到前 9 个")
    void tenEnemyRolesAreCappedToNine() {
        TowerService.FloorDef f91 = tower.floorOf(91);
        assertEquals(9, f91.enemies().size(), "引擎 slot 上限 9");
        for (int i = 0; i < 9; i++) {
            assertEquals(i, f91.enemies().get(i).slot());
        }
    }

    @Test
    @DisplayName("表里没有的层就是没有：第 101 层 / 第 0 层都取不到，不按公式编一层")
    void floorsNotInTableAreNull() {
        assertNull(tower.floorOf(101), "塔共 100 层");
        assertNull(tower.floorOf(0));
        assertEquals(100, tower.maxFloor(), "总层数 = 表里最大的 id");
    }

    // ------------------------------------------------------------ 敌人超九宫格（包 D）

    @Test
    @DisplayName("第 91~100 层敌人超出九宫格：照样能打，上场恰好 9 个，日志里说清丢了谁")
    void overflowFloorsCanBeChallengedWithNineEnemies() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);

        ListAppender<ILoggingEvent> logs = attachTowerLogAppender();
        try {
            for (int floor : new int[]{91, 95, 100}) {
                setCurrentFloor(playerId, floor);
                String rid = newRid("overflow-" + floor);
                Map<String, Object> resp = challenge(token, rid, floor);

                assertEquals(0, num(resp.get("code")),
                        "第 " + floor + " 层不该因为敌人超格而报错，实际响应: " + resp);
                Map<String, Object> data = map(resp.get("data"));
                assertEquals(floor, num(data.get("floor")));
                assertEquals(10, num(data.get("enemyCount")),
                        "第 " + floor + " 层权威表配了 10 个敌人");
                assertTrue(Boolean.TRUE.equals(data.get("enemyTruncated")),
                        "第 " + floor + " 层应当带 enemyTruncated 标记: " + resp);

                List<Map<String, Object>> enemies = enemyUnitsOf(playerId, rid);
                assertEquals(9, enemies.size(),
                        "九宫格只能上 9 个敌人，实际战报里有 " + enemies.size() + " 个");
            }
        } finally {
            detachTowerLogAppender(logs);
        }

        // 截断必须留下 WARN：层号、配置数量、上场数量、丢掉的 roleId 一个都不能少
        List<String> warns = new ArrayList<>();
        for (ILoggingEvent e : logs.list) {
            if ("WARN".equals(e.getLevel().toString())) {
                warns.add(e.getFormattedMessage());
            }
        }
        assertFalse(warns.isEmpty(), "超格截断必须打 WARN，不能静默丢");
        assertTrue(warns.stream().anyMatch(m -> m.contains("第 91 层") && m.contains("90001")),
                "WARN 里要有层号与丢掉的 roleId（第 91 层丢的是 90001），实际: " + warns);
        assertTrue(warns.stream().anyMatch(m -> m.contains("第 100 层") && m.contains("80013")),
                "第 100 层丢的是第 10 个（80013），实际: " + warns);
    }

    @Test
    @DisplayName("塔信息：超格的层带 enemyTruncated 与 enemyCount（第 91~100 层），不超格的层不带")
    void infoMarksFloorsExceedingGridLimit() throws Exception {
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);

        String text = mvc.perform(get("/api/tower/info").header("X-Auth-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(0))
                .andReturn().getResponse().getContentAsString();
        Map<String, Object> data = map(map(json.readValue(text, Map.class)).get("data"));

        // 当前层（第 1 层）没超格
        assertEquals(2, num(data.get("enemyCount")), "当前层配了 2 个敌人");
        assertFalse(Boolean.TRUE.equals(data.get("enemyTruncated")), "当前层不该被标记");

        Map<Integer, Map<String, Object>> floors = floorRows(data.get("floors"));
        assertEquals(100, floors.size(), "塔列表应当有 100 层");

        // 第 90 层：9 个，正好放得下，不截断
        Map<String, Object> f90 = floors.get(90);
        assertNotNull(f90, "塔列表里应当有第 90 层");
        assertEquals(9, num(f90.get("enemyCount")));
        assertFalse(Boolean.TRUE.equals(f90.get("enemyTruncated")), "第 90 层不该被标记");
        assertNull(f90.get("droppedRoleIds"), "没截断就不给 droppedRoleIds");

        // 第 91~100 层：10 个，全部被标记
        for (int floor = 91; floor <= 100; floor++) {
            Map<String, Object> row = floors.get(floor);
            assertNotNull(row, "塔列表里应当有第 " + floor + " 层");
            assertEquals(10, num(row.get("enemyCount")), "第 " + floor + " 层配了 10 个敌人");
            assertTrue(Boolean.TRUE.equals(row.get("enemyTruncated")),
                    "第 " + floor + " 层应当带 enemyTruncated 标记");
            assertEquals(1, ((List<?>) row.get("droppedRoleIds")).size(),
                    "第 " + floor + " 层丢了 1 个");
        }
    }

    @Test
    @DisplayName("第 100 层：取 enemyRoles 前 9 个（重复的 roleId 原样保留、不去重），丢的是第 10 个")
    void floorHundredKeepsFirstNineRolesIncludingDuplicates() {
        TowerDef.Floor row = tower.def().rows().stream()
                .filter(x -> x.id() == 100).findFirst().orElseThrow();
        assertEquals(10, row.enemyRoles().size(), "权威表第 100 层配了 10 个敌人");
        assertEquals(2, row.enemyRoles().stream().filter(id -> id == 90001).count(),
                "表里有重复 roleId（90001 两个）：同模板多实例是设计，不是脏数据");

        TowerService.FloorDef f100 = tower.floorOf(100);
        assertEquals(9, f100.enemies().size(), "九宫格放得下 9 个");
        assertEquals(10, f100.enemyCount(), "表里配了 10 个");
        assertTrue(f100.enemyTruncated(), "第 100 层应当被标记为截断");

        // 上场的是前 9 个，顺序不变；重复的 roleId 原样保留
        for (int i = 0; i < 9; i++) {
            assertEquals(row.enemyRoles().get(i).intValue(), f100.enemies().get(i).roleId(),
                    "第 " + i + " 个上场敌人");
            assertEquals(i, f100.enemies().get(i).slot(), "第 " + i + " 个占 " + i + " 号槽");
        }
        assertEquals(6, f100.enemies().stream().map(StageDef.Monster::roleId).distinct().count(),
                "9 个单位只有 6 种 roleId —— 重复的没被去重");
        // 丢的是第 10 个
        assertEquals(List.of(row.enemyRoles().get(9)), f100.truncation().droppedRoleIds());
        assertEquals(100, f100.enemies().get(0).level(), "等级取该层的 level");
    }

    @Test
    @DisplayName("敌方阵营统一：第 100 层混编怪物与君主模板，全部落 DEMON（只有一个阵营组）")
    void enemyCampIsUnifiedForMixedLordTemplateEnemies() throws Exception {
        TowerService.FloorDef f100 = tower.floorOf(100);
        boolean hasMonster = false;
        boolean hasLordTemplate = false;
        for (StageDef.Monster m : f100.enemies()) {
            RoleDef role = sharedConfig.requireRole(m.roleId());
            hasMonster = hasMonster || role.isMonster();
            hasLordTemplate = hasLordTemplate || role.isLord();
        }
        assertTrue(hasMonster && hasLordTemplate, "第 100 层应当混编怪物（8000x）与君主模板（9000x）");

        // 口径在 LineupService.ENEMY_ANY_CAMP：敌方的 camp=ANY 一律按 DEMON 计
        StageDef stage = new StageDef(0, 0, 0, 0, 0, 0, 0, 25, 0, 0, 0, f100.enemies());
        LineupService.Side enemy = lineups.enemySide(stage);
        assertEquals(9, enemy.members().size());
        List<BattleSnapshotService.RawUnit> raws = new ArrayList<>();
        for (LineupService.Member m : enemy.members()) {
            assertEquals("DEMON", m.raw().camp(), "敌方阵营应当统一是 DEMON");
            raws.add(m.raw());
        }
        Map<String, Integer> counts = snapshots.countByCamp(raws);
        assertEquals(1, counts.size(), "敌方只应有一个阵营组，实际: " + counts);
        assertEquals(9, counts.get("DEMON"), "9 个人头全在 DEMON");

        // 端到端：真的打一场，战报里的敌方单位也应当全是 DEMON
        long playerId = newInitializedPlayer();
        String token = tokenOf(playerId);
        setCurrentFloor(playerId, 100);
        String rid = newRid("camp");
        Map<String, Object> resp = challenge(token, rid, 100);
        assertEquals(0, num(resp.get("code")), "第 100 层应当能打: " + resp);
        List<Map<String, Object>> units = enemyUnitsOf(playerId, rid);
        assertEquals(9, units.size());
        for (Map<String, Object> u : units) {
            assertEquals("DEMON", String.valueOf(u.get("camp")), "战报里的敌方阵营应当统一是 DEMON");
        }
    }

    // ------------------------------------------------------------ 辅助

    /**
     * 把玩家的当前层直接推到指定层。
     *
     * <p>塔是逐层推进的，测试没有连打 90 层的预算；进度行直接写库，
     * 只影响「能不能打这一层」，战斗与结算走的还是同一条路。
     */
    private void setCurrentFloor(long playerId, int floor) {
        jdbc.update("INSERT INTO tower_record "
                        + "(player_id, server_id, max_floor, cur_floor, period, today_cleared, today_attempts) "
                        + "SELECT id, server_id, ?, ?, ?, 0, 0 FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE max_floor = VALUES(max_floor), "
                        + "cur_floor = VALUES(cur_floor)",
                floor - 1, floor, Wave1Time.todayPeriod(), playerId);
    }

    /**
     * 某场战斗的敌方单位快照（从落库的战报里读）。
     *
     * <p>读库而不是读响应：战报是客户端回放与复盘的事实来源，
     * 战报里敌方单位有几个，就是真的上了几个。
     */
    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> enemyUnitsOf(long playerId, String rid) throws Exception {
        String text = jdbc.queryForObject(
                "SELECT report FROM battle_report WHERE battle_id = ? AND player_id = ?",
                String.class, "BR_" + rid, playerId);
        assertNotNull(text, "应当有战报落库");
        Map<String, Object> report = map(json.readValue(text, Map.class));
        List<Map<String, Object>> units = (List<Map<String, Object>>) report.get("units");
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> u : units) {
            if (num(u.get("side")) == 2) {
                out.add(u);
            }
        }
        return out;
    }

    /** 塔列表的每层摘要，按层号索引。 */
    @SuppressWarnings("unchecked")
    private static Map<Integer, Map<String, Object>> floorRows(Object floors) {
        Map<Integer, Map<String, Object>> out = new LinkedHashMap<>();
        for (Object o : (List<Object>) floors) {
            Map<String, Object> row = (Map<String, Object>) o;
            out.put(num(row.get("floor")), row);
        }
        return out;
    }

    /** 挂上日志收集器（验证超格截断确实打了 WARN）。 */
    private static ListAppender<ILoggingEvent> attachTowerLogAppender() {
        ch.qos.logback.classic.Logger logger =
                (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(TowerService.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        return appender;
    }

    /** 摘掉日志收集器（别把别的用例也卷进来）。 */
    private static void detachTowerLogAppender(ListAppender<ILoggingEvent> appender) {
        ch.qos.logback.classic.Logger logger =
                (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(TowerService.class);
        logger.detachAppender(appender);
        appender.stop();
    }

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

    /** 某个 drop 里某 key 的总量（期望值从表里取，不写死在测试里）。 */
    private long amountOf(String key, int dropId) {
        long sum = 0;
        for (DropDef.Item it : sharedConfig.dropItems(dropId)) {
            if (key.equals(it.key())) {
                sum += it.count();
            }
        }
        return sum;
    }

    /**
     * 响应里的 rewards 行与 drop 项逐项比对。
     *
     * <p>不走 HTTP 时 count 是 Long、走了 HTTP 反序列化后是 Integer，直接 equals 会因为装箱类型不同而失败；
     * 按 key + longValue 比才是"发的对不对"。
     */
    private static void assertRewardRows(List<DropDef.Item> expected, Object actual, String message) {
        List<?> rows = (List<?>) actual;
        assertEquals(expected.size(), rows.size(), message + ": " + rows);
        for (int i = 0; i < expected.size(); i++) {
            Map<?, ?> r = (Map<?, ?>) rows.get(i);
            assertEquals(expected.get(i).key(), r.get("key"), message);
            assertEquals(expected.get(i).count(), ((Number) r.get("count")).longValue(), message);
        }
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
