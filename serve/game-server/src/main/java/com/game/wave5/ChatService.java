package com.game.wave5;

import com.game.biz.SensitiveWordService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.SharedConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 聊天服务（波 5，schema-chat-friends.md）。
 *
 * <p>口径：MVP 只实现 WORLD 频道（PRIVATE 走好友校验后落同表）；广播范围 = 同服在线；
 * 消息落库留痕；Redis 历史只存最近 N 条（挂了降级查库，不影响发送）；发言不带 rid，
 * 防连发靠冷却 + 每分钟上限（Redis 不可用时降级放行）；敏感词命中即拒。
 */
@Service
public class ChatService {

    private static final Logger log = LoggerFactory.getLogger(ChatService.class);

    private final JdbcTemplate jdbc;
    private final ChatFriendRepo repo;
    private final SensitiveWordService sensitiveWords;
    private final SharedConfig config;
    private final org.springframework.data.redis.core.StringRedisTemplate redis;
    private final com.game.biz.GuideService guide;
    /** 社交 WS 推送（波 5b）：世界广播 / 私聊定向。 */
    private final SocialPushService push;

    public ChatService(JdbcTemplate jdbc, ChatFriendRepo repo, SensitiveWordService sensitiveWords,
                       SharedConfig config,
                       org.springframework.data.redis.core.StringRedisTemplate redis,
                       com.game.biz.GuideService guide, SocialPushService push) {
        this.jdbc = jdbc;
        this.repo = repo;
        this.sensitiveWords = sensitiveWords;
        this.config = config;
        this.redis = redis;
        this.guide = guide;
        this.push = push;
    }

    public record SendResult(Map<String, Object> message, List<Map<String, Object>> receivers,
                             long targetId, String targetName) {
    }

