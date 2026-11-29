package com.game.wave2.mail;

import com.game.biz.IdempotentService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 系统邮件（补偿 / 活动奖励 / 充值回执）。
 *
 * <p><b>幂等两层，缺一不可</b>：
 * <ol>
 *   <li><b>业务层（同一封邮件只能领一次）</b>：{@code mail} 表主键 {@code (mail_id, player_id)}
 *       保证「同一封邮件对同一玩家只有一行」，{@code claimed} 标志位保证这行的领取状态
 *       只从 0 迁移到 1 一次。领奖走的是
 *       {@code UPDATE ... WHERE mail_id=? AND player_id=? AND claimed=0}，
 *       <b>靠影响行数</b>判断「是不是我领的」——不是「先查再改」，
 *       所以两个并发请求只有一个能把 claimed 推成 1，只有一个能拿到奖励。
 *       <br>注意：单靠主键是不够的（邮件行在发信时就存在了，主键冲突拦不住第二次领取），
 *       主键 + 标志位合起来才是「只能领一次」。</li>
 *   <li><b>请求层（同一 rid 返回同一份结果）</b>：{@link IdempotentService}，
 *       键是 {@code (player_id, rid)}。业务失败必须 {@code release}，否则这个 rid 被占死、
 *       客户端再也重试不了。</li>
 * </ol>
 *
 * <p><b>广播邮件（player_id = 0）</b>：一行广播 + 每个玩家各自的一行「本人行」。
 * 本人行是玩家与这封邮件的交互状态（已读 / 已领），在玩家第一次读或领时才落行。
 * 列表按 {@code mail_id} 归一：本人行优先，没有本人行就用广播行。
 *
 * <p><b>到期</b>：{@code expire_at} 为 NULL 表示永久；否则过期后不再出现在列表里，
 * 也不能再领——已经领过的当然也不能再领一次。
 *
 * <p><b>推送口径</b>：发信立刻推（cmd 10020），推不达不算丢，列表接口才是真相。
 */
@Profile("!local")
@Service
public class MailService {

    private static final Logger log = LoggerFactory.getLogger(MailService.class);

    /** 幂等 endpoint 标签。与 REST 通道共用 IdempotentService，标签区分用途。 */
    private static final String EP_CLAIM = "mail.claim";

    /** 列表：本人行优先，没有本人行就用广播行（同一封邮件只出一行）。 */
    private static final String SQL_LIST =
            "SELECT m.mail_id, m.title_term, m.body_term, m.drop_id, m.expire_at, "
                    + "m.is_read, m.claimed, m.created_at "
                    + "FROM mail m "
                    + "WHERE m.server_id = ? AND (m.player_id = ? OR m.player_id = 0) "
                    + "AND (m.expire_at IS NULL OR m.expire_at > NOW()) "
                    + "AND NOT EXISTS (SELECT 1 FROM mail x WHERE x.mail_id = m.mail_id "
                    + "AND x.player_id = ? AND x.player_id <> m.player_id) "
                    + "ORDER BY m.created_at DESC, m.mail_id DESC LIMIT ? OFFSET ?";

    /** 未读数：口径与列表一致（同一封邮件只算一次，已读以本人行为准）。 */
    private static final String SQL_UNREAD =
            "SELECT COUNT(*) FROM mail m "
                    + "WHERE m.server_id = ? AND (m.player_id = ? OR m.player_id = 0) "
                    + "AND (m.expire_at IS NULL OR m.expire_at > NOW()) AND m.is_read = 0 "
                    + "AND NOT EXISTS (SELECT 1 FROM mail x WHERE x.mail_id = m.mail_id "
                    + "AND x.player_id = ? AND x.player_id <> m.player_id)";

    /** 有效邮件总数（不含已过期）。 */
    private static final String SQL_TOTAL =
            "SELECT COUNT(*) FROM mail m "
                    + "WHERE m.server_id = ? AND (m.player_id = ? OR m.player_id = 0) "
                    + "AND (m.expire_at IS NULL OR m.expire_at > NOW()) "
                    + "AND NOT EXISTS (SELECT 1 FROM mail x WHERE x.mail_id = m.mail_id "
                    + "AND x.player_id = ? AND x.player_id <> m.player_id)";

    /** 取一封邮件：本人行优先，没有本人行就是广播行。 */
    private static final String SQL_FIND_ONE =
            "SELECT mail_id, player_id, title_term, body_term, drop_id, expire_at, is_read, claimed, "
                    + "created_at, (expire_at IS NULL OR expire_at > NOW()) AS not_expired "
                    + "FROM mail WHERE mail_id = ? AND server_id = ? AND (player_id = ? OR player_id = 0) "
                    + "ORDER BY (player_id = ?) DESC LIMIT 1";

