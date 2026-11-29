package com.game.wave2.commercial;

import com.game.biz.IdempotentService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 商业化<b>领取模板</b>的业务层：首充 / 月卡每日 / 成长基金分档 / VIP 权益 / 限时礼包。
 *
 * <p><b>领取不受支付总开关限制</b>（契约 wave3b §5）：{@code const.payment.enabled} 管的是「卖」，
 * 不是「领已买的」。开关关掉时，已经付过钱的玩家必须还能领月卡每日礼包——
 * 否则就是「收了钱不给货」，是比开关本身严重得多的事。购买路径（{@code createOrder}）继续受开关约束。
 *
 * <p><b>判重两层，各挡各的</b>：
 * <ol>
 *   <li><b>rid 层</b>（{@link IdempotentService}）：客户端弱网重发同一个请求 → 回放同一份结果；</li>
 *   <li><b>业务层</b>（{@code commercial_claim} 表）：<b>换 rid 再来一次</b> → 认得出「这个权益这个键已经领过了」，
 *       回放结果但<b>不再发奖</b>。rid 是请求级的，业务判重是权益级的，两层缺一不可。</li>
 * </ol>
 *
 * <p><b>业务判重一律靠 INSERT IGNORE 的影响行数</b>，不做「先查再插」：
 * 先查再插的两步之间会被并发请求插进来，两个请求都看到「没领过」→ 双发奖励。
 *
 * <p><b>首充自动发放与手动领取共用同一份判重</b>（{@code A} 主体 + {@code FIRST_RECHARGE} 键）：
 * 自动发过的，手动领取只会拿到「已领取」，反过来也一样。两边写同一张表的同一行，
 * 是唯一能让它们天然互斥的做法——两套判重迟早会对不上，然后玩家领两次。
 */
@Service
@Profile("!local")
public class CommercialClaimService {

    private static final Logger log = LoggerFactory.getLogger(CommercialClaimService.class);

    /** 幂等端点标签：领取。与下单 / 模拟发货共用 IdempotentService，标签区分用途。 */
    private static final String EP_CLAIM = "commercial.claim";

    /** 结算来源：领取发放的奖励写进 asset_log.reason，便于日报按来源聚合。 */
    public static final String REASON_COMMERCIAL_BENEFIT = "COMMERCIAL_BENEFIT";

    /** 权益状态：可领。 */
    public static final String STATUS_CLAIMABLE = "CLAIMABLE";
    /** 权益状态：已领过。 */
    public static final String STATUS_CLAIMED = "CLAIMED";
    /** 权益状态：条件不满足（必须带中文原因）。 */
    public static final String STATUS_LOCKED = "LOCKED";

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final CommercialBenefitConfig benefits;

    public CommercialClaimService(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                                  IdempotentService idem, IdempotentCodec codec,
                                  CommercialBenefitConfig benefits) {
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
        this.idem = idem;
        this.codec = codec;
        this.benefits = benefits;
    }

    // ---------------------------------------------------------------- 我的权益清单

