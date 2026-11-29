package com.game.wave1.achievement;

import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Config;
import com.game.wave1.Wave1Progress;
import java.util.ArrayList;
import java.util.HashMap;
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
 * <p>配置是内容线权威表 {@code achievement.json}（扁平 rows：id / nameTerm / descTerm /
 * category / cond / target / goal / dropId）。进度按 {@code cond} 经
 * {@link Wave1Progress} 现查——与主线任务、每日任务同一份映射；奖励按 {@code dropId}
 * 经 {@link SharedConfig#dropItems} 从 drop.json 解。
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

    private final JdbcTemplate jdbc;
    private final SettleService settle;
    private final SharedConfig sharedConfig;
    private final Wave1Progress progress;
    private final AchievementDef def;

    public AchievementService(JdbcTemplate jdbc, Wave1Config config, SharedConfig sharedConfig,
                              SettleService settle, Wave1Progress progress) {
        this.jdbc = jdbc;
        this.settle = settle;
        this.sharedConfig = sharedConfig;
        this.progress = progress;
        this.def = config.read("achievement", AchievementDef.class);
        if (def.rows().isEmpty()) {
            throw new IllegalStateException("achievement.json 里一条成就都没有");
        }
    }

    /**
     * 成就列表：每条带上进度、是否达成、是否已领、能否领。
     */
    public Map<String, Object> list(long playerId) {
        Set<Integer> claimed = claimedIds(playerId);
        // 同一个 (cond, target) 在表里会重复出现（比如三条 LORD_LEVEL），
        // 一次列表只查一次库；POWER 那条还会现算战力，重复查只是浪费。
        Map<String, Long> cache = new HashMap<>();
        List<Map<String, Object>> items = new ArrayList<>();
        for (AchievementDef.Achievement a : def.rows()) {
            long value = cachedProgress(cache, playerId, a);
            boolean completed = value >= a.goal();
            boolean isClaimed = claimed.contains(a.id());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", a.id());
            m.put("nameTerm", a.nameTerm());
            m.put("descTerm", a.descTerm());
            m.put("category", a.category());
            m.put("cond", a.cond());
            m.put("target", a.target());
            m.put("goal", a.goal());
            m.put("progress", Math.min(value, a.goal()));
            m.put("completed", completed);
            m.put("claimed", isClaimed);
            m.put("claimable", completed && !isClaimed);
            m.put("dropId", a.dropId());
            m.put("rewards", rewardRows(sharedConfig.dropItems(a.dropId())));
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
        long value = progress.of(playerId, a.cond(), a.target(), "achievement.json 第 " + a.id() + " 行");
        if (value < a.goal()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "成就尚未达成（需要 " + a.goal() + "，当前 " + Math.min(value, a.goal()) + "）");
        }
        List<DropDef.Item> rewards = sharedConfig.dropItems(a.dropId());
        if (rewards.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "achievement.json 第 " + a.id() + " 行没有配奖励（dropId=" + a.dropId() + "）");
        }
        // 先把行建出来并刷新缓存快照（progress 只是缓存，判定用的是上面的现查值）
        jdbc.update("INSERT INTO achievement_record (player_id, server_id, achievement_id, progress, claimed) "
                        + "SELECT id, server_id, ?, ?, 0 FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE progress = ?",
                achievementId, value, playerId, value);
        int rows = jdbc.update("UPDATE achievement_record SET claimed = 1, claimed_at = NOW(), progress = ? "
                        + "WHERE player_id = ? AND achievement_id = ? AND claimed = 0",
                value, playerId, achievementId);
        if (rows != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "该成就奖励已经领过了");
        }
        List<SettleService.Change> changes = changes(rewards, "成就 " + achievementId);
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_ACHIEVEMENT, rid);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("achievementId", a.id());
        out.put("progress", value);
        out.put("rewards", rewardRows(rewards));
        out.put("balances", balances);
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /** 同一 (cond, target) 一次列表只查一次。 */
    private long cachedProgress(Map<String, Long> cache, long playerId, AchievementDef.Achievement a) {
        String key = a.cond() + ":" + a.target();
        Long v = cache.get(key);
        if (v == null) {
            v = progress.of(playerId, a.cond(), a.target(), "achievement.json 第 " + a.id() + " 行");
            cache.put(key, v);
        }
        return v;
    }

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
        for (AchievementDef.Achievement a : def.rows()) {
            if (a.id() == achievementId) {
                return a;
            }
        }
        throw new BizException(ErrorCode.NOT_FOUND, "成就不存在: " + achievementId);
    }

    private static List<SettleService.Change> changes(List<DropDef.Item> rewards, String where) {
        if (rewards == null || rewards.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH, where + " 没有配奖励");
        }
        List<SettleService.Change> out = new ArrayList<>();
        for (DropDef.Item r : rewards) {
            if (r == null || r.key() == null || r.key().isBlank() || r.count() <= 0) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        where + " 的奖励项非法：key=" + (r == null ? null : r.key())
                                + " count=" + (r == null ? null : r.count()) + "（count 必须为正）");
            }
            out.add(new SettleService.Change(r.key(), r.count()));
        }
        return out;
    }

    private static List<Map<String, Object>> rewardRows(List<DropDef.Item> rewards) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (rewards == null) {
            return out;
        }
        for (DropDef.Item r : rewards) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", r.key());
            m.put("count", r.count());
            out.add(m);
        }
        return out;
    }
}
