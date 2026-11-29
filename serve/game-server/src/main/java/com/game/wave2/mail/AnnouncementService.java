package com.game.wave2.mail;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 全服公告。
 *
 * <p>公告是<b>按服</b>的（{@code announcement} 主键是 {@code (announce_id, server_id)}），
 * 有生效区间：只有 {@code start_at <= now <= end_at} 的公告才有效。
 * 有效性判断交给数据库的 {@code NOW()}，与服务端的比较口径完全一致——
 * 一边用 JVM 时钟、一边用数据库时钟，早晚会差出「公告提前一小时消失」这种问题。
 *
 * <p><b>排序</b>：{@code priority} 大的在前（数字越大越重要），同优先级按开始时间新的在前。
 *
 * <p><b>推送</b>：只有「发布当下就生效」的公告才推（cmd 10021）。
 * 还没生效的公告推过去，客户端会弹一条现在还不能看的公告。
 * 「到了生效时刻自动推」需要定时任务，本轮没做——客户端拉列表时能拿到，
 * 所以不影响功能，只影响「公告生效那一刻的即时性」。
 */
@Profile("!local")
@Service
public class AnnouncementService {

    private final JdbcTemplate jdbc;
    private final MailPushService push;

    public AnnouncementService(JdbcTemplate jdbc, MailPushService push) {
        this.jdbc = jdbc;
        this.push = push;
    }

    /** 有效公告（按 priority 降序）。 */
    public List<Map<String, Object>> active(long serverId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT announce_id, server_id, title_term, body_term, priority, start_at, end_at "
                        + "FROM announcement WHERE server_id = ? "
                        + "AND start_at <= NOW() AND NOW() <= end_at "
                        + "ORDER BY priority DESC, start_at DESC, announce_id ASC",
                serverId);
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("announceId", str(row.get("announce_id")));
            m.put("serverId", longOf(row.get("server_id")));
            m.put("titleTerm", intOf(row.get("title_term")));
            m.put("bodyTerm", intOf(row.get("body_term")));
            m.put("priority", intOf(row.get("priority")));
            m.put("startAt", millis(row.get("start_at")));
            m.put("endAt", millis(row.get("end_at")));
            out.add(m);
        }
        return out;
    }

    /**
     * 发一条公告（写库 + 推送）。
     *
     * <p>同一个 {@code announceId} 重复发是<b>覆盖</b>不是追加：主键
     * {@code (announce_id, server_id)} 冲突就更新内容与生效区间——
     * 运营改公告内容是常事，追加一条同 id 的新公告反而会让客户端看到两条。
     */
    @Transactional
    public Map<String, Object> publish(String announceId, long serverId, int titleTerm, int bodyTerm,
                                       int priority, LocalDateTime startAt, LocalDateTime endAt) {
        if (announceId == null || announceId.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 announceId");
        }
        String id = announceId.trim();
        if (id.length() > 64) {
            throw new BizException(ErrorCode.PARAM_INVALID, "announceId 长度不能超过 64");
        }
        if (startAt == null || endAt == null) {
            throw new BizException(ErrorCode.PARAM_INVALID, "公告必须带生效区间（startAt / endAt）");
        }
        if (endAt.isBefore(startAt)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "公告的结束时间不能早于开始时间");
        }

        jdbc.update("INSERT INTO announcement (announce_id, server_id, title_term, body_term, priority, "
                        + "start_at, end_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NOW()) "
                        + "ON DUPLICATE KEY UPDATE title_term = VALUES(title_term), "
                        + "body_term = VALUES(body_term), priority = VALUES(priority), "
                        + "start_at = VALUES(start_at), end_at = VALUES(end_at)",
                id, serverId, titleTerm, bodyTerm, priority,
                Timestamp.valueOf(startAt), Timestamp.valueOf(endAt));

        // 是否当下就生效，用数据库的时钟判断（与列表口径一致）
        Integer effective = jdbc.queryForObject(
                "SELECT COUNT(*) FROM announcement WHERE announce_id = ? AND server_id = ? "
                        + "AND start_at <= NOW() AND NOW() <= end_at",
                Integer.class, id, serverId);
        boolean now = effective != null && effective > 0;

        if (now) {
            net.Mail.AnnouncePushMessage body = net.Mail.AnnouncePushMessage.newBuilder()
                    .setAnnounceId(id)
                    .setTitleTerm(titleTerm)
                    .setBodyTerm(bodyTerm)
                    .setPriority(priority)
                    .setStartAt(millis(startAt))
                    .setEndAt(millis(endAt))
                    .build();
            List<Long> targets = push.onlinePlayersOfServer(serverId);
            push.pushToAll(targets, MailDef.PUSH_ANNOUNCEMENT, pid -> body);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("announceId", id);
        out.put("serverId", serverId);
        out.put("priority", priority);
        out.put("effective", now);
        out.put("pushed", now);
        return out;
    }

    private static Long millis(LocalDateTime dt) {
        return dt == null ? null : dt.atZone(MailDef.ZONE).toInstant().toEpochMilli();
    }

    private static Long millis(Object v) {
        if (v instanceof LocalDateTime dt) {
            return dt.atZone(MailDef.ZONE).toInstant().toEpochMilli();
        }
        if (v instanceof java.util.Date d) {
            return d.toInstant().toEpochMilli();
        }
        return null;
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static long longOf(Object v) {
        return v instanceof Number n ? n.longValue() : 0L;
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }
}
