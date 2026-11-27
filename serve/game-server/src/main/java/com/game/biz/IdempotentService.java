package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.SharedConfig;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

/**
 * 请求幂等（铁律第 4 条的落地点）。
 *
 * <p>客户端在弱网下会重发，一个「领取奖励」请求发三次，
 * 如果服务端老老实实执行三次，玩家就拿三份。所以任何会改资产的接口
 * 都要带客户端生成的 {@code rid}，服务端保证<b>同一 rid 只生效一次</b>。
 *
 * <p><b>幂等的唯一键是 (player_id, rid)，不是 (rid, endpoint)。</b>
 * 这一条改过一次：早期主键是 {@code (rid, endpoint)}。rid 虽然约定是 UUID v4，
 * 但服务端没有把它和玩家绑在一起，于是玩家 B 拿同一个 rid 打同一个接口时
 * 唯一键冲突、走进回放分支，<b>把玩家 A 的响应原样回放给了 B</b>——
 * B 白拿一份 A 的奖励，响应里还带着 A 的资产数据。
 * 改成按玩家分桶之后，rid 只需在<b>本玩家内</b>唯一，跨玩家撞号互不影响。
 * endpoint 列保留（排障时能看出这笔 rid 当时打的哪个接口），但不再进主键。
 *
 * <p>不做默认值兜底：rid 为空直接拒（40001），不猜、不自动生成。
 * 自动生成 rid 等于把幂等变成永远生效，把重复发奖的风险留着。
 *
 * <p>「处理中」不该是永久状态：上一笔请求崩在业务提交与 complete 之间时，
 * 这条记录会永远停在 status=0，客户端重试只会一直拿到「处理中」。
 * 所以超过 {@code idempotency.processing_timeout_seconds} 的处理中记录
 * 允许被新请求接管（见 {@link #claimExisting}）。
 */
@Profile("!local")
@Service
public class IdempotentService {

    private static final Logger log = LoggerFactory.getLogger(IdempotentService.class);

    private final JdbcTemplate jdbc;
    private final long ttlSeconds;
    private final long processingTimeoutSeconds;

    public IdempotentService(JdbcTemplate jdbc, SharedConfig config) {
        this.jdbc = jdbc;
        this.ttlSeconds = config.requireConst("idempotency.ttl_seconds");
        this.processingTimeoutSeconds =
                config.requireConst("idempotency.processing_timeout_seconds");
    }

    /** 处理状态查询结果。 */
    public record Claim(boolean fresh, Long playerId, String cachedResponse) {
    }

    /**
     * 尝试占用一个 rid。
     *
     * @param playerId 幂等分桶的键，必填：没有玩家就无从判断这个 rid 是不是自己的
     * @return {@code fresh=true} 表示本次请求应当真正执行；
     *         {@code fresh=false} 时 {@code cachedResponse} 是上次的响应体，原样回放
     * @throws BizException rid 为空
     */
    public Claim claim(String rid, String endpoint, long playerId) {
        if (rid == null || rid.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "rid 不能为空。带资产变动的接口必须带 rid，否则无法保证幂等");
        }

        try {
            jdbc.update("INSERT INTO idem_record (player_id, rid, endpoint, status, expires_at) "
                            + "VALUES (?, ?, ?, 0, ?)",
                    playerId, rid, endpoint, expiry());
        } catch (DuplicateKeyException dup) {
            // 冲突：同一个玩家的同一个 rid 已经有过记录
            return claimExisting(rid, endpoint, playerId);
        }