    /**
     * 我的领取权益清单：每行给状态与原因。
     *
     * <p><b>一行权益一行状态</b>，而不是「一个模板一个状态」：成长基金有三档、VIP 有多档，
     * 每档的达成条件与判重键都不一样，合成一行就没法告诉客户端「哪一档能领」。
     *
     * @param playerId 玩家
     */
    public Map<String, Object> benefits(long playerId) {
        long accountId = accountIdOf(playerId);
        LocalDate today = LocalDate.now(CommercialDef.ZONE);
        List<Map<String, Object>> items = new ArrayList<>();
        for (CommercialBenefitDef row : benefits.rows()) {
            String scopeType = row.scope();
            long scopeId = scopeIdOf(row, playerId, accountId);
            String claimKey = row.claimKey(today);

            boolean claimed = claimExists(scopeType, scopeId, claimKey);
            String reason = conditionReason(playerId, row);
            String status;
            if (claimed) {
                status = STATUS_CLAIMED;
                reason = "已领取";
            } else if (reason != null) {
                status = STATUS_LOCKED;
            } else if (row.dropId() <= 0) {
                // 条件都满足了却没奖励可发：必须说清楚，否则客户端只能显示一个转圈然后没反应
                status = STATUS_LOCKED;
                reason = "奖励未配置";
            } else {
                status = STATUS_CLAIMABLE;
                reason = "";
            }

            Map<String, Object> m = new LinkedHashMap<>();
            m.put("template", row.type());
            m.put("refId", row.refId());
            m.put("tier", row.tier());
            m.put("dropId", row.dropId());
            m.put("scope", row.scope());
            m.put("claimKey", claimKey);
            m.put("status", status);
            m.put("reason", reason);
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        out.put("total", items.size());
        out.put("configSource", benefits.source());
        return out;
    }

    // ---------------------------------------------------------------- 领取

    /**
     * 领取一份权益。
     *
     * <p><b>幂等两层</b>：rid 挡「同一个请求重发」，{@code commercial_claim} 表挡「换了 rid 再领一次」。
     *
     * @param playerId 玩家
     * @param template 模板类型
     * @param tier     档位（{@code FUND_TIER} 必填；{@code VIP_BENEFIT} 多档时用来指定 needVipLevel）
     * @param refId    关联商品 id（可选，用于在同模板多行时指定是哪一期）
     * @param rid      客户端请求 id（幂等键，必填）
     */
    @Transactional
    public Map<String, Object> claim(long playerId, String template, int tier, int refId, String rid) {
        IdempotentService.Claim claim = idem.claim(rid, EP_CLAIM, playerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            // 同一个 rid：原样回放上次的响应（资产早发过了，绝不能再发一次）
            return codec.readMap(cached);
        }
        try {
            Map<String, Object> data = claimLocked(playerId, template, tier, refId, rid);
            idem.complete(rid, EP_CLAIM, playerId, codec.write(data));
            return data;
        } catch (RuntimeException e) {
            // 业务失败必须释放 rid：否则这个请求号被占死，客户端再也重试不了
            idem.release(rid, EP_CLAIM, playerId);
            throw e;
        }
    }

    private Map<String, Object> claimLocked(long playerId, String template, int tier, int refId,
                                            String rid) {
        CommercialBenefitDef row = selectRow(playerId, template, tier, refId);
        long accountId = accountIdOf(playerId);
        int serverId = intOf(serverIdOf(playerId));
        String scopeType = row.scope();
        long scopeId = scopeIdOf(row, playerId, accountId);
        String claimKey = row.claimKey(LocalDate.now(CommercialDef.ZONE));

        // 判重：INSERT IGNORE 的影响行数就是「是不是我领的」。
        // 1 = 我领到的（继续走条件校验与发奖）；0 = 已经有人领过（回放，绝不再发）。
        int inserted = insertClaim(scopeType, scopeId, claimKey, row.type(), serverId);
        if (inserted == 0) {
            log.info("权益已领过，回放不重复发：playerId={} template={} claimKey={}",
                    playerId, row.type(), claimKey);
            return alreadyClaimed(playerId, row, claimKey);
        }

        // 条件不满足 → 抛错 → 整个事务回滚，上面那条领取记录随之撤销，
        // 玩家条件满足之后还能再领（不会因为一次失败被永久占死）。
        String reason = conditionReason(playerId, row);
        if (reason != null) {
            throw new BizException(ErrorCode.BIZ_ERROR, reason);
        }
        // 奖励没配置：明确拒绝，不发一个空包（发了玩家会以为「领到了但没东西」）
        if (row.dropId() <= 0) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "奖励未配置（该权益的奖励内容还没配，dropId=0）");
        }

