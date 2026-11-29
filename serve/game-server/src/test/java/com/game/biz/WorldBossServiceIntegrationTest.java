package com.game.biz;

import com.game.common.BizException;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Time;
import com.game.wave1.worldboss.WorldBossService;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link WorldBossService} 集成测试（连真库、真实配置 {@code shared-config/world-boss.json}）。
 *
 * <p>覆盖四件事：<b>正例</b>（打一次，伤害入账、战报落库、排行能查到自己、
 * Boss 的显式 hp/atk/def 真的落到了战报里的敌方单位上）、
 * <b>次数超限被拒</b>、<b>Boss 不存在被拒</b>、<b>同一个 rid 重放只累计一次伤害</b>。
 *
 * <p>用专用测试服（{@link #TEST_SERVER_ID}）：全服排行只回前 20，
 * 玩家都挤在同一个正式服上跑几轮之后，前 20 会被历史玩家占满，断言就会随机失败。
 * 专用服 + 断言前清掉同服其它玩家的世界 Boss 明细，这条断言才是确定的。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class WorldBossServiceIntegrationTest {

    /** 专用测试服 id。seq 拉大，避免被其它测试的 {@code ORDER BY seq LIMIT 1} 选中。 */
    private static final int TEST_SERVER_ID = 9001;

    /** 内容线冻结口径：世界 Boss modeId。 */
    private static final int MODE_WORLD_BOSS = 31;

    /** 配置文件里的 Boss id 与它的参战 dropId（world-boss.json id=1）。 */
    private static final int BOSS_ID = 1;
    private static final int PARTICIPATE_DROP = 9506;

    /** 测试玩家把卡练到这个等级：Boss 30 级、速度随等级涨，卡不练上去就先手不了、伤害为 0。 */
    private static final int TEST_CARD_LEVEL = 40;

    private static final AtomicLong SEQ = new AtomicLong();

    @Autowired
    private WorldBossService worldBoss;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private FormationService formation;

    @Autowired
    private SharedConfig sharedConfig;

    @Autowired
    private JdbcTemplate jdbc;

    // ------------------------------------------------------------ 正例

    @Test
    @DisplayName("挑战一次世界 Boss：战报落库(battle_mode=31)、Boss 显式 hp/atk/def 落到敌方单位、伤害入账、排行能查到自己")
    void challengeOnce() {
        long playerId = newInitializedPlayer();
        saveMainFormation(playerId);

        Map<String, Object> data = worldBoss.challenge(playerId, newRid(), BOSS_ID);

        long damage = longOf(data.get("damage"));
        assertTrue(damage > 0, "伤害必须大于 0，实际 " + damage);
        assertEquals(MODE_WORLD_BOSS, intOf(data.get("battleMode")), "战斗模式应是世界 Boss（31）");
        assertEquals(0, intOf(data.get("stageId")), "非关卡玩法的 stage_id 记 0");

        // 战报落库：battle_mode=31（世界 Boss）、stage_id=0
        @SuppressWarnings("unchecked")
        Map<String, Object> report = (Map<String, Object>) data.get("report");
        assertNotNull(report, "响应里必须带回战报，客户端要靠它播放");
        String battleId = String.valueOf(report.get("battleId"));
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT battle_mode, stage_id FROM battle_report WHERE battle_id = ?", battleId);
        assertEquals(MODE_WORLD_BOSS, intOf(row.get("battle_mode")));
        assertEquals(0, intOf(row.get("stage_id")));

        // 敌方单位快照：权威表显式给的 hp / atk / def 必须原样落到 Boss 身上，
        // 而不是 role×level 算出来的几千血——那是「战报里 1.2 亿血、引擎里 1.5 万血」的分叉。
        Map<String, Object> bossUnit = enemyUnitOf(report);
        assertEquals(120000000L, longOf(bossUnit.get("maxHp")), "Boss hp 取 world-boss.json 的 hp 列");
        assertEquals(80000L, longOf(bossUnit.get("atk")), "Boss atk 取 world-boss.json 的 atk 列");
        assertEquals(4, intOf(bossUnit.get("slot")), "Boss 站九宫格正中");
        // 波 1.5 内容线裁决：boss 用真怪物 80011，不再拿君主模板 90001 当怪。
        assertEquals(80011, intOf(bossUnit.get("cardId")), "roleId 只决定卡（阵营 / 技能 / 速度）");

        // 明细表：一行，伤害与响应一致
        List<Map<String, Object>> battles = jdbc.queryForList(
                "SELECT damage FROM world_boss_battle WHERE player_id = ? AND boss_id = ? AND period = ?",
                playerId, BOSS_ID, period());
        assertEquals(1, battles.size(), "一次挑战应只留一行明细");
        assertEquals(damage, longOf(battles.get(0).get("damage")));

        // 累计表：本周累计伤害与明细一致，次数 1
        Map<String, Object> rec = jdbc.queryForMap(
                "SELECT damage, attempts, best_damage FROM world_boss_record "
                        + "WHERE player_id = ? AND boss_id = ? AND period = ?",
                playerId, BOSS_ID, period());
        assertEquals(damage, longOf(rec.get("damage")));
        assertEquals(1, intOf(rec.get("attempts")));
        assertEquals(damage, longOf(rec.get("best_damage")));

        // 排行：能查到自己。
        // 排行只回前 20，历史玩家跑几轮就能把前 20 占满，断言就会随机失败。
        // 这里只清"比自己早建号的玩家"（= 历史轮次留下的），
        // 不碰本轮其它用例的记录——用 player_id 比较而不是"不是我自己的"，
        // 后者会把本轮先跑的用例的明细也删掉，断言就依赖用例执行顺序了。
        jdbc.update("DELETE FROM world_boss_battle WHERE server_id = ? AND player_id < ?",
                TEST_SERVER_ID, playerId);
        Map<String, Object> list = worldBoss.list(playerId, null);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> ranking = (List<Map<String, Object>>) list.get("ranking");
        assertNotNull(ranking, "列表接口必须带排行");
        assertTrue(ranking.stream().anyMatch(r -> longOf(r.get("playerId")) == playerId),
                "排行里应有自己的记录，实际 " + ranking);

        // 列表接口里自己的本周进度 + 权威表字段
        Map<String, Object> boss = bossOf(list, BOSS_ID);
        assertEquals(1, intOf(boss.get("attempts")));
        assertEquals(damage, longOf(boss.get("damage")));
        assertEquals(intOf(boss.get("weeklyAttempts")) - 1, intOf(boss.get("remainingAttempts")));
        assertEquals(3, intOf(boss.get("weeklyAttempts")), "每周次数按表");
        assertEquals(18301, intOf(boss.get("nameTerm")), "名字只给词条 id");
        assertEquals(List.of(1, 3, 5), boss.get("openDays"), "开放日原样下发");
        assertEquals(2, ((List<?>) boss.get("bossPhases")).size(), "Boss 阶段按表下发");
        assertEquals(MODE_WORLD_BOSS, intOf(boss.get("modeId")));
        assertEquals(30, intOf(boss.get("maxRounds")));
        assertEquals(5, ((List<?>) boss.get("rankRewards")).size(), "排名奖励 5 档");
    }

    // ------------------------------------------------------------ 负例

    @Test
    @DisplayName("本周次数用完后再挑战被拒，且次数不多扣")
    void weeklyAttemptsExceededIsRejected() {
        long playerId = newInitializedPlayer();
        saveMainFormation(playerId);

        int max = weeklyAttemptsOf(worldBoss.list(playerId, null));
        assertTrue(max > 0, "配置里必须有每周次数");

        for (int i = 0; i < max; i++) {
            assertNotNull(worldBoss.challenge(playerId, newRid(), BOSS_ID), "第 " + (i + 1) + " 次应成功");
        }

        BizException e = assertThrows(BizException.class,
                () -> worldBoss.challenge(playerId, newRid(), BOSS_ID));
        assertTrue(e.getMessage().contains("次数"), "实际: " + e.getMessage());

        Map<String, Object> rec = jdbc.queryForMap(
                "SELECT attempts FROM world_boss_record WHERE player_id = ? AND boss_id = ? AND period = ?",
                playerId, BOSS_ID, period());
        assertEquals(max, intOf(rec.get("attempts")), "被拒的那次不该把次数扣掉");
        Integer rows = jdbc.queryForObject(
                "SELECT COUNT(*) FROM world_boss_battle WHERE player_id = ? AND boss_id = ?",
                Integer.class, playerId, BOSS_ID);
        assertEquals(max, rows, "被拒的那次不该留下明细");
    }

    @Test
    @DisplayName("Boss 不存在被拒，且不占次数、不留明细")
    void unknownBossIsRejected() {
        long playerId = newInitializedPlayer();
        saveMainFormation(playerId);

        BizException e = assertThrows(BizException.class,
                () -> worldBoss.challenge(playerId, newRid(), 9999));
        assertTrue(e.getMessage().contains("不存在"), "实际: " + e.getMessage());

        Integer rows = jdbc.queryForObject(
                "SELECT COUNT(*) FROM world_boss_battle WHERE player_id = ?", Integer.class, playerId);
        assertEquals(0, rows, "被拒的挑战不该留下明细");
        Integer recs = jdbc.queryForObject(
                "SELECT COUNT(*) FROM world_boss_record WHERE player_id = ?", Integer.class, playerId);
        assertEquals(0, recs, "被拒的挑战不该占掉次数");
    }

    @Test
    @DisplayName("同一个 rid 重放：伤害只累计一次，参战奖励（participateDropId）也只发一次")
    void sameRidReplaysWithoutDoubleCounting() {
        long playerId = newInitializedPlayer();
        saveMainFormation(playerId);
        long silverBefore = longOf(jdbc.queryForObject(
                "SELECT silver FROM wallet WHERE player_id = ?", Long.class, playerId));
        long expectSilver = amountOf("silver", PARTICIPATE_DROP);

        String rid = newRid();
        Map<String, Object> first = worldBoss.challenge(playerId, rid, BOSS_ID);
        Map<String, Object> replay = worldBoss.challenge(playerId, rid, BOSS_ID);

        assertEquals(longOf(first.get("damage")), longOf(replay.get("damage")),
                "重放必须回放同一份结果");
        assertEquals(rows(sharedConfig.dropItems(PARTICIPATE_DROP)), first.get("rewards"),
                "参战奖励按 participateDropId 解，不论胜负都发");

        Integer battles = jdbc.queryForObject(
                "SELECT COUNT(*) FROM world_boss_battle WHERE player_id = ? AND boss_id = ?",
                Integer.class, playerId, BOSS_ID);
        assertEquals(1, battles, "重放不该多写一行明细");

        Map<String, Object> rec = jdbc.queryForMap(
                "SELECT damage, attempts FROM world_boss_record "
                        + "WHERE player_id = ? AND boss_id = ? AND period = ?",
                playerId, BOSS_ID, period());
        assertEquals(longOf(first.get("damage")), longOf(rec.get("damage")),
                "重放不该重复累计伤害");
        assertEquals(1, intOf(rec.get("attempts")), "重放不该重复扣次数");

        long silverAfter = longOf(jdbc.queryForObject(
                "SELECT silver FROM wallet WHERE player_id = ?", Long.class, playerId));
        assertEquals(silverBefore + expectSilver, silverAfter, "重放不该重复发奖");
    }

    // ------------------------------------------------------------ 辅助

    /** 走完登录 + 初始化的新玩家（落在专用测试服上）。 */
    private long newInitializedPlayer() {
        ensureTestServer();
        String phone = "19" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Map<String, Object> r = auth.login(phone, TEST_SERVER_ID, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    /** 专用测试服：不存在就建一条。seq 拉大，别被别的测试当成首选服。 */
    private void ensureTestServer() {
        jdbc.update("INSERT IGNORE INTO server (id, name, status, recommend, open_at, seq) "
                + "VALUES (?, ?, 0, 0, NOW(), ?)", TEST_SERVER_ID, "世界Boss集成测试服", 9999);
    }

    /** 存一套合法阵容：君主 + 初始那张卡，卡练到能先手的等级。 */
    private void saveMainFormation(long playerId) {
        List<Long> uids = jdbc.queryForList(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid",
                Long.class, playerId);
        assertEquals(1, uids.size(), "初始化后应只有 1 张卡");
        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, uids.get(0));
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        // 君主的等级取自链接卡，所以改一次两边都生效
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", TEST_CARD_LEVEL, playerId);
    }

    /** 战报里敌方（side=2）那个单位的快照。 */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> enemyUnitOf(Map<String, Object> report) {
        for (Object o : (List<Object>) report.get("units")) {
            Map<String, Object> u = (Map<String, Object>) o;
            if (intOf(u.get("side")) == 2) {
                return u;
            }
        }
        throw new AssertionError("战报里没有敌方单位，实际 " + report.get("units"));
    }

    /** 列表接口里某个 Boss 的视图。 */
    @SuppressWarnings("unchecked")
    private static Map<String, Object> bossOf(Map<String, Object> list, int bossId) {
        List<Map<String, Object>> bosses = (List<Map<String, Object>>) list.get("bosses");
        return bosses.stream()
                .filter(b -> intOf(b.get("bossId")) == bossId).findFirst().orElseThrow();
    }

    /** 列表接口里某个 Boss 的每周次数（按表逐 Boss 配）。 */
    private static int weeklyAttemptsOf(Map<String, Object> list) {
        return intOf(bossOf(list, BOSS_ID).get("weeklyAttempts"));
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        return slots;
    }

    private long amountOf(String key, int dropId) {
        long sum = 0;
        for (DropDef.Item it : sharedConfig.dropItems(dropId)) {
            if (key.equals(it.key())) {
                sum += it.count();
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

    private static String newRid() {
        return UUID.randomUUID().toString();
    }

    private static String period() {
        return Wave1Time.weekPeriod();
    }

    private static int intOf(Object v) {
        if (v instanceof Number n) {
            return n.intValue();
        }
        if (v == null) {
            return 0;
        }
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static long longOf(Object v) {
        if (v instanceof Number n) {
            return n.longValue();
        }
        if (v == null) {
            return 0L;
        }
        try {
            return Long.parseLong(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }
}
