package com.game.wave2.activity;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.SettleService;
import com.game.biz.TaskService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.config.TaskDef;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 七日目标模板（{@code SEVEN_DAY}）：吃内容线权威表 {@code shared-config/seven-day.json}。
 *
 * <p><b>口径</b>（契约 §2.3）：
 * <ul>
 *   <li><b>建号后第 1 天开启</b>：以 {@code player.created_at} 的自然日（Asia/Shanghai）为第 1 天；</li>
 *   <li><b>7 天内每日解锁一档目标</b>：第 N 天解锁第 N 档；</li>
 *   <li><b>已解锁目标过期未领不补</b>：第 N 档<b>只在第 N 天可领</b>；</li>
 *   <li><b>进度现查</b>：{@code cond} 复用 {@link TaskDef#CONDS} 口径，走
 *       {@link TaskService#progress}（与主线任务 / 每日任务同一套查询）——
 *       <b>不另写一套进度计算</b>，否则迟早出现「主线说君主 5 级、七日说 4 级」。</li>
 * </ul>
 *
 * <p><b>领奖幂等</b>：{@code activity_record.claimed} 是<b>槽位位图</b>（bit N-1 = 第 N 档已领）。
 * 判重放在 WHERE 里（{@code (claimed & ?) = 0}），靠影响行数判断「是不是我领的」——
 * 不做「先查再改」，那两步之间会被并发插进来。
 *
 * <p><b>配置只读内容线权威表</b>：{@code shared-config/seven-day.json} 读不到就启动即报错。
 * 本轮<b>不做 jar 内 provisional 兜底</b>——七日的权威表已经在了，
 * 再在 {@code wave3/} 资源目录里放第二份，纯粹是给自己制造「两份真相」的机会。
 */
@Profile("!local")
@Component
public class SevenDayActivity {

    /** 活动类型名。 */
    public static final String TYPE = ActivityRegistry.TYPE_SEVEN_DAY;

    /** 业务时区：第几天按它切。 */
    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");

    /** 内容线的权威表文件名（放在 {@code game.config-dir} 目录下）。 */
    private static final String FILE_NAME = "seven-day.json";

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final TaskService tasks;
    private final SettleService settle;

    /** 七档目标（按 day 升序）。 */
    private final List<Target> targets;

    public SevenDayActivity(@Value("${game.config-dir:../shared-config}") String configDir,
                            ObjectMapper json, JdbcTemplate jdbc, SharedConfig config,
                            TaskService tasks, SettleService settle) {
        this.jdbc = jdbc;
        this.config = config;
        this.tasks = tasks;
        this.settle = settle;
        this.targets = load(Path.of(configDir).resolve(FILE_NAME), json);
    }

    /**
     * 一档目标（七日目标表的一行）。
     *
     * @param day     第几天（1..7）
     * @param nameTerm 名字条 id
     * @param descTerm 描述词条 id
     * @param cond    进度条件，见 {@link TaskDef#CONDS}
     * @param target  条件对象（{@code CLEAR_STAGE} 填关卡 id，其余填 0）
     * @param goal    目标值
     * @param dropId  奖励，引用 drop.json
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Target(int day, int nameTerm, int descTerm, String cond, int target,
                         long goal, int dropId) {
    }

    /** 七日目标表的形状：{@code {"table":"sevenDay","rows":[...]}}。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Table(List<Target> rows) {
        public Table {
            rows = rows == null ? List.of() : List.copyOf(rows);
        }
    }

    /** 七档目标（表内顺序）。 */
    public List<Target> targets() {
        return targets;
    }

    /** 一共几天（= 七日目标表的行数）。 */
    public int maxDay() {
        return targets.size();
    }

    // ---------------------------------------------------------------- 天数

    /**
     * 玩家当前是「建号后的第几天」。
     *
     * <p>第 1 天 = 建号当天；第 8 天 = 建号后 7 天。
     *
     * @param playerId 玩家
     */
    public int currentDay(long playerId) {
        List<Timestamp> rows = jdbc.queryForList(
                "SELECT created_at FROM player WHERE id = ?", Timestamp.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        LocalDate created = rows.get(0).toLocalDateTime().toLocalDate();
        LocalDate today = LocalDate.now(ZONE);
        return (int) (today.toEpochDay() - created.toEpochDay()) + 1;
    }

    // ---------------------------------------------------------------- 展示

    /**
     * 七日目标在列表里的样子：当前第几天 + 每一档的状态与进度。
     *
     * @param playerId   玩家
     * @param activityId 活动实例 id（决定用哪一份领奖位图）
     */
    public Map<String, Object> describe(long playerId, String activityId) {
        int currentDay = currentDay(playerId);
        int mask = claimedMask(playerId, activityId);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Target t : targets) {
            boolean unlocked = t.day() <= currentDay;
            boolean claimed = (mask & bitOf(t.day())) != 0;
            long progress = unlocked ? progressOf(playerId, t) : 0L;
            boolean expired = unlocked && t.day() < currentDay && !claimed;
            boolean claimable = unlocked && t.day() == currentDay
                    && !claimed && progress >= t.goal();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("day", t.day());
            m.put("nameTerm", t.nameTerm());
            m.put("descTerm", t.descTerm());
            m.put("cond", t.cond());
            m.put("target", t.target());
            m.put("goal", t.goal());
            m.put("dropId", t.dropId());
            m.put("progress", Math.min(progress, t.goal()));
            m.put("completed", unlocked && progress >= t.goal());
            m.put("unlocked", unlocked);
            m.put("claimed", claimed);
            m.put("expired", expired);
            m.put("claimable", claimable);
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("currentDay", currentDay);
        out.put("maxDay", maxDay());
        out.put("targets", items);
        return out;
    }

    // ---------------------------------------------------------------- 领奖

    /**
     * 领某一档目标的奖励（幂等）。
     *
     * @param playerId   玩家
     * @param serverId   区服
     * @param activityId 活动实例 id
     * @param target     第几档（1..7）
     * @param rid        请求 id（资产流水用）
     */
    public Map<String, Object> claim(long playerId, long serverId, String activityId,
                                     int target, String rid) {
        int currentDay = currentDay(playerId);
        if (currentDay > maxDay()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "七日目标已结束，未领取的档位不再补发");
        }
        Target t = targetOf(target);
        if (target > currentDay) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "第 " + target + " 天的目标尚未解锁（当前是第 " + currentDay + " 天）");
        }
        if (target < currentDay) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "第 " + target + " 天的目标已过期，不再补发");
        }
        long progress = progressOf(playerId, t);
        if (progress < t.goal()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "目标尚未完成（需要 " + t.goal() + "，当前 " + Math.min(progress, t.goal()) + "）");
        }
        List<DropDef.Item> items = requireRewards(t.dropId());

        // 记录行（先落一行，位图才有地方写）
        jdbc.update("INSERT IGNORE INTO activity_record "
                + "(player_id, activity_id, server_id, progress, claimed) VALUES (?, ?, ?, 0, 0)",
                playerId, activityId, serverId);

        // 判重放在 WHERE 里：并发两个领奖只有一个能把这一位置成 1
        int bit = bitOf(target);
        int updated = jdbc.update("UPDATE activity_record SET claimed = claimed | ? "
                + "WHERE player_id = ? AND activity_id = ? AND (claimed & ?) = 0",
                bit, playerId, activityId, bit);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("activityId", activityId);
        out.put("target", target);
        out.put("day", target);
        out.put("progress", Math.min(progress, t.goal()));
        out.put("goal", t.goal());
        out.put("rewards", rewardRows(items));
        out.put("claimed", true);
        if (updated == 1) {
            out.put("balances", settle.settle(playerId, changes(items, "七日目标 " + target),
                    ActivityService.REASON_ACTIVITY, rid));
            out.put("replayed", false);
        } else {
            // 已经领过了：回放同一份业务结果，绝不二次发奖。余额给当前值——
            // activity_record 没存当时的余额快照，还原不出原值，这里写死。
            out.put("balances", settle.walletOf(playerId));
            out.put("replayed", true);
        }
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /** 第 N 档对应的位。 */
    private static int bitOf(int day) {
        return 1 << (day - 1);
    }

    /** 玩家在这个活动里已领的档位位图。 */
    private int claimedMask(long playerId, String activityId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT claimed FROM activity_record WHERE player_id = ? AND activity_id = ?",
                Integer.class, playerId, activityId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    /**
     * 某档目标的进度（现查）。
     *
     * <p>条件不认识时**炸出来**，不静默当 0——静默 0 的表现是「这条目标永远完不成」，
     * 上线后极难定位。
     */
    private long progressOf(long playerId, Target t) {
        if (t.cond() == null || !TaskDef.CONDS.contains(t.cond())) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "seven-day.json 第 " + t.day() + " 行的进度条件不认识：" + t.cond()
                            + "（支持 " + TaskDef.CONDS + "）");
        }
        return tasks.progress(playerId, t.cond(), t.target());
    }

    /** 第几档对应的配置行。 */
    private Target targetOf(int day) {
        for (Target t : targets) {
            if (t.day() == day) {
                return t;
            }
        }
        throw new BizException(ErrorCode.NOT_FOUND, "七日目标不存在: 第 " + day + " 档");
    }

    /** 奖励：解不出来就是配置坏了，必须报错，不能发一个没有奖励的目标。 */
    private List<DropDef.Item> requireRewards(int dropId) {
        List<DropDef.Item> items;
        try {
            items = config.dropItems(dropId);
        } catch (RuntimeException e) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "七日目标奖励配置有问题（dropId=" + dropId + "）：" + e.getMessage());
        }
        if (items.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "七日目标没有配奖励（dropId=" + dropId + "）");
        }
        return items;
    }

    private static List<SettleService.Change> changes(List<DropDef.Item> items, String where) {
        List<SettleService.Change> out = new ArrayList<>();
        for (DropDef.Item it : items) {
            if (it == null || it.key() == null || it.key().isBlank() || it.count() <= 0) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        where + " 的奖励项非法：key=" + (it == null ? null : it.key())
                                + " count=" + (it == null ? 0 : it.count()) + "（count 必须为正）");
            }
            out.add(new SettleService.Change(it.key(), it.count()));
        }
        return out;
    }

    private static List<Map<String, Object>> rewardRows(List<DropDef.Item> items) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (items == null) {
            return out;
        }
        for (DropDef.Item it : items) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", it.key());
            m.put("count", it.count());
            out.add(m);
        }
        return out;
    }

    /** 读七目标表；读不到或坏了都直接炸（构造器里加载，不懒加载）。 */
    private List<Target> load(Path p, ObjectMapper json) {
        if (!Files.exists(p)) {
            throw new IllegalStateException(
                    "缺少七日目标表 " + FILE_NAME + "（内容线的权威表）：" + p.toAbsolutePath());
        }
        Table table;
        try {
            table = json.readValue(p.toFile(), Table.class);
        } catch (Exception e) {
            throw new IllegalStateException("读七日目标表失败：" + p.toAbsolutePath(), e);
        }
        if (table.rows().isEmpty()) {
            throw new IllegalStateException(FILE_NAME + " 里一条目标都没有");
        }
        List<Target> sorted = new ArrayList<>(table.rows());
        sorted.sort(java.util.Comparator.comparingInt(Target::day));
        return List.copyOf(sorted);
    }
}
