package com.game.wave1.signin;

import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Config;
import com.game.wave1.Wave1Time;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 签到：每天点一次领奖励，按月记已签天数，跨月保留连续签到天数。
 *
 * <p>配置是内容线权威表 {@code signin.json}（扁平 rows：day / nameTerm / dropId / makeupCost），
 * 奖励按 {@code dropId} 经 {@link SharedConfig#dropItems} 从 drop.json 解。
 *
 * <p><b>「第几天」的口径</b>：以本月累计签到次数为准（{@code sign_days}），
 * 第 N 次签到对应 {@code day = ((N-1) % 周期长度) + 1} 那一档奖励，周期长度 = 表里的行数。
 * 也就是说周期在月内会循环（签满 7 天后第 8 次又拿第 1 档），
 * 跨月重新从第 1 档开始——月卡式奖励，和 V17 迁移里「按月记」的注释一致。
 *
 * <p><b>连续签到（streak）跨月怎么算</b>：streak 存在每个玩家每月的那一行里，
 * 跨月时上个月那行还在，所以规则是「上个月最后一天是昨天才续连」：
 * <ul>
 *   <li>最近一次签到日 == 昨天 → streak + 1（跨月时上个月的最后一天就是昨天）；</li>
 *   <li>其它情况 → streak 重置为 1（中间断了就是断了，不补）。</li>
 * </ul>
 * 不补签、不预签：玩家 3 号签了、5 号才来，5 号这一签算 1 天连续。
 * 表里的 {@code makeupCost} 只随状态下发，补签接口本工作包不接。
 *
 * <p><b>「今天是否已签到」的判定</b>靠条件更新（{@code WHERE last_day <> 今天}）
 * 看影响行数，与「先查再插」相比不会在并发下签两次；
 * 主键 {@code (player_id, period)} 又保证一个月只有一行。
 */
@Profile("!local")
@Service
public class SigninService {

    /** 结算来源，写进 asset_log.reason。 */
    public static final String REASON_SIGNIN = "SIGNIN";

    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("yyyy-MM-dd");

    private final JdbcTemplate jdbc;
    private final SettleService settle;
    private final SharedConfig sharedConfig;
    private final SigninDef def;

    public SigninService(JdbcTemplate jdbc, Wave1Config config, SharedConfig sharedConfig, SettleService settle) {
        this.jdbc = jdbc;
        this.settle = settle;
        this.sharedConfig = sharedConfig;
        this.def = config.read("signin", SigninDef.class);
        if (def.rows().isEmpty()) {
            throw new IllegalStateException("signin.json 里一天奖励都没配");
        }
        // 周期长度 = 行数，前提是 day 恰好是 1..N 连续无断号：缺一天那一档就永远领不到。
        for (int i = 0; i < def.rows().size(); i++) {
            if (def.rows().get(i).day() != i + 1) {
                throw new IllegalStateException("signin.json 的 day 必须是 1.." + def.rows().size()
                        + " 连续无断号，第 " + (i + 1) + " 行是 day=" + def.rows().get(i).day());
            }
        }
    }

    /** 一轮的天数 = 表里的行数。 */
    public int cycleDays() {
        return def.rows().size();
    }

    /**
     * 签到状态：本月已签天数、连续签到、今天能不能签、今天签到能拿什么。
     */
    public Map<String, Object> state(long playerId) {
        String period = Wave1Time.monthPeriod();
        Row cur = row(playerId, period);
        int signDays = cur == null ? 0 : cur.signDays;
        int streak = cur == null ? carriedStreak(playerId, period) : cur.streak;
        boolean signedToday = cur != null && today().equals(cur.lastDay);
        int cycleDays = cycleDays();
        int cycleDay = (signDays % cycleDays) + 1;
        SigninDef.Day day = dayOf(cycleDay);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("period", period);
        out.put("signDays", signDays);
        out.put("streak", streak);
        out.put("signedToday", signedToday);
        out.put("canSign", !signedToday);
        out.put("cycleDays", cycleDays);
        out.put("cycleDay", cycleDay);
        out.put("cycleProgress", signDays % cycleDays);
        out.put("cycleRound", signDays / cycleDays);
        out.put("nameTerm", day.nameTerm());
        out.put("makeupCost", day.makeupCost());
        out.put("todayRewards", rewardRows(sharedConfig.dropItems(day.dropId())));
        out.put("lastDay", cur == null ? "" : cur.lastDay);
        return out;
    }

    /**
     * 领取今天的签到奖励。
     *
     * <p>今天已签过拒绝；成功后 {@code sign_days} +1，{@code streak} 连续则 +1 否则重置为 1，
     * {@code last_day} 记今天。
     *
     * @param rid 客户端请求 id，用于幂等与资产流水
     */
    @Transactional
    public Map<String, Object> claim(long playerId, String rid) {
        String period = Wave1Time.monthPeriod();
        String today = today();
        String yesterday = yesterday();

        Row cur = rowForUpdate(playerId, period);
        if (cur != null && today.equals(cur.lastDay)) {
            throw new BizException(ErrorCode.BIZ_ERROR, "今天已经签到过了，明天再来");
        }
        int signDaysBefore = cur == null ? 0 : cur.signDays;
        int baseStreak;
        String baseLastDay;
        if (cur != null) {
            baseStreak = cur.streak;
            baseLastDay = cur.lastDay;
        } else {
            // 本月还没签过：连续天数看上月那行——只有上个月最后一天签过才续连
            Row prev = row(playerId, previousMonth(period));
            baseStreak = prev == null ? 0 : prev.streak;
            baseLastDay = prev == null ? "" : prev.lastDay;
        }
        int streak = yesterday.equals(baseLastDay) ? baseStreak + 1 : 1;
        int cycleDay = (signDaysBefore % cycleDays()) + 1;
        SigninDef.Day day = dayOf(cycleDay);
        List<DropDef.Item> rewards = sharedConfig.dropItems(day.dropId());
        if (rewards.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "signin.json 第 " + cycleDay + " 天没有配奖励（dropId=" + day.dropId() + "）");
        }

        try {
            jdbc.update("INSERT INTO signin_record (player_id, server_id, period, sign_days, streak, last_day) "
                    + "SELECT id, server_id, ?, 0, ?, '' FROM player WHERE id = ?", period, streak, playerId);
        } catch (DuplicateKeyException ignored) {
            // 本月已有行（昨天签过）。下面那条条件更新会负责判「今天是不是已经签过」。
        }
        int rows = jdbc.update("UPDATE signin_record SET sign_days = sign_days + 1, streak = ?, last_day = ? "
                + "WHERE player_id = ? AND period = ? AND last_day <> ?", streak, today, playerId, period, today);
        if (rows != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "今天已经签到过了，明天再来");
        }

        List<SettleService.Change> changes = changes(rewards, "签到第 " + cycleDay + " 天");
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_SIGNIN, rid);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("period", period);
        out.put("signDays", signDaysBefore + 1);
        out.put("streak", streak);
        out.put("day", cycleDay);
        out.put("nameTerm", day.nameTerm());
        out.put("lastDay", today);
        out.put("rewards", rewardRows(rewards));
        out.put("balances", balances);
        return out;
    }

    /**
     * 今天是否已签到。每日任务的 {@code SIGNIN} 类任务进度走这里——
     * 「今天签没签」只有一个真相来源，就是 {@code signin_record}。
     */
    public boolean signedToday(long playerId) {
        Row r = row(playerId, Wave1Time.monthPeriod());
        return r != null && today().equals(r.lastDay);
    }

    // ---------------------------------------------------------------- 内部

    /** 签到行。 */
    private record Row(int signDays, int streak, String lastDay) {
    }

    private Row row(long playerId, String period) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT sign_days, streak, last_day FROM signin_record WHERE player_id = ? AND period = ?",
                playerId, period);
        if (rows.isEmpty()) {
            return null;
        }
        Map<String, Object> r = rows.get(0);
        return new Row(
                ((Number) r.get("sign_days")).intValue(),
                ((Number) r.get("streak")).intValue(),
                String.valueOf(r.get("last_day")));
    }

    /** 取行并加行锁：并发签到时串行化，避免两个人都算出同一天。 */
    private Row rowForUpdate(long playerId, String period) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT sign_days, streak, last_day FROM signin_record "
                        + "WHERE player_id = ? AND period = ? FOR UPDATE", playerId, period);
        if (rows.isEmpty()) {
            return null;
        }
        Map<String, Object> r = rows.get(0);
        return new Row(
                ((Number) r.get("sign_days")).intValue(),
                ((Number) r.get("streak")).intValue(),
                String.valueOf(r.get("last_day")));
    }

    /**
     * 本月还没签过时，从上个月那行继承连续天数——
     * 但只有上个月最后一天签过才继承，否则视为断签。
     */
    private int carriedStreak(long playerId, String period) {
        Row prev = row(playerId, previousMonth(period));
        if (prev == null || !yesterday().equals(prev.lastDay)) {
            return 0;
        }
        return prev.streak;
    }

    private static String previousMonth(String period) {
        return YearMonth.parse(period).minusMonths(1).toString();
    }

    private static String today() {
        return Wave1Time.today().format(DAY);
    }

    private static String yesterday() {
        return Wave1Time.today().minusDays(1).format(DAY);
    }

    /** 周期第 {@code cycleDay} 天那一行（构造时已校验 day 连续，所以一定能按 下标+1 取到）。 */
    private SigninDef.Day dayOf(int cycleDay) {
        for (SigninDef.Day d : def.rows()) {
            if (d.day() == cycleDay) {
                return d;
            }
        }
        throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                "signin.json 里没有第 " + cycleDay + " 天的奖励档位");
    }

    private static List<SettleService.Change> changes(List<DropDef.Item> rewards, String where) {
        if (rewards == null || rewards.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH, where + " 没有配奖励");
        }
        List<SettleService.Change> out = new ArrayList<>();
        for (DropDef.Item r : rewards) {
            if (r == null || r.key() == null || r.key().isBlank() || r.count() <= 0) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        where + " 的奖励项非法：key=" + (r == null ? null : r.key())
                                + " count=" + (r == null ? null : r.count()) + "（count 必须为正）");
            }
            out.add(new SettleService.Change(r.key(), r.count()));
        }
        return out;
    }

    private static List<Map<String, Object>> rewardRows(List<DropDef.Item> rewards) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (rewards == null) {
            return out;
        }
        for (DropDef.Item r : rewards) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", r.key());
            m.put("count", r.count());
            out.add(m);
        }
        return out;
    }
}
