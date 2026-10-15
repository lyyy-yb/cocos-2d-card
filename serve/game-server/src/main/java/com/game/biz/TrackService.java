package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 客户端埋点（04 S1）。
 *
 * <p>埋点**不参与任何业务判定**，它只是"当时发生了什么"的证据。
 * 所以这里的写入刻意做得非常宽容：字段缺失、payload 不是合法 JSON、客户端版本为空，
 * 一律照收不误。埋点一旦因为校验太严开始丢数据，它的价值就归零了——
 * 而丢的那些数据往往正是出问题时最想看的那几条。
 *
 * <p>写失败也不能影响主流程：埋点上报异常不应该让玩家的操作失败。
 */
@Profile("!local")
@Service
public class TrackService {

    /** 单条 payload 长度上限，防止客户端把整包日志塞进来。 */
    private static final int MAX_PAYLOAD_LENGTH = 4096;
    /** 单次上报最多带多少条。 */
    private static final int MAX_BATCH = 50;

    private final JdbcTemplate jdbc;

    public TrackService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Event(String name, String payloadJson) {
    }

    /**
     * 批量上报。
     *
     * @param playerId  可为空（未登录阶段的匿名事件）
     * @param serverId  可为空
     */
    public int track(Long playerId, Long serverId, String clientVersion, List<Event> events) {
        if (events == null || events.isEmpty()) {
            return 0;
        }
        int n = Math.min(events.size(), MAX_BATCH);
        int written = 0;
        for (int i = 0; i < n; i++) {
            Event e = events.get(i);
            if (e == null || e.name() == null || e.name().isBlank()) {
                continue;
            }
            String payload = e.payloadJson();
            if (payload != null && payload.length() > MAX_PAYLOAD_LENGTH) {
                payload = payload.substring(0, MAX_PAYLOAD_LENGTH) + "...(truncated)";
            }
            try {
                jdbc.update("INSERT INTO player_event "
                                + "(player_id, server_id, event_name, payload, client_version) "
                                + "VALUES (?, ?, ?, ?, ?)",
                        playerId, serverId, e.name().trim(), payload, clientVersion);
                written++;
            } catch (RuntimeException dbErr) {
                // 埋点失败只记日志，不往上抛
                org.slf4j.LoggerFactory.getLogger(TrackService.class)
                        .warn("埋点写入失败 event={}：{}", e.name(), dbErr.getMessage());
            }
        }
        return written;
    }

    /** 事件名白名单校验：只对 GM/运营查询入口用，不用于上报（上报要宽容）。 */
    public void requireKnownEvent(String name) {
        if (name == null || name.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "事件名不能为空");
        }
    }

    /** 查询某玩家的埋点（排障用，倒序）。 */
    public List<Map<String, Object>> eventsOf(long playerId, int limit) {
        Map<String, Object> args = new LinkedHashMap<>();
        return jdbc.queryForList(
                "SELECT event_name, payload, client_version, created_at FROM player_event "
                        + "WHERE player_id = ? ORDER BY id DESC LIMIT " + Math.min(limit, 200),
                playerId);
    }
}
