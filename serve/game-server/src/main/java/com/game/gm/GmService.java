package com.game.gm;

import com.game.biz.IdempotentService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.IdempotentCodec;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave2.activity.ActivityRegistry;
import com.game.wave2.commercial.CommercialService;
import com.game.wave2.mail.AnnouncementService;
import com.game.wave2.mail.MailDef;
import com.game.wave2.mail.MailService;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * GM 业务的实现（schema-gm.md §4 / §5）。
 *
 * <p>这一层只做业务，<b>不做鉴权、不写审计</b>——两件事都在 {@link GmController} 里，
 * 因为审计必须覆盖「鉴权失败」这类根本进不到业务的请求。混进来就会漏掉被拒的记录。
 *
 * <p><b>资产只有一个入口</b>（§G6）：发奖不是直接改余额，而是把 dropId 展开成
 * {@link SettleService.Change} 再走 {@code settle}。这样 {@code asset_log} 里有流水，
 * 玩家投诉时能答出「什么时候、多少、什么来源」。
 */
@Profile("!local")
@Service
public class GmService {

    private static final DateTimeFormatter SPACE_DATE_TIME =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final int DEFAULT_ORDER_LIMIT = 50;
    private static final int MAX_LIST = 200;

    /** 幂等端点标签：GM 发奖。 */
    private static final String EP_REWARD = "gm.reward";

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;
    private final MailService mail;
    private final AnnouncementService announcements;
    private final ActivityRegistry activities;
    private final CommercialService commercial;
    private final IdempotentService idem;
    private final IdempotentCodec codec;

    public GmService(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                     MailService mail, AnnouncementService announcements,
                     ActivityRegistry activities, CommercialService commercial,
                     IdempotentService idem, IdempotentCodec codec) {
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
        this.mail = mail;
        this.announcements = announcements;
        this.activities = activities;
        this.commercial = commercial;
        this.idem = idem;
        this.codec = codec;
    }

    // ---------------------------------------------------------------- 查询

    /**
     * 玩家档案 + 资产 + 卡包（PLAYER_QUERY）。
     *
     * <p>一次查全而不是拆三个接口：客诉现场客服需要的是「这个人现在什么状态」，
     * 拆开会让客服点三次、还可能拿到三个不同时刻的快照。
     */
    public Map<String, Object> player(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT p.id, p.account_id, p.server_id, p.name, p.level, p.exp, p.power, "
                        + "p.config_version, p.created_at, a.banned_until, a.phone "
                        + "FROM player p JOIN account a ON a.id = p.account_id WHERE p.id = ?",
                playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        Map<String, Object> r = rows.get(0);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("playerId", ((Number) r.get("id")).longValue());
        out.put("accountId", ((Number) r.get("account_id")).longValue());
        out.put("serverId", ((Number) r.get("server_id")).longValue());
        out.put("name", r.get("name"));
        out.put("level", ((Number) r.get("level")).intValue());
        out.put("exp", ((Number) r.get("exp")).longValue());
        out.put("power", ((Number) r.get("power")).longValue());
        out.put("configVersion", r.get("config_version"));
        out.put("createdAt", millis(r.get("created_at")));
        out.put("bannedUntil", millis(r.get("banned_until")));
        out.put("wallet", settle.walletOf(playerId));

        List<Map<String, Object>> cards = jdbc.queryForList(
                "SELECT card_uid, role_id, level, star, breakthrough, locked "
                        + "FROM player_card WHERE player_id = ? ORDER BY role_id, card_uid",
                playerId);
        out.put("cards", cards);
        out.put("cardCount", cards.size());
        out.put("items", settle.itemsOf(playerId));
        return out;
    }

