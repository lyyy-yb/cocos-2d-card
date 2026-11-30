package com.game.gm;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * GM 操作审计（schema-gm.md §G4 / §G5 / §S2）。
 *
 * <p><b>为什么是 {@code REQUIRES_NEW}</b>：被拒的操作（403 / 400）在业务事务里抛异常，
 * 外层事务会回滚——审计若跟着回滚，「拒了什么」就没有记录，而这恰恰是排查
 * 「这个 GM 是不是在乱点」最需要的那条。独立事务让审计在业务回滚后依然留下。
 *
 * <p><b>写失败不抛</b>：审计挂了不应该把已经成功的发奖变成 500（玩家那边看到失败、
 * 资产其实到账了，更糟）。代价是「无留痕」，用 error 日志 + traceId 兜底，
 * 排障时仍能顺着请求追到人。
 *
 * <p><b>只增不改不删</b>：本类只有 INSERT，没有 update / delete 方法。
 * 想删只能上数据库手动执行——那本身就是一次可被审计的越权行为（§S2）。
 */
@Profile("!local")
@Service
public class GmAuditService {

    private static final Logger log = LoggerFactory.getLogger(GmAuditService.class);

    /** 结果三态。 */
    public static final String OK = "OK";
    public static final String REJECTED = "REJECTED";
    public static final String ERROR = "ERROR";

    /** 未登录时的 actor 占位（actor_id 列 NOT NULL，不能存 null）。 */
    public static final long ANONYMOUS = 0L;

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public GmAuditService(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /**
     * 落一条审计。
     *
     * @param principal 操作人；未登录传 null（记 {@link #ANONYMOUS}）
     * @param perm      操作码
     * @param targetType PLAYER / ACCOUNT / ACTIVITY / MAIL / ORDER / GM
     * @param targetId   目标 id 文本
     * @param params     入参（会被脱敏）
     * @param result     {@link #OK} / {@link #REJECTED} / {@link #ERROR}
     * @param message    失败原因（成功传 null）
     * @param costMs     耗时
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void record(GmAuthService.Principal principal, GmPermission perm,
                       String targetType, String targetId, Map<String, Object> params,
                       String result, String message, long costMs) {
        long actorId = principal == null ? ANONYMOUS : principal.accountId();
        String actorName = principal == null ? "(unauthenticated)" : principal.name();
        String permKey = perm == null ? "UNKNOWN" : perm.name();
        String paramsJson = toJson(sanitize(params));
        String msg = message == null ? null
                : (message.length() > 255 ? message.substring(0, 255) : message);
        try {
            jdbc.update("INSERT INTO gm_audit "
                            + "(actor_id, actor_name, perm_key, target_type, target_id, "
                            + "params_json, result, message, cost_ms) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    actorId, actorName, permKey,
                    targetType == null ? "GM" : targetType,
                    targetId == null ? "" : targetId,
                    paramsJson, result, msg, (int) Math.max(0, costMs));
        } catch (RuntimeException e) {
            // 审计失败不改变业务结果，但必须留下可追的日志（带 traceId）
            log.error("GM 审计写入失败 actor={} perm={} target={}/{} result={} err={}",
                    actorId, permKey, targetType, targetId, result, e.toString());
        }
    }

    /**
     * 入参脱敏（§S3）：令牌 / 密码 / 证件号不进库。
     *
     * <p>按 key 名匹配而不是按值匹配——值里出现 "password" 三个字的玩家名不该被涂掉，
     * 而 key 叫 token 的字段一定是敏感字段。
     */
    static Map<String, Object> sanitize(Map<String, Object> params) {
        if (params == null || params.isEmpty()) {
            return Map.of();
        }
        Set<String> sensitive = Set.of(
                "token", "authtoken", "opstoken", "password", "pwd", "secret",
                "idcard", "idnumber", "realnameid", "phone");
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : params.entrySet()) {
            String k = e.getKey() == null ? "" : e.getKey().toLowerCase(Locale.ROOT);
            boolean hit = false;
            for (String s : sensitive) {
                if (k.contains(s)) {
                    hit = true;
                    break;
                }
            }
            out.put(e.getKey(), hit ? "***" : e.getValue());
        }
        return out;
    }

    private String toJson(Map<String, Object> params) {
        if (params == null || params.isEmpty()) {
            return null;
        }
        try {
            return json.writeValueAsString(params);
        } catch (JsonProcessingException e) {
            log.warn("GM 审计: 入参序列化失败，改存占位 err={}", e.toString());
            return "{\"note\":\"serialize-failed\"}";
        }
    }
}
