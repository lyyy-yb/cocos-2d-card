package com.game.wave1.activity;

import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Config;
import com.game.wave1.daily.DailyPeriod;
import com.game.wave1.daily.DailyTaskService;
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
 * 活跃度宝箱：当日活跃度到档就能领，每档每天一次，05:00 随每日任务一起重置。
 *
 * <p>配置是内容线权威表 {@code activity-box.json}（扁平 rows：id / nameTerm / activity / dropId），
 * 奖励按 {@code dropId} 经 {@link SharedConfig#dropItems} 从 drop.json 解。
 *
 * <p><b>「当日活跃度」只有一个来源</b>：{@link DailyTaskService#activityOf}——
 * 当日<b>已领取</b>的每日任务的 {@code activity} 之和。
 * 活跃度是领每日任务奖励时给的（不是「做完了就给」），所以活跃度宝箱天然排在
 * 每日任务后面：先把每日任务领了，档位才够得着。
 *
 * <p><b>每档每日限领 1 次</b>：靠主键 {@code (player_id, box_id, period)} 兜底，
 * 不靠「先查再插」——那两步之间会并发插出两行，玩家领两次奖。
 * {@code period} 用 {@link DailyPeriod#today()}（05:00 口径），
 * 与每日任务的周期是同一个，切日时两个玩法一起重置。
 *
 * <p><b>已领过怎么办</b>：回放同一份结果，不再发奖（幂等）。
 * 同一个 rid 的重放在控制器层（{@code IdempotentService}）逐字节回放上一次响应；
 * 换一个 rid 再来，服务层回放同一份业务结果（奖励与已领状态），
 * 余额字段给的是<b>当前</b>余额——{@code activity_box_record} 没有存原始响应，
 * 还原不出当时的余额，这一点在这里写死，别在别处假设它是原值。
 */
@Profile("!local")
@Service
public class ActivityBoxService {

    /** 结算来源，写进 asset_log.reason，便于日报按来源聚合。 */
    public static final String REASON_ACTIVITY_BOX = "ACTIVITY_BOX";

    private final JdbcTemplate jdbc;
    private final SettleService settle;
    private final SharedConfig sharedConfig;
    private final DailyTaskService dailyTasks;
    private final ActivityBoxDef def;

    public ActivityBoxService(JdbcTemplate jdbc, Wave1Config config, SharedConfig sharedConfig,
                              SettleService settle, DailyTaskService dailyTasks) {
        this.jdbc = jdbc;
        this.settle = settle;
        this.sharedConfig = sharedConfig;
        this.dailyTasks = dailyTasks;
        this.def = config.read("activity-box", ActivityBoxDef.class);
        if (def.rows().isEmpty()) {
            throw new IllegalStateException("activity-box.json 里一档宝箱都没配");
        }
    }

    /**
     * 宝箱列表：每档带上门槛、是否达标、是否已领、能否领、奖励预览。
     *
     * @return period 为当前周期（05:00 口径），activity 为玩家当日活跃度，boxes 为档位数组
     */
    public Map<String, Object> list(long playerId) {
        String period = DailyPeriod.today();
        long activity = dailyTasks.activityOf(playerId, period);
        Set<Integer> claimed = claimedBoxIds(playerId, period);
        List<Map<String, Object>> boxes = new ArrayList<>();
        for (ActivityBoxDef.Box b : def.rows()) {
            boolean reached = activity >= b.activity();
            boolean isClaimed = claimed.contains(b.id());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", b.id());
            m.put("nameTerm", b.nameTerm());
            m.put("activity", b.activity());
            m.put("dropId", b.dropId());
            m.put("reached", reached);
            m.put("claimed", isClaimed);
            m.put("claimable", reached && !isClaimed);
            m.put("rewards", rewardRows(sharedConfig.dropItems(b.dropId())));
            boxes.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("period", period);
        out.put("activity", activity);
        out.put("boxes", boxes);
        return out;
    }

    /**
     * 领取某档宝箱。
     *
     * <p>不达标拒绝；今天这一档已领过则回放同一份结果（不再发奖）；
     * 领奖记录与发奖在同一事务：记录写成功但发奖失败，会留下一个「领过却没收到」
     * 的状态，那是查不出来的客诉。
     *
     * @param rid 客户端请求 id，用于幂等与资产流水
     */
    @Transactional
    public Map<String, Object> claim(long playerId, String rid, int boxId) {
        ActivityBoxDef.Box box = boxOf(boxId);
        String period = DailyPeriod.today();
        long activity = dailyTasks.activityOf(playerId, period);
        List<DropDef.Item> rewards = sharedConfig.dropItems(box.dropId());
        if (rewards.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "activity-box.json 第 " + box.id() + " 档没有配奖励（dropId=" + box.dropId() + "）");
        }

        boolean fresh;
        try {
            jdbc.update("INSERT INTO activity_box_record "
                    + "(player_id, server_id, box_id, period, claimed_at) "
                    + "SELECT id, server_id, ?, ?, NOW() FROM player WHERE id = ?", boxId, period, playerId);
            fresh = true;
        } catch (DuplicateKeyException e) {
            // 这一档今天已经领过了：回放同一份结果，不再发一次奖。
            // 主键 (player_id, box_id, period) 就是「每档每日 1 次」的兜底。
            fresh = false;
        }
        if (!fresh) {
            return replay(playerId, box, period, activity, rewards);
        }
        // 门槛校验放在「首次领取」这条路上：没达标就抛异常，
        // 上面那条 INSERT 随事务一起回滚，不留「领过却没拿到」的记录。
        if (activity < box.activity()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "活跃度不足（需要 " + box.activity() + "，当前 " + activity + "）");
        }

        Map<String, Long> balances = settle.settle(playerId, changes(rewards, "活跃度宝箱 " + box.id()),
                REASON_ACTIVITY_BOX, rid);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("boxId", box.id());
        out.put("period", period);
        out.put("activity", activity);
        out.put("rewards", rewardRows(rewards));
        out.put("balances", balances);
        out.put("claimed", true);
        out.put("replayed", false);
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 已领过的档位回放：奖励与「已领」状态照原样返回，余额给当前值。
     *
     * <p>不重新发奖——发奖记录（{@code activity_box_record}）与资产流水都已经在库里，
     * 再发一次就是白给。
     */
    private Map<String, Object> replay(long playerId, ActivityBoxDef.Box box, String period,
                                       long activity, List<DropDef.Item> rewards) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("boxId", box.id());
        out.put("period", period);
        out.put("activity", activity);
        out.put("rewards", rewardRows(rewards));
        out.put("balances", settle.walletOf(playerId));
        out.put("claimed", true);
        out.put("replayed", true);
        return out;
    }

    /** 该周期已领过的宝箱档位 id。 */
    private Set<Integer> claimedBoxIds(long playerId, String period) {
        Set<Integer> ids = new LinkedHashSet<>();
        for (Integer id : jdbc.queryForList(
                "SELECT box_id FROM activity_box_record WHERE player_id = ? AND period = ?",
                Integer.class, playerId, period)) {
            ids.add(id);
        }
        return ids;
    }

    private ActivityBoxDef.Box boxOf(int boxId) {
        for (ActivityBoxDef.Box b : def.rows()) {
            if (b.id() == boxId) {
                return b;
            }
        }
        throw new BizException(ErrorCode.NOT_FOUND, "活跃度宝箱不存在: " + boxId);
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
