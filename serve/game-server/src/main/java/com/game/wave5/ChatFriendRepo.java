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

    /** 拉黑我的人的集合（世界广播过滤：这些人发的消息我收不到，F6/S4）。 */
    public Set<Long> speakersBlockedFor(long receiverId, long serverId) {
        return new HashSet<>(jdbc.queryForList(
                "SELECT r.player_id FROM friend_relation r "
                        + "JOIN friend_relation b ON b.player_id = r.target_id AND b.target_id = r.player_id "
                        + "  AND b.state = 'BLOCKED' "
                        + "WHERE r.target_id = ? AND r.state = 'BLOCKED' "
                        + "  AND EXISTS (SELECT 1 FROM player p WHERE p.id = r.player_id AND p.server_id = ?)",
                Long.class, receiverId, serverId));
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
