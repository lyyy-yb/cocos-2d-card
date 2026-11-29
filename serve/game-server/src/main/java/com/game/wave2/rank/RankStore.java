package com.game.wave2.rank;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ZSetOperations;
import org.springframework.stereotype.Component;

/**
 * 排行榜的热榜存储层：Redis ZSET。
 *
 * <p><b>MySQL 是真相，Redis 是热榜。</b>
 * 榜单的分数在 MySQL 里（player.power / player.level / tower_record.max_floor /
 * 世界 Boss 周期累计伤害），Redis 只缓存一份排序结果，让「前 100 名 + 我的名次」
 * 这种查询不用扫表。Redis 不可用时**自动降级读 MySQL**：慢，但正确——
 * 榜查不出来是体验问题，榜查错了是信任问题。
 *
 * <p><b>同分名次稳定</b>：ZSET 的排序是 score 降序、member 字典序升序。
 * member 用 playerId 字符串，字典序与数字序在等长数字下相同；
 * 若 playerId 位数不同（1 与 10），字典序会把 "10" 排在 "9" 前面——
 * 所以 member 用<b>定长补零</b>的 playerId，保证同分时按数字序。
 */
@Component
public class RankStore {

    private static final Logger log = LoggerFactory.getLogger(RankStore.class);

    /** 榜的前 N 名上限。 */
    private static final int TOP_N = 100;

    private final StringRedisTemplate redis;

    public RankStore(StringRedisTemplate redis) {
        this.redis = redis;
    }

    /**
     * 榜 key：rank:{type}:{serverId}[:{extra}]。
     *
     * @param type     榜类型
     * @param serverId 区服
     * @param extra    附加维度（Boss 伤害榜的 bossId + 周期）
     * @return Redis key
     */
    public static String key(String type, int serverId, String extra) {
        String base = "rank:" + type + ":" + serverId;
        return extra == null || extra.isBlank() ? base : base + ":" + extra;
    }

    /**
     * Redis 是否可用（不可用时读榜降级 MySQL）。
     *
     * @return true = Redis 正常
     */
    public boolean available() {
        try {
            redis.hasKey("rank:__probe__");
            return true;
        } catch (DataAccessException e) {
            log.warn("[排行榜] Redis 不可用，读榜降级 MySQL：{}", e.getMessage());
            return false;
        }
    }

    /**
     * 写一个玩家的分数。
     *
     * @param key     榜 key
     * @param playerId 玩家
     * @param score   分数
     * @return 是否写成功（Redis 不可用返回 false，调用方按「MySQL 已更新」处理）
     */
    public boolean put(String key, long playerId, double score) {
        try {
            redis.opsForZSet().add(key, member(playerId), score);
            return true;
        } catch (DataAccessException e) {
            log.warn("[排行榜] 写榜失败（真相在 MySQL，不影响正确性）：{}", e.getMessage());
            return false;
        }
    }

    /**
     * 取前 N 名。
     *
     * @param key 榜 key
     * @param n   取前几名
     * @return 名次（1 起）-> {playerId, score}，按名次升序
     */
    public List<Map<String, Object>> top(String key, int n) {
        try {
            Set<ZSetOperations.TypedTuple<String>> tuples =
                    redis.opsForZSet().reverseRangeWithScores(key, 0, Math.max(0, n - 1));
            List<Map<String, Object>> out = new ArrayList<>();
            if (tuples == null) {
                return out;
            }
            int rank = 1;
            for (ZSetOperations.TypedTuple<String> t : tuples) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("rank", rank++);
                row.put("playerId", Long.parseLong(t.getValue()));
                row.put("score", t.getScore() == null ? 0D : t.getScore());
                out.add(row);
            }
            return out;
        } catch (DataAccessException e) {
            log.warn("[排行榜] 读榜失败（降级 MySQL）：{}", e.getMessage());
            return List.of();
        }
    }

    /**
     * 我的名次（含并列：同名次同分共享一个名次）。
     *
     * @param key      榜 key
     * @param playerId 玩家
     * @return 名次（1 起）；不在榜里返回 -1
     */
    public long myRank(String key, long playerId) {
        try {
            Long rank = redis.opsForZSet().reverseRank(key, member(playerId));
            return rank == null ? -1L : rank + 1L;
        } catch (DataAccessException e) {
            log.warn("[排行榜] 查名次失败（降级 MySQL）：{}", e.getMessage());
            return -1L;
        }
    }

    /**
     * 我的分数。
     *
     * @param key      榜 key
     * @param playerId 玩家
     * @return 分数；不在榜里返回 null
     */
    public Double myScore(String key, long playerId) {
        try {
            return redis.opsForZSet().score(key, member(playerId));
        } catch (DataAccessException e) {
            log.warn("[排行榜] 查分数失败（降级 MySQL）：{}", e.getMessage());
            return null;
        }
    }

    /**
     * 榜里的全部 playerId（重建时用）。
     *
     * @param key 榜 key
     * @return playerId 集合
     */
    public Set<String> members(String key) {
        try {
            // ZSetOperations 没有 members()（那是普通 Set 的），取全部成员要用 range(0, -1)。
            Set<String> m = redis.opsForZSet().range(key, 0, -1);
            return m == null ? new TreeSet<>() : m;
        } catch (DataAccessException e) {
            log.warn("[排行榜] 取成员失败：{}", e.getMessage());
            return Set.of();
        }
    }

    /**
     * 清掉一个榜（重建前用）。
     *
     * @param key 榜 key
     */
    public void clear(String key) {
        try {
            redis.delete(key);
        } catch (DataAccessException e) {
            log.warn("[排行榜] 清榜失败：{}", e.getMessage());
        }
    }

    /**
     * member 用定长补零的 playerId。
     *
     * <p>ZSET 同分时按 member 字典序排；不定长的话 "10" 会排在 "9" 前面，
     * 名次就随玩家 id 位数漂。补到 19 位（long 上限）后字典序 == 数字序。
     *
     * @param playerId 玩家 id
     * @return member 字符串
     */
    public static String member(long playerId) {
        return String.format("%019d", playerId);
    }

    /**
     * member 反解回 playerId。
     *
     * @param member member 字符串
     * @return 玩家 id
     */
    public static long playerIdOf(String member) {
        return Long.parseLong(member);
    }

    /**
     * 前 N 名的条数上限（供业务层复用）。
     *
     * @return TOP_N
     */
    public static int topN() {
        return TOP_N;
    }

}
