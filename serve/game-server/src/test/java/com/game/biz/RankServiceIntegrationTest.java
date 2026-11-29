package com.game.biz;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.config.SharedConfig;
import com.game.wave2.rank.RankService;
import com.game.wave2.rank.RankStore;
import com.game.wave2.rank.RankType;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link RankService} 集成测试（连真库）。
 *
 * <p><b>本机没有 Redis</b>（服务器上才有，只绑 127.0.0.1，本机连不上），
 * 所以这些用例跑的就是「Redis 不可用」这条降级路径——也就是最需要有人守的那条路：
 * 榜查不出来是体验问题，<b>榜查错了是信任问题</b>。
 *
 * <p>每个用例起一个<b>专用测试服</b>：榜按服分区，不隔离的话别的用例往正式服塞几个
 * 高战力玩家，本用例的名次断言就会飘。测完把测试服删掉，不留垃圾数据。
 *
 * <p>覆盖的五条口径：
 * <ol>
 *   <li>Redis 不可用时读榜降级 MySQL：排序正确、我的名次与分数正确；</li>
 *   <li>同分共享名次（1、1、3）；</li>
 *   <li>我不在前 100 名时仍然回我的名次与分数；</li>
 *   <li>rebuild 不抛异常，Redis 不可用时降级为只读 MySQL、不删数据；</li>
 *   <li>写榜失败不影响战力刷新（Redis 写炸了战力照常落库）。</li>
 * </ol>
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class RankServiceIntegrationTest {

    @Autowired
    private RankService ranks;

    @Autowired
    private RankStore store;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private FormationService formation;

    @Autowired
    private LineupService lineups;

    @Autowired
    private BattleSnapshotService snapshots;

    @Autowired
    private SharedConfig config;

    @Autowired
    private ObjectMapper json;

    private static final AtomicLong SEQ = new AtomicLong(1000);

    /** 账号 id：测完删掉（玩家行会级联删，但账号不会）。 */
    private final List<Long> accountIds = new ArrayList<>();

    /** 本次用例的专用测试服 id。 */
    private int serverId;

    @BeforeEach
    void setUp() {
        // 专用测试服：seq 取得很大，免得别的用例按 "ORDER BY seq LIMIT 1" 选服时选到它
        String name = "RANK_TEST_" + SEQ.incrementAndGet();
        jdbc.update("INSERT INTO server (name, status, recommend, open_at, seq) "
                + "VALUES (?, 0, 0, NOW(), ?)", name, 900_000 + SEQ.get());
        serverId = jdbc.queryForObject("SELECT id FROM server WHERE name = ?", Integer.class, name);
        // 清掉这个服在 Redis 上的热榜（Redis 不可用时是空操作，只打一条 WARN）。
        // 不清的话，在有 Redis 的机器上会读到上一次跑测试留下的旧榜。
        for (RankType t : RankType.values()) {
            store.clear(RankStore.key(t.key(), serverId, t.needsExtra() ? "7:2026-W48" : null));
        }
    }

    @AfterEach
    void tearDown() {
        jdbc.update("DELETE FROM player WHERE server_id = ?", serverId);
        for (Long accountId : accountIds) {
            jdbc.update("DELETE FROM account WHERE id = ?", accountId);
        }
        accountIds.clear();
        jdbc.update("DELETE FROM server WHERE id = ?", serverId);
    }

    // ------------------------------------------------------------ 降级读 MySQL

    @Test
    @DisplayName("Redis 不可用时读榜降级 MySQL：排序正确、我的名次与分数正确")
    void listFallsBackToMysql() {
        long a = insertPlayer(300);
        long b = insertPlayer(100);
        long c = insertPlayer(200);

        Map<String, Object> board = ranks.list(RankType.POWER, serverId, null, b);

        assertEquals("MYSQL", board.get("source"),
                "Redis 不可用（或热榜为空）时必须降级读 MySQL");
        List<Map<String, Object>> entries = entries(board);
        assertEquals(3, entries.size());
        // 分数降序、playerId 升序
        assertEquals(a, playerOf(entries.get(0)));
        assertEquals(c, playerOf(entries.get(1)));
        assertEquals(b, playerOf(entries.get(2)));
        assertEquals(1L, rankOf(entries.get(0)));
        assertEquals(2L, rankOf(entries.get(1)));
        assertEquals(3L, rankOf(entries.get(2)));
        assertEquals(300L, scoreOf(entries.get(0)));
        assertEquals(200L, scoreOf(entries.get(1)));
        assertEquals(100L, scoreOf(entries.get(2)));
        // 我的名次与分数
        assertEquals(3L, longOf(board.get("myRank")));
        assertEquals(100L, longOf(board.get("myScore")));
        assertEquals(Boolean.TRUE, board.get("ranked"));
    }

    @Test
    @DisplayName("同分共享名次（1、1、3）")
    void tiedScoresShareRank() {
        insertPlayer(600);
        long tie1 = insertPlayer(500);
        long tie2 = insertPlayer(500);
        insertPlayer(400);

        Map<String, Object> board = ranks.list(RankType.POWER, serverId, null, tie2);
        List<Map<String, Object>> entries = entries(board);
        assertEquals(1L, rankOf(entries.get(0)));
        assertEquals(2L, rankOf(entries.get(1)), "500 分的第一个应该是第 2 名");
        assertEquals(2L, rankOf(entries.get(2)), "500 分的第二个与第一个共享第 2 名");
        assertEquals(4L, rankOf(entries.get(3)), "400 分排第 4（1、1、3、4）");
        assertEquals(2L, longOf(board.get("myRank")));
        assertEquals(500L, longOf(board.get("myScore")));
        assertEquals(tie1, playerOf(entries.get(1)));
        assertEquals(tie2, playerOf(entries.get(2)));
    }

    @Test
    @DisplayName("我不在前 100 名时，仍然回我的名次与分数")
    void myRankIsReturnedOutsideTopN() {
        for (int i = 1; i <= 101; i++) {
            insertPlayer(1000 + i);
        }
        long me = insertPlayer(1);

        Map<String, Object> board = ranks.list(RankType.POWER, serverId, null, me);

        List<Map<String, Object>> entries = entries(board);
        assertEquals(100, entries.size(), "榜只回前 100 名");
        for (Map<String, Object> e : entries) {
            assertTrue(playerOf(e) != me, "我不在前 100 里");
        }
        assertEquals(102L, longOf(board.get("myRank")), "我比 101 个人低，应该是第 102 名");
        assertEquals(1L, longOf(board.get("myScore")));
        assertEquals(Boolean.TRUE, board.get("ranked"));
    }

    @Test
    @DisplayName("/me 只回我的名次与分数，不回整榜")
    void meReturnsOnlyMyRankAndScore() {
        insertPlayer(300);
        long me = insertPlayer(100);

        Map<String, Object> mine = ranks.me(RankType.POWER, serverId, null, me);

        assertEquals(2L, longOf(mine.get("myRank")));
        assertEquals(100L, longOf(mine.get("myScore")));
        assertEquals(Boolean.TRUE, mine.get("ranked"));
        assertNull(mine.get("entries"), "/me 不该回整榜");
    }

    // ------------------------------------------------------------ 其它榜的真值口径

    @Test
    @DisplayName("爬塔榜取 tower_record.max_floor；没有记录行的玩家按 0 分在榜上")
    void towerBoardUsesMaxFloorAndZeroForMissingRows() {
        long climbed = insertPlayer(1);
        long newbie = insertPlayer(2);
        jdbc.update("INSERT INTO tower_record (player_id, server_id, max_floor, cur_floor, period, "
                        + "today_cleared, today_attempts) VALUES (?, ?, 42, 43, '2026-11-29', 0, 0)",
                climbed, serverId);

        Map<String, Object> board = ranks.list(RankType.TOWER, serverId, null, newbie);
        List<Map<String, Object>> entries = entries(board);

        assertEquals(2, entries.size(), "没打过塔的玩家也在榜上（0 分），不是不在榜");
        assertEquals(climbed, playerOf(entries.get(0)));
        assertEquals(42L, scoreOf(entries.get(0)));
        assertEquals(newbie, playerOf(entries.get(1)));
        assertEquals(0L, scoreOf(entries.get(1)));
        assertEquals(2L, longOf(board.get("myRank")));
        assertEquals(0L, longOf(board.get("myScore")));
    }

    @Test
    @DisplayName("Boss 伤害榜按 bossId + 周期取 MySQL 真值")
    void bossDamageBoardUsesMysqlTruth() {
        long p1 = insertPlayer(1);
        long p2 = insertPlayer(2);
        jdbc.update("INSERT INTO world_boss_record (player_id, server_id, boss_id, period, damage) "
                + "VALUES (?, ?, 7, '2026-W48', 900)", p1, serverId);
        jdbc.update("INSERT INTO world_boss_record (player_id, server_id, boss_id, period, damage) "
                + "VALUES (?, ?, 7, '2026-W48', 1500)", p2, serverId);

        Map<String, Object> board = ranks.list(RankType.BOSS_DAMAGE, serverId, "7:2026-W48", p1);
        List<Map<String, Object>> entries = entries(board);

        assertEquals(2, entries.size());
        assertEquals(p2, playerOf(entries.get(0)));
        assertEquals(1500L, scoreOf(entries.get(0)));
        assertEquals(1L, rankOf(entries.get(0)));
        assertEquals(p1, playerOf(entries.get(1)));
        assertEquals(2L, longOf(board.get("myRank")));
        assertEquals(900L, longOf(board.get("myScore")));
    }

    @Test
    @DisplayName("Boss 榜上没有记录的玩家：名次 -1、分数 0、ranked=false")
    void playerWithoutBossRecordIsNotRanked() {
        long p1 = insertPlayer(1);

        Map<String, Object> mine = ranks.me(RankType.BOSS_DAMAGE, serverId, "7:2026-W48", p1);

        assertEquals(-1L, longOf(mine.get("myRank")));
        assertEquals(0L, longOf(mine.get("myScore")));
        assertEquals(Boolean.FALSE, mine.get("ranked"));
    }

    @Test
    @DisplayName("Redis key 口径：rank:{type}:{serverId}，Boss 榜多带 bossId 与周期")
    void redisKeyFormat() {
        assertEquals("rank:power:1", RankStore.key("power", 1, null));
        assertEquals("rank:level:1", RankStore.key("level", 1, null));
        assertEquals("rank:tower:1", RankStore.key("tower", 1, null));
        assertEquals("rank:bossdamage:1:7:2026-W48", RankStore.key("bossdamage", 1, "7:2026-W48"));
    }

    // ------------------------------------------------------------ 重建

    @Test
    @DisplayName("rebuild 不抛异常：Redis 不可用时降级为只读 MySQL，不删任何数据")
    void rebuildIsSafeWhenRedisIsDown() {
        insertPlayer(1234);

        Map<String, Object> res = assertDoesNotThrow(() -> ranks.rebuild(RankType.POWER, serverId, null));

        assertNotNull(res);
        assertEquals("rank:power:" + serverId, res.get("key"));
        // MySQL 里的真值一行都没少（重建只动 Redis）
        assertEquals(1L, longOf(jdbc.queryForObject(
                "SELECT COUNT(*) FROM player WHERE server_id = ? AND power = 1234",
                Long.class, serverId)));
        if (Boolean.TRUE.equals(res.get("redis"))) {
            assertEquals(1, ((Number) res.get("written")).intValue());
        } else {
            assertEquals(Boolean.TRUE, res.get("skipped"));
            assertEquals(0, ((Number) res.get("written")).intValue());
        }
    }

    // ------------------------------------------------------------ 写榜不影响业务

    @Test
    @DisplayName("写榜失败不影响战力刷新：Redis 写炸了，战力照常落库")
    void rankWriteFailureDoesNotBreakPowerRefresh() {
        long playerId = newInitializedPlayer();
        long cardUid = onlyCardOf(playerId);
        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cardUid);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);

        // 1) 真 Redis（本机不可用）：写榜失败也不能影响战力刷新
        long power = assertDoesNotThrow(() -> lineups.refreshPlayerPower(playerId));
        assertTrue(power > 0, "配了阵容，战力应当算得出来");
        assertEquals(power, longOf(jdbc.queryForObject(
                "SELECT power FROM player WHERE id = ?", Long.class, playerId)));

        // 2) 写榜必失败的 RankStore：连异常都不能冒到业务上
        RankService failing = new RankService(jdbc, new FailingRankStore());
        LineupService failingLineups =
                new LineupService(jdbc, config, formation, snapshots, json, failing);
        long power2 = assertDoesNotThrow(() -> failingLineups.refreshPlayerPower(playerId));
        assertEquals(power, power2, "写榜炸了也不能改变战力结果");
        assertDoesNotThrow(() -> failing.putPower(playerId, power2));
    }

    // ------------------------------------------------------------ 辅助

    /** 造一个玩家（战力直接写 player.power：那是战力榜的真值）。 */
    private long insertPlayer(long power) {
        String phone = "13" + String.format("%09d", Math.floorMod(
                System.nanoTime() + SEQ.incrementAndGet() * 1_000_003L, 1_000_000_000L));
        jdbc.update("INSERT IGNORE INTO account (phone, provider) VALUES (?, 'OFFICIAL')", phone);
        Long accountId = jdbc.queryForObject(
                "SELECT id FROM account WHERE phone = ? AND provider = 'OFFICIAL'", Long.class, phone);
        accountIds.add(accountId);
        String name = "RANKT" + SEQ.incrementAndGet();
        jdbc.update("INSERT INTO player (account_id, server_id, name, power, config_version) "
                + "VALUES (?, ?, ?, ?, 'rank-test')", accountId, serverId, name, power);
        return jdbc.queryForObject("SELECT id FROM player WHERE server_id = ? AND name = ?",
                Long.class, serverId, name);
    }

    /** 走完登录 + 初始化的新玩家（正式服，用来测战力刷新）。 */
    private long newInitializedPlayer() {
        long playerId = newPlayer();
        init.init(playerId, "WARRIOR", "SHU");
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

    /** 初始化赠送的那张卡。 */
    private long onlyCardOf(long playerId) {
        List<Long> uids = jdbc.queryForList(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid",
                Long.class, playerId);
        assertEquals(1, uids.size(), "初始化后应只有 1 张卡");
        return uids.get(0);
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        return slots;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> entries(Map<String, Object> board) {
        return (List<Map<String, Object>>) board.get("entries");
    }

    private static long rankOf(Map<String, Object> entry) {
        return ((Number) entry.get("rank")).longValue();
    }

    private static long playerOf(Map<String, Object> entry) {
        return ((Number) entry.get("playerId")).longValue();
    }

    private static long scoreOf(Map<String, Object> entry) {
        return ((Number) entry.get("score")).longValue();
    }

    private static long longOf(Object v) {
        return v instanceof Number n ? n.longValue() : -1L;
    }

    /**
     * 一个「写榜必失败」的存储层：模拟 Redis 写炸了。
     *
     * <p>本机没有 Redis，{@code available()} 天然就是 false；但那走的是「Redis 不可用」的分支，
     * 覆盖不到「Redis 活着但写失败」的情况。这个替身把那条路也补上。
     */
    private static final class FailingRankStore extends RankStore {

        FailingRankStore() {
            super(null);
        }

        @Override
        public boolean available() {
            return true;
        }

        @Override
        public boolean put(String key, long playerId, double score) {
            throw new IllegalStateException("模拟 Redis 写失败");
        }
    }
}
