package com.game.wave2.arena;

import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 擂台赛季：开赛季、查赛季、赛季结算发奖。
 *
 * <p><b>赛季周期不是自然周</b>（契约 §1.5）：赛季从「第一次有人开赛」的时刻起算，
 * 长度由配置表的 {@code seasonDays} 决定（计划书定 7 天）。自然周会把一次赛季切成
 * 两半——玩家周日晚上打的仗、周一结算时积分归零，这赛季就没了。所以这里用
 * {@code arena_season.start_at} / {@code end_at} 划区间，不看星期几。
 *
 * <p><b>赛季号按服递增</b>：{@code arena_season} 的主键是 {@code (season_id, server_id)}，
 * 号在服内递增即可；{@code arena_record} 的主键是 {@code (player_id, season_id)}（没有
 * server_id），但 player_id 全局唯一且一个玩家只属于一个服，所以不会撞号。
 *
 * <p><b>结算只做一次</b>：{@code arena_season.state} 从 0 改成 1 用的是条件 UPDATE
 * （{@code WHERE state = 0}），靠影响行数判断「是不是我先结算的」。改不动的就是别人
 * 已经结算过了，直接返回现状——<b>绝不重发奖励</b>。改状态与发奖在同一个事务里，
 * 发奖中途失败会连状态一起回滚，不会出现「一半人拿到奖、一半人没拿到」。
 *
 * <p><b>名次档</b>：配置表的 {@code seasonRewardDropIds} 数组顺序 = 名次档（契约 §1.3），
 * 但没给档与档之间的名次切分规则。这里定一条可复算的规则：<b>把参与结算的玩家按名次
 * 等分成数组长度那么多档</b>，第 1 档拿第 1 个 dropId。同分共享名次（1、1、3，与排行榜
 * 同一口径），所以同一名次一定落在同一档。这条是 provisional 口径，等内容线给切分规则。
 */
@Profile("!local")
@Service
public class ArenaSeasonService {

    /** 赛季结算的资产流水来源。 */
    private static final String SETTLE_REASON = "ARENA_SEASON_REWARD";

    /** 时间显示格式（库里是 DATETIME，运营时区 Asia/Shanghai）。 */
    private static final DateTimeFormatter STAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    /** 赛季状态：进行中。 */
    public static final int STATE_RUNNING = 0;

    /** 赛季状态：已结算。 */
    public static final int STATE_SETTLED = 1;

    private final JdbcTemplate jdbc;
    private final ArenaConfig config;
    private final SharedConfig sharedConfig;
    private final SettleService settle;

    public ArenaSeasonService(JdbcTemplate jdbc, ArenaConfig config,
                              SharedConfig sharedConfig, SettleService settle) {
        this.jdbc = jdbc;
        this.config = config;
        this.sharedConfig = sharedConfig;
        this.settle = settle;
    }

    /**
     * 一个赛季。
     *
     * @param seasonId 赛季号（服内递增）
     * @param serverId 服 id
     * @param startAt  开始时刻（周期起算用它）
     * @param endAt    结束时刻
     * @param state    0 = 进行中，1 = 已结算
     */
    public record Season(int seasonId, int serverId, LocalDateTime startAt, LocalDateTime endAt, int state) {

        /** 赛季是否已经过了结束时刻。 */
        public boolean expired() {
            return endAt != null && endAt.isBefore(LocalDateTime.now());
        }
    }

    // ---------------------------------------------------------------- 赛季

    /**
     * 当前进行中的赛季；没有就开一个新的。
     *
     * <p>开赛季用数据库时钟（{@code NOW()}）而不是 JVM 时钟：{@code start_at} / {@code end_at}
     * 都拿它跟 {@code NOW()} 比，两边必须同一个钟。数据库连接时区是 Asia/Shanghai，
     * 运营口径也是它。
     *
     * @param serverId 服 id
     * @return 当前赛季
     */
    public Season currentSeason(long serverId) {
        Season open = findOpen(serverId);
        if (open != null) {
            return open;
        }
        return openSeason(serverId);
    }