    /** 订单列表（RECHARGE，只读）。可按玩家 / 状态过滤。 */
    public Map<String, Object> orders(Long playerId, String status, Integer limit, Integer offset) {
        int lim = limit == null ? DEFAULT_ORDER_LIMIT : Math.min(Math.max(limit, 1), MAX_LIST);
        int off = offset == null ? 0 : Math.max(offset, 0);
        StringBuilder sql = new StringBuilder(
                "SELECT order_id, player_id, server_id, account_id, product_id, product_type, "
                        + "amount, currency, status, rewarded, created_at, paid_at "
                        + "FROM commercial_order WHERE 1 = 1");
        List<Object> args = new ArrayList<>();
        if (playerId != null && playerId > 0) {
            sql.append(" AND player_id = ?");
            args.add(playerId);
        }
        if (status != null && !status.isBlank()) {
            sql.append(" AND status = ?");
            args.add(status.trim().toUpperCase(java.util.Locale.ROOT));
        }
        sql.append(" ORDER BY created_at DESC, order_id DESC LIMIT ? OFFSET ?");
        args.add(lim);
        args.add(off);

        List<Map<String, Object>> rows = jdbc.queryForList(sql.toString(), args.toArray());
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("orderId", r.get("order_id"));
            m.put("playerId", ((Number) r.get("player_id")).longValue());
            m.put("serverId", ((Number) r.get("server_id")).longValue());
            m.put("productId", ((Number) r.get("product_id")).intValue());
            m.put("productType", r.get("product_type"));
            m.put("amount", ((Number) r.get("amount")).longValue());
            m.put("currency", r.get("currency"));
            m.put("status", r.get("status"));
            m.put("rewarded", ((Number) r.get("rewarded")).intValue() == 1);
            m.put("createdAt", millis(r.get("created_at")));
            m.put("paidAt", millis(r.get("paid_at")));
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("count", items.size());
        out.put("limit", lim);
        out.put("offset", off);
        return out;
    }

    // ---------------------------------------------------------------- 写操作

    /**
     * 给玩家发资产（REWARD）。
     *
     * <p>发的是 dropId 的<b>固定掉落</b>部分：概率组不抽。
     * 发奖要的是「确定的补偿」，随机一份反而会让客服说不清发了多少。
     *
     * <p><b>幂等</b>：同一 {@code rid} 重放只发一次（§G7 / G-7）。分桶键是<b>操作人</b>
     * 而不是目标玩家——同一个 GM 手抖点两下，服务端要能认出这是同一次操作。
     *
     * @param actorPlayerId 操作人的玩家 id（幂等分桶键）
     * @param dropId        必须存在于 drop.json；不存在直接业务错误，不发任何东西（G-8）
     * @param reason        流水来源，默认 {@code GM_GRANT}
     */
    @Transactional
    public Map<String, Object> reward(long actorPlayerId, long playerId, int dropId,
                                      String reason, String rid) {
        IdempotentService.Claim claim = idem.claim(rid, EP_REWARD, actorPlayerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            return codec.readMap(cached);
        }
        try {
            Map<String, Object> data = doReward(playerId, dropId, reason, rid);
            idem.complete(rid, EP_REWARD, actorPlayerId, codec.write(data));
            return data;
        } catch (RuntimeException e) {
            idem.release(rid, EP_REWARD, actorPlayerId);
            throw e;
        }
    }

