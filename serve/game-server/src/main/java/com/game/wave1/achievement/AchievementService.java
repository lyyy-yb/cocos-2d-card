package com.game.wave1.achievement;

import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.wave1.Wave1Config;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 成就：一次性达成、一次性领奖，达成条件是永久性的累计值。
 *
 * <p><b>进度以现查为准，{@code achievement_record.progress} 只是缓存快照。</b>
 * 真相永远来自玩家数据（等级 / 累计通关 / 累计战斗），
 * 落库的 progress 只在领奖那一刻写一份，给运营看趋势用的；
 * 判定「能不能领」时读的是现查值，不是这一列。
 * 这么定是因为这一列天生会过期：玩家再打一场战斗就变了，
 * 而领奖判定读旧值会让玩家看到「已达成的成就领不了」。
 *
 * <p><b>与每日任务的差别只有两点</b>：成就不按天重置（一次领过就永远领过，
 * 所以主键是 {@code (player_id, achievement_id)}），进度条件不包含「今天是否签到」。
 */
@Profile("!local")
@Service
public class AchievementService {

    /** 结算来源，写进 asset_log.reason。 */
    public static final String REASON_ACHIEVEMENT = "ACHIEVEMENT";

    private static final Set<String> SUPPORTED_TYPES = Set.of("LEVEL", "TOTAL_BATTLE", "STAGE_CLEAR");

    private final JdbcTemplate jdbc;
    private final SettleService settle;
    private final AchievementDef def;

    public AchievementService(JdbcTemplate jdbc, Wave1Config config, SettleService settle) {
        this.jdbc = jdbc;
        this.settle = settle;
        this.def = config.read("achievement", AchievementDef.class);
        if (def.achievements() == null || def.achievements().isEmpty()) {
            throw new IllegalStateException("achievement.json 里一条成就都没有");
        }
    }

    /**
     * 成就列表：每条带上进度、是否达成、是否已领、能否领。
     */
    public Map<String, Object> list(long playerId) {
        Set<Integer> claimed = claimedIds(playerId);
        List<Map<String, Object>> items = new ArrayList<>();
        for (AchievementDef.Achievement a : def.achievements()) {
            long progress = progress(playerId, a.type());
            boolean completed = progress >= a.target();
            boolean isClaimed = claimed.contains(a.id());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", a.id());
            m.put("name", a.name());
            m.put("nameTerm", a.nameTerm());
            m.put("descTerm", a.descTerm());
            m.put("type", a.type());
            m.put("target", a.target());
            m.put("progress", progress);
            m.put("completed", completed);
            m.put("claimed", isClaimed);
            m.put("claimable", completed && !isClaimed);
            m.put("rewards", rewardRows(a.rewards()));
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("achievements", items);
        return out;
    }

    /**
     * 领取成就奖励。未达成拒绝；已领过拒绝。
     *
     * <p>「已领过」的判定用条件更新（{@code WHERE claimed = 0}）看影响行数，
     * 不做「先查再改」——那两步之间会并发领两次。
     *
     * @param rid 客户端请求 id，用于幂等与资产流水
     */
    @Transactional
    public Map<String, Object> claim(long playerId, String rid, int achievementId) {
        AchievementDef.Achievement a = achievementOf(achievementId);
        long progress = progress(playerId, a.type());
        if (progress < a.target()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "成就尚未达成（需要 " + a.target() + "，当前 " + progress + "）");
        }
        // 先把行建出来并刷新缓存快照（progress 只是缓存，判定用的是上面的现查值）
        jdbc.update("INSERT INTO achievement_record (player_id, server_id, achievement_id, progress, claimed) "
                        + "SELECT id, server_id, ?, ?, 0 FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE progress = ?",
                achievementId, progress, playerId, progress);
        int rows = jdbc.update("UPDATE achievement_record SET claimed = 1, claimed_at = NOW(), progress = ? "
                + "WHERE player_id = ? AND achievement_id = ? AND claimed = 0",
                progress, playerId, achievementId);
        if (rows != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "该成就奖励已经领过了");
        }
        List<SettleService.Change> changes = changes(a.rewards(), "成就 " + achievementId);
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_ACHIEVEMENT, rid);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("achievementId", a.id());
        out.put("progress", progress);
        out.put("rewards", rewardRows(a.rewards()));
        out.put("balances", balances);
        return out;
    }

    // ---------------------------------------------------------------- 内部

    private Set<Integer> claimedIds(long playerId) {
        Set<Integer> ids = new LinkedHashSet<>();
        for (Integer id : jdbc.queryForList(
                "SELECT achievement_id FROM achievement_record WHERE player_id = ? AND claimed = 1",
                Integer.class, playerId)) {
            ids.add(id);
        }
        return ids;
    }

    private AchievementDef.Achievement achievementOf(int achievementId) {
        for (AchievementDef.Achievement a : def.achievements()) {
            if (a.id() == achievementId) {
                return a;
            }
        }
        throw new BizException(ErrorCode.NOT_FOUND, "成就不存在: " + achievementId);
    }

    /**
     * 进度现查：等级取 {@code player.level}，累计通关取 {@code player_stage.clear_count} 之和，
     * 累计战斗取 {@code battle_report} 行数。
     */
    long progress(long playerId, String type) {
        if (type == null || !SUPPORTED_TYPES.contains(type)) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "achievement.json 里的进度类型不认识：" + type
                            + "（支持 " + new java.util.TreeSet<>(SUPPORTED_TYPES) + "）");
        }
        return switch (type) {
            case "LEVEL" -> levelOf(playerId);
            case "STAGE_CLEAR" -> count(
                    "SELECT COALESCE(SUM(clear_count), 0) FROM player_stage WHERE player_id = ?", playerId);
            case "TOTAL_BATTLE" -> count(
                    "SELECT COUNT(*) FROM battle_report WHERE player_id = ?", playerId);
            default -> throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "achievement.json 里的进度类型不认识：" + type);
        };
    }

    private long levelOf(long playerId) {
        Long v = jdbc.queryForObject("SELECT level FROM player WHERE id = ?", Long.class, playerId);
        return v == null ? 0L : v;
    }

    private long count(String sql, Object... args) {
        Long v = jdbc.queryForObject(sql, Long.class, args);
        return v == null ? 0L : v;
    }

    private static List<SettleService.Change> changes(List<AchievementDef.Reward> rewards, String where) {
        if (rewards == null || rewards.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH, where + " 没有配奖励");
        }
        List<SettleService.Change> out = new ArrayList<>();
        for (AchievementDef.Reward r : rewards) {
            if (r == null || r.key() == null || r.key().isBlank() || r.count() <= 0) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        where + " 的奖励项非法：key=" + (r == null ? null : r.key())
                                + " count=" + (r == null ? null : r.count()) + "（count 必须为正）");
            }
            out.add(new SettleService.Change(r.key(), r.count()));
        }
        return out;
    }

    private static List<Map<String, Object>> rewardRows(List<AchievementDef.Reward> rewards) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (rewards == null) {
            return out;
        }
        for (AchievementDef.Reward r : rewards) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", r.key());
            m.put("count", r.count());
            out.add(m);
        }
        return out;
    }
}
