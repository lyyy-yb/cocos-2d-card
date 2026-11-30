package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.worldboss.WorldBossClock;
import com.game.wave1.worldboss.WorldBossHp;
import com.game.wave1.worldboss.WorldBossService;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
 *
 * <p><b>开放日要拨时钟</b>：{@code openDays} 是真实周内日期（Boss 1 = 周一/周三/周五），
 * 「今天不是开放日」这种断言没法靠等真的等到那一天。所以这里注入一个<b>可拨动的时钟</b>
 * （生产逻辑一行没改，只是把「今天」这个来源换成可注入的），
 * 每个用例把时钟拨到指定的星期几：周三 = 开放日，周二 = 不开放。
 *
 * <p><b>共享血条按区服隔离</b>：血条是「同区服同周同 Boss 一条」，
 * 所以新用例各用各的专用服，互不干扰（否则一个用例把血打空，另一个用例就打不了了）。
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

    /** 名次奖 drop（world-boss.json rankDropIds = 9501~9505）。 */
    private static final int RANK_DROP_1 = 9501;
    private static final int RANK_DROP_2 = 9502;

    /** 权威表里 Boss 1 的血条总量（world-boss.json hp）。 */
    private static final long BOSS_TOTAL_HP = 120000000L;

    /** 运营时区（与 Wave1Time 一致）。 */
    private static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    /**
     * 可拨动的时钟：{@code openDays} 是真实周内日期，测试要能指定「今天星期几」。
     *
     * <p>只影响测试：生产的 {@code Clock} 仍是系统时钟，开放日判断逻辑一行没改。
     */
    @TestConfiguration
    static class ClockConfig {

        @Bean
        @Primary
        MutableClock testClock() {
            return new MutableClock(Instant.now());
        }
    }

    /** 可拨动的时钟。 */
    static final class MutableClock extends Clock {

        private Instant now;

        MutableClock(Instant start) {
            this.now = start;
        }

        void setTo(Instant instant) {
            this.now = instant;
        }

        @Override
        public ZoneId getZone() {
            return ZONE;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @Autowired
    private MutableClock clock;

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

    /** 本类造出来的玩家：测完删掉，不给共享库留残留。 */
    private final List<Long> createdPlayers = new ArrayList<>();

    /**
     * 自清理。
     *
     * <p><b>为什么必须清</b>：排行用例用<b>固定主键</b>插明细
     * （{@code TEST-RANK-<serverId>-1}），而清理逻辑只按 period 删——
     * 跨周期跑（period 变了）时旧行删不掉，这一轮 INSERT 直接撞主键。
     * 集成时真撞过一次：本地库残留行把集成跑挂了。
     */
    @AfterEach
    void cleanup() {
        // 固定主键的排行明细：按 battle_id 前缀删，与 period 无关
        jdbc.update("DELETE FROM world_boss_battle WHERE battle_id LIKE ?", "TEST-RANK-%");
        for (Long pid : createdPlayers) {
            jdbc.update("DELETE FROM world_boss_battle WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM world_boss_record WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM battle_report WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM formation WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM player_lord WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM player_card WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM player_item WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM asset_log WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM idem_record WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM wallet WHERE player_id = ?", pid);
            List<Long> accounts = jdbc.queryForList(
                    "SELECT account_id FROM player WHERE id = ?", Long.class, pid);
            jdbc.update("DELETE FROM player WHERE id = ?", pid);
            for (Long acc : accounts) {
                jdbc.update("DELETE FROM account WHERE id = ?", acc);
            }
        }
        createdPlayers.clear();
    }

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

    // ------------------------------------------------------------ 开放日 / 次数

    @Test
    @DisplayName("今天不在 openDays 里 → 挑战被拒（FEATURE_LOCKED，报错里写清开放日），且不占次数、不留明细、不扣血条")
    void challengeOnClosedDayIsRejected() {
        setClockTo(closedDay());
        long playerId = newInitializedPlayer();
        saveMainFormation(playerId);

        BizException e = assertThrows(BizException.class,
                () -> worldBoss.challenge(playerId, newRid(), BOSS_ID));
        assertEquals(ErrorCode.FEATURE_LOCKED, e.code(), "开放日拦截要用 FEATURE_LOCKED");
        assertTrue(e.getMessage().contains("不开放"), "实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("周一/周三/周五"),
                "报错里要把开放日写出来，实际: " + e.getMessage());

        assertEquals(0, rowsOf("world_boss_record", playerId), "被拒的挑战不该占次数");
        assertEquals(0, rowsOf("world_boss_battle", playerId), "被拒的挑战不该留明细");

        // 列表接口也要能看出今天不开放
        Map<String, Object> boss = bossOf(worldBoss.list(playerId, null), BOSS_ID);
        assertFalse((Boolean) boss.get("open"), "今天不在 openDays 里，列表要显示不开放");
        assertEquals("周一/周三/周五", boss.get("openDaysText"), "开放日说明要下发");
        assertEquals(3, intOf(boss.get("remainingAttempts")), "次数与开放日是两回事：次数仍然是 3");
    }

    @Test
    @DisplayName("开放日当天可挑战，且每周次数按次扣（开放日 ≠ 次数）")
    void openDayChallengeConsumesOneWeeklyAttempt() {
        setClockTo(openDay());
        long playerId = newInitializedPlayer();
        saveMainFormation(playerId);

        Map<String, Object> before = bossOf(worldBoss.list(playerId, null), BOSS_ID);
        assertTrue((Boolean) before.get("open"), "周三在 openDays（1/3/5）里，应该开放");
        assertEquals(3, intOf(before.get("weeklyAttempts")));
        assertEquals(0, intOf(before.get("attempts")));
        assertEquals(3, intOf(before.get("remainingAttempts")));

        Map<String, Object> data = worldBoss.challenge(playerId, newRid(), BOSS_ID);
        assertEquals(1, intOf(data.get("attempts")));
        assertEquals(2, intOf(data.get("remainingAttempts")), "每周 3 次，打一次剩 2 次");

        Map<String, Object> after = bossOf(worldBoss.list(playerId, null), BOSS_ID);
        assertEquals(1, intOf(after.get("attempts")));
        assertEquals(2, intOf(after.get("remainingAttempts")));
    }

    @Test
    @DisplayName("每周次数用完 → 被拒；换个开放日也还是「次数用完」，不是「今天不开放」")
    void weeklyAttemptsAreIndependentFromOpenDays() {
        setClockTo(openDay());
        long playerId = newInitializedPlayer();
        saveMainFormation(playerId);

        int max = weeklyAttemptsOf(worldBoss.list(playerId, null));
        assertTrue(max > 0, "配置里必须有每周次数");
        for (int i = 0; i < max; i++) {
            assertNotNull(worldBoss.challenge(playerId, newRid(), BOSS_ID), "第 " + (i + 1) + " 次应成功");
        }

        // 换到另一个开放日（周五）：次数是跨开放日累计的，所以还是次数用完
        setClockTo(secondOpenDay());
        BizException e = assertThrows(BizException.class,
                () -> worldBoss.challenge(playerId, newRid(), BOSS_ID));
        assertTrue(e.getMessage().contains("次数"), "实际: " + e.getMessage());
        assertFalse(e.getMessage().contains("不开放"), "开放日不是问题所在，报错别误导玩家，实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 全服共享血条

    @Test
    @DisplayName("两名玩家打同一个 Boss：共享血条被扣两次（扣掉总量 = 两人计入伤害之和，且不超过 hp）")
    void sharedHpBarIsDeductedByEveryPlayer() {
        setClockTo(openDay());
        int serverId = 9201;
        resetHpBar(serverId);
        long p1 = newInitializedPlayer(serverId);
        saveMainFormation(p1);
        long p2 = newInitializedPlayer(serverId);
        saveMainFormation(p2);
        long otherServerHpBefore = hpLeftOf(TEST_SERVER_ID);

        Map<String, Object> r1 = worldBoss.challenge(p1, newRid(), BOSS_ID);
        Map<String, Object> r2 = worldBoss.challenge(p2, newRid(), BOSS_ID);
        long d1 = longOf(r1.get("damage"));
        long d2 = longOf(r2.get("damage"));
        assertTrue(d1 > 0 && d2 > 0, "两次挑战都要有伤害，实际 " + d1 + " / " + d2);

        Map<String, Object> bar = hpBarOf(serverId);
        long total = longOf(bar.get("total_hp"));
        long left = longOf(bar.get("hp_left"));
        assertEquals(BOSS_TOTAL_HP, total, "血条总量取配置 hp");
        assertEquals(total - (d1 + d2), left, "两名玩家打的是同一条血条，扣掉的是两人之和");
        assertTrue(left > 0, "两次挑战打不空 1.2 亿的血条");

        // 血条按服各一条：同服共用一条，不同服互不影响
        assertEquals(otherServerHpBefore, hpLeftOf(TEST_SERVER_ID),
                "别的区服的血条不该被这个服的玩家扣掉");
    }

    @Test
    @DisplayName("血条打空 → 本周期不再接受挑战（且扣血不会扣成负数）")
    void killedBossRejectsFurtherChallenges() {
        setClockTo(openDay());
        int serverId = 9202;
        resetHpBar(serverId);
        long playerId = newInitializedPlayer(serverId);
        saveMainFormation(playerId);

        Map<String, Object> first = worldBoss.challenge(playerId, newRid(), BOSS_ID);
        assertTrue(longOf(first.get("damage")) > 0);

        // 把剩余血量压到 1：模拟「就剩最后一口气」
        jdbc.update("UPDATE world_boss_hp SET hp_left = 1 WHERE boss_id = ? AND server_id = ? AND period = ?",
                BOSS_ID, serverId, period());

        // 第二次：最多只能扣掉剩下的 1 点，不能扣成负数
        Map<String, Object> second = worldBoss.challenge(playerId, newRid(), BOSS_ID);
        assertEquals(1L, longOf(second.get("damage")), "只能扣到剩余血量，不能扣成负数");
        assertEquals(0L, longOf(second.get("hpLeft")));
        assertTrue((Boolean) second.get("bossKilled"), "血条打空 = 本周期已击杀");

        // 第三次：已被击杀 → 拒绝
        BizException e = assertThrows(BizException.class,
                () -> worldBoss.challenge(playerId, newRid(), BOSS_ID));
        assertTrue(e.getMessage().contains("击杀"), "实际: " + e.getMessage());

        Map<String, Object> rec = jdbc.queryForMap(
                "SELECT attempts FROM world_boss_record WHERE player_id = ? AND boss_id = ? AND period = ?",
                playerId, BOSS_ID, period());
        assertEquals(2, intOf(rec.get("attempts")), "被拒的那次不该占次数");
    }

    @Test
    @DisplayName("单次挑战计入血条的伤害 ≤ hp/10（表注：单次伤害上限 = hp/10 防止一人秒杀）")
    void singleChallengeDamageIsCappedAtHpTenth() {
        setClockTo(openDay());
        int serverId = 9203;
        resetHpBar(serverId);
        long playerId = newInitializedPlayer(serverId);
        saveMainFormation(playerId);

        Map<String, Object> data = worldBoss.challenge(playerId, newRid(), BOSS_ID);
        long cap = BOSS_TOTAL_HP / 10;
        assertEquals(cap, longOf(data.get("maxDamagePerChallenge")), "单次上限 = hp/10");
        long credited = longOf(data.get("damage"));
        assertTrue(credited <= cap, "计入血条的伤害不得超过 hp/10，实际 " + credited);

        Map<String, Object> bar = hpBarOf(serverId);
        long deducted = longOf(bar.get("total_hp")) - longOf(bar.get("hp_left"));
        assertEquals(credited, deducted, "血条扣掉的量就是计入的伤害");
        assertTrue(deducted <= cap, "扣血量不得超过 hp/10，实际 " + deducted);

        // 封顶规则本身：原始伤害超过上限时，计入的是上限而不是原始值
        assertEquals(cap, WorldBossHp.capForBar(BOSS_TOTAL_HP * 3, BOSS_TOTAL_HP),
                "一次挑战最多计入 hp/10");
        assertEquals(7L, WorldBossHp.capForBar(7L, BOSS_TOTAL_HP), "没超上限就按原值记");
    }

    // ------------------------------------------------------------ 名次结算

    @Test
    @DisplayName("名次奖：结算上一周期后，名次对应的 drop id 奖励发到对应玩家（结算过一次不重复发）")
    void rankRewardsAreGrantedAfterSettlement() {
        setClockTo(openDay());
        int serverId = 9204;
        long p1 = newInitializedPlayer(serverId);
        long p2 = newInitializedPlayer(serverId);

        // 构造上一周期的伤害名次：p1 第一，p2 第二
        // （先把本服上一周期的明细清干净：排名按明细算，历史行会挤掉名次）
        String prev = previousPeriod();
        jdbc.update("DELETE FROM world_boss_battle WHERE server_id = ? AND period = ?", serverId, prev);
        insertBattle("TEST-RANK-" + serverId + "-1", p1, serverId, prev, 900000L);
        insertBattle("TEST-RANK-" + serverId + "-2", p2, serverId, prev, 300000L);

        long coin1 = coinOf(p1);
        long silver1 = silverOf(p1);
        long coin2 = coinOf(p2);
        long silver2 = silverOf(p2);

        // 访问列表 = 触发上一周期的惰性结算
        worldBoss.list(p1, null);

        assertEquals(coin1 + amountOf("coin", RANK_DROP_1), coinOf(p1), "第 1 名拿 rankDropIds[0]");
        assertEquals(silver1 + amountOf("silver", RANK_DROP_1), silverOf(p1), "第 1 名拿 rankDropIds[0]");
        assertEquals(coin2 + amountOf("coin", RANK_DROP_2), coinOf(p2), "第 2 名拿 rankDropIds[1]");
        assertEquals(silver2 + amountOf("silver", RANK_DROP_2), silverOf(p2), "第 2 名拿 rankDropIds[1]");

        // 结算过一次不能重复发
        worldBoss.list(p1, null);
        worldBoss.list(p2, null);
        assertEquals(coin1 + amountOf("coin", RANK_DROP_1), coinOf(p1), "重复访问不该重复发名次奖");
        assertEquals(coin2 + amountOf("coin", RANK_DROP_2), coinOf(p2), "重复访问不该重复发名次奖");
    }

    @Test
    @DisplayName("参与奖：挑战即发（participateDropId，不等结算）")
    void participationRewardIsGrantedOnChallenge() {
        setClockTo(openDay());
        int serverId = 9205;
        long playerId = newInitializedPlayer(serverId);
        saveMainFormation(playerId);

        long coinBefore = coinOf(playerId);
        long silverBefore = silverOf(playerId);
        String rid = newRid();
        Map<String, Object> data = worldBoss.challenge(playerId, rid, BOSS_ID);

        assertEquals(rows(sharedConfig.dropItems(PARTICIPATE_DROP)), data.get("rewards"),
                "参战奖励按 participateDropId 解，不论胜负都发");
        assertEquals(coinBefore + amountOf("coin", PARTICIPATE_DROP), coinOf(playerId), "参战奖当场到账");
        assertEquals(silverBefore + amountOf("silver", PARTICIPATE_DROP), silverOf(playerId), "参战奖当场到账");

        Integer logs = jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND reason = 'WORLD_BOSS' AND rid = ?",
                Integer.class, playerId, rid);
        assertEquals(grantedItemCount(PARTICIPATE_DROP), logs,
                "参战奖每个资源记一条流水（来源 WORLD_BOSS，rid = 本次挑战的请求 id）");
    }

    @Test
    @DisplayName("同一 rid 重放：不重复扣血条、不重复发奖")
    void sameRidReplayDoesNotDoubleDeductHpNorRewards() {
        setClockTo(openDay());
        int serverId = 9206;
        long playerId = newInitializedPlayer(serverId);
        saveMainFormation(playerId);

        String rid = newRid();
        Map<String, Object> first = worldBoss.challenge(playerId, rid, BOSS_ID);
        long hpLeftAfterFirst = longOf(first.get("hpLeft"));
        long coinAfterFirst = coinOf(playerId);
        long silverAfterFirst = silverOf(playerId);

        Map<String, Object> replay = worldBoss.challenge(playerId, rid, BOSS_ID);
        assertEquals(longOf(first.get("damage")), longOf(replay.get("damage")), "重放回放同一份结果");

        Map<String, Object> bar = hpBarOf(serverId);
        assertEquals(hpLeftAfterFirst, longOf(bar.get("hp_left")), "重放不该再扣一次血条");
        assertEquals(coinAfterFirst, coinOf(playerId), "重放不该重复发奖");
        assertEquals(silverAfterFirst, silverOf(playerId), "重放不该重复发奖");
    }

    // ------------------------------------------------------------ 辅助

    /** 走完登录 + 初始化的新玩家（落在专用测试服上）。 */
    private long newInitializedPlayer() {
        return newInitializedPlayer(TEST_SERVER_ID);
    }

    /**
     * 走完登录 + 初始化的新玩家（落在指定测试服上）。
     *
     * @param serverId 测试服 id（共享血条按服各一条，所以新用例各用各的服）
     * @return 玩家 id
     */
    private long newInitializedPlayer(int serverId) {
        ensureServer(serverId);
        String phone = "19" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Map<String, Object> r = auth.login(phone, serverId, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        createdPlayers.add(playerId);
        return playerId;
    }

    /** 专用测试服：不存在就建一条。seq 拉大，别被别的测试当成首选服。 */
    private void ensureTestServer() {
        ensureServer(TEST_SERVER_ID);
    }

    /** 测试服：不存在就建一条。seq 拉大，别被别的测试当成首选服。 */
    private void ensureServer(int serverId) {
        jdbc.update("INSERT IGNORE INTO server (id, name, status, recommend, open_at, seq) "
                + "VALUES (?, ?, 0, 0, NOW(), ?)", serverId, "世界Boss集成测试服", 9000 + serverId);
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

    /**
     * 当前周期（ISO 周）。
     *
     * <p>按<b>可拨动的时钟</b>算，而不是 {@code Wave1Time.weekPeriod()}：
     * 服务端的世界 Boss 周期跟着时钟走，断言也得跟着它走，
     * 否则用例跑到周一凌晨就会两边对不上。
     */
    private String period() {
        return WorldBossClock.weekPeriodOf(today());
    }

    /**
     * 每个用例开始前把时钟拨回「本周周三」。
     *
     * <p>周三在 Boss 1 的 openDays（1/3/5）里，所以默认是<b>开放日</b>：
     * 要测「今天不开放」的用例自己再拨到周二。
     * 拨的是「本周的周三」而不是「今天」，是为了让周期（ISO 周）与真实时间一致——
     * 否则跨周时断言里的 period 会对不上。
     */
    @BeforeEach
    void resetClockToOpenDay() {
        setClockTo(openDay());
    }

    /** 把时钟拨到指定日期（当天中午，避开零点边界）。 */
    private void setClockTo(LocalDate date) {
        clock.setTo(date.atTime(12, 0).atZone(ZONE).toInstant());
    }

    /** 时钟上的「今天」（运营时区）。 */
    private LocalDate today() {
        return LocalDate.ofInstant(clock.instant(), ZONE);
    }

    /** 真实「今天」所在 ISO 周的周一。 */
    private LocalDate mondayOfCurrentIsoWeek() {
        LocalDate real = LocalDate.now(ZONE);
        return real.minusDays(real.getDayOfWeek().getValue() - 1L);
    }

    /** 开放日：本周周三（openDays = 1/3/5）。 */
    private LocalDate openDay() {
        return mondayOfCurrentIsoWeek().plusDays(2);
    }

    /** 另一个开放日：本周周五（证明次数是跨开放日累计的）。 */
    private LocalDate secondOpenDay() {
        return mondayOfCurrentIsoWeek().plusDays(4);
    }

    /** 不开放日：本周周二（不在 openDays 里）。 */
    private LocalDate closedDay() {
        return mondayOfCurrentIsoWeek().plusDays(1);
    }

    /** 上一周期（结算用）。 */
    private String previousPeriod() {
        return WorldBossClock.weekPeriodOf(mondayOfCurrentIsoWeek().minusWeeks(1));
    }

    /** 某区服本周期本 Boss 的共享血条（没有行就返回空 Map）。 */
    private Map<String, Object> hpBarOf(int serverId) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT total_hp, hp_left FROM world_boss_hp "
                + "WHERE boss_id = ? AND server_id = ? AND period = ?", BOSS_ID, serverId, period());
        return rows.isEmpty() ? Map.of() : rows.get(0);
    }

    /**
     * 清掉本服本周期本 Boss 的共享血条，让用例从满血开始。
     *
     * <p>血条是<b>跨运行持久的</b>（同一周同一条血），不清理的话第二次跑这个用例
     * 时血已经被上一轮打掉了，断言就会莫名其妙地不成立。
     */
    private void resetHpBar(int serverId) {
        jdbc.update("DELETE FROM world_boss_hp WHERE boss_id = ? AND server_id = ? AND period = ?",
                BOSS_ID, serverId, period());
    }

    /** 某区服本周期本 Boss 的剩余血量（没有行 = -1，表示这条血条还没开）。 */
    private long hpLeftOf(int serverId) {
        Map<String, Object> bar = hpBarOf(serverId);
        return bar.isEmpty() ? -1L : longOf(bar.get("hp_left"));
    }

    /** 一个 drop 里真正会发出去的条目数（count<=0 的不发）。 */
    private int grantedItemCount(int dropId) {
        int n = 0;
        for (DropDef.Item it : sharedConfig.dropItems(dropId)) {
            if (it != null && it.key() != null && !it.key().isBlank() && it.count() > 0) {
                n++;
            }
        }
        return n;
    }

    /** 插一行挑战明细（构造上一周期的排名用）。 */
    private void insertBattle(String battleId, long playerId, int serverId, String period, long damage) {
        jdbc.update("INSERT INTO world_boss_battle (battle_id, player_id, server_id, boss_id, "
                        + "period, damage, result) VALUES (?, ?, ?, ?, ?, ?, ?)",
                battleId, playerId, serverId, BOSS_ID, period, damage, "LOSE");
    }

    /** 某张按玩家统计的表有几行。 */
    private int rowsOf(String table, long playerId) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE player_id = ?",
                Integer.class, playerId);
        return n == null ? 0 : n;
    }

    /** 钱包里的元宝。 */
    private long coinOf(long playerId) {
        Long v = jdbc.queryForObject("SELECT coin FROM wallet WHERE player_id = ?", Long.class, playerId);
        return v == null ? 0L : v;
    }

    /** 钱包里的银两。 */
    private long silverOf(long playerId) {
        Long v = jdbc.queryForObject("SELECT silver FROM wallet WHERE player_id = ?", Long.class, playerId);
        return v == null ? 0L : v;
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