        List<DropDef.Item> items = requireRewards(row.dropId());
        Map<String, Long> balances = settle.settle(playerId, changes(items, "权益 " + row.type()),
                REASON_COMMERCIAL_BENEFIT, rid);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("template", row.type());
        out.put("refId", row.refId());
        out.put("tier", row.tier());
        out.put("claimKey", claimKey);
        out.put("scope", scopeType);
        out.put("status", STATUS_CLAIMED);
        out.put("reason", "");
        out.put("rewards", rewardRows(items));
        out.put("balances", balances);
        out.put("replayed", false);
        return out;
    }

    /**
     * 已经领过时的回放结果。
     *
     * <p><b>回放而不是报错</b>，与订单发货的口径一致（契约 §1.5）：客户端换 rid 重试是常态，
     * 报一个错会让玩家以为出了故障。余额给<b>当前值</b>——领取记录里没存当时的余额快照，
     * 还原不出原值，这里给当前值，别在别处假设它是原值。
     */
    private Map<String, Object> alreadyClaimed(long playerId, CommercialBenefitDef row, String claimKey) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("template", row.type());
        out.put("refId", row.refId());
        out.put("tier", row.tier());
        out.put("claimKey", claimKey);
        out.put("scope", row.scope());
        out.put("status", STATUS_CLAIMED);
        out.put("reason", "已领取");
        out.put("rewards", List.of());
        out.put("balances", settle.walletOf(playerId));
        out.put("replayed", true);
        return out;
    }

    // ---------------------------------------------------------------- 首充自动发放

    /**
     * 首充权益的自动发放：<b>本次是该账号的首笔已支付订单</b>时，把首充权益发一次。
     *
     * <p><b>为什么与手动领取共用同一张判重表</b>：首充既可能在发货时自动发（首笔充值即到账），
     * 也可能由玩家手动领（内容还没配奖励时先充了，后来配上了）。
     * 两条路如果各判各的，就会出现「自动发了一份 + 手动又发一份」——首充双倍，
     * 是这类系统最典型的客诉。两边写同一张表的同一行（{@code A} 主体 + {@code FIRST_RECHARGE} 键），
     * 谁先谁拿，后来的自动变成「已领取」。
     *
     * <p><b>首充判定保持账号级</b>（{@code account_id}）：一个账号在每个服各有一个角色，
     * 按角色算等于每开一服白拿一次首充（内容线评审 §5 第 4 条）。
     *
     * @param playerId 玩家
     * @param accountId 账号
     * @param serverId  区服
     * @param rid       触发本次发放的请求 id（写进资产流水）
     * @return 追加到发货响应里的效果信息；没发时是空 Map
     */
    public Map<String, Object> grantFirstRechargeIfFirstPaid(long playerId, long accountId,
                                                               int serverId, String rid) {
        CommercialBenefitDef row = firstRechargeRow();
        if (row == null) {
            return Map.of();
        }
        if (row.dropId() <= 0) {
            // 权益还没配奖励内容：不是错误，跳过。玩家之后可以手动领（条件是「账号有已支付订单」）
            return Map.of();
        }
        if (paidOrderCount(accountId) != 1L) {
            // 不是首笔已支付订单：首充只给第一笔
            return Map.of();
        }
        String claimKey = row.claimKey(LocalDate.now(CommercialDef.ZONE));
        String scopeType = row.scope();
        long scopeId = scopeIdOf(row, playerId, accountId);
        int inserted = insertClaim(scopeType, scopeId, claimKey, row.type(), serverId);
        if (inserted == 0) {
            // 已经发过了（手动领过，或并发时另一笔先到）：绝不再发一份
            log.info("首充权益已发放过，自动发放跳过：accountId={} claimKey={}", accountId, claimKey);
            return Map.of();
        }
        List<DropDef.Item> items = requireRewards(row.dropId());
        Map<String, Long> balances = settle.settle(playerId, changes(items, "首充权益"),
                REASON_COMMERCIAL_BENEFIT, rid);

        Map<String, Object> benefit = new LinkedHashMap<>();
        benefit.put("granted", true);
        benefit.put("rewards", rewardRows(items));
        benefit.put("balances", balances);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("firstRecharge", benefit);
        log.info("首充权益自动发放：playerId={} accountId={} dropId={}", playerId, accountId, row.dropId());
        return out;
    }

    /** 首充权益行（配置里第一条 FIRST_RECHARGE）；没配返回 null。 */
    private CommercialBenefitDef firstRechargeRow() {
        for (CommercialBenefitDef row : benefits.rows()) {
            if (CommercialBenefitDef.TYPE_FIRST_RECHARGE.equals(row.type())) {
                return row;
            }
        }
        return null;
    }

    // ---------------------------------------------------------------- 条件校验

    /**
     * 条件校验：返回<b>null</b> 表示可以领，返回中文串表示不能领（这个串就是给玩家看的原因）。
     *
     * <p><b>为什么条件与奖励配置的检查分开</b>：条件是玩家自己的状态（能不能领），
     * 奖励配置是内容线的事（发了什么）。两件事的原因不同、该找的人不同，所以分开报。
     */
    private String conditionReason(long playerId, CommercialBenefitDef row) {
        switch (row.type()) {
            case CommercialBenefitDef.TYPE_FIRST_RECHARGE: {
                long paid = paidOrderCount(accountIdOf(playerId));
                return paid > 0 ? null : "账号还没有已支付订单（先完成一笔充值才有首充资格）";
            }
            case CommercialBenefitDef.TYPE_MONTH_CARD_DAILY:
                return hasActiveMonthCard(playerId) ? null : "未持有有效月卡";
            case CommercialBenefitDef.TYPE_FUND_TIER: {
                int lv = playerLevel(playerId);
                return lv >= row.needLevel() ? null
                        : "角色等级不足（需 " + row.needLevel() + " 级，当前 " + lv + " 级）";
            }
            case CommercialBenefitDef.TYPE_VIP_BENEFIT: {
                int vip = vipLevelOf(playerId);
                if (vip < row.needVipLevel()) {
                    return "VIP 等级不足（需 " + row.needVipLevel() + " 级，当前 " + vip + " 级）";
                }
                LocalDateTime expire = vipExpireOf(playerId);
                if (expire != null && !expire.isAfter(now())) {
                    return "VIP 已到期";
                }
                return null;
            }
            case CommercialBenefitDef.TYPE_GIFT_CLAIM:
                return inWindow(row) ? null : "不在领取时间内";
            default:
                return "不认识的领取模板：" + row.type();
        }
    }

    /** 持有有效月卡：{@code monthly_card} 里有未过期的记录。 */
    private boolean hasActiveMonthCard(long playerId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM monthly_card WHERE player_id = ? AND expire_at > ?",
                Integer.class, playerId, Timestamp.valueOf(now()));
        return n != null && n > 0;
    }

    /** 角色等级（{@code player.level}，经验曲线的唯一出口）。 */
    private int playerLevel(long playerId) {
        List<Integer> rows = jdbc.queryForList("SELECT level FROM player WHERE id = ?",
                Integer.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    /** VIP 等级；没有 VIP 记录按 0 级算（非 VIP）。 */
    private int vipLevelOf(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT vip_level, expire_at FROM player_vip WHERE player_id = ?", playerId);
        if (rows.isEmpty()) {
            return 0;
        }
        return intOf(rows.get(0).get("vip_level"));
    }

    /**
     * VIP 到期时间；{@code NULL} = 永久（返回 null）。
     *
     * <p><b>两种时间类型都要认</b>：Connector/J 8 起 {@code getObject()} 对 DATETIME 返回的是
     * {@link LocalDateTime} 而不是 {@link Timestamp}。只认一种的话，
     * 「已到期的 VIP」会被当成「永久 VIP」放过去——错的方向正好是最花钱的方向。
     */
    private LocalDateTime vipExpireOf(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT vip_level, expire_at FROM player_vip WHERE player_id = ?", playerId);
        if (rows.isEmpty()) {
            return null;
        }
        Object v = rows.get(0).get("expire_at");
        if (v instanceof Timestamp ts) {
            return ts.toLocalDateTime();
        }
        if (v instanceof LocalDateTime dt) {
            return dt;
        }
        return null;
    }

    /**
     * 领取窗口：当前时刻是否落在 {@code [startAt, endAt]} 内。
     *
     * <p><b>按「时刻」比而不是按「墙上时间」比</b>：配置里带时区偏移，
     * 转成同一个瞬间再比，服务器换时区也不会把窗口算错。空串 = 不限。
     */
    private boolean inWindow(CommercialBenefitDef row) {
        Instant now = Instant.now();
        Instant start = instantOf(row.startAt());
        Instant end = instantOf(row.endAt());
        if (start != null && now.isBefore(start)) {
            return false;
        }
        return end == null || !now.isAfter(end);
    }

    /** 解析配置里的 ISO-8601 带时区时间；空串或解析不了返回 null（= 不限）。 */
    private Instant instantOf(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return OffsetDateTime.parse(raw.trim()).toInstant();
        } catch (DateTimeParseException e) {
            log.warn("权益配置的领取窗口时间解析不了：{}", raw);
            return null;
        }
    }

    // ---------------------------------------------------------------- 行选择

    /**
     * 挑出要领的那一行。
     *
     * <p><b>优先级</b>：显式 refId → tier → 模板内默认。
     * 默认规则是「同模板多行时挑玩家能命中的那一行」，理由是：客户端一般只发
     * {@code {template, tier, rid}}，服务端不能因为「没告诉它哪一行」就报错。
     */
    private CommercialBenefitDef selectRow(long playerId, String template, int tier, int refId) {
        if (template == null || template.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 template");
        }
        String t = template.trim();
        if (!CommercialBenefitDef.TYPES.contains(t)) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "领取模板不认识：" + t + "（支持 " + CommercialBenefitDef.TYPES + "）");
        }
        List<CommercialBenefitDef> rows = new ArrayList<>();
        for (CommercialBenefitDef r : benefits.rows()) {
            if (t.equals(r.type())) {
                rows.add(r);
            }
        }
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "没有配置该领取模板：" + t);
        }
        if (refId > 0) {
            for (CommercialBenefitDef r : rows) {
                if (r.refId() == refId) {
                    return r;
                }
            }
            throw new BizException(ErrorCode.NOT_FOUND, "没有 refId=" + refId + " 的" + t + "权益");
        }
        if (CommercialBenefitDef.TYPE_FUND_TIER.equals(t)) {
            // 成长基金分档：不带 tier 就没有「要哪一档」的语义，必须拒绝
            if (tier <= 0) {
                throw new BizException(ErrorCode.PARAM_INVALID, "FUND_TIER 必须指定 tier（要领哪一档）");
            }
            for (CommercialBenefitDef r : rows) {
                if (r.tier() == tier) {
                    return r;
                }
            }
            throw new BizException(ErrorCode.NOT_FOUND, "没有第 " + tier + " 档成长基金");
        }
        if (CommercialBenefitDef.TYPE_VIP_BENEFIT.equals(t)) {
            // 多档 VIP：带 tier 就指定 needVipLevel；不带就取当前 VIP 等级命中的最高档
            if (tier > 0) {
                for (CommercialBenefitDef r : rows) {
                    if (r.needVipLevel() == tier) {
                        return r;
                    }
                }
                throw new BizException(ErrorCode.NOT_FOUND, "没有 VIP " + tier + " 档权益");
            }
            int vip = vipLevelOf(playerId);
            CommercialBenefitDef best = null;
            CommercialBenefitDef lowest = null;
            for (CommercialBenefitDef r : rows) {
                if (lowest == null || r.needVipLevel() < lowest.needVipLevel()) {
                    lowest = r;
                }
                if (r.needVipLevel() <= vip
                        && (best == null || r.needVipLevel() > best.needVipLevel())) {
                    best = r;
                }
            }
            // 一个都命不中时给最低档：条件校验会报「VIP 等级不足（需 N 级）」，
            // 比直接报「没有这个权益」有用得多
            return best != null ? best : lowest;
        }
        if (CommercialBenefitDef.TYPE_GIFT_CLAIM.equals(t)) {
            // 限时礼包多期：优先取「现在正在领取窗口内」的那一期
            CommercialBenefitDef active = null;
            for (CommercialBenefitDef r : rows) {
                if (inWindow(r) && (active == null
                        || (instantOf(r.startAt()) != null && instantOf(active.startAt()) != null
                            && instantOf(r.startAt()).isAfter(instantOf(active.startAt()))))) {
                    active = r;
                }
            }
            if (active != null) {
                return active;
            }
        }
        return rows.get(0);
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 写领取记录。
     *
     * <p><b>INSERT IGNORE + 影响行数</b>：1 = 我领到的，0 = 已经有人领过。
     * 不用「先查再插」——那两步之间会被并发插进来，双发奖励。
     * 不用 {@code ON DUPLICATE KEY UPDATE}：它返回的影响行数在「驱动带不带
     * {@code CLIENT_FOUND_ROWS}」两种模式下含义不同（1 或 2），判重会时灵时不灵；
     * {@code INSERT IGNORE} 的影响行数在两种模式下都是确定的。
     */
    private int insertClaim(String scopeType, long scopeId, String claimKey, String template,
                            int serverId) {
        return jdbc.update("INSERT IGNORE INTO commercial_claim "
                        + "(scope_type, scope_id, claim_key, template, server_id, claimed_at) "
                        + "VALUES (?, ?, ?, ?, ?, NOW())",
                scopeType, scopeId, claimKey, template, serverId);
    }

    /** 这条领取记录在不在（只用于状态展示与「已领取」判定，不作为发奖依据）。 */
    private boolean claimExists(String scopeType, long scopeId, String claimKey) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM commercial_claim "
                        + "WHERE scope_type = ? AND scope_id = ? AND claim_key = ?",
                Integer.class, scopeType, scopeId, claimKey);
        return n != null && n > 0;
    }

    /** 判重主体对应的 id：账号级取 account_id，角色级取 player_id。 */
    private long scopeIdOf(CommercialBenefitDef row, long playerId, long accountId) {
        return CommercialBenefitDef.SCOPE_ACCOUNT.equals(row.scope()) ? accountId : playerId;
    }

    /** 该账号已支付（PAID）的订单数。首充判定的唯一依据。 */
    private long paidOrderCount(long accountId) {
        Long v = jdbc.queryForObject(
                "SELECT COUNT(*) FROM commercial_order WHERE account_id = ? AND status = ?",
                Long.class, accountId, CommercialDef.STATUS_PAID);
        return v == null ? 0L : v;
    }

    /** 账号 id。 */
    private long accountIdOf(long playerId) {
        List<Long> rows = jdbc.queryForList("SELECT account_id FROM player WHERE id = ?",
                Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    /** 区服 id。 */
    private long serverIdOf(long playerId) {
        List<Long> rows = jdbc.queryForList("SELECT server_id FROM player WHERE id = ?",
                Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    /** 奖励：解不出来就是配置坏了，必须报错，不能发一个没有奖励的权益。 */
    private List<DropDef.Item> requireRewards(int dropId) {
        List<DropDef.Item> items;
        try {
            items = config.dropItems(dropId);
        } catch (RuntimeException e) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "权益奖励配置有问题（dropId=" + dropId + "）：" + e.getMessage());
        }
        if (items.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "权益没有配奖励（dropId=" + dropId + "）");
        }
        return items;
    }

    private static List<SettleService.Change> changes(List<DropDef.Item> items, String where) {
        List<SettleService.Change> out = new ArrayList<>();
        for (DropDef.Item it : items) {
            if (it == null || it.key() == null || it.key().isBlank() || it.count() <= 0) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        where + " 的奖励项非法：key=" + (it == null ? null : it.key())
                                + " count=" + (it == null ? 0 : it.count()) + "（count 必须为正）");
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

    /** 业务当前时刻。与库里 DATETIME 的写入口径一致（写库时也是用本地墙上时间）。 */
    private static LocalDateTime now() {
        return LocalDateTime.now(CommercialDef.ZONE);
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }
}
