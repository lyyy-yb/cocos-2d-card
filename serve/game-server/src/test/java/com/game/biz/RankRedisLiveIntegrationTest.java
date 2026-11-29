package com.game.biz;

import com.game.wave2.rank.RankService;
import com.game.wave2.rank.RankStore;
import com.game.wave2.rank.RankType;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 排行榜的**真 Redis 路径**实测（上线风险清单 #7）。
 *
 * <p>为什么单独立一个类：{@code RankServiceIntegrationTest} 跑的是
 * 「Redis 不可用 → 降级读 MySQL」那条路（本机没 Redis 时它就是那条路）。
 * 而**热榜真正跑在 Redis 上**的那条路，此前**只在纸面上存在**——
 * 榜查不出来是体验问题，榜查错了是信任问题，所以这条路必须有人真的踩一遍。
 *
 * <p><b>怎么跑</b>（服务器 Redis 只绑 127.0.0.1，本机要用隧道）：
 * <pre>
 *   # 1. 开隧道（服务器 8.145.55.171）
 *   ssh -N -L 16379:127.0.0.1:6379 root@8.145.55.171
 *
 *   # 2. 跑（password 取服务器 /srv/sanguo/.env 的 REDIS_PASSWORD）
 *   mvn -B test -pl game-server -am -Dtest=RankRedisLiveIntegrationTest \
 *       -Dspring.data.redis.host=127.0.0.1 -Dspring.data.redis.port=16379 \
 *       -Dspring.data.redis.password=&lt;password&gt; -Dspring.data.redis.database=15
 * </pre>
 *
 * <p><b>两条安全闸</b>：
 * <ol>
 *   <li>连不上 Redis → <b>跳过</b>（不是失败）：CI 没 Redis 时不该红；</li>
 *   <li><b>拒绝在 db0 上跑</b>：db0 是线上热榜库，测试写进去会污染玩家的真实榜单。
 *       要跑必须显式指定一个非 0 库（上面用 15）。</li>
 * </ol>
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class RankRedisLiveIntegrationTest {

    @Autowired
    private RankService ranks;

    @Autowired
    private RankStore store;

    @Autowired
    private JdbcTemplate jdbc;

    /** 本次用的 Redis 库号（0 = 线上库，测试一律拒绝）。 */
    @Value("${spring.data.redis.database:0}")
    private int redisDatabase;

    private static final AtomicLong SEQ = new AtomicLong(7000);

    /** 账号 id：测完删掉（玩家行会级联删，账号不会）。 */
    private final List<Long> accountIds = new ArrayList<>();

    /** 专用测试服：榜按服分区，不隔离会读到别的用例的榜。 */
    private int serverId;

    @BeforeEach
    void setUp() {
        Assumptions.assumeTrue(redisDatabase != 0,
                "拒绝在 Redis db0（线上热榜库）上跑测试：请显式指定 -Dspring.data.redis.database=15 之类的非 0 库");
        Assumptions.assumeTrue(store.available(),
                "本机连不上 Redis（服务器只绑 127.0.0.1，需要 ssh 隧道），跳过真 Redis 实测");

        String name = "RANKREDIS_" + SEQ.incrementAndGet();
        jdbc.update("INSERT INTO server (name, status, recommend, open_at, seq) "
                + "VALUES (?, 0, 0, NOW(), ?)", name, 950_000 + SEQ.get());
        serverId = jdbc.queryForObject("SELECT id FROM server WHERE name = ?", Integer.class, name);
        for (RankType t : RankType.values()) {
            store.clear(RankStore.key(t.key(), serverId, t.needsExtra() ? "7:2026-W48" : null));
        }
    }

    @AfterEach
    void tearDown() {
        for (RankType t : RankType.values()) {
            store.clear(RankStore.key(t.key(), serverId, t.needsExtra() ? "7:2026-W48" : null));
        }
        jdbc.update("DELETE FROM player WHERE server_id = ?", serverId);
        for (Long accountId : accountIds) {
            jdbc.update("DELETE FROM account WHERE id = ?", accountId);
        }
        accountIds.clear();
        jdbc.update("DELETE FROM server WHERE id = ?", serverId);
    }

    @Test
    @DisplayName("写榜落 Redis、读榜 source=REDIS、我的名次与分数正确")
    void writeThenReadFromRedis() {
        long a = insertPlayer(300);
        long b = insertPlayer(100);
        long c = insertPlayer(200);

        assertTrue(ranks.putPower(a, 300), "Redis 可用时写榜应当成功");
        assertTrue(ranks.putPower(b, 100));
        assertTrue(ranks.putPower(c, 200));

        Map<String, Object> board = ranks.list(RankType.POWER, serverId, null, b);

        assertEquals("REDIS", board.get("source"), "热榜有数据时必须走 Redis，而不是降级读 MySQL");
        List<Map<String, Object>> entries = entries(board);
        assertEquals(3, entries.size());
        assertEquals(a, playerOf(entries.get(0)));
        assertEquals(c, playerOf(entries.get(1)));
        assertEquals(b, playerOf(entries.get(2)));
        assertEquals(300L, scoreOf(entries.get(0)));
        assertEquals(3L, longOf(board.get("myRank")));
        assertEquals(100L, longOf(board.get("myScore")));
        assertEquals(Boolean.TRUE, board.get("ranked"));

        Map<String, Object> mine = ranks.me(RankType.POWER, serverId, null, b);
        assertEquals("REDIS", mine.get("source"));
        assertEquals(3L, longOf(mine.get("myRank")));
        assertEquals(100L, longOf(mine.get("myScore")));
    }

    @Test
    @DisplayName("rebuild 从 MySQL 灌回 Redis：清掉热榜后重建，榜还能读出来")
    void rebuildFromMysqlBackIntoRedis() {
        long a = insertPlayer(500);
        long b = insertPlayer(400);
        ranks.putPower(a, 500);
        ranks.putPower(b, 400);

        // 把热榜清空（模拟 Redis 重启 / 缓存丢失）
        store.clear(RankStore.key(RankType.POWER.key(), serverId, null));

        Map<String, Object> rebuilt = ranks.rebuild(RankType.POWER, serverId, null);
        assertEquals(Boolean.TRUE, rebuilt.get("redis"), "Redis 可用时重建应当真的写进 Redis");
        assertTrue(longOf(rebuilt.get("written")) >= 2,
                "重建应当把 MySQL 里的玩家都写回热榜，实际 " + rebuilt);

        Map<String, Object> board = ranks.list(RankType.POWER, serverId, null, b);
        assertEquals("REDIS", board.get("source"));
        List<Map<String, Object>> entries = entries(board);
        assertEquals(2, entries.size());
        assertEquals(a, playerOf(entries.get(0)));
        assertEquals(b, playerOf(entries.get(1)));
    }

    @Test
    @DisplayName("同分在 Redis 里也共享名次（1、1、3）")
    void tiedScoresShareRankInRedis() {
        // 与降级路径（RankServiceIntegrationTest#tiedScoresShareRank）**同口径同阵容**：
        // 600 / 500 / 500 / 400 -> 名次 1、2、2、4（同分并列，下一名跳号）。
        // 这样才能验「热榜与降级两条路给同一个玩家同一个名次」——这才是玩家看到的稳定性。
        long top = insertPlayer(600);
        long tie1 = insertPlayer(500);
        long tie2 = insertPlayer(500);
        long last = insertPlayer(400);

        // 四个都要写进热榜：Redis 侧只有写进去的人才在榜上（不与 MySQL 合并）
        ranks.putPower(top, 600);
        ranks.putPower(tie1, 500);
        ranks.putPower(tie2, 500);
        ranks.putPower(last, 400);

        Map<String, Object> board = ranks.list(RankType.POWER, serverId, null, tie2);
        List<Map<String, Object>> entries = entries(board);
        assertEquals("REDIS", board.get("source"));
        assertEquals(1L, rankOf(entries.get(0)));
        assertEquals(2L, rankOf(entries.get(1)), "500 分的第一个应当是第 2 名");
        assertEquals(2L, rankOf(entries.get(2)), "500 分的第二个与第一个共享第 2 名");
        assertEquals(4L, rankOf(entries.get(3)), "400 分排第 4（1、2、2、4）");
        assertEquals(2L, longOf(board.get("myRank")), "我的名次也要是并列的第 2 名");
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
        String name = "RANKR" + SEQ.incrementAndGet();
        jdbc.update("INSERT INTO player (account_id, server_id, name, power, config_version) "
                + "VALUES (?, ?, ?, ?, 'rank-redis-test')", accountId, serverId, name, power);
        return jdbc.queryForObject("SELECT id FROM player WHERE server_id = ? AND name = ?",
                Long.class, serverId, name);
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> entries(Map<String, Object> board) {
        return (List<Map<String, Object>>) board.get("entries");
    }

    private static long playerOf(Map<String, Object> row) {
        return longOf(row.get("playerId"));
    }

    private static long rankOf(Map<String, Object> row) {
        return longOf(row.get("rank"));
    }

    private static long scoreOf(Map<String, Object> row) {
        return longOf(row.get("score"));
    }

    private static long longOf(Object v) {
        return v instanceof Number n ? n.longValue() : Long.parseLong(String.valueOf(v));
    }
}