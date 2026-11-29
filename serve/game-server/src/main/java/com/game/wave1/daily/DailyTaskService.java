package com.game.wave1.daily;

import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Config;
import java.util.ArrayList;
import java.util.HashMap;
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
 * 每日任务：每天一组任务，做完领奖，<b>05:00 重置</b>。
 *
 * <p>配置是内容线权威表 {@code daily-task.json}（扁平 rows：id / descTerm / cond / target /
 * goal / activity / dropId）。奖励按 {@code dropId} 经 {@link SharedConfig#dropItems} 从 drop.json 解。
 *
 * <p><b>进度一律现查，不落库。</b>理由与主线任务一致（见 {@code TaskService}）：
 * 进度本来就能从玩家真实数据推出来（等级、累计通关、累计战斗、今日是否签到），
 * 落一份进度就多一份会和真相不一致的机会——玩家升了级、进度表还停在上次快照，
 * 那份表就成了玩家投诉时的证据。{@code daily_task_record} 只记「今天哪个任务领过奖」。
 *
 * <p><b>进度口径与主线任务不同</b>：主线（以及成就）是终身累计，每日任务按表注释是
 * 「goal 为<b>当日累计</b>目标」，所以事件类条件按天切片、状态类取当前值，
 * 分流在 {@link DailyTaskProgress} 一处做。成就那边不动——成就是终身累计，
 * 口径本来就不该变。
 *
 * <p><b>重置靠 period 列</b>：主键是 {@code (player_id, task_id, period)}，
 * 换一天就是换一行；昨天的领奖记录仍在（客诉「我昨天领过了」要查得到）。
 *
 * <p><b>与主线任务的复用关系</b>：判定口径（现查进度）、发奖走
 * {@link SettleService}、幂等走 rid 三处完全一致，差别只有两处：
 * 进度条件表换成 {@code daily-task.json}、领奖记录换成按天重置的表。
 *
 * <p><b>与签到的复用关系</b>：{@code SIGNIN} 类任务的进度来自
 * {@link com.game.wave1.daily.DailyTaskProgress} → {@code SigninService#signedSince}——
 * 判据是「{@code signin_day_record.sign_date} ≥ <b>周期起点</b>」，
 * 即<b>本周期内有没有签过</b>，而不是「自然日今天签没签」。
 * 每日任务的周期按 05:00 切、签到面板按自然日历，00:00~05:00 之间两者错开 5 小时，
 * 按自然日判会算出一个与周期对不上的答案；真相来源只有逐日明细表一份，
 * 这里不自己记一份。（当前权威表里没有 SIGNIN 条件，但映射保留，内容线随时可以加。）
 */
@Profile("!local")
@Service
public class DailyTaskService {

    /** 结算来源，写进 asset_log.reason，便于日报按来源聚合。 */
    public static final String REASON_DAILY_TASK = "DAILY_TASK";

    private final JdbcTemplate jdbc;
    private final SettleService settle;
    private final SharedConfig sharedConfig;
    private final DailyTaskProgress progress;
    private final DailyTaskDef def;

    /**
     * @param def 启动时读一次的配置：内容表在一个进程生命周期内不变，
     *             每请求读一次文件只会把 IO 变成延迟
     */
    public DailyTaskService(JdbcTemplate jdbc, Wave1Config config, SharedConfig sharedConfig,
                            SettleService settle, DailyTaskProgress progress) {
        this.jdbc = jdbc;
        this.settle = settle;
        this.sharedConfig = sharedConfig;
        this.progress = progress;
        this.def = config.read("daily-task", DailyTaskDef.class);
        if (def.rows().isEmpty()) {
            throw new IllegalStateException("daily-task.json 里一条任务都没有");
        }
    }

    /**
     * 今日任务列表：每条带上进度、是否完成、是否已领、能否领。
     *
     * @return period 为今天（yyyy-MM-dd），tasks 为任务数组
     */
    public Map<String, Object> list(long playerId) {
        String period = DailyPeriod.today();
        Set<Integer> claimed = claimedTaskIds(playerId, period);
        // 同一个 (cond, target) 在表里会重复出现（两条 CLEAR_STAGE、两条 SWEEP……），
        // 一次列表只查一次库。
        Map<String, Long> cache = new HashMap<>();
        long activity = activityOf(playerId, period, claimed);
        List<Map<String, Object>> tasks = new ArrayList<>();
        for (DailyTaskDef.Task t : def.rows()) {
            String key = t.cond() + ":" + t.target();
            Long value = cache.get(key);
            if (value == null) {
                value = progress.of(playerId, t.cond(), t.target(), "daily-task.json 第 " + t.id() + " 行");
                cache.put(key, value);
            }
            boolean completed = value >= t.goal();
            boolean isClaimed = claimed.contains(t.id());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", t.id());
            m.put("descTerm", t.descTerm());
            m.put("cond", t.cond());
            m.put("target", t.target());
            m.put("goal", t.goal());
            m.put("activity", t.activity());
            m.put("progress", Math.min(value, t.goal()));
            m.put("completed", completed);
            m.put("claimed", isClaimed);
            m.put("claimable", completed && !isClaimed);
            m.put("dropId", t.dropId());
            m.put("rewards", rewardRows(sharedConfig.dropItems(t.dropId())));
            tasks.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("period", period);
        out.put("activity", activity);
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
        long value = progress.of(playerId, t.cond(), t.target(), "daily-task.json 第 " + t.id() + " 行");
        if (value < t.goal()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "每日任务尚未完成（需要 " + t.goal() + "，当前 " + Math.min(value, t.goal()) + "）");
        }
        List<DropDef.Item> rewards = sharedConfig.dropItems(t.dropId());
        if (rewards.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "daily-task.json 第 " + t.id() + " 行没有配奖励（dropId=" + t.dropId() + "）");
        }
        String period = DailyPeriod.today();
        try {
            jdbc.update("INSERT INTO daily_task_record "
                    + "(player_id, server_id, task_id, period, claimed, claimed_at) "
                    + "SELECT id, server_id, ?, ?, 1, NOW() FROM player WHERE id = ?", taskId, period, playerId);
        } catch (DuplicateKeyException e) {
            throw new BizException(ErrorCode.BIZ_ERROR, "该每日任务奖励今天已经领过了");
        }
        List<SettleService.Change> changes = changes(rewards, "每日任务 " + taskId);
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_DAILY_TASK, rid);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("taskId", t.id());
        out.put("period", period);
        out.put("activity", t.activity());
        out.put("rewards", rewardRows(rewards));
        out.put("balances", balances);
        return out;
    }

    /**
     * 某周期内玩家已领取的每日任务累计活跃度。
     *
     * <p><b>「当日活跃度」= 当日已领取的每日任务的 {@code activity} 之和</b>——
     * 活跃度是<b>领</b>任务奖励时给的（{@link #claim} 的返回值里就带着它），
     * 不是「做完了就给」。玩家做完任务但没领奖，活跃度不涨；
     * 否则玩家可以攒着不领、一次把 120 活跃度全拿到手，宝箱档位就失去了
     * 「每天推进一点」的意义。
     *
     * <p>活跃度宝箱（{@code activity-box.json}）按这个数判档位，
     * 所以这个口径只有这一处实现，别处不要另算一份。
     *
     * @param playerId 玩家
     * @param period   周期标签（{@link DailyPeriod#today()}）
     * @return 该周期内的活跃度总和
     */
    public long activityOf(long playerId, String period) {
        return activityOf(playerId, period, claimedTaskIds(playerId, period));
    }

    // ---------------------------------------------------------------- 内部

    /** 活跃度 = 已领任务的 {@code activity} 之和。 */
    private long activityOf(long playerId, String period, Set<Integer> claimed) {
        long sum = 0L;
        for (DailyTaskDef.Task t : def.rows()) {
            if (claimed.contains(t.id())) {
                sum += t.activity();
            }
        }
        return sum;
    }

    /** 该周期领奖记录里已领过的任务 id。 */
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
        for (DailyTaskDef.Task t : def.rows()) {
            if (t.id() == taskId) {
                return t;
            }
        }
        throw new BizException(ErrorCode.NOT_FOUND, "每日任务不存在: " + taskId);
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