    private Map<String, Object> doReward(long playerId, int dropId, String reason, String rid) {
        requirePlayer(playerId);
        List<DropDef.Item> items;
        try {
            items = config.dropItems(dropId);
        } catch (RuntimeException e) {
            // ConfigValidationException 属于「配置里没有这个 id」，对 GM 是入参错
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "dropId 不存在: " + dropId + "（" + e.getMessage() + "）");
        }
        if (items.isEmpty()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "dropId " + dropId + " 没有任何固定掉落，无从发放（概率组不参与 GM 发奖）");
        }
        List<SettleService.Change> changes = new ArrayList<>();
        for (DropDef.Item it : items) {
            long count = it.count();
            if (count <= 0) {
                continue; // 概率项（count=0 且靠 odds）不参与
            }
            changes.add(new SettleService.Change(it.key(), count));
        }
        if (changes.isEmpty()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "dropId " + dropId + " 展开后没有可发放的固定数量项");
        }
        String why = (reason == null || reason.isBlank())
                ? SettleService.REASON_GM_GRANT : reason.trim();
        Map<String, Long> balances = settle.settle(playerId, changes, why, rid);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("playerId", playerId);
        out.put("dropId", dropId);
        out.put("reason", why);
        out.put("changes", changes.stream()
                .map(c -> Map.<String, Object>of("key", c.itemKey(), "delta", c.delta()))
                .toList());
        out.put("balances", balances);
        return out;
    }

    /**
     * 封号 / 解封（BAN）。
     *
     * <p>只写 {@code account.banned_until}：不删号、不删档（§S7）。
     * 误封可解封，这是封号能作为「日常手段」而不是「核按钮」的前提。
     *
     * @param untilMillis 到期时间毫秒；null 或 0 = 解封
     */
    @Transactional
    public Map<String, Object> ban(long accountId, Long untilMillis) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, banned_until FROM account WHERE id = ?", accountId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "账号不存在: " + accountId);
        }
        Timestamp until = null;
        if (untilMillis != null && untilMillis > 0) {
            until = Timestamp.valueOf(
                    LocalDateTime.ofInstant(Instant.ofEpochMilli(untilMillis), MailDef.ZONE));
            if (until.toLocalDateTime().isBefore(LocalDateTime.now())) {
                throw new BizException(ErrorCode.PARAM_INVALID,
                        "封禁到期时间必须晚于当前时间；要解封请传 bannedUntil=null");
            }
        }
        jdbc.update("UPDATE account SET banned_until = ? WHERE id = ?", until, accountId);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("accountId", accountId);
        out.put("banned", until != null);
        out.put("bannedUntil", untilMillis == null || untilMillis <= 0 ? null : untilMillis);
        return out;
    }

    /**
     * 活动开 / 关 / 改状态（ACTIVITY）。
     *
     * <p>不另开「开关表」：{@code activity_registry} 已经是活动实例的唯一真相（§G9）。
     *
     * <p>action 三种：
     * <ul>
     *   <li>{@code OPEN} —— 注册或更新实例（改期也走它，register 是 upsert）；</li>
     *   <li>{@code CLOSE} —— state=2 并结束；</li>
     *   <li>{@code SET_STATE} —— 显式置 0/1/2。</li>
     * </ul>
     */
    @Transactional
    public Map<String, Object> activity(String action, String activityId, long serverId,
                                        String type, Integer configId,
                                        Long startMillis, Long endMillis,
                                        String paramsJson, Integer state) {
        String act = action == null ? "" : action.trim().toUpperCase(java.util.Locale.ROOT);
        switch (act) {
            case "OPEN" -> {
                LocalDateTime startAt = timeOf(startMillis);
                LocalDateTime endAt = timeOf(endMillis);
                if (startAt == null || endAt == null) {
                    throw new BizException(ErrorCode.PARAM_INVALID,
                            "OPEN 需要 startAt 与 endAt（毫秒时间戳）");
                }
                ActivityRegistry.ActivityInstance inst = activities.register(
                        activityId, serverId, type, configId == null ? 0 : configId,
                        startAt, endAt, paramsJson);
                return instanceMap("OPEN", inst);
            }
            case "CLOSE" -> {
                activities.setState(activityId, serverId, ActivityRegistry.STATE_ENDED);
                return Map.of("action", "CLOSE", "activityId", activityId,
                        "serverId", serverId, "state", ActivityRegistry.STATE_ENDED);
            }
            case "SET_STATE" -> {
                if (state == null) {
                    throw new BizException(ErrorCode.PARAM_INVALID, "SET_STATE 需要 state（0/1/2）");
                }
                activities.setState(activityId, serverId, state);
                return Map.of("action", "SET_STATE", "activityId", activityId,
                        "serverId", serverId, "state", state);
            }
            default -> throw new BizException(ErrorCode.PARAM_INVALID,
                    "action 只能是 OPEN / CLOSE / SET_STATE，实际 " + action);
        }
    }

    /** 发全服公告（ANNOUNCE）。走既有 {@code announcement} 表，同一套生效区间口径。 */
    @Transactional
    public Map<String, Object> announce(String announceId, long serverId, int titleTerm,
                                        int bodyTerm, int priority,
                                        Long startMillis, Long endMillis) {
        return announcements.publish(announceId, serverId, titleTerm, bodyTerm, priority,
                timeOf(startMillis), timeOf(endMillis));
    }

    /**
     * 发邮件（MAIL）。{@code playerId=0} 是全服广播，与既有 {@code /api/mail/send} 同语义。
     *
     * <p>不走 {@code game.ops.mail-send-enabled} 那个过渡开关：GM 的 MAIL 权限本身就是门，
     * 再叠一层业务开关会导致「有权限但发不出去」，运营现场只能改配置重启。
     */
    @Transactional
    public Map<String, Object> mail(long playerId, long serverId, int titleTerm, int bodyTerm,
                                    int dropId, Long expireMillis, String mailId) {
        LocalDateTime expireAt = timeOf(expireMillis);
        String id = (mailId == null || mailId.isBlank())
                ? "M" + java.util.UUID.randomUUID().toString().replace("-", "")
                : mailId.trim();
        return mail.send(playerId, serverId, titleTerm, bodyTerm, dropId, expireAt, id);
    }

    /**
     * 模拟发货（MOCK_PAY）。
     *
     * <p>走 {@link CommercialService#mockPayAsGm}：GM 通道的开关是 MOCK_PAY 权限，
     * 不是 {@code game.commercial.mock-pay-enabled}（那是给测试环境防误触的）。
     * 其余校验（订单归属、金额比对、状态迁移、发奖幂等）与正式回调完全一致。
     */
    @Transactional
    public Map<String, Object> mockPay(long playerId, String orderId, Long amount, String rid) {
        long reported = amount == null ? CommercialService.AMOUNT_UNSPECIFIED : amount;
        return commercial.mockPayAsGm(playerId, orderId, reported, rid);
    }

    // ---------------------------------------------------------------- 内部

    private void requirePlayer(long playerId) {
        List<Long> ids = jdbc.queryForList(
                "SELECT id FROM player WHERE id = ?", Long.class, playerId);
        if (ids.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
    }

    private static Map<String, Object> instanceMap(String action,
                                                   ActivityRegistry.ActivityInstance i) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("action", action);
        m.put("activityId", i.activityId());
        m.put("serverId", i.serverId());
        m.put("type", i.type());
        m.put("configId", i.configId());
        m.put("startAt", i.startAt() == null ? null
                : i.startAt().atZone(MailDef.ZONE).toInstant().toEpochMilli());
        m.put("endAt", i.endAt() == null ? null
                : i.endAt().atZone(MailDef.ZONE).toInstant().toEpochMilli());
        m.put("state", i.state());
        return m;
    }

    /** 毫秒时间戳 → 本地时间；null / 0 = null。 */
    static LocalDateTime timeOf(Long millis) {
        if (millis == null || millis <= 0) {
            return null;
        }
        return LocalDateTime.ofInstant(Instant.ofEpochMilli(millis), MailDef.ZONE);
    }

    /** 兼容字符串形式的日期（ISO / 空格分隔）与毫秒串。 */
    static LocalDateTime parseTime(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof Number n) {
            return timeOf(n.longValue());
        }
        String s = String.valueOf(v).trim();
        if (s.isEmpty()) {
            return null;
        }
        if (s.matches("-?\\d+")) {
            return timeOf(Long.parseLong(s));
        }
        for (DateTimeFormatter f : List.of(DateTimeFormatter.ISO_LOCAL_DATE_TIME, SPACE_DATE_TIME)) {
            try {
                return LocalDateTime.parse(s.contains(" ") ? s : s, f);
            } catch (DateTimeParseException ignored) {
                // 换下一种格式
            }
        }
        try {
            return LocalDateTime.parse(s.replace(' ', 'T'));
        } catch (DateTimeParseException e) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "时间格式不对，应为毫秒时间戳或 yyyy-MM-ddTHH:mm:ss，实际 " + s);
        }
    }

    private static Long millis(Object v) {
        if (v instanceof Timestamp ts) {
            return ts.toLocalDateTime().atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
        }
        if (v instanceof LocalDateTime dt) {
            return dt.atZone(MailDef.ZONE).toInstant().toEpochMilli();
        }
        return null;
    }
}
