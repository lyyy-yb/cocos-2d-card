package com.game.wave5;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * 聊天/好友共用的数据访问（波 5）。
 *
 * <p>有向行模型（schema-chat-friends.md F1~F6）：一行一个方向，好友 = 双向 ACCEPTED，
 * 拉黑 = 单向 BLOCKED + 删双向 ACCEPTED。所有「双向」判定都在这里收口，别处不写方向 SQL。
 */
@Service
public class ChatFriendRepo {

    private final JdbcTemplate jdbc;

    public ChatFriendRepo(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** 角色名（聊天名字快照用）。玩家不存在返回空串。 */
    public String playerName(long playerId) {
        try {
            return jdbc.queryForObject("SELECT name FROM player WHERE id = ?", String.class, playerId);
        } catch (Exception e) {
            return "";
        }
    }

    /** 玩家是否存在（同服判定在调用方叠加 server_id）。 */
    public boolean playerExists(long playerId) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM player WHERE id = ?", Integer.class, playerId);
        return n != null && n > 0;
    }

    /** 目标与我是不是同一个 server（跨服 P1，MVP 不做）。 */
    public long serverOf(long playerId) {
        try {
            return jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
        } catch (Exception e) {
            return -1;
        }
    }

    /** 双向 ACCEPTED = 好友（F2）。 */
    public boolean isMutualFriend(long a, long b) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM friend_relation WHERE state = 'ACCEPTED' "
                        + "AND ((player_id = ? AND target_id = ?) OR (player_id = ? AND target_id = ?))",
                Integer.class, a, b, b, a);
        return n != null && n >= 2;
    }

    /** 单向关系状态；没有行返回空串。 */
    public String relationState(long from, long to) {
        try {
            return jdbc.queryForObject(
                    "SELECT state FROM friend_relation WHERE player_id = ? AND target_id = ?",
                    String.class, from, to);
        } catch (Exception e) {
            return "";
        }
    }

    /** 双向好友 id 集合（好友列表用）。 */
    public Set<Long> friendIdsOf(long playerId) {
        return new HashSet<>(jdbc.queryForList(
                "SELECT target_id FROM friend_relation WHERE player_id = ? AND state = 'ACCEPTED'",
                Long.class, playerId));
    }

    /** 双向好友数（F7 上限按这个计）。 */
    public int mutualFriendCount(long playerId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM friend_relation WHERE player_id = ? AND state = 'ACCEPTED'",
                Integer.class, playerId);
        return n == null ? 0 : n;
    }

    /** 我收到的 PENDING 申请（发起方 id + 名字）。 */
    public java.util.List<Map<String, Object>> pendingRequests(long playerId) {
        return jdbc.query(
                "SELECT r.player_id AS pid, p.name AS name FROM friend_relation r "
                        + "JOIN player p ON p.id = r.player_id "
                        + "WHERE r.target_id = ? AND r.state = 'PENDING' ORDER BY r.created_at DESC",
                (rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("playerId", rs.getLong("pid"));
                    m.put("name", rs.getString("name"));
                    return m;
                }, playerId);
    }

    /** 我发出的 PENDING 申请。 */
    public java.util.List<Long> sentRequests(long playerId) {
        return jdbc.queryForList(
                "SELECT player_id FROM friend_relation WHERE target_id = ? AND state = 'PENDING'",
                Long.class, playerId);
    }

    /**
     * 拉黑我的人的集合（世界广播过滤：这些人发的消息我收不到，F6/S4）。
     *
     * <p><b>2026-11-30 修</b>：原来这里多了一个「反向也要是 BLOCKED」的 JOIN，
     * 相当于只认**双向拉黑**。但契约 F3 写明拉黑是**单向** BLOCKED 行
     *（A 拉黑 B → 只有 A→B 一行 BLOCKED），所以单向拉黑时这条查询查不出来 →
     * <b>被拉黑的人照样收到对方的消息</b>，与 F6「拉黑 = 看不见」直接矛盾。
     * 而且拉黑是**双向断联**（N20 的口径：我拉黑他 → 他也发不了我），
     * 所以两个方向都要算：
     *   方向一（我拉黑了他）→ 我不收他的消息；
     *   方向二（他拉黑了我）→ 我也不收他的消息。
     * 少算一个方向就会漏：「我拉黑了他，他还在给我发消息」——那正是拉黑要解决的事。
     */
    public Set<Long> speakersBlockedFor(long receiverId, long serverId) {
        Set<Long> out = new HashSet<>();
        // 方向一：我拉黑了他（拉黑方收不到对方消息，契约 F6 原话）
        out.addAll(jdbc.queryForList(
                "SELECT target_id FROM friend_relation WHERE player_id = ? AND state = 'BLOCKED'",
                Long.class, receiverId));
        // 方向二：他拉黑了我（拉黑是双向断联，N20 的口径）
        out.addAll(jdbc.queryForList(
                "SELECT player_id FROM friend_relation WHERE target_id = ? AND state = 'BLOCKED'",
                Long.class, receiverId));
        return out;
    }

    /** 一条关系行（含四个字段），没有返回 null。 */
    public Map<String, Object> relationRow(long from, long to) {
        try {
            return jdbc.queryForMap(
                    "SELECT id, player_id, target_id, state FROM friend_relation "
                            + "WHERE player_id = ? AND target_id = ?", from, to);
        } catch (Exception e) {
            return null;
        }
    }
}