    /** 广播邮件：给本人落一行（未读、未领）。内容从广播行复制，created_at 也复制，排序才不会乱。 */
    private static final String SQL_MATERIALIZE =
            "INSERT IGNORE INTO mail (mail_id, player_id, server_id, title_term, body_term, drop_id, "
                    + "expire_at, is_read, claimed, created_at) "
                    + "SELECT mail_id, ?, server_id, title_term, body_term, drop_id, expire_at, 0, 0, created_at "
                    + "FROM mail WHERE mail_id = ? AND player_id = 0";

    /** 领取：claimed 只允许 0 -> 1 迁移一次。影响行数 = 1 才是「我领的」。 */
    private static final String SQL_CLAIM =
            "UPDATE mail SET claimed = 1, is_read = 1 WHERE mail_id = ? AND player_id = ? AND claimed = 0";

    /** 标记已读。 */
    private static final String SQL_MARK_READ =
            "UPDATE mail SET is_read = 1 WHERE mail_id = ? AND player_id = ?";

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final MailPushService push;

    public MailService(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                       IdempotentService idem, IdempotentCodec codec, MailPushService push) {
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
        this.idem = idem;
        this.codec = codec;
        this.push = push;
    }

    // ---------------------------------------------------------------- 发信

    /**
     * 发一封邮件。
     *
     * <p>{@code playerId = 0} 是全服广播。{@code mailId} 是发奖方给的唯一串，
     * 主键 {@code (mail_id, player_id)} 天然保证「同一封邮件不会重复发」——
     * 发奖脚本重跑或运营重发同个 mailId，都不会再多出一行，也会再推一次。
     *
     * <p><b>不在事务里推</b>：推送必须发生在插入提交之后，否则事务回滚了、
     * 客户端却已经收到一条「新邮件」的红点。单条 INSERT 本身就是原子的，不需要事务。
     *
     * @param expireAt 到期时间；null 表示永久
     */
    public Map<String, Object> send(long playerId, long serverId, int titleTerm, int bodyTerm,
                                    int dropId, LocalDateTime expireAt, String mailId) {
        if (mailId == null || mailId.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 mailId");
        }
        String id = mailId.trim();
        if (id.length() > 64) {
            throw new BizException(ErrorCode.PARAM_INVALID, "mailId 长度不能超过 64");
        }
        if (dropId != MailDef.NO_DROP) {
            // 附件解不出来就别发：发一封拆不出附件的邮件，客户端只能显示成「无附件」
            requireRewards(dropId);
        }

        boolean inserted;
        try {
            jdbc.update("INSERT INTO mail (mail_id, player_id, server_id, title_term, body_term, drop_id, "
                            + "expire_at, is_read, claimed, created_at) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, NOW())",
                    id, playerId, serverId, titleTerm, bodyTerm, dropId,
                    expireAt == null ? null : Timestamp.valueOf(expireAt));
            inserted = true;
        } catch (DuplicateKeyException dup) {
            // 同一封邮件已经发过：不再发一次，也不再推一次
            inserted = false;
            log.info("邮件已存在，跳过重复发送 mailId={} playerId={}", id, playerId);
        }

        if (inserted) {
            pushNewMail(id, playerId, serverId, titleTerm, bodyTerm, dropId);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mailId", id);
        out.put("playerId", playerId);
        out.put("broadcast", playerId == MailDef.BROADCAST_PLAYER_ID);
        out.put("sent", inserted);
        out.put("duplicated", !inserted);
        return out;
    }

    /** 新邮件推送（cmd 10020）。广播时逐人算未读数。 */
    private void pushNewMail(String mailId, long playerId, long serverId,
                             int titleTerm, int bodyTerm, int dropId) {
        net.Mail.MailPushMessage template = net.Mail.MailPushMessage.newBuilder()
                .setMailId(mailId)
                .setTitleTerm(titleTerm)
                .setBodyTerm(bodyTerm)
                .setHasAttachment(dropId != MailDef.NO_DROP)
                .setCreatedAt(System.currentTimeMillis())
                .build();
        if (playerId == MailDef.BROADCAST_PLAYER_ID) {
            List<Long> targets = push.onlinePlayersOfServer(serverId);
            push.pushToAll(targets, MailDef.PUSH_MAIL_NEW,
                    pid -> template.toBuilder()
                            .setUnread((int) unreadCount(pid, serverId))
                            .build());
        } else {
            push.pushTo(playerId, MailDef.PUSH_MAIL_NEW, template.toBuilder()
                    .setUnread((int) unreadCount(playerId, serverId))
                    .build());
        }
    }

    // ---------------------------------------------------------------- 列表

    /** 邮件列表 + 未读数（默认条数）。 */
    public Map<String, Object> list(long playerId, long serverId) {
        return list(playerId, serverId, MailDef.DEFAULT_LIMIT, 0);
    }

    /**
     * 邮件列表 + 未读数。
     *
     * @param limit  本页条数（上限 {@link MailDef#MAX_LIMIT}）
     * @param offset 偏移
     */
    public Map<String, Object> list(long playerId, long serverId, int limit, int offset) {
        int lim = limit <= 0 ? MailDef.DEFAULT_LIMIT : Math.min(limit, MailDef.MAX_LIMIT);
        int off = Math.max(0, offset);
        List<Map<String, Object>> rows = jdbc.queryForList(
                SQL_LIST, serverId, playerId, playerId, lim, off);

        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            int dropId = intOf(row.get("drop_id"));
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("mailId", str(row.get("mail_id")));
            m.put("titleTerm", intOf(row.get("title_term")));
            m.put("bodyTerm", intOf(row.get("body_term")));
            m.put("dropId", dropId);
            m.put("expireAt", millis(row.get("expire_at")));
            m.put("isRead", intOf(row.get("is_read")) == 1);
            m.put("claimed", intOf(row.get("claimed")) == 1);
            m.put("createdAt", millis(row.get("created_at")));
            m.put("rewards", previewRewards(dropId));
            items.add(m);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("unread", unreadCount(playerId, serverId));
        out.put("total", totalCount(playerId, serverId));
        return out;
    }

    /** 某玩家的未读邮件数（全量，不是当页的）。 */
    public long unreadCount(long playerId, long serverId) {
        Long v = jdbc.queryForObject(SQL_UNREAD, Long.class, serverId, playerId, playerId);
        return v == null ? 0L : v;
    }

    /** 某玩家的有效邮件总数（不含已过期）。 */
    public long totalCount(long playerId, long serverId) {
        Long v = jdbc.queryForObject(SQL_TOTAL, Long.class, serverId, playerId, playerId);
        return v == null ? 0L : v;
    }

    // ---------------------------------------------------------------- 领附件

    /**
     * 领附件（幂等）。
     *
     * <p>幂等两层见类注释：rid 层（{@link IdempotentService}）保证同 rid 返回同一份结果，
     * 业务层（{@code claimed} 标志位）保证同一封邮件只发一次奖。
     *
     * <p>换个 rid 再来同一封已领过的邮件：回放同一份业务结果（奖励明细照旧、余额给当前值），
     * {@code replayed=true}，<b>绝不二次发奖</b>。
     */
    @Transactional
    public Map<String, Object> claim(long playerId, long serverId, String mailId, String rid) {
        IdempotentService.Claim claim = idem.claim(rid, EP_CLAIM, playerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            return codec.readMap(cached);
        }
        try {
            Map<String, Object> data = claimLocked(playerId, serverId, mailId, rid);
            idem.complete(rid, EP_CLAIM, playerId, codec.write(data));
            return data;
        } catch (RuntimeException e) {
            // 业务失败必须释放 rid：否则这个请求号被占死，客户端再也重试不了
            idem.release(rid, EP_CLAIM, playerId);
            throw e;
        }
    }

    private Map<String, Object> claimLocked(long playerId, long serverId, String mailId, String rid) {
        if (mailId == null || mailId.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 mailId");
        }
        Map<String, Object> mail = findMail(mailId, playerId, serverId);
        if (mail == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "邮件不存在: " + mailId);
        }
        if (!boolOf(mail.get("not_expired"))) {
            throw new BizException(ErrorCode.BIZ_ERROR, "邮件已过期，无法领取");
        }
        int dropId = intOf(mail.get("drop_id"));
        if (dropId == MailDef.NO_DROP) {
            throw new BizException(ErrorCode.BIZ_ERROR, "这封邮件没有附件，无需领取");
        }
        List<DropDef.Item> items = requireRewards(dropId);

        // 广播邮件：领取状态记在「本人行」上，先把这一行落下来
        materializeOwnRow(mailId, playerId, serverId);

        // 只从 0 -> 1 迁移一次。影响行数就是「是不是我领的」的唯一判据，
        // 不做「先查再改」——那两步之间会被并发插进来。
        int updated = jdbc.update(SQL_CLAIM, mailId, playerId);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mailId", mailId);
        out.put("rewards", rewardRows(items));
        if (updated == 1) {
            out.put("balances", settle.settle(playerId, changes(items), MailDef.REASON_CLAIM, rid));
            out.put("claimed", true);
            out.put("replayed", false);
        } else {
            // 已经领过了：回放同一份结果，不二次发奖。余额给当前值——
            // mail 表没有存当时的余额快照，还原不出原值，这里写死，别在别处假设它是原值。
            out.put("balances", settle.walletOf(playerId));
            out.put("claimed", true);
            out.put("replayed", true);
        }
        return out;
    }