    /**
     * 找进行中的赛季：{@code state = 0} 且 {@code start_at <= NOW() < end_at}。
     *
     * <p>过期但还没结算的赛季（{@code state} 仍是 0）不算「进行中」——它已经不能打了，
     * 等结算时才会被处理。
     *
     * @param serverId 服 id
     * @return 赛季；没有则 null
     */
    public Season findOpen(long serverId) {
        List<Season> rows = jdbc.query(
                "SELECT season_id, server_id, start_at, end_at, state FROM arena_season "
                        + "WHERE server_id = ? AND state = ? AND start_at <= NOW() AND end_at > NOW() "
                        + "ORDER BY season_id DESC LIMIT 1",
                (rs, i) -> new Season(rs.getInt("season_id"), rs.getInt("server_id"),
                        rs.getObject("start_at", LocalDateTime.class),
                        rs.getObject("end_at", LocalDateTime.class),
                        rs.getInt("state")),
                serverId, STATE_RUNNING);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /**
     * 取指定赛季。
     *
     * @param serverId 服 id
     * @param seasonId 赛季号
     * @return 赛季；没有则 null
     */
    public Season seasonOf(long serverId, int seasonId) {
        List<Season> rows = jdbc.query(
                "SELECT season_id, server_id, start_at, end_at, state FROM arena_season "
                        + "WHERE server_id = ? AND season_id = ?",
                (rs, i) -> new Season(rs.getInt("season_id"), rs.getInt("server_id"),
                        rs.getObject("start_at", LocalDateTime.class),
                        rs.getObject("end_at", LocalDateTime.class),
                        rs.getInt("state")),
                serverId, seasonId);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /**
     * 开一个新赛季。
     *
     * <p>并发开赛季：两个请求可能算出同一个 {@code season_id}，靠主键
     * {@code (season_id, server_id)} 撞掉一个。撞掉的那个重新读一次，读到对方开好的就用它——
     * <b>宁可两个人共用一个赛季，也不要两个赛季并存</b>（并存会让玩家在两个赛季里各有一份积分）。
     *
     * @param serverId 服 id
     * @return 新开的（或别人刚开好的）赛季
     */
    private Season openSeason(long serverId) {
        int days = Math.max(1, config.def().seasonDays());
        for (int attempt = 0; attempt < 3; attempt++) {
            Integer next = jdbc.queryForObject(
                    "SELECT IFNULL(MAX(season_id), 0) + 1 FROM arena_season WHERE server_id = ?",
                    Integer.class, serverId);
            try {
                jdbc.update("INSERT INTO arena_season (season_id, server_id, start_at, end_at, state) "
                                + "VALUES (?, ?, NOW(), TIMESTAMPADD(DAY, ?, NOW()), ?)",
                        next, serverId, days, STATE_RUNNING);
            } catch (DuplicateKeyException dup) {
                Season open = findOpen(serverId);
                if (open != null) {
                    return open;
                }
                continue;
            }
            Season created = seasonOf(serverId, next);
            if (created != null) {
                return created;
            }
        }
        throw new BizException(ErrorCode.BIZ_ERROR, "开启擂台赛季失败，请重试");
    }

    // ---------------------------------------------------------------- 结算

    /**
     * 赛季结算：按积分名次发奖。
     *
     * <p><b>幂等靠 {@code arena_season.state}</b>：条件 UPDATE 抢到 0 行就说明已经结算过，
     * 直接返回「已结算」并且<b>不再发奖</b>。改状态与发奖在一个事务里，中途失败一起回滚。
     *
     * @param serverId 服 id
     * @param seasonId 赛季号
     * @return 结算结果摘要
     */
    @Transactional
    public Map<String, Object> settleSeason(long serverId, int seasonId) {
        Season season = seasonOf(serverId, seasonId);
        if (season == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "赛季不存在: " + seasonId);
        }
        int claimed = jdbc.update(
                "UPDATE arena_season SET state = ? WHERE season_id = ? AND server_id = ? AND state = ?",
                STATE_SETTLED, seasonId, serverId, STATE_RUNNING);
        if (claimed == 0) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("seasonId", seasonId);
            out.put("settled", false);
            out.put("alreadySettled", true);
            out.put("rewardedPlayers", 0);
            out.put("rankedPlayers", 0);
            out.put("rewards", List.of());
            return out;
        }

        List<Integer> drops = config.def().seasonRewardDropIds();
        List<Map<String, Object>> ranked = jdbc.queryForList(
                "SELECT player_id, score, wins, losses FROM arena_record "
                        + "WHERE server_id = ? AND season_id = ? ORDER BY score DESC, player_id ASC",
                serverId, seasonId);
        int total = ranked.size();

        List<Map<String, Object>> details = new ArrayList<>();
        int rewarded = 0;
        long prevScore = Long.MIN_VALUE;
        int rank = 0;
        for (int i = 0; i < total; i++) {
            Map<String, Object> row = ranked.get(i);
            long playerId = ((Number) row.get("player_id")).longValue();
            long score = ((Number) row.get("score")).longValue();
            // 同分共享名次：分数与上一行相同就沿用上一行的名次（1、1、3）
            if (i == 0 || score != prevScore) {
                rank = i + 1;
            }
            prevScore = score;
            int tier = tierOf(rank, total, drops.size());
            int dropId = tier >= 0 ? drops.get(tier) : 0;
            List<DropDef.Item> items = dropItems(dropId);
            if (!items.isEmpty()) {
                List<SettleService.Change> changes = new ArrayList<>(items.size());
                for (DropDef.Item it : items) {
                    changes.add(new SettleService.Change(it.key(), it.count()));
                }
                // rid 用「赛季 + 玩家」而不是客户端 rid：结算没有客户端请求，
                // 但 asset_log.rid 要能反查是哪一次赛季结算发的。
                settle.settle(playerId, changes, SETTLE_REASON,
                        "ARENA_SEASON_" + seasonId + "_" + playerId);
                rewarded++;
            }
            Map<String, Object> detail = new LinkedHashMap<>();
            detail.put("playerId", playerId);
            detail.put("rank", rank);
            detail.put("score", score);
            detail.put("tier", tier);
            detail.put("dropId", dropId);
            details.add(detail);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("seasonId", seasonId);
        out.put("settled", true);
        out.put("alreadySettled", false);
        out.put("rankedPlayers", total);
        out.put("rewardedPlayers", rewarded);
        out.put("rewardTiers", drops);
        out.put("rewards", details);
        return out;
    }

    /**
     * 结算当前赛季。
     *
     * @param serverId 服 id
     * @return 结算结果摘要
     */
    @Transactional
    public Map<String, Object> settleCurrentSeason(long serverId) {
        Season season = currentSeason(serverId);
        return settleSeason(serverId, season.seasonId());
    }

    /**
     * 名次档：把参与结算的玩家按名次等分成 {@code tiers} 档。
     *
     * <p>第 1 档（名次最前）拿数组第 1 个 dropId。等分用的是<b>名次</b>不是行号，
     * 所以同分的人一定落在同一档。
     *
     * @param rank  名次（1 起）
     * @param total 参与结算的人数
     * @param tiers 档数（配置数组长度）
     * @return 档位下标；{@code tiers <= 0} 时返回 -1（没有奖励档）
     */
    static int tierOf(int rank, int total, int tiers) {
        if (tiers <= 0 || total <= 0 || rank <= 0) {
            return -1;
        }
        int tier = (int) ((long) (rank - 1) * tiers / total);
        return Math.min(tier, tiers - 1);
    }

    /** 掉落表取项；id <= 0 表示不发。 */
    private List<DropDef.Item> dropItems(int dropId) {
        if (dropId <= 0) {
            return List.of();
        }
        return sharedConfig.dropItems(dropId);
    }

    /**
     * 赛季信息（给接口用）。
     *
     * @param season 赛季
     * @return 可直接下发的字段
     */
    public Map<String, Object> describe(Season season) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("seasonId", season.seasonId());
        out.put("serverId", season.serverId());
        out.put("seasonStartAt", season.startAt() == null ? "" : season.startAt().format(STAMP));
        out.put("seasonEndAt", season.endAt() == null ? "" : season.endAt().format(STAMP));
        out.put("seasonState", season.state());
        out.put("seasonDays", config.def().seasonDays());
        return out;
    }
}
