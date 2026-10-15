package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.SharedConfig;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 请求幂等（铁律第 5 条的落地点）。
 *
 * <p>客户端在弱网下会重发，一个「领取奖励」请求发三次，
 * 如果服务端老老实实执行三次，玩家就拿三份。所以任何会改资产的接口
 * 都要带客户端生成的 {@code rid}，服务端保证<b>同一 rid 只生效一次</b>。
 *
 * <p>实现刻意不用分布式锁：靠唯一键 {@code (rid, endpoint)} 冲突来判定。
 * 「A 正在处理，B 直接返回处理中」比「B 排队等 A」更合适——
 * 客户端拿到"处理中"会重试，等锁则会把并发全部串行化。
 *
 * <p>不做默认值兜底：rid 为空直接拒（40001），不猜、不自动生成。
 * 自动生成 rid 等于把幂等变成永远生效，把重复发奖的风险留着。
 */
@Profile("!local")
@Service
public class IdempotentService {

    private final JdbcTemplate jdbc;
    private final long ttlSeconds;

    public IdempotentService(JdbcTemplate jdbc, SharedConfig config) {
        this.jdbc = jdbc;
        this.ttlSeconds = config.requireConst("idempotency.ttl_seconds");
    }

    /** 处理状态查询结果。 */
    public record Claim(boolean fresh, Long playerId, String cachedResponse) {
    }

    /**
     * 尝试占用一个 rid。
     *
     * @return {@code fresh=true} 表示本次请求应当真正执行；
     *         {@code fresh=false} 时 {@code cachedResponse} 是上次的响应体，原样回放
     * @throws BizException rid 为空，或同一 rid 正在被另一个请求处理
     */
    public Claim claim(String rid, String endpoint, Long playerId) {
        if (rid == null || rid.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "rid 不能为空。带资产变动的接口必须带 rid，否则无法保证幂等");
        }

        try {
            jdbc.update("INSERT INTO idem_record (rid, player_id, endpoint, status, expires_at) "
                            + "VALUES (?, ?, ?, 0, ?)",
                    rid, playerId, endpoint,
                    Timestamp.valueOf(LocalDateTime.now().plusSeconds(ttlSeconds)));
        } catch (DuplicateKeyException dup) {
            // 已存在：要么上次已完成（回放），要么正在处理（让客户端重试）
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "SELECT status, response FROM idem_record WHERE rid = ? AND endpoint = ?",
                    rid, endpoint);
            if (rows.isEmpty()) {
                // 极端并发：刚判为重复就被过期清理删了。这不是错误，让调用方重试即可。
                throw new IllegalStateException("idem_record 在读取时被并发清理，请重试");
            }
            Map<String, Object> row = rows.get(0);
            String response = row.get("response") == null ? null : String.valueOf(row.get("response"));
            return new Claim(false, playerId, response);
        }

        return new Claim(true, playerId, null);
    }

    /** 标记 rid 处理完成并缓存响应体。 */
    public void complete(String rid, String endpoint, String responseBody) {
        int updated = jdbc.update(
                "UPDATE idem_record SET status = 1, response = ? WHERE rid = ? AND endpoint = ?",
                responseBody, rid, endpoint);
        if (updated != 1) {
            throw new IllegalStateException(
                    "idem_record 写入失败 rid=" + rid + " endpoint=" + endpoint
                            + "，资产可能已经变动却没有幂等记录，这比重复发奖更难查");
        }
    }

    /** 处理失败时释放 rid，让客户端能重试（不回滚业务事务，靠调用方控制）。 */
    public void release(String rid, String endpoint) {
        jdbc.update("DELETE FROM idem_record WHERE rid = ? AND endpoint = ?", rid, endpoint);
    }

    /** 清理过期记录。返回删除行数。 */
    public int purgeExpired() {
        return jdbc.update("DELETE FROM idem_record WHERE expires_at < NOW()");
    }

    /** 上一份已完成响应，供接口回放。 */
    public Optional<String> findCompletedResponse(String rid, String endpoint) {
        List<String> rows = jdbc.query(
                "SELECT response FROM idem_record "
                        + "WHERE rid = ? AND endpoint = ? AND status = 1",
                (rs, i) -> rs.getString(1), rid, endpoint);
        return rows.isEmpty() ? Optional.empty() : Optional.ofNullable(rows.get(0));
    }
}
