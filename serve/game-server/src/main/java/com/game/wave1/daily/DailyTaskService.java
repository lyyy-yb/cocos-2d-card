package com.game.wave1.daily;

import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.wave1.Wave1Config;
import com.game.wave1.Wave1Time;
import com.game.wave1.signin.SigninService;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 每日任务：每天一组任务，做完领奖，零点重置。
 *
 * <p><b>进度一律现查，不落库。</b>理由与主线任务一致（见 {@code TaskService}）：
 * 进度本来就能从玩家真实数据推出来（等级、累计通关、累计战斗、今日是否签到），
 * 落一份进度就多一份会和真相不一致的机会——玩家升了级、进度表还停在上次快照，
 * 那份表就成了玩家投诉时的证据。{@code daily_task_record} 只记「今天哪个任务领过奖」。
 *
 * <p><b>重置靠 period 列</b>：主键是 {@code (player_id, task_id, period)}，
 * 换一天就是换一行；昨天的领奖记录仍在（客诉「我昨天领过了」要查得到）。
 *
 * <p><b>与主线任务的复用关系</b>：判定口径（现查进度）、发奖走
 * {@link SettleService}、幂等走 rid 三处完全一致，差别只有两处：
 * 进度条件表换成 {@code dailytask.json}、领奖记录换成按天重置的表。
 *
 * <p><b>与签到的复用关系</b>：{@code SIGNIN} 类任务的进度来自
 * {@link SigninService#signedToday(long)}——「今天签没签」只有一个真相来源，
 * 就是 {@code signin_record}；这里不去翻别的表，也不自己记一份。
 */
@Profile("!local")
@Service
public class DailyTaskService {

    /** 结算来源，写进 asset_log.reason，便于日报按来源聚合。 */
    public static final String REASON_DAILY_TASK = "DAILY_TASK";

    /** 支持的进度类型。内容线写了表外的类型要在启动/调用时炸出来，而不是静默当 0。 */
    private static final Set<String> SUPPORTED_TYPES =
            Set.of("SIGNIN", "LEVEL", "STAGE_CLEAR", "TOTAL_BATTLE");

    private final JdbcTemplate jdbc;
    private final SettleService settle;
    private final SigninService signin;
    private final DailyTaskDef def;

    /**
     * @param def 启动时读一次的配置：内容表在一个进程生命周期内不变，
     *             每请求读一次文件只会把 IO 变成延迟
     */
    public DailyTaskService(JdbcTemplate jdbc, Wave1Config config, SettleService settle, SigninService signin) {
        this.jdbc = jdbc;
        this.settle = settle;
        this.signin = signin;
        this.def = config.read("dailytask", DailyTaskDef.class);
        if (def.tasks() == null || def.tasks().isEmpty()) {
            throw new IllegalStateException("dailytask.json 里一条任务都没有");
        }
    }

    /**
     * 今日任务列表：每条带上进度、是否完成、是否已领、能否领。
     *
     * @return period 为今天（yyyy-MM-dd），tasks 为任务数组
     */
    public Map<String, Object> list(long playerId) {
        String period = Wave1Time.todayPeriod();
        Set<Integer> claimed = claimedTaskIds(playerId, period);
        List<Map<String, Object>> tasks = new ArrayList<>();
        for (DailyTaskDef.Task t : def.tasks()) {
            long progress = progress(playerId, t.type());
            boolean completed = progress >= t.target();
            boolean isClaimed = claimed.contains(t.id());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", t.id());
            m.put("name", t.name());
            m.put("nameTerm", t.nameTerm());
            m.put("descTerm", t.descTerm());
            m.put("type", t.type());
            m.put("target", t.target());
            m.put("progress", progress);
            m.put("completed", completed);
            m.put("claimed", isClaimed);
            m.put("claimable", completed && !isClaimed);
            m.put("rewards", rewardRows(t.rewards()));
            tasks.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("period", period);
        out.put("tasks", tasks);
        return out;
    }

    /**
     * 领取某条每日任务的奖励。
     *
     * <p>未完成拒绝；今天已领过拒绝（靠主键冲突，不靠「先查再插」——
     * 那两步之间会并发插出两行，玩家领两次奖）。
     * 领奖记录与发奖在同一事务：记录写成功但发奖失败，会留下一个「领过却没收到」
     * 的任务状态，那是查不出来的客诉。
     *
     * @param rid 客户端请求 id，用于幂等与资产流水
     */
    @Transactional
    public Map<String, Object> claim(long playerId, String rid, int taskId) {
        DailyTaskDef.Task t = taskOf(taskId);
        long progress = progress(playerId, t.type());
        if (progress < t.target()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "每日任务尚未完成（需要 " + t.target() + "，当前 " + progress + "）");
        }
        String period = Wave1Time.todayPeriod();
        try {
            jdbc.update("INSERT INTO daily_task_record "
                    + "(player_id, server_id, task_id, period, claimed, claimed_at) "
                    + "SELECT id, server_id, ?, ?, 1, NOW() FROM player WHERE id = ?", taskId, period, playerId);
        } catch (DuplicateKeyException e) {
            throw new BizException(ErrorCode.BIZ_ERROR, "该每日任务奖励今天已经领过了");
        }
        List<SettleService.Change> changes = changes(t.rewards(), "每日任务 " + taskId);
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_DAILY_TASK, rid);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("taskId", t.id());
        out.put("period", period);
        out.put("rewards", rewardRows(t.rewards()));
        out.put("balances", balances);
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /** 今天的领奖记录里已领过的任务 id。 */
    private Set<Integer> claimedTaskIds(long playerId, String period) {
        Set<Integer> ids = new LinkedHashSet<>();
        for (Integer id : jdbc.queryForList(
                "SELECT task_id FROM daily_task_record WHERE player_id = ? AND period = ?",
                Integer.class, playerId, period)) {
            ids.add(id);
        }
        return ids;
    }

    private DailyTaskDef.Task taskOf(int taskId) {
        for (DailyTaskDef.Task t : def.tasks()) {
            if (t.id() == taskId) {
                return t;
            }
        }
        throw new BizException(ErrorCode.NOT_FOUND, "每日任务不存在: " + taskId);
    }

    /**
     * 进度现查：真相永远来自玩家自己的数据，不读任何进度快照。
     *
     * <p>SIGNIN 问签到服务（{@code signin_record} 是唯一真相），
     * LEVEL 取 {@code player.level}，STAGE_CLEAR 取 {@code player_stage.clear_count} 之和，
     * TOTAL_BATTLE 取 {@code battle_report} 行数。
     */
    long progress(long playerId, String type) {
        if (type == null || !SUPPORTED_TYPES.contains(type)) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "dailytask.json 里的进度类型不认识：" + type
                            + "（支持 " + new java.util.TreeSet<>(SUPPORTED_TYPES) + "）");
        }
        return switch (type) {
            case "SIGNIN" -> signin.signedToday(playerId) ? 1L : 0L;
            case "LEVEL" -> levelOf(playerId);
            case "STAGE_CLEAR" -> count(
                    "SELECT COALESCE(SUM(clear_count), 0) FROM player_stage WHERE player_id = ?", playerId);
            case "TOTAL_BATTLE" -> count(
                    "SELECT COUNT(*) FROM battle_report WHERE player_id = ?", playerId);
            default -> throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "dailytask.json 里的进度类型不认识：" + type);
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

    private static List<SettleService.Change> changes(List<DailyTaskDef.Reward> rewards, String where) {
        if (rewards == null || rewards.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH, where + " 没有配奖励");
        }
        List<SettleService.Change> out = new ArrayList<>();
        for (DailyTaskDef.Reward r : rewards) {
            if (r == null || r.key() == null || r.key().isBlank() || r.count() <= 0) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        where + " 的奖励项非法：key=" + (r == null ? null : r.key())
                                + " count=" + (r == null ? null : r.count()) + "（count 必须为正）");
            }
            out.add(new SettleService.Change(r.key(), r.count()));
        }
        return out;
    }

    private static List<Map<String, Object>> rewardRows(List<DailyTaskDef.Reward> rewards) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (rewards == null) {
            return out;
        }
        for (DailyTaskDef.Reward r : rewards) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", r.key());
            m.put("count", r.count());
            out.add(m);
        }
        return out;
    }
}