    /** 发一条消息（契约 §6.1 全流程，含私聊分支）。 */
    public SendResult send(long playerId, long serverId, String channel, String content, Long targetPlayerId) {
        if (!"WORLD".equals(channel) && !"PRIVATE".equals(channel)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "不支持的频道：" + channel);
        }
        if (content == null || content.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "消息不能为空");
        }
        guide.requireOpen(playerId, com.game.config.GuideDef.CHAT);
        if (content.length() > constInt("chat.max_length", 60)) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "消息超过 " + constInt("chat.max_length", 60) + " 字上限");
        }
        if (sensitiveWords.contains(content)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "消息包含不合适的内容");
        }

        long targetId = 0;
        String targetName = "";
        if ("PRIVATE".equals(channel)) {
            if (targetPlayerId == null || targetPlayerId <= 0) {
                throw new BizException(ErrorCode.PARAM_INVALID, "私聊必须带 targetPlayerId");
            }
            if (targetPlayerId == playerId) {
                throw new BizException(ErrorCode.PARAM_INVALID, "不能给自己发私聊");
            }
            if (!repo.isMutualFriend(playerId, targetPlayerId)) {
                throw new BizException(ErrorCode.PARAM_INVALID, "对方不是你的好友");
            }
            targetId = targetPlayerId;
            targetName = repo.playerName(targetPlayerId);
        }

        rateLimit(playerId);

        String playerName = repo.playerName(playerId);
        jdbc.update("INSERT INTO chat_message (server_id, channel, target_id, player_id, player_name, content) "
                + "VALUES (?, ?, ?, ?, ?, ?)", serverId, channel, targetId, playerId, playerName, content);
        long seq = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        String createdAt = jdbc.queryForObject(
                "SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') FROM chat_message WHERE id = ?",
                String.class, seq);
        Map<String, Object> message = message(seq, serverId, playerId, playerName, channel, content, createdAt);

        // 历史：WORLD 进本服历史，PRIVATE 进会话（对方的私聊历史同表可读）
        String scopeKey = "WORLD".equals(channel)
                ? "chat:hist:" + serverId + ":WORLD"
                : "chat:hist:p" + Math.min(playerId, targetId) + "-" + Math.max(playerId, targetId);
        pushHistory(scopeKey, message);

        List<Map<String, Object>> receivers = new ArrayList<>();
        List<Long> receiverIds = new ArrayList<>();
        if ("WORLD".equals(channel)) {
            // 同服在线玩家（C2 广播范围 = 同服），按拉黑关系过滤（F6/S4）
            for (Long online : push.onlinePlayersOfServer(serverId)) {
                if (online == playerId) {
                    continue;
                }
                Set<Long> blocked = repo.speakersBlockedFor(online, serverId);
                if (!blocked.contains(playerId)) {
                    Map<String, Object> m = new LinkedHashMap<>(message);
                    m.remove("serverId");
                    receivers.add(m);
                    receiverIds.add(online);
                }
            }
        } else {
            Map<String, Object> m = new LinkedHashMap<>(message);
            m.put("targetName", targetName);
            receivers.add(m);
            receiverIds.add(targetId);
        }
        pushMessages(channel, message, receiverIds, targetId, targetName);
        return new SendResult(message, receivers, targetId, targetName);
    }

    /**
     * 推送：WORLD 逐人广播，PRIVATE 定向给目标。
     *
     * <p><b>推不达不算丢</b>：这里 catch 掉所有异常——消息已经落库了，
     * 客户端重连后靠 history 接口兜底；推送失败不该让「发消息」变成失败。
     */
    private void pushMessages(String channel, Map<String, Object> message, List<Long> receiverIds,
                              long targetId, String targetName) {
        try {
            if ("PRIVATE".equals(channel)) {
                if (targetId <= 0) {
                    return;
                }
                push.pushTo(targetId, com.game.ws.WsCmd.PUSH_CHAT_PRIVATE,
                        net.Push.PushChatPrivate.newBuilder()
                                .setSeq(num(message.get("seq")))
                                .setServerId(num(message.get("serverId")))
                                .setPlayerId(num(message.get("playerId")))
                                .setPlayerName(text(message.get("playerName")))
                                .setContent(text(message.get("content")))
                                .setCreatedAt(text(message.get("createdAt")))
                                .setTargetId(targetId)
                                .setTargetName(targetName)
                                .build());
                return;
            }
            for (Long pid : receiverIds) {
                push.pushTo(pid, com.game.ws.WsCmd.PUSH_CHAT_MESSAGE,
                        net.Push.PushChatMessage.newBuilder()
                                .setSeq(num(message.get("seq")))
                                .setServerId(num(message.get("serverId")))
                                .setPlayerId(num(message.get("playerId")))
                                .setPlayerName(text(message.get("playerName")))
                                .setChannel(text(message.get("channel")))
                                .setContent(text(message.get("content")))
                                .setCreatedAt(text(message.get("createdAt")))
                                .build());
            }
        } catch (Exception e) {
            // 推不达不算丢：消息已落库，客户端重连后从 history 兜底。
            // 只记 WARN 不抛：推送失败不该让「发消息」变成失败
            //（SocialPushService 内部已按连接记日志，这里兜的是组装/编码异常）。
            log.warn("聊天推送组装失败 channel={} receivers={} {}", channel, receiverIds.size(), e.toString());
        }
    }

    private static long num(Object v) {
        return v instanceof Number n ? n.longValue() : 0L;
    }

    private static String text(Object v) {
        return v == null ? "" : String.valueOf(v);
    }

    /** 历史：WORLD 走 Redis（挂了降级查库）；PRIVATE 走会话 key。 */
    /**
     * <p><b>2026-11-30 修参数顺序</b>：原来签名是 {@code (serverId, playerId, ...)}，
     * 而三个调用点（REST 的 history / private、WS 的 cmd 1271）都按 {@code (playerId, serverId)} 传——
     * 于是「server_id = 玩家 id」去查，**聊天历史永远是空的**。
     * 现在统一成 {@code (playerId, serverId, ...)}，与 {@link #send} 和
     * {@code FriendService.request} 的顺序一致，调用点不用动。
     */
    public Map<String, Object> history(long playerId, long serverId, String channel, int limit, Long targetPlayerId) {
        String scopeKey = "WORLD".equals(channel)
                ? "chat:hist:" + serverId + ":WORLD"
                : "chat:hist:p" + Math.min(playerId, targetPlayerId == null ? playerId : targetPlayerId)
                        + "-" + Math.max(playerId, targetPlayerId == null ? playerId : targetPlayerId);
        List<Map<String, Object>> items = new ArrayList<>();
        String source = "db";
        try {
            List<String> raw = redis.opsForList().range(scopeKey, -limit, -1);
            if (raw != null && !raw.isEmpty()) {
                source = "redis";
                for (Object s : raw) {
                    items.add(new com.fasterxml.jackson.databind.ObjectMapper()
                            .readValue((String) s, Map.class));
                }
            }
        } catch (Exception e) {
            items.clear();
        }
        if (items.isEmpty()) {
            if ("PRIVATE".equals(channel) && targetPlayerId != null) {
                // PRIVATE：双向会话（我发对方 + 对方发我），离线也落库可读
                items.addAll(jdbc.query(
                        "SELECT id, server_id, player_id, player_name, content, "
                                + "DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at FROM chat_message "
                                + "WHERE channel = 'PRIVATE' "
                                + "AND ((player_id = ? AND target_id = ?) OR (player_id = ? AND target_id = ?)) "
                                + "ORDER BY id DESC LIMIT ?",
                        (rs, i) -> message(rs.getLong(1), rs.getLong(2), rs.getLong(3),
                                rs.getString(4), channel, rs.getString(5), rs.getString(6)),
                        playerId, targetPlayerId, targetPlayerId, playerId, limit));
            } else {
                items.addAll(jdbc.query(
                        "SELECT id, server_id, player_id, player_name, content, "
                                + "DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at FROM chat_message "
                                + "WHERE server_id = ? AND channel = ? ORDER BY id DESC LIMIT ?",
                        (rs, i) -> message(rs.getLong(1), rs.getLong(2), rs.getLong(3),
                                rs.getString(4), channel, rs.getString(5), rs.getString(6)),
                        serverId, channel, limit));
            }
            java.util.Collections.reverse(items);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("source", source);
        return out;
    }

    private void rateLimit(long playerId) {
        try {
            Boolean first = redis.opsForValue().setIfAbsent("chat:cd:" + playerId,
                    "1", Duration.ofSeconds(constInt("chat.cooldown_seconds", 3)));
            if (Boolean.FALSE.equals(first)) {
                throw new BizException(ErrorCode.PARAM_INVALID, "说得太快，歇口气");
            }
            String minute = java.time.LocalDateTime.now().toString().substring(0, 16);
            Long n = redis.opsForValue().increment("chat:rate:" + playerId + ":" + minute);
            redis.expire("chat:rate:" + playerId + ":" + minute, Duration.ofSeconds(60));
            if (n != null && n > constInt("chat.max_per_minute", 10)) {
                throw new BizException(ErrorCode.PARAM_INVALID, "发得太频繁");
            }
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            // Redis 不可用：限流降级放行（契约 §10）
        }
    }

    private void pushHistory(String scopeKey, Map<String, Object> message) {
        try {
            redis.opsForList().rightPush(scopeKey,
                    new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(message));
            redis.opsForList().trim(scopeKey, -constInt("chat.history_limit", 50), -1);
        } catch (Exception e) {
            // 历史缓存失败不影响发送
        }
    }

    private int constInt(String key, int fallback) {
        try {
            return config.requireConstInt(key);
        } catch (Exception e) {
            return fallback;
        }
    }

    private Map<String, Object> message(long seq, long serverId, long playerId, String playerName,
                                        String channel, String content, String createdAt) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("seq", seq);
        m.put("serverId", serverId);
        m.put("playerId", playerId);
        m.put("playerName", playerName);
        m.put("channel", channel);
        m.put("content", content);
        m.put("createdAt", createdAt);
        return m;
    }
}
