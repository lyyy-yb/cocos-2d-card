package com.game.wave2.activity;

import com.game.biz.IdempotentService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import com.game.wave2.activity.ActivityRegistry.ActivityInstance;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 活动框架的业务层：列表 / 进度 / 领奖。
 *
 * <p><b>框架与模板分开</b>：这一层只管「找活动实例 → 交给模板 → 幂等 → 发奖」，
 * 具体一个活动怎么算进度、怎么算完成，由模板自己解释
 * （本轮落地的是 {@link SevenDayActivity}；累充 / 兑换 / 签到是骨架）。
 *
 * <p><b>幂等两层</b>（契约 §2.5）：rid 层（{@link IdempotentService}）保证同 rid 返回同一份结果；
 * 业务层（{@code activity_record.claimed} 位图）保证同一档只发一次奖。
 * 换 rid 再领一次已领过的档位 → <b>回放同一份业务结果，不二次发奖</b>。
 */
@Profile("!local")
@Service
public class ActivityService {

    /** 幂等端点标签：活动领奖。 */
    private static final String EP_CLAIM = "activity.claim";

    /** 结算来源，写进 asset_log.reason。 */
    public static final String REASON_ACTIVITY = "ACTIVITY";

    private final JdbcTemplate jdbc;
    private final ActivityRegistry registry;
    private final SettleService settle;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final SevenDayActivity sevenDay;
    private final SigninTemplate signin;
    private final AccumulateTemplate accumulate;
    private final ExchangeTemplate exchange;
    private final ActivityTemplateBootstrap bootstrap;

    public ActivityService(JdbcTemplate jdbc, ActivityRegistry registry, SettleService settle,
                           IdempotentService idem, IdempotentCodec codec, SevenDayActivity sevenDay,
                           SigninTemplate signin, AccumulateTemplate accumulate, ExchangeTemplate exchange,
                           ActivityTemplateBootstrap bootstrap) {
        this.jdbc = jdbc;
        this.registry = registry;
        this.settle = settle;
        this.idem = idem;
        this.codec = codec;
        this.sevenDay = sevenDay;
        this.signin = signin;
        this.accumulate = accumulate;
        this.exchange = exchange;
        this.bootstrap = bootstrap;
    }

    // ---------------------------------------------------------------- 列表

