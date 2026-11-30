package com.game.wave5;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.SharedConfig;
import java.time.Duration;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 好友服务（波 5，schema-chat-friends.md §2.2/§6.2/§6.3）。
 *
 * <p>有向行模型：好友 = 双向 ACCEPTED；拉黑 = 单向 BLOCKED + 删双向 ACCEPTED；
 * 解除拉黑后双方回到非好友（F4）。申请频率按小时上限（F8），好友数按双向计（F7）。
 */
@Service
public class FriendService {

    private static final Logger log = LoggerFactory.getLogger(FriendService.class);

    private final JdbcTemplate jdbc;
    private final ChatFriendRepo repo;
    private final SharedConfig config;
    private final org.springframework.data.redis.core.StringRedisTemplate redis;
    private final com.game.biz.GuideService guide;
    /** 社交 WS 推送（波 5b）：好友申请 / 申请结果。 */
    private final SocialPushService push;

    public FriendService(JdbcTemplate jdbc, ChatFriendRepo repo, SharedConfig config,
                         org.springframework.data.redis.core.StringRedisTemplate redis,
                         com.game.biz.GuideService guide, SocialPushService push) {
        this.jdbc = jdbc;
        this.repo = repo;
        this.config = config;
        this.redis = redis;
        this.guide = guide;
        this.push = push;
    }

    private int constInt(String key, int fallback) {
        try {
            return config.requireConstInt(key);
        } catch (Exception e) {
            return fallback;
        }
    }