        return new Claim(true, playerId, null);
    }

    /**
     * 撞到已有记录时的处理：回放、接管，或让调用方重试。
     *
     * <p>查询必须带上 {@code player_id}：不带就退回到老缺陷——
     * 会把别的玩家的响应回放出来。
     */
    private Claim claimExisting(String rid, String endpoint, long playerId) {
        Map<String, Object> row = readRow(playerId, rid);
        if (row == null) {
            // 极端并发：刚判为重复就被过期清理删了。这不是错误，让调用方重试即可。
            throw new IllegalStateException("idem_record 在读取时被并发清理，请重试");
        }

        if (isStaleProcessing(row)) {
            // 上一笔卡在「处理中」太久了（进程崩了 / 事务回滚了）：
            // 允许接管，否则这笔 rid 永远占着坑，客户端重试永远拿不到结果。
            int taken = jdbc.update(
                    "UPDATE idem_record SET status = 0, response = NULL, created_at = NOW(), "
                            + "expires_at = ? WHERE player_id = ? AND rid = ? AND status = 0",
                    expiry(), playerId, rid);
            if (taken == 1) {
                return new Claim(true, playerId, null);
            }
            // 输给了并发的那一笔：对方刚好完成了，按回放处理。
            row = readRow(playerId, rid);
            if (row == null) {
                throw new IllegalStateException("idem_record 在读取时被并发清理，请重试");
            }
        }

        String response = row.get("response") == null ? null : String.valueOf(row.get("response"));
        return new Claim(false, playerId, response);
    }

    /** 标记 rid 处理完成并缓存响应体。 */
    public void complete(String rid, String endpoint, long playerId, String responseBody) {
        int updated = jdbc.update(
                "UPDATE idem_record SET status = 1, response = ? WHERE player_id = ? AND rid = ?",
                responseBody, playerId, rid);
        if (updated != 1) {
            throw new IllegalStateException(
                    "idem_record 写入失败 rid=" + rid + " endpoint=" + endpoint
                            + "，资产可能已经变动却没有幂等记录，这比重复发奖更难查");
        }
    }

    /** 处理失败时释放 rid，让客户端能重试（不回滚业务事务，靠调用方控制）。 */
    public void release(String rid, String endpoint, long playerId) {
        jdbc.update("DELETE FROM idem_record WHERE player_id = ? AND rid = ?", playerId, rid);
    }

    /**
     * 清理过期记录。返回删除行数。
     *
     * <p>由 {@link #purgeExpiredScheduled()} 定时调用。
     */
    public int purgeExpired() {
        return jdbc.update("DELETE FROM idem_record WHERE expires_at < NOW()");
    }

    /**
     * 定时清理：每 5 分钟一次。
     *
     * <p>没有定时任务时 idem_record 只增不减——它按 rid 累积，
     * 而 rid 是客户端每次请求都新生成的 UUID。跑一天就是几十万行，
     * 唯一键索引跟着涨，插入会越来越慢。
     */
    @Scheduled(fixedDelay = 300000)
    public void purgeExpiredScheduled() {
        int deleted = purgeExpired();
        if (deleted > 0) {
            log.info("幂等记录清理完成，删除过期记录 {} 条", deleted);
        }
    }

    /** 上一份已完成响应，供接口回放。 */
    public Optional<String> findCompletedResponse(String rid, String endpoint, long playerId) {
        List<String> rows = jdbc.query(
                "SELECT response FROM idem_record "
                        + "WHERE player_id = ? AND rid = ? AND status = 1",
                (rs, i) -> rs.getString(1), playerId, rid);
        return rows.isEmpty() ? Optional.empty() : Optional.ofNullable(rows.get(0));
    }

    /** 读一行；读不到返回 null（可能刚被清理）。 */
    private Map<String, Object> readRow(long playerId, String rid) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT status, response, TIMESTAMPDIFF(SECOND, created_at, NOW()) AS age_seconds "
                        + "FROM idem_record WHERE player_id = ? AND rid = ?",
                playerId, rid);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /**
     * 是否是「卡住太久的处理中记录」。
     *
     * <p>status=1 的记录不接管：它已经出结果了，重放才是正确语义。
     * 只接管 status=0 且年龄超时的——那才是崩在半路的。
     */
    private boolean isStaleProcessing(Map<String, Object> row) {
        Object status = row.get("status");
        Object age = row.get("age_seconds");
        if (!(status instanceof Number s) || !(age instanceof Number a)) {
            return false;
        }
        return s.intValue() == 0 && a.longValue() >= processingTimeoutSeconds;
    }

    private Timestamp expiry() {
        return Timestamp.valueOf(LocalDateTime.now().plusSeconds(ttlSeconds));
    }
}