    /**
     * 进行中的活动 + 我的进度。
     *
     * @param playerId 玩家
     */
    public Map<String, Object> list(long playerId) {
        long serverId = serverIdOf(playerId);
        // 玩家所在服缺模板实例时补注册（幂等 upsert）：开服后新开的服、
        // 或启动时还没有玩家的服，不会因为「启动那一刻没这个服」而永远看不到活动。
        // enabled=0 的模板在这里什么也不注册（内容线的冻结口径）。
        bootstrap.ensureRegistered(serverId);
        List<ActivityInstance> actives = registry.active(serverId);
        List<Map<String, Object>> items = new ArrayList<>();
        for (ActivityInstance a : actives) {
            items.add(describeItem(playerId, a));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", items);
        return out;
    }

    /**
     * 单个类型的活动展示数据（活动页按 type 打开页面用的入口）。
     *
     * <p>签到的这条路径就是「活动页做适配层」的落点（波 5 签到合并方案 §2）：
     * {@code describe?type=SIGNIN} → {@link SigninTemplate} → {@code SigninService.state()}，
     * 活动页与签到面板读的是同一份状态。
     *
     * @param playerId 玩家
     * @param type     活动类型（{@code SEVEN_DAY / SIGNIN / ACCUMULATE / EXCHANGE}）
     * @return 该类型<b>进行中</b>实例的展示数据；没有进行中的实例报 NOT_FOUND
     */
    public Map<String, Object> describeByType(long playerId, String type) {
        if (type == null || !ActivityRegistry.TYPES.contains(type)) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "活动类型不认识：" + type + "（支持 " + ActivityRegistry.TYPES + "）");
        }
        long serverId = serverIdOf(playerId);
        bootstrap.ensureRegistered(serverId);
        for (ActivityInstance a : registry.active(serverId)) {
            if (a.type().equals(type)) {
                return describeItem(playerId, a);
            }
        }
        throw new BizException(ErrorCode.NOT_FOUND, "没有进行中的 " + type + " 活动");
    }

    /** 一个活动实例的展示数据（列表与按类型 describe 共用）。 */
    private Map<String, Object> describeItem(long playerId, ActivityInstance a) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("activityId", a.activityId());
        m.put("type", a.type());
        m.put("configId", a.configId());
        m.put("state", a.state());
        m.put("startAt", millis(a.startAt()));
        m.put("endAt", millis(a.endAt()));
        switch (a.type()) {
            case ActivityRegistry.TYPE_SEVEN_DAY ->
                // 七日：进度现查 + 每档状态（未解锁 / 可领 / 已领 / 过期）
                m.putAll(sevenDay.describe(playerId, a.activityId()));
            case ActivityRegistry.TYPE_SIGNIN ->
                // 签到：委托波 1 SigninService（唯一权威）——活动页与签到面板读同一份状态
                m.putAll(signin.describe(playerId, a.activityId(), a));
            case ActivityRegistry.TYPE_ACCUMULATE ->
                // 累充：累计充值进度 + 每一档到没到
                m.putAll(accumulate.describe(playerId, a.activityId(), a));
            case ActivityRegistry.TYPE_EXCHANGE ->
                // 兑换：余额 + 每一档兑没兑
                m.putAll(exchange.describe(playerId, a.activityId(), a));
            default -> {
                m.put("progress", storedProgress(playerId, a.activityId()));
                m.put("claimed", storedClaimed(playerId, a.activityId()) != 0);
            }
        }
        return m;
    }

    // ---------------------------------------------------------------- 进度

    /**
     * 推进度（计数型活动用；七日这类「现查进度」的活动不接受累加）。
     *
     * <p>七日活动为什么要拒：它的进度能从玩家的真实数据直接推出来
     * （等级、战力、通关记录），落一份进度就多一份会和真相不一致的机会——
     * 玩家升了级、进度表还停在上次快照，那份表就成了玩家投诉时的证据。
     *
     * @param activityId 活动实例 id
     * @param playerId   玩家
     * @param delta      增量（正数）
     * @return 推进后的进度
     */
    public long progress(String activityId, long playerId, long delta) {
        long serverId = serverIdOf(playerId);
        ActivityInstance a = requireActivity(activityId, serverId);
        if (ActivityRegistry.TYPE_SEVEN_DAY.equals(a.type())) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "七日活动的进度是现查的，不接受累加（七日目标的条件进度实时算）");
        }
        if (ActivityRegistry.TYPE_ACCUMULATE.equals(a.type())) {
            // 累充进度 = 已支付订单累计。允许外部累加等于白送档位：
            // 谁都能把进度顶上去，档位奖励就发了
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "累充活动的进度来自已支付订单，不接受累加");
        }
        if (ActivityRegistry.TYPE_SIGNIN.equals(a.type())) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "签到活动的进度是「领到第几天」，不接受累加");
        }
        if (ActivityRegistry.TYPE_EXCHANGE.equals(a.type())) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "兑换活动没有进度，只有「兑没兑过」，不接受累加");
        }
        jdbc.update("INSERT INTO activity_record "
                + "(player_id, activity_id, server_id, progress, claimed) VALUES (?, ?, ?, ?, 0) "
                + "ON DUPLICATE KEY UPDATE progress = progress + VALUES(progress)",
                playerId, activityId, serverId, delta);
        return storedProgress(playerId, activityId);
    }

    // ---------------------------------------------------------------- 领奖

    /**
     * 领奖（幂等）：领「当前可领的那一档」。
     *
     * <p><b>这里也标了 {@code @Transactional}</b>：它自调用四参版本时走的是
     * {@code this.}（不走代理），四参版本上的事务注解不会生效——
     * 不自己开事务的话，「位图置位」与「发奖」就不在同一事务里，
     * 发奖失败时位图却已经置上了，奖励就永久丢了。
     *
     * @param playerId   玩家
     * @param activityId 活动实例 id
     * @param rid        请求 id（必填）
     */
    @Transactional
    public Map<String, Object> claim(long playerId, String activityId, String rid) {
        return claim(playerId, activityId, currentTargetOf(playerId, activityId), rid);
    }

    /**
     * 领奖（幂等）：领指定的那一档。
     *
     * @param playerId   玩家
     * @param activityId 活动实例 id
     * @param target     第几档（七日 = 第几天；其它活动忽略）
     * @param rid        请求 id（必填）
     */
    @Transactional
    public Map<String, Object> claim(long playerId, String activityId, int target, String rid) {
        IdempotentService.Claim claim = idem.claim(rid, EP_CLAIM, playerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            return codec.readMap(cached);
        }
        try {
            Map<String, Object> data = claimLocked(playerId, activityId, target, rid);
            idem.complete(rid, EP_CLAIM, playerId, codec.write(data));
            return data;
        } catch (RuntimeException e) {
            // 业务失败必须释放 rid：否则这个请求号被占死，客户端再也重试不了
            idem.release(rid, EP_CLAIM, playerId);
            throw e;
        }
    }

    private Map<String, Object> claimLocked(long playerId, String activityId, int target,
                                             String rid) {
        long serverId = serverIdOf(playerId);
        ActivityInstance a = requireActivity(activityId, serverId);
        if (a.state() != ActivityRegistry.STATE_RUNNING) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "活动未开启或已结束（state=" + a.state() + "）");
        }
        switch (a.type()) {
            case ActivityRegistry.TYPE_SEVEN_DAY -> {
                return sevenDay.claim(playerId, serverId, activityId, target, rid);
            }
            case ActivityRegistry.TYPE_SIGNIN -> {
                // 签到的发奖在 SigninTemplate 里转发给波 1 SigninService（唯一权威），
                // 这里只负责窗口校验（state == RUNNING）与 rid 幂等
                return signin.claim(playerId, serverId, activityId, target, rid, a);
            }
            case ActivityRegistry.TYPE_ACCUMULATE -> {
                return accumulate.claim(playerId, serverId, activityId, target, rid, a);
            }
            case ActivityRegistry.TYPE_EXCHANGE -> {
                return exchange.claim(playerId, serverId, activityId, target, rid, a);
            }
            default -> {
                throw new BizException(ErrorCode.BIZ_ERROR,
                        "活动类型 " + a.type() + " 的领奖模板尚未落地");
            }
        }
    }

    // ---------------------------------------------------------------- 内部

    /** 取活动实例；不存在报 NOT_FOUND。 */
    private ActivityInstance requireActivity(String activityId, long serverId) {
        if (activityId == null || activityId.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 activityId");
        }
        ActivityInstance a = registry.find(activityId, serverId);
        if (a == null) {
            throw new BizException(ErrorCode.NOT_FOUND, "活动不存在: " + activityId);
        }
        return a;
    }

    /** 当前该领哪一档（七日 = 当前第几天；其它活动 = 1）。 */
    private int currentTargetOf(long playerId, String activityId) {
        long serverId = serverIdOf(playerId);
        ActivityInstance a = requireActivity(activityId, serverId);
        switch (a.type()) {
            case ActivityRegistry.TYPE_SEVEN_DAY -> {
                return sevenDay.currentDay(playerId);
            }
            case ActivityRegistry.TYPE_SIGNIN -> {
                return signin.currentDay(playerId);
            }
            case ActivityRegistry.TYPE_ACCUMULATE -> {
                return accumulate.currentTier(playerId, activityId, a);
            }
            case ActivityRegistry.TYPE_EXCHANGE -> {
                return exchange.currentTier(playerId, activityId, a);
            }
            default -> {
                return 1;
            }
        }
    }

    /** 库里的进度（计数型活动用）。 */
    private long storedProgress(long playerId, String activityId) {
        List<Long> rows = jdbc.queryForList(
                "SELECT progress FROM activity_record WHERE player_id = ? AND activity_id = ?",
                Long.class, playerId, activityId);
        return rows.isEmpty() ? 0L : rows.get(0);
    }

    /** 库里的领奖位图。 */
    private int storedClaimed(long playerId, String activityId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT claimed FROM activity_record WHERE player_id = ? AND activity_id = ?",
                Integer.class, playerId, activityId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    private long serverIdOf(long playerId) {
        List<Long> rows = jdbc.queryForList("SELECT server_id FROM player WHERE id = ?",
                Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    private static Long millis(LocalDateTime v) {
        return v == null ? null : v.atZone(SevenDayActivity.ZONE).toInstant().toEpochMilli();
    }
}
