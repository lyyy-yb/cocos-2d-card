package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.GuideDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 挂机（离线收益 / 快速挂机）与体力恢复（M3）。
 *
 * <p><b>都是"惰性结算"</b>：不跑定时任务给所有玩家发东西，而是玩家下次请求时按时间差一次算清。
 * 所以表里只记"上次结算到什么时候"（V9 {@code player_timer}），时间统一取注入的 {@link Clock}。
 *
 * <p><b>体力恢复也走 settle</b>（铁律 5）：它是资产变动，必须留流水——
 * "我的体力怎么少了 / 多了"是客诉高发问题，没有流水就只能凭印象回答。
 */
@Profile("!local")
@Service
public class IdleService {

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;
    private final Clock clock;
    private final GuideService guide;

    public IdleService(JdbcTemplate jdbc, SharedConfig config, SettleService settle, Clock clock, GuideService guide) {
        this.guide = guide;
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
        this.clock = clock;
    }

    // ---------------------------------------------------------------- 体力

    /**
     * 结算体力恢复：每 {@code stamina.regen_minutes} 分钟 +1，到 {@code player.max_stamina} 为止。
     *
     * <p>任何消耗体力的操作（挑战、扫荡）之前都要先调它，否则"刚恢复的那几点"不算数，
     * 玩家看到的是"体力明明够却提示不足"。满体力时把结算点推到现在——满着的时候不累积，
     * 否则满体力挂一夜，花掉一点后会瞬间补回一大截。
     *
     * @return 当前体力、上限、距下一点恢复的秒数
     */
    @Transactional(propagation = Propagation.REQUIRED)
    public Map<String, Object> regenStamina(long playerId) {
        LocalDateTime now = now();
        LocalDateTime regenAt = lockTimer(playerId, now).regenAt;
        long stamina = settle.walletOf(playerId).getOrDefault(SettleService.STAMINA, 0L);
        long max = config.requireConst("player.max_stamina");
        long step = config.requireConst("stamina.regen_minutes");

        long ticks = Math.max(0, Duration.between(regenAt, now).toMinutes() / step);
        LocalDateTime newRegenAt = regenAt;
        if (stamina >= max) {
            newRegenAt = now;
        } else if (ticks > 0) {
            long gain = Math.min(ticks, max - stamina);
            stamina = settle.settle(playerId, List.of(new SettleService.Change(SettleService.STAMINA, gain)),
                    SettleService.REASON_STAMINA_REGEN, null).get(SettleService.STAMINA);
            // 只推进"用掉的那几段"，余下不足一段的分钟数留到下次，避免每次请求都吃掉零头
            newRegenAt = stamina >= max ? now : regenAt.plusMinutes(gain * step);
        }
        jdbc.update("UPDATE player_timer SET stamina_regen_at = ? WHERE player_id = ?",
                Timestamp.valueOf(newRegenAt), playerId);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("stamina", stamina);
        out.put("maxStamina", max);
        out.put("nextInSeconds", stamina >= max ? 0L
                : Math.max(0L, step * 60 - Duration.between(newRegenAt, now).getSeconds()));
        return out;
    }

    // ---------------------------------------------------------------- 挂机

    /** 挂机面板：当前每小时产出、已累积时长与可领取量、快速挂机剩余次数。只读，不改任何状态（体力恢复除外）。 */
    @Transactional
    public Map<String, Object> info(long playerId) {
        Map<String, Object> stamina = regenStamina(playerId);
        LocalDateTime now = now();
        Timer t = lockTimer(playerId, now);
        StageDef rateStage = rateStage(playerId);
        long elapsed = cappedSeconds(t.claimAt, now);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("rateStageId", rateStage == null ? null : rateStage.id());
        out.put("perHour", rateStage == null ? List.of() : rows(perHour(rateStage), 3600));
        out.put("elapsedSeconds", elapsed);
        out.put("capSeconds", config.requireConst("offline.max_hours") * 3600);
        out.put("pending", rateStage == null ? List.of() : rows(perHour(rateStage), elapsed));
        out.put("quickHours", config.requireConst("offline.quick_idle_hours"));
        out.put("quickFreeLeft", freeLeft(t, now));
        out.put("quickPaidLeft", paidLeft(t, now));
        out.put("quickCoinCost", config.requireConst("offline.quick_idle_coin_cost"));
        out.putAll(stamina);
        return out;
    }