    // ---------------------------------------------------------------- 已读

    /** 标记已读。广播邮件会顺带给本人落一行。 */
    @Transactional
    public Map<String, Object> markRead(long playerId, long serverId, String mailId) {
        if (mailId == null || mailId.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 mailId");
        }
        if (findMail(mailId, playerId, serverId) == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "邮件不存在: " + mailId);
        }
        int updated = jdbc.update(SQL_MARK_READ, mailId, playerId);
        if (updated == 0) {
            // 广播邮件还没有本人的行：落一行（未读），再标记已读
            materializeOwnRow(mailId, playerId, serverId);
            jdbc.update(SQL_MARK_READ, mailId, playerId);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("mailId", mailId);
        out.put("isRead", true);
        out.put("unread", unreadCount(playerId, serverId));
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /** 取一封邮件：本人行优先，没有本人行就是广播行。 */
    private Map<String, Object> findMail(String mailId, long playerId, long serverId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                SQL_FIND_ONE, mailId, serverId, playerId, playerId);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /** 广播邮件 → 给本人落一行。已存在则不动（INSERT IGNORE）。 */
    private void materializeOwnRow(String mailId, long playerId, long serverId) {
        jdbc.update(SQL_MATERIALIZE, playerId, mailId);
    }

    /** 附件奖励：解不出来就是配置坏了，必须报错，不能发一封没有附件的邮件。 */
    private List<DropDef.Item> requireRewards(int dropId) {
        List<DropDef.Item> items;
        try {
            items = config.dropItems(dropId);
        } catch (RuntimeException e) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "邮件附件配置有问题（dropId=" + dropId + "）：" + e.getMessage());
        }
        if (items.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "邮件附件没有配奖励（dropId=" + dropId + "）");
        }
        return items;
    }

    /** 列表里的附件预览：解不出来就当无附件展示，不能让一封坏附件的邮件把整个列表拖挂。 */
    private List<Map<String, Object>> previewRewards(int dropId) {
        if (dropId == MailDef.NO_DROP) {
            return List.of();
        }
        try {
            return rewardRows(config.dropItems(dropId));
        } catch (RuntimeException e) {
            log.warn("邮件附件 dropId={} 解不出奖励，列表按无附件展示", dropId);
            return List.of();
        }
    }

    private static List<SettleService.Change> changes(List<DropDef.Item> items) {
        List<SettleService.Change> out = new ArrayList<>();
        for (DropDef.Item it : items) {
            if (it == null || it.key() == null || it.key().isBlank() || it.count() <= 0) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        "邮件附件的奖励项非法：key=" + (it == null ? null : it.key())
                                + " count=" + (it == null ? null : it.count()) + "（count 必须为正）");
            }
            out.add(new SettleService.Change(it.key(), it.count()));
        }
        return out;
    }

    private static List<Map<String, Object>> rewardRows(List<DropDef.Item> items) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (items == null) {
            return out;
        }
        for (DropDef.Item it : items) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", it.key());
            m.put("count", it.count());
            out.add(m);
        }
        return out;
    }

    /** DB 的 DATETIME → 毫秒时间戳；NULL → null（永久）。 */
    private static Long millis(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof LocalDateTime dt) {
            return dt.atZone(MailDef.ZONE).toInstant().toEpochMilli();
        }
        if (v instanceof java.util.Date d) {
            return d.toInstant().toEpochMilli();
        }
        if (v instanceof Number n) {
            return n.longValue();
        }
        return null;
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static boolean boolOf(Object v) {
        if (v instanceof Boolean b) {
            return b;
        }
        if (v instanceof Number n) {
            return n.intValue() != 0;
        }
        return false;
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }
}
