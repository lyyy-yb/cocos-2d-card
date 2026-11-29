package com.game.wave2.activity;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.ws.WsCmd;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 活动实例的注册与查询（读 {@code activity_registry} 表）。
 *
 * <p>活动框架要解决的是「每加一个活动就要建一套表」：
 * <ul>
 *   <li>{@code activity_registry} —— <b>活动实例</b>（开哪个活动、开多久、参数是什么）；</li>
 *   <li>{@code activity_record} —— 玩家在某活动里的进度与领奖状态（由 {@link ActivityService} 写）。</li>
 * </ul>
 *
 * <p><b>进度不按活动类型分表</b>：签到 / 累充 / 兑换 / 七日 的进度形态不同，
 * 但「进度 + 是否领过 + 领奖幂等」这三件事是共性的；
 * 差异放在 {@code activity_type + params_json} 里，模板层再按类型解释。
 *
 * <p><b>开 / 关 / 结束靠 {@code state}</b>：0=未开始 1=进行中 2=已结束。
 * 注册时按时间窗自动算 state；运营可以再用 {@link #setState} 手动开 / 关。
 */
@Profile("!local")
@Component
public class ActivityRegistry {

    /** 七日目标（新手引导）模板。 */
    public static final String TYPE_SEVEN_DAY = "SEVEN_DAY";
    /** 累充模板（累计充值 / 消费达档）。 */
    public static final String TYPE_ACCUMULATE = "ACCUMULATE";
    /** 兑换模板（积分 / 代币换物品）。 */
    public static final String TYPE_EXCHANGE = "EXCHANGE";
    /** 签到模板。 */
    public static final String TYPE_SIGNIN = "SIGNIN";

    /** 全部活动类型。 */
    public static final Set<String> TYPES = Set.of(
            TYPE_SEVEN_DAY, TYPE_ACCUMULATE, TYPE_EXCHANGE, TYPE_SIGNIN);

    /** 状态：未开始。 */
    public static final int STATE_NOT_STARTED = 0;
    /** 状态：进行中。 */
    public static final int STATE_RUNNING = 1;
    /** 状态：已结束。 */
    public static final int STATE_ENDED = 2;

    /** cmd 号段 1240~1249 的起点（与 {@link WsCmd} 同源）。 */
    public static final int CMD_LIST = WsCmd.ACTIVITY_BASE;
    /** 活动列表。 */
    public static final int CMD_CLAIM = WsCmd.ACTIVITY_BASE + 1;
    /** 领奖。 */

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public ActivityRegistry(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /**
     * 注册 / 更新一个活动实例。
     *
     * <p>同一个 {@code activity_id} 重复注册 = <b>更新</b>（活动改期、改参数就是这么干的），
     * 不是报错——后台配错了想改回来是常事。
     *
     * @param activityId 活动实例 id（同类型多期时带期号）
     * @param serverId   区服
     * @param type       活动类型
     * @param configId   对应的内容表 id（七日目标等）
     * @param startAt    开始时间
     * @param endAt      结束时间
     * @param paramsJson 后台参数（JSON 文本；留空 = null）
     * @return 注册后的实例
     */
    public ActivityInstance register(String activityId, long serverId, String type, int configId,
                                      LocalDateTime startAt, LocalDateTime endAt, String paramsJson) {
        if (activityId == null || activityId.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 activityId");
        }
        if (type == null || !TYPES.contains(type)) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "活动类型不认识：" + type + "（支持 " + TYPES + "）");
        }
        if (startAt == null || endAt == null || !endAt.isAfter(startAt)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "活动时间窗不对：endAt 必须晚于 startAt");
        }
        String params = normalizeParams(paramsJson);
        int state = stateOf(startAt, endAt, LocalDateTime.now());
        jdbc.update("INSERT INTO activity_registry "
                        + "(activity_id, server_id, activity_type, config_id, start_at, end_at, state, params_json) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?) "
                        + "ON DUPLICATE KEY UPDATE activity_type = VALUES(activity_type), "
                        + "config_id = VALUES(config_id), start_at = VALUES(start_at), "
                        + "end_at = VALUES(end_at), state = VALUES(state), params_json = VALUES(params_json)",
                activityId, serverId, type, configId,
                Timestamp.valueOf(startAt), Timestamp.valueOf(endAt), state, params);
        return find(activityId, serverId);
    }

    /**
     * 查一个活动实例。
     *
     * @return 不存在返回 null
     */
    public ActivityInstance find(String activityId, long serverId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT activity_id, server_id, activity_type, config_id, start_at, end_at, state, params_json "
                        + "FROM activity_registry WHERE activity_id = ? AND server_id = ?",
                activityId, serverId);
        return rows.isEmpty() ? null : toInstance(rows.get(0));
    }

    /** 某服进行中的活动（state=1），按开始时间排。 */
    public List<ActivityInstance> active(long serverId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT activity_id, server_id, activity_type, config_id, start_at, end_at, state, params_json "
                        + "FROM activity_registry WHERE server_id = ? AND state = ? ORDER BY start_at, activity_id",
                serverId, STATE_RUNNING);
        List<ActivityInstance> out = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            out.add(toInstance(row));
        }
        return out;
    }

    /**
     * 手动开关活动（运营用）：开 = 1，关 / 结束 = 2。
     *
     * @param state 目标状态
     */
    public void setState(String activityId, long serverId, int state) {
        if (state != STATE_NOT_STARTED && state != STATE_RUNNING && state != STATE_ENDED) {
            throw new BizException(ErrorCode.PARAM_INVALID, "活动状态只能是 0 / 1 / 2，实际 " + state);
        }
        int updated = jdbc.update(
                "UPDATE activity_registry SET state = ? WHERE activity_id = ? AND server_id = ?",
                state, activityId, serverId);
        if (updated != 1) {
            throw new BizException(ErrorCode.NOT_FOUND, "活动不存在: " + activityId);
        }
    }

    /** 时间窗 → 状态。 */
    private static int stateOf(LocalDateTime startAt, LocalDateTime endAt, LocalDateTime now) {
        if (now.isBefore(startAt)) {
            return STATE_NOT_STARTED;
        }
        return now.isBefore(endAt) ? STATE_RUNNING : STATE_ENDED;
    }

    /** params_json 必须是合法 JSON（或空）；列是 JSON 类型，塞非法 JSON 会直接报错。 */
    private String normalizeParams(String paramsJson) {
        if (paramsJson == null || paramsJson.isBlank()) {
            return null;
        }
        String trimmed = paramsJson.trim();
        try {
            json.readTree(trimmed);
        } catch (Exception e) {
            throw new BizException(ErrorCode.PARAM_INVALID, "paramsJson 不是合法 JSON");
        }
        return trimmed;
    }

    private static ActivityInstance toInstance(Map<String, Object> row) {
        return new ActivityInstance(
                String.valueOf(row.get("activity_id")),
                longOf(row.get("server_id")),
                String.valueOf(row.get("activity_type")),
                intOf(row.get("config_id")),
                timeOf(row.get("start_at")),
                timeOf(row.get("end_at")),
                intOf(row.get("state")),
                row.get("params_json") == null ? null : String.valueOf(row.get("params_json")));
    }

    /** 一个活动实例。 */
    public record ActivityInstance(String activityId, long serverId, String type, int configId,
                                   LocalDateTime startAt, LocalDateTime endAt, int state,
                                   String paramsJson) {
    }

    private static LocalDateTime timeOf(Object v) {
        if (v instanceof Timestamp ts) {
            return ts.toLocalDateTime();
        }
        if (v instanceof LocalDateTime dt) {
            return dt;
        }
        return null;
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static long longOf(Object v) {
        return v instanceof Number n ? n.longValue() : 0L;
    }
}
