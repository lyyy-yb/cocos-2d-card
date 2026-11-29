package com.game.wave2.rank;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 排行榜的业务层：写榜、读榜、重建。
 *
 * <p><b>MySQL 是真相，Redis 是热榜。</b>分数的真值永远在 MySQL（{@link RankType} 里写着每种榜
 * 取哪一列），Redis 只缓存一份排序结果，让「前 100 名 + 我的名次」不用扫表。
 * Redis 不可用时**自动降级读 MySQL**：慢，但正确——榜查不出来是体验问题，榜查错了是信任问题。
 *
 * <p><b>写榜失败永远不能影响业务</b>：写榜只发生在业务动作之后（战力刷新、升级、通关……），
 * Redis 挂了不能把战斗流程一起拖下水。所以写榜的异常一律吞掉并打 WARN。
 *
 * <p><b>Redis 掉线要熔断</b>：Redis 连不上时每次调用都要等 connect-timeout（2 秒），
 * 而写榜点在战力刷新这类高频路径上——不熔断的话，Redis 挂一次能把整个战斗流程拖成 2 秒一卡。
 * 所以失败后有一段冷却期（{@link #REDIS_COOLDOWN_MILLIS}），冷却期内直接当 Redis 不可用，
 * 读榜走 MySQL、写榜跳过。冷却期结束后第一次调用自动重新探活。
 */
@Service
@Profile("!local")
public class RankService {

    private static final Logger log = LoggerFactory.getLogger(RankService.class);

    /**
     * Redis 掉线后的冷却时间（毫秒）。
     *
     * <p>冷却期内不再连 Redis：连不上的时候每次都要等 connect-timeout，
     * 而写榜点在战力刷新（升卡、换阵、任务进度查询都会调）这种高频路径上。
     */
    public static final long REDIS_COOLDOWN_MILLIS = 30_000L;

    private final JdbcTemplate jdbc;
    private final RankStore store;

    /** Redis 冷却截止时间（epoch millis）。冷却期内一律按「Redis 不可用」处理。 */
    private final AtomicLong redisBlockedUntil = new AtomicLong();

    public RankService(JdbcTemplate jdbc, RankStore store) {
        this.jdbc = jdbc;
        this.store = store;
    }

    // ---------------------------------------------------------------- 写榜

    /**
     * 写战力榜。
     *
     * <p><b>只写 Redis，不写 MySQL</b>：MySQL 的 {@code player.power} 由
     * {@code LineupService.refreshPlayerPower} 落库，这里只把同一个分数灌进热榜。
     *
     * @param playerId 玩家
     * @param power    战力
     * @return 是否写成功（Redis 不可用返回 false，调用方按「MySQL 已更新」处理）
     */
    public boolean putPower(long playerId, long power) {
        return put(RankType.POWER, playerId, power, null);
    }

    /**
     * 写等级榜。
     *
     * @param playerId 玩家
     * @param level    等级
     * @return 是否写成功
     */
    public boolean putLevel(long playerId, int level) {
        return put(RankType.LEVEL, playerId, level, null);
    }

    /**
     * 写爬塔榜。
     *
     * @param playerId 玩家
     * @param floor    历史最高层
     * @return 是否写成功
     */
    public boolean putTower(long playerId, int floor) {
        return put(RankType.TOWER, playerId, floor, null);
    }

    /**
     * 写世界 Boss 伤害榜（该 Boss 该周期的累计伤害）。
     *
     * @param playerId 玩家
     * @param bossId   Boss id
     * @param period   周期（ISO 周 yyyy-Www，与 {@code world_boss_record.period} 同口径）
     * @param damage   累计伤害
     * @return 是否写成功
     */
    public boolean putBossDamage(long playerId, int bossId, String period, long damage) {
        return put(RankType.BOSS_DAMAGE, playerId, damage, RankType.bossExtra(bossId, period));
    }

    /**
     * 写榜的公共路径。
     *
     * <p><b>这里的异常一律吞掉</b>：写榜是「顺便做的事」，不能让它把调用方（战斗、升级）的
     * 正常结果变成失败。真相在 MySQL，热榜晚一点补上就行。
     */
    private boolean put(RankType type, long playerId, double score, String extra) {
        try {
            Integer serverId = serverIdOf(playerId);
            if (serverId == null) {
                log.warn("[排行榜] 写榜跳过：玩家不存在 player={} type={}", playerId, type);
                return false;
            }
            String key = RankStore.key(type.key(), serverId, extra);
            if (!redisReady()) {
                log.debug("[排行榜] 写榜跳过（Redis 冷却中）：type={} player={} key={}", type, playerId, key);
                return false;
            }
            boolean ok = store.put(key, playerId, score);
            if (!ok) {
                markRedisDown();
                log.warn("[排行榜] 写榜失败（真相在 MySQL，不影响正确性）：type={} player={} key={}",
                        type, playerId, key);
            } else {
                log.debug("[排行榜] 已写榜：type={} player={} score={} key={}", type, playerId, score, key);
            }
            return ok;
        } catch (RuntimeException e) {
            markRedisDown();
            log.warn("[排行榜] 写榜异常（真相在 MySQL，不影响正确性）：type={} player={} err={}",
                    type, playerId, e.toString());
            return false;
        }
    }

    // ---------------------------------------------------------------- 读榜

    /**
     * 读榜：前 N 名 + 我的名次。
     *
     * <p>先读 Redis；<b>Redis 不可用或热榜为空时降级读 MySQL</b>
     * （{@code ORDER BY ... LIMIT 100}）。不在前 N 时<b>仍然回我的名次与分数</b>——
     * 玩家问「我排第几」时最想要的就是这个数，回一句「不在榜上」等于没回答。
     *
     * @param type        榜类型
     * @param serverId    区服
     * @param extra       附加维度（Boss 伤害榜：{@code "{bossId}:{period}"}；其它榜传 null）
     * @param myPlayerId  我的玩家 id
     * @return 榜数据（entries / myRank / myScore / ranked / source / key）
     */
    public Map<String, Object> list(RankType type, int serverId, String extra, long myPlayerId) {
        Board board = board(type, serverId, extra, myPlayerId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("type", type.name());
        out.put("serverId", serverId);
        out.put("key", board.key());
        out.put("source", board.fromRedis() ? "REDIS" : "MYSQL");
        out.put("topN", RankStore.topN());
        out.put("entries", board.entries());
        out.put("myRank", board.myRank());
        out.put("myScore", board.myScore() == null ? 0L : Math.round(board.myScore()));
        out.put("ranked", board.myRank() > 0);
        return out;
    }

    /**
     * 只回我的名次与分数（不返回整榜）。
     *
     * @param type        榜类型
     * @param serverId    区服
     * @param extra       附加维度
     * @param myPlayerId  我的玩家 id
     * @return 我的名次与分数
     */
    public Map<String, Object> me(RankType type, int serverId, String extra, long myPlayerId) {
        Board board = board(type, serverId, extra, myPlayerId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("type", type.name());
        out.put("serverId", serverId);
        out.put("key", board.key());
        out.put("myRank", board.myRank());
        out.put("myScore", board.myScore() == null ? 0L : Math.round(board.myScore()));
        out.put("ranked", board.myRank() > 0);
        out.put("source", board.fromRedis() ? "REDIS" : "MYSQL");
        return out;
    }

    // ---------------------------------------------------------------- 重建

    /**
     * 按服重建榜：从 MySQL 全量灌回 Redis（先 clear 再写）。
     *
     * <p><b>Redis 不可用时降级为「只读 MySQL」</b>：直接跳过，<b>不清榜、不删任何数据</b>。
     * 榜本来就能降级读 MySQL，跳过重建不会让任何人查不到榜——但如果这里硬清一次，
     * 就会把 Redis 里已有的热榜内容抹掉，Redis 恢复后还得再重建一次才能补回来。
     *
     * @param type     榜类型
     * @param serverId 区服
     * @param extra    附加维度（Boss 伤害榜：{@code "{bossId}:{period}"}；其它榜传 null）
     * @return 重建结果（written / redis / skipped / key）
     */
    public Map<String, Object> rebuild(RankType type, int serverId, String extra) {
        String key = RankStore.key(type.key(), serverId, extra);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("type", type.name());
        out.put("serverId", serverId);
        out.put("key", key);
        if (!redisReady()) {
            out.put("redis", false);
            out.put("written", 0);
            out.put("skipped", true);
            out.put("message", "Redis 不可用，已跳过重建：读榜会自动降级读 MySQL，本次没有改动任何数据");
            log.warn("[排行榜] 重建跳过（Redis 不可用）：type={} server={} key={}", type, serverId, key);
            return out;
        }
        List<Map<String, Object>> rows = topRows(type, serverId, extra, 0);
        store.clear(key);
        int written = 0;
        for (Map<String, Object> row : rows) {
            long playerId = longOf(playerIdOf(row));
            double score = doubleOf(row.get("score"));
            if (store.put(key, playerId, score)) {
                written++;
            }
        }
        out.put("redis", true);
        out.put("written", written);
        out.put("total", rows.size());
        out.put("skipped", false);
        log.info("[排行榜] 重建完成：type={} server={} key={} 写入 {}/{} 人",
                type, serverId, key, written, rows.size());
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 一次读榜的内部结果。
     *
     * @param key       榜 key
     * @param entries   前 N 名（同分并列）
     * @param myRank    我的名次；-1 = 不在榜上
     * @param myScore   我的分数；null = 不在榜上
     * @param fromRedis 数据是否来自 Redis 热榜（false = 降级读 MySQL）
     */
    private record Board(String key, List<Map<String, Object>> entries, long myRank,
                         Double myScore, boolean fromRedis) {
    }

    /** 我的名次与分数（MySQL 口径）。rank = -1 表示不在榜上。 */
    private record Mine(long rank, Double score) {
    }

    /**
     * 读榜的骨架：热榜优先，坏了降级 MySQL，名次统一按「同分并列」重算。
     */
    private Board board(RankType type, int serverId, String extra, long myPlayerId) {
        String key = RankStore.key(type.key(), serverId, extra);
        boolean fromRedis = false;
        List<Map<String, Object>> rows = List.of();
        if (redisReady()) {
            List<Map<String, Object>> hot = store.top(key, RankStore.topN());
            if (!hot.isEmpty()) {
                rows = hot;
                fromRedis = true;
            }
        }
        if (!fromRedis) {
            rows = topRows(type, serverId, extra, RankStore.topN());
        }
        rows = withSharedRanks(rows);

        Long myRank = null;
        Double myScore = null;
        if (fromRedis) {
            Double hot = store.myScore(key, myPlayerId);
            if (hot != null) {
                myScore = hot;
                myRank = sharedRankOf(rows, hot);
                if (myRank == null) {
                    // 我的分数比前 N 名都低（或热榜里没有我）：名次要精确算，回 MySQL 数一遍
                    Mine mine = mysqlMine(type, serverId, extra, myPlayerId);
                    myRank = mine.rank();
                    myScore = mine.score();
                }
            }
        }
        if (myRank == null) {
            // Redis 不可用 / 我不在热榜上：名次与分数都从 MySQL 真相取
            Mine mine = mysqlMine(type, serverId, extra, myPlayerId);
            myRank = mine.rank();
            myScore = mine.score();
        }
        return new Board(key, rows, myRank, myScore, fromRedis);
    }

    /**
     * 读前 N 名（MySQL 真值）。
     *
     * @param limit 取前几名；&lt;= 0 表示全量（重建用）
     */
    private List<Map<String, Object>> topRows(RankType type, int serverId, String extra, int limit) {
        List<Object> params = new ArrayList<>();
        params.add(serverId);
        params.addAll(type.extraParams(extra));
        String sql = type.topSql();
        if (limit > 0) {
            sql = sql + " LIMIT ?";
            params.add(limit);
        }
        return jdbc.queryForList(sql, params.toArray());
    }

    /**
     * 我的名次与分数（MySQL 真值）。
     *
     * <p>名次 = 「比我分高的人 + 1」，所以同分共享名次（1、1、3）。
     */
    private Mine mysqlMine(RankType type, int serverId, String extra, long playerId) {
        List<Object> scoreParams = new ArrayList<>();
        scoreParams.add(playerId);
        scoreParams.add(serverId);
        scoreParams.addAll(type.extraParams(extra));
        List<Double> scores = jdbc.queryForList(type.scoreSql(), Double.class, scoreParams.toArray());
        if (scores.isEmpty()) {
            // 不在这张榜上（玩家不存在 / 不在这个服 / Boss 榜没有记录行）
            return new Mine(-1L, null);
        }
        double score = scores.get(0) == null ? 0D : scores.get(0);
        List<Object> rankParams = new ArrayList<>();
        rankParams.add(serverId);
        rankParams.addAll(type.extraParams(extra));
        rankParams.add(score);
        Long higher = jdbc.queryForObject(type.rankSql(), Long.class, rankParams.toArray());
        return new Mine((higher == null ? 0L : higher) + 1L, score);
    }

    /**
     * 把行按「同分并列」重排名次。
     *
     * <p>Redis 的 ZSET 给的是行号（1、2、3），MySQL 给的是行序；两边都要换算成
     * 「同分共享名次」（1、1、3），否则同一个玩家在热榜与降级路径下看到的名次不一样。
     */
    private static List<Map<String, Object>> withSharedRanks(List<Map<String, Object>> rows) {
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        Double prevScore = null;
        long rank = 0;
        for (int i = 0; i < rows.size(); i++) {
            Map<String, Object> row = rows.get(i);
            double score = doubleOf(row.get("score"));
            if (prevScore == null || score != prevScore) {
                rank = i + 1L;
                prevScore = score;
            }
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("rank", rank);
            item.put("playerId", longOf(playerIdOf(row)));
            item.put("score", Math.round(score));
            out.add(item);
        }
        return out;
    }

    /**
     * 我在这份前 N 名里的名次（按分数找同分的第一个）。
     *
     * @return 名次；我的分数不在前 N 名里时返回 null（要回 MySQL 数）
     */
    private static Long sharedRankOf(List<Map<String, Object>> rows, double score) {
        for (Map<String, Object> row : rows) {
            if (doubleOf(row.get("score")) == score) {
                Object r = row.get("rank");
                return r instanceof Number n ? n.longValue() : null;
            }
        }
        return null;
    }

    /** 玩家的区服（写榜要按服分区）。 */
    private Integer serverIdOf(long playerId) {
        List<Integer> ids = jdbc.queryForList("SELECT server_id FROM player WHERE id = ?",
                Integer.class, playerId);
        return ids.isEmpty() ? null : ids.get(0);
    }

    /** Redis 现在能不能用：冷却期内一律当不可用（连不上时每次都要等 connect-timeout）。 */
    private boolean redisReady() {
        if (System.currentTimeMillis() < redisBlockedUntil.get()) {
            return false;
        }
        if (!store.available()) {
            markRedisDown();
            return false;
        }
        return true;
    }

    /** 进入冷却：这段时间内不再连 Redis。 */
    private void markRedisDown() {
        redisBlockedUntil.set(System.currentTimeMillis() + REDIS_COOLDOWN_MILLIS);
    }

    /** 行里的玩家 id：MySQL 行是 {@code player_id}，Redis 行是 {@code playerId}。 */
    private static Object playerIdOf(Map<String, Object> row) {
        Object v = row.get("player_id");
        return v != null ? v : row.get("playerId");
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

    private static double doubleOf(Object v) {
        if (v instanceof Number n) {
            return n.doubleValue();
        }
        if (v == null) {
            return 0D;
        }
        try {
            return Double.parseDouble(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0D;
        }
    }

    /**
     * 参数校验：Boss 伤害榜必须带 bossId 与周期。
     *
     * @param type   榜类型
     * @param bossId Boss id（Boss 榜必填，其它榜忽略）
     * @param period 周期（Boss 榜必填，其它榜忽略）
     * @return extra 段；不需要时是 null
     */
    public static String extraOf(RankType type, Integer bossId, String period) {
        if (!type.needsExtra()) {
            return null;
        }
        if (bossId == null || bossId <= 0) {
            throw new BizException(ErrorCode.PARAM_INVALID, "Boss 伤害榜需要 bossId");
        }
        return RankType.bossExtra(bossId, period);
    }
}
