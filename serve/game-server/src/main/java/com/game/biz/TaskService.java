package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.config.TaskDef;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 主线任务（M3）：一条按 order 排好的链，领完一个出现下一个。
 *
 * <p>进度不存库，每次按 {@link TaskDef} 的条件现查（理由见 TaskDef 与 V10 注释）。
 * 领奖走 settle（铁律 5），与写领奖记录在同一事务；记录表主键兜底防重领。
 */
@Profile("!local")
@Service
public class TaskService {

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;
    private final FormationService formations;
    private final LineupService lineups;

    public TaskService(JdbcTemplate jdbc, SharedConfig config, SettleService settle, FormationService formations,
                       LineupService lineups) {
        this.lineups = lineups;
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
        this.formations = formations;
    }

    /** 当前主线任务；整条链领完时 {@code taskId} 为 null、{@code allDone} 为 true。 */
    public Map<String, Object> main(long playerId) {
        TaskDef t = currentMain(playerId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("allDone", t == null);
        if (t == null) {
            out.put("taskId", null);
            return out;
        }
        long progress = Math.min(progress(playerId, t), t.goal());
        out.put("taskId", t.id());
        out.put("order", t.order());
        out.put("total", config.mainTasks().size());
        out.put("descTerm", t.descTerm());
        out.put("cond", t.cond());
        out.put("target", t.target());
        out.put("progress", progress);
        out.put("goal", t.goal());
        out.put("completed", progress >= t.goal());
        out.put("rewards", rows(config.dropItems(t.dropId())));
        return out;
    }

    /** 领取当前主线任务奖励。未完成拒绝；返回奖励、余额与下一个任务。 */
    @Transactional
    public Map<String, Object> claimMain(long playerId, String rid) {
        TaskDef t = currentMain(playerId);
        if (t == null) {
            throw new BizException(ErrorCode.BIZ_ERROR, "主线任务已全部完成");
        }
        if (progress(playerId, t) < t.goal()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "任务尚未完成");
        }
        try {
            jdbc.update("INSERT INTO task_record (player_id, task_id, server_id, rid) "
                    + "SELECT id, ?, server_id, ? FROM player WHERE id = ?", t.id(), rid, playerId);
        } catch (DuplicateKeyException e) {
            throw new BizException(ErrorCode.BIZ_ERROR, "该任务奖励已领取");
        }
        List<SettleService.Change> changes = new ArrayList<>();
        for (DropDef.Item it : config.dropItems(t.dropId())) {
            changes.add(new SettleService.Change(it.key(), it.count()));
        }
        Map<String, Long> balances = settle.settle(playerId, changes, SettleService.REASON_TASK, rid);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("taskId", t.id());
        out.put("rewards", rows(config.dropItems(t.dropId())));
        out.put("balances", balances);
        out.put("next", main(playerId));
        return out;
    }

    /** 链上第一个没领过的主线任务。 */
    private TaskDef currentMain(long playerId) {
        Set<Integer> claimed = Set.copyOf(jdbc.queryForList(
                "SELECT task_id FROM task_record WHERE player_id = ?", Integer.class, playerId));
        for (TaskDef t : config.mainTasks()) {
            if (!claimed.contains(t.id())) {
                return t;
            }
        }
        return null;
    }

    /** 按条件现查进度。新增条件：TaskDef.CONDS 加枚举 + 这里加分支，校验器会拦住只加了一半的情况。 */
    long progress(long playerId, TaskDef t) {
        return progress(playerId, t.cond(), t.target());
    }

    /**
     * 按 {@code cond} 现查进度——主线任务、每日任务、成就共用这一份映射。
     *
     * <p>波 1 的 {@code daily-task.json} / {@code achievement.json}（内容线权威表）的 {@code cond}
     * 列复用 {@link TaskDef#CONDS} 口径，所以进度查询也只能有一份：
     * 各写一套迟早出现「主线说君主 5 级、成就说 4 级」。公开给
     * {@code com.game.wave1.Wave1Progress} 调用。
     *
     * @param playerId 玩家
     * @param cond     条件，见 {@link TaskDef#CONDS}
     * @param target   条件对象：{@code CLEAR_STAGE} 填关卡 id，其它条件填 0
     * @return 当前进度值
     */
    public long progress(long playerId, String cond, int target) {
        return switch (cond) {
            // target = 关卡 id：「这一关通了没有」；target = 0：「任意关卡通了几次」——
            // 内容线 daily-task.json 第 1 行就是这么用的（CLEAR_STAGE / target 0 / goal 3）。
            // 主线 task.json 的 CLEAR_STAGE 都带关卡 id，走不到 target=0 这一支。
            case TaskDef.CLEAR_STAGE -> target == 0
                    ? count("SELECT COALESCE(SUM(clear_count), 0) FROM player_stage WHERE player_id = ?", playerId)
                    : count("SELECT COUNT(*) FROM player_stage "
                            + "WHERE player_id = ? AND stage_id = ? AND clear_count > 0", playerId, target) > 0 ? 1 : 0;
            case TaskDef.LORD_LEVEL -> count("SELECT COALESCE(MAX(c.level), 0) FROM player_lord l "
                    + "JOIN player_card c ON c.card_uid = l.linked_card_uid WHERE l.player_id = ?", playerId);
            // 现算并落库：player.power 只在升级时刷新，抽卡 / 换阵后读库会是旧值（M3 验收机器人发现，新号甚至是 0）
            case TaskDef.POWER -> lineups.refreshPlayerPower(playerId);
            case TaskDef.GACHA_DRAWS -> count("SELECT COALESCE(SUM(total_draws), 0) FROM player_gacha "
                    + "WHERE player_id = ?", playerId);
            case TaskDef.LINEUP_SIZE -> formations.load(playerId, FormationService.TYPE_MAIN).stream()
                    .filter(c -> c != null).count();
            // 资产流水按请求记：一次领取 / 一次扫荡可能写多行（每种资源一行），按 rid 去重才是"次数"
            case TaskDef.IDLE_CLAIM -> count("SELECT COUNT(DISTINCT rid) FROM asset_log "
                    + "WHERE player_id = ? AND reason IN (?, ?)", playerId,
                    SettleService.REASON_IDLE, SettleService.REASON_QUICK_IDLE);
            case TaskDef.SWEEP -> count("SELECT COUNT(DISTINCT rid) FROM asset_log "
                    + "WHERE player_id = ? AND reason = ?", playerId, SettleService.REASON_SWEEP);
            default -> throw new IllegalStateException("未实现的任务条件: " + cond);
        };
    }

    private long count(String sql, Object... args) {
        Long v = jdbc.queryForObject(sql, Long.class, args);
        return v == null ? 0 : v;
    }

    private static List<Map<String, Object>> rows(List<DropDef.Item> items) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (DropDef.Item it : items) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", it.key());
            m.put("count", it.count());
            out.add(m);
        }
        return out;
    }
}