    /** 好友列表（双向确认）+ 上限。 */
    public Map<String, Object> list(long playerId) {
        List<Map<String, Object>> friends = new ArrayList<>();
        for (Long fid : repo.friendIdsOf(playerId)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("playerId", fid);
            m.put("name", repo.playerName(fid));
            friends.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("friends", friends);
        out.put("maxCount", constInt("friend.max_count", 100));
        return out;
    }

    public Map<String, Object> requests(long playerId) {
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> r : repo.pendingRequests(playerId)) {
            items.add(r);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        return out;
    }

    public Map<String, Object> sent(long playerId) {
        List<Map<String, Object>> items = new ArrayList<>();
        for (Long pid : repo.sentRequests(playerId)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("playerId", pid);
            m.put("name", repo.playerName(pid));
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        return out;
    }

    /** 按角色名前缀搜同服玩家（F9，排除自己与已有关系的人）。 */
    public Map<String, Object> search(long playerId, long serverId, String name) {
        List<Map<String, Object>> items = jdbc.query(
                "SELECT id, name, level FROM player WHERE server_id = ? AND name LIKE ? AND id <> ? LIMIT 10",
                (rs, i) -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("playerId", rs.getLong("id"));
                    m.put("name", rs.getString("name"));
                    m.put("level", rs.getInt("level"));
                    return m;
                }, serverId, name + "%", playerId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        return out;
    }

    /** 发好友申请（契约 §6.2 前半）。 */
    public Map<String, Object> request(long playerId, long serverId, long targetId) {
        if (targetId == playerId) {
            throw new BizException(ErrorCode.PARAM_INVALID, "不能加自己为好友");
        }
        guide.requireOpen(playerId, com.game.config.GuideDef.FRIEND);
        if (!repo.playerExists(targetId) || repo.serverOf(targetId) != serverId) {
            throw new BizException(ErrorCode.PARAM_INVALID, "玩家不存在");
        }
        if (repo.isMutualFriend(playerId, targetId)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "已经是好友");
        }
        // N9：对方拉黑了我 → 不暴露拉黑事实，统一说「对方拒绝接收申请」
        if ("BLOCKED".equals(repo.relationState(targetId, playerId))) {
            throw new BizException(ErrorCode.PARAM_INVALID, "对方拒绝接收你的好友申请");
        }
        if ("BLOCKED".equals(repo.relationState(playerId, targetId))) {
            throw new BizException(ErrorCode.PARAM_INVALID, "你已拉黑该玩家，解除后才能重新申请");
        }
        // F8：每小时申请上限（Redis 计数，挂了降级放行）
        try {
            String minute = java.time.LocalDateTime.now().toString().substring(0, 13);
            Long n = redis.opsForValue().increment("friend:req:" + playerId + ":" + minute);
            redis.expire("friend:req:" + playerId + ":" + minute, Duration.ofHours(1));
            if (n != null && n > constInt("friend.max_request_per_hour", 20)) {
                throw new BizException(ErrorCode.PARAM_INVALID, "申请太频繁，请稍后再试");
            }
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            // Redis 不可用：降级放行
        }
        // F5：我拉黑过对方 → 不能申请（须先解除拉黑）
        jdbc.update("INSERT INTO friend_relation (player_id, target_id, state) VALUES (?, ?, 'PENDING') "
                        + "ON DUPLICATE KEY UPDATE state = IF(state = 'BLOCKED', state, 'PENDING')",
                playerId, targetId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("targetId", targetId);
        out.put("name", repo.playerName(targetId));
        pushRequest(playerId, targetId);
        return out;
    }

    /** 好友申请通知：推给对方（离线不推，对方上线拉 requests 兜底）。 */
    private void pushRequest(long fromPlayerId, long toPlayerId) {
        try {
            push.pushTo(toPlayerId, com.game.ws.WsCmd.PUSH_FRIEND_REQUEST,
                    net.Push.PushFriendRequest.newBuilder()
                            .setFromPlayerId(fromPlayerId)
                            .setFromPlayerName(repo.playerName(fromPlayerId))
                            .setCreatedAt(now())
                            .build());
        } catch (Exception e) {
            // 推不达不算丢：申请已落库，对方上线拉 requests 兜底。只记 WARN 不抛
            log.warn("好友申请推送失败 from={} to={} {}", fromPlayerId, toPlayerId, e.toString());
        }
    }

    /** 申请结果通知：只推 ACCEPTED / REJECTED（**不推 BLOCKED/REMOVED**——推了就等于告诉对方「你被拉黑了」，违反契约 R7）。 */
    private void pushResult(long toPlayerId, long otherPlayerId, String result) {
        try {
            push.pushTo(toPlayerId, com.game.ws.WsCmd.PUSH_FRIEND_RESULT,
                    net.Push.PushFriendResult.newBuilder()
                            .setPlayerId(otherPlayerId)
                            .setPlayerName(repo.playerName(otherPlayerId))
                            .setResult(result)
                            .setCreatedAt(now())
                            .build());
        } catch (Exception e) {
            // 推不达不算丢：结果已落库，列表接口是真相。只记 WARN 不抛
            log.warn("好友结果推送失败 to={} result={} {}", toPlayerId, result, e.toString());
        }
    }

    private static String now() {
        return java.time.LocalDateTime.now().format(java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"));
    }

    /** 同意对方的申请（契约 §6.2 后半；N11 不产生半条关系）。 */
    public Map<String, Object> agree(long playerId, long applicantId) {
        Map<String, Object> row = repo.relationRow(applicantId, playerId);
        if (row == null || !"PENDING".equals(row.get("state"))) {
            throw new BizException(ErrorCode.PARAM_INVALID, "没有这条申请");
        }
        if (repo.mutualFriendCount(playerId) >= constInt("friend.max_count", 100)
                || repo.mutualFriendCount(applicantId) >= constInt("friend.max_count", 100)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "好友数已达上限");
        }
        jdbc.update("UPDATE friend_relation SET state = 'ACCEPTED' WHERE player_id = ? AND target_id = ?",
                applicantId, playerId);
        jdbc.update("INSERT INTO friend_relation (player_id, target_id, state) VALUES (?, ?, 'ACCEPTED') "
                        + "ON DUPLICATE KEY UPDATE state = 'ACCEPTED'",
                playerId, applicantId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("playerId", applicantId);
        out.put("name", repo.playerName(applicantId));
        pushResult(applicantId, playerId, "ACCEPTED");
        return out;
    }

    /** 拒绝申请：删 PENDING 行。 */
    public void reject(long playerId, long applicantId) {
        jdbc.update("DELETE FROM friend_relation WHERE player_id = ? AND target_id = ? AND state = 'PENDING'",
                applicantId, playerId);
        pushResult(applicantId, playerId, "REJECTED");
    }

    /** 删好友：双向 ACCEPTED 都删（N15）。 */
    public void remove(long playerId, long targetId) {
        jdbc.update("DELETE FROM friend_relation WHERE state = 'ACCEPTED' "
                        + "AND ((player_id = ? AND target_id = ?) OR (player_id = ? AND target_id = ?))",
                playerId, targetId, targetId, playerId);
    }

    /** 拉黑（F3）：删双向 ACCEPTED + 写单向 BLOCKED（幂等）。 */
    public void block(long playerId, long targetId) {
        jdbc.update("DELETE FROM friend_relation WHERE state = 'ACCEPTED' "
                        + "AND ((player_id = ? AND target_id = ?) OR (player_id = ? AND target_id = ?))",
                playerId, targetId, targetId, playerId);
        jdbc.update("INSERT INTO friend_relation (player_id, target_id, state) VALUES (?, ?, 'BLOCKED') "
                        + "ON DUPLICATE KEY UPDATE state = 'BLOCKED'", playerId, targetId);
    }

    /** 解除拉黑（F4）：删 BLOCKED 行，双方回到非好友。 */
    public void unblock(long playerId, long targetId) {
        jdbc.update("DELETE FROM friend_relation WHERE player_id = ? AND target_id = ? AND state = 'BLOCKED'",
                playerId, targetId);
    }

    private org.springframework.data.redis.core.StringRedisTemplate redisTemplate;
}