    /**
     * 领取离线收益：按 (现在 − 上次领取) 计，<b>封顶 offline.max_hours</b>，超出部分作废，领取后从现在重新计。
     *
     * <p>产出 = 每小时数量 × 秒数 / 3600，向下取整：不足 1 的零头不发，但也只差几秒的量。
     */
    @Transactional
    public Map<String, Object> claim(long playerId, String rid) {
        guide.requireOpen(playerId, GuideDef.IDLE);
        LocalDateTime now = now();
        Timer t = lockTimer(playerId, now);
        StageDef rateStage = requireRateStage(playerId);
        long elapsed = cappedSeconds(t.claimAt, now);
        List<SettleService.Change> changes = scaled(perHour(rateStage), elapsed);
        if (changes.isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "挂机时间太短，暂无可领取的收益");
        }
        Map<String, Long> balances = settle.settle(playerId, changes, SettleService.REASON_IDLE, rid);
        jdbc.update("UPDATE player_timer SET idle_claim_at = ? WHERE player_id = ?", Timestamp.valueOf(now), playerId);
        return result(changes, balances, elapsed);
    }

    /**
     * 快速挂机：立即领 {@code offline.quick_idle_hours} 小时的收益，不影响离线收益的计时。
     * 每日先用免费次数，再用元宝次数；两者都有上限（元宝不能无限换银两）。
     */
    @Transactional
    public Map<String, Object> quick(long playerId, String rid) {
        guide.requireOpen(playerId, GuideDef.QUICK_IDLE);
        LocalDateTime now = now();
        Timer t = lockTimer(playerId, now);
        StageDef rateStage = requireRateStage(playerId);
        boolean free = freeLeft(t, now) > 0;
        if (!free && paidLeft(t, now) <= 0) {
            throw new BizException(ErrorCode.BIZ_ERROR, "今日快速挂机次数已用完");
        }
        long seconds = config.requireConst("offline.quick_idle_hours") * 3600;
        List<SettleService.Change> changes = new ArrayList<>(scaled(perHour(rateStage), seconds));
        if (!free) {
            changes.add(new SettleService.Change(SettleService.COIN, -config.requireConst("offline.quick_idle_coin_cost")));
        }
        Map<String, Long> balances = settle.settle(playerId, changes, SettleService.REASON_QUICK_IDLE, rid);
        boolean sameDay = now.toLocalDate().equals(t.quickDate);
        int freeUsed = (sameDay ? t.freeUsed : 0) + (free ? 1 : 0);
        int paidUsed = (sameDay ? t.paidUsed : 0) + (free ? 0 : 1);
        jdbc.update("UPDATE player_timer SET quick_date = ?, quick_free_used = ?, quick_paid_used = ? WHERE player_id = ?",
                java.sql.Date.valueOf(now.toLocalDate()), freeUsed, paidUsed, playerId);
        Map<String, Object> out = result(changes, balances, seconds);
        out.put("free", free);
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 当前时间，截到整秒。
     *
     * <p>DATETIME 列不存小数秒，而且是<b>四舍五入</b>：12:00:00.7 写进去读出来是 12:00:01。
     * 不截断的话，"整整 60 分钟"会被算成 59 分 59 秒，玩家每次少恢复一点体力、少一秒挂机收益（测试抓到的）。
     */
    private LocalDateTime now() {
        return LocalDateTime.now(clock).truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
    }

    private record Timer(LocalDateTime claimAt, LocalDateTime regenAt, LocalDate quickDate, int freeUsed, int paidUsed) {
    }

    /** 读计时行并加锁；新玩家第一次访问时建行（从现在起算，不补发注册前的收益）。 */
    private Timer lockTimer(long playerId, LocalDateTime now) {
        jdbc.update("INSERT IGNORE INTO player_timer (player_id, server_id, idle_claim_at, stamina_regen_at) "
                        + "SELECT id, server_id, ?, ? FROM player WHERE id = ?",
                Timestamp.valueOf(now), Timestamp.valueOf(now), playerId);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT idle_claim_at, stamina_regen_at, quick_date, quick_free_used, quick_paid_used "
                        + "FROM player_timer WHERE player_id = ? FOR UPDATE", playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        Map<String, Object> r = rows.get(0);
        Object qd = r.get("quick_date");
        return new Timer(toLdt(r.get("idle_claim_at")), toLdt(r.get("stamina_regen_at")),
                qd == null ? null : (qd instanceof java.sql.Date d ? d.toLocalDate() : (LocalDate) qd),
                ((Number) r.get("quick_free_used")).intValue(), ((Number) r.get("quick_paid_used")).intValue());
    }

    /** MySQL 驱动对 DATETIME 返回 LocalDateTime（踩过的坑：强转 Timestamp 会 ClassCastException）。 */
    private static LocalDateTime toLdt(Object v) {
        return v instanceof Timestamp ts ? ts.toLocalDateTime() : (LocalDateTime) v;
    }

    private int freeLeft(Timer t, LocalDateTime now) {
        int used = now.toLocalDate().equals(t.quickDate) ? t.freeUsed : 0;
        return (int) Math.max(0, config.requireConst("offline.quick_idle_free_times") - used);
    }

    private int paidLeft(Timer t, LocalDateTime now) {
        int used = now.toLocalDate().equals(t.quickDate) ? t.paidUsed : 0;
        return (int) Math.max(0, config.requireConst("offline.quick_idle_paid_times") - used);
    }

    private long cappedSeconds(LocalDateTime from, LocalDateTime now) {
        long cap = config.requireConst("offline.max_hours") * 3600;
        return Math.max(0, Math.min(cap, Duration.between(from, now).getSeconds()));
    }

    /** 挂机产出取"推到的最远一关"（推关顺序里最后一个已通关的）。一关没过返回 null。 */
    private StageDef rateStage(long playerId) {
        List<Integer> cleared = jdbc.queryForList(
                "SELECT stage_id FROM player_stage WHERE player_id = ? AND clear_count > 0", Integer.class, playerId);
        StageDef best = null;
        for (StageDef s : config.stagesInOrder()) {
            if (cleared.contains(s.id()) && s.idleDropId() != StageDef.NONE) {
                best = s;
            }
        }
        return best;
    }

    private StageDef requireRateStage(long playerId) {
        StageDef s = rateStage(playerId);
        if (s == null) {
            throw new BizException(ErrorCode.BIZ_ERROR, "通关第一关后开启挂机");
        }
        return s;
    }

    private List<DropDef.Item> perHour(StageDef s) {
        return config.dropItems(s.idleDropId());
    }

    /** 每小时数量 × 秒数 / 3600，向下取整；为 0 的项不进结算（settle 拒绝 delta=0）。 */
    private static List<SettleService.Change> scaled(List<DropDef.Item> perHour, long seconds) {
        List<SettleService.Change> out = new ArrayList<>();
        for (DropDef.Item it : perHour) {
            long n = it.count() * seconds / 3600;
            if (n > 0) {
                out.add(new SettleService.Change(it.key(), n));
            }
        }
        return out;
    }

    private static List<Map<String, Object>> rows(List<DropDef.Item> perHour, long seconds) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (DropDef.Item it : perHour) {
            out.add(Map.of("key", it.key(), "count", it.count() * seconds / 3600));
        }
        return out;
    }

    private static Map<String, Object> result(List<SettleService.Change> changes, Map<String, Long> balances,
                                              long seconds) {
        List<Map<String, Object>> rewards = new ArrayList<>();
        for (SettleService.Change c : changes) {
            if (c.delta() > 0) {
                rewards.add(Map.of("key", c.itemKey(), "count", c.delta()));
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("seconds", seconds);
        out.put("rewards", rewards);
        out.put("balances", balances);
        return out;
    }
}
