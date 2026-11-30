package com.game.wave1.signin;

import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave1.Wave1Config;
import com.game.wave1.Wave1Time;
import java.time.LocalDate;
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
 * 表里的 {@code makeupCost} 是补签一次消耗的 coin，补签见 {@link #makeup(long, String)}。
 *
 * <p><b>逐日记录</b>：正常签到写 {@code signin_day_record}（{@code makeup=0}），
 * 补签写同一张表但 {@code makeup=1} + {@code makeup_cost}。
 * 有行且 makeup=1 = 补签，有行且 makeup=0 = 正常签到，没有行 = 漏签——
 * 光看 {@code signin_record} 的 {@code sign_days} 分不出这三者。
 *
 * <p><b>签到发奖的唯一权威</b>（波 5 签到合并）：活动页的 SIGNIN（活动框架的
 * {@code SigninTemplate}）不再独立发奖，describe / claim 都委托到本类——
 * 同一玩家同一天在面板和活动页只能领到一份，判重、连签、补签只有这里一套口径。
 * 面板与每日任务的分工见下，这条合并不改它们任何一个的语义。
 *
 * <p><b>两套时间口径并存，各司其职</b>（本轮明确写死，别处不要另立一套）：
 * <ul>
 *   <li><b>签到面板 = 自然日历</b>：{@code period} 列是自然月 {@code yyyy-MM}，
 *       「今天签没签」按自然日判（{@link #signedToday}）。玩家的心智是「今天签了没」，
 *       改它会牵动补签（只能补昨天）与跨月补签（自然月边界），
 *       收益远小于风险，所以<b>不动</b>。</li>
 *   <li><b>每日任务的 SIGNIN 条件 = 周期窗口</b>：每日任务的周期按 05:00 切
 *       （见 {@code com.game.wave1.daily.DailyPeriod}），00:00~05:00 之间
 *       签到记在自然日 D、而每日任务此刻属 D−1 周期，两个口径错开 5 小时。
 *       所以任务侧改用 {@link #signedSince}：按「{@code sign_date} ≥ 周期起点」判，
 *       <b>不按自然日今天</b>。详见该方法。</li>
 * </ul>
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

    /**
     * 补签扣费的结算来源，写进 asset_log.reason。
     *
     * <p>与发奖的 {@link #REASON_SIGNIN} 分开：扣 coin 和发奖励是两笔方向相反的流水，
     * 混在一个来源里，日报按来源聚合时看不出「补签净花了多少」。
     */
    public static final String REASON_SIGNIN_MAKEUP_COST = "SIGNIN_MAKEUP_COST";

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
     * 周期档位定义（只读快照）：第几天 → 词条 / dropId / 补签价。
     *
     * <p>活动页的签到适配层（{@code SigninTemplate}）用同一份档位定义渲染，
     * 保证「活动页显示的奖励」与「面板实际发的奖励」来自同一张权威表——
     * 波 5 签到合并后活动页不再有自己的 {@code params.days} 档位口径。
     *
     * @return 一轮里全部档位（day 1..N 连续，构造时已校验）
     */
    public List<SigninDef.Day> days() {
        return def.rows();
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
        out.put("makeupAvailable", makeupAvailable(playerId));
        out.put("makeupDate", yesterday());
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

        // 逐日记录：正常签到也写一条（makeup=0）。
        // 这张表是「签到逐日记录」，不是「补签流水」——补签只写不改的话，
        // 「正常签到」与「漏签」同样都没有行，谁也分不出来；写上之后：
        // 有行且 makeup=1 = 补签，有行且 makeup=0 = 正常签到，没有行 = 漏签。
        // 权威状态仍是 signin_record，这里只是把「哪天签的」摊平成可查的明细。
        try {
            jdbc.update("INSERT INTO signin_day_record "
                    + "(player_id, server_id, sign_date, day_no, makeup, makeup_cost, created_at) "
                    + "SELECT id, server_id, ?, ?, 0, 0, NOW() FROM player WHERE id = ?",
                    today, cycleDay, playerId);
        } catch (DuplicateKeyException ignored) {
            // 这一天已经有逐日记录了：signin_record 才是权威，不在这里较劲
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
     * 补签：补<b>昨天</b>（漏签的那天），消耗 coin。
     *
     * <h3>口径（写死在这里，别处不要另立一套）</h3>
     * <ol>
     *   <li><b>只能补昨天</b>：更早漏掉的 days 不再补。
     *       表注释写的是「补签消耗 50 coin，<b>每日限 1 次</b>」，
     *       「每日限 1 次」正是靠这条实现的——一个自然日里能补的只有昨天，
     *       而一个签到日只有一条记录（{@code signin_day_record} 主键
     *       {@code (player_id, sign_date)}），所以每个自然日最多产生一次补签，
     *       不需要额外的计数列。</li>
     *   <li><b>昨天已经签过（或已经补过）就没有漏签可补</b>：直接拒。</li>
     *   <li><b>消耗的 coin 取被补那天的档位行</b>（{@code signin.json} 的 {@code makeupCost}），
     *       不写死 50——表改了就是表说了算。</li>
     *   <li><b>补签消耗一个周期档位</b>：与正常签到共用同一套档位序列
     *       （第 N 次签到对应 {@code day = ((N-1) % 周期长度) + 1}），
     *       「周期内第几天」的判定与既有实现完全一致。</li>
     *   <li><b>补签计入连续签到</b>：把漏签那天接回连续链上，
     *       接着今天正常签到时连续天数继续 +1。
     *       理由：补签花 coin 买的就是「那天算签到了」，
     *       如果连续天数仍然断掉，玩家会看到「我昨天补签了，今天签到还是从 1 开始」，
     *       像是白花了 coin。唯一的例外是<b>先签了今天、再补昨天</b>：
     *       连续天数是签到当时算出来的历史值，不追溯修改（改了就得回算一串历史值）。</li>
     * </ol>
     *
     * <p>补签会写 {@code signin_day_record}（{@code makeup=1} + {@code makeup_cost}）：
     * 只看 {@code signin_record} 的 {@code sign_days} 分不出「这天是补的」，
     * 补签次数、漏签分析都要靠逐日记录。
     *
     * @param rid 客户端请求 id，用于幂等与资产流水
     */
    @Transactional
    public Map<String, Object> makeup(long playerId, String rid) {
        String target = yesterday();               // 要补的那一天（漏签的那天）
        String targetPeriod = YearMonth.from(LocalDate.parse(target)).toString();
        String dayBefore = LocalDate.parse(target).minusDays(1).toString();   // 连续链上的前一天
        String dayBeforePeriod = YearMonth.from(LocalDate.parse(dayBefore)).toString();

        // 1. 昨天已经签过 / 已经补过 → 没有漏签可补
        if (dayRecordExists(playerId, target)) {
            throw new BizException(ErrorCode.BIZ_ERROR, "昨天已经签过了，不需要补签");
        }
        Row target0 = rowForUpdate(playerId, targetPeriod);
        if (target0 != null && target.equals(target0.lastDay)) {
            throw new BizException(ErrorCode.BIZ_ERROR, "昨天已经签过了，不需要补签");
        }

        // 2. 档位：与既有实现一致，第 N 次签到对应 day = ((N-1) % 周期长度) + 1
        int signDaysBefore = target0 == null ? 0 : target0.signDays;
        int cycleDay = (signDaysBefore % cycleDays()) + 1;
        SigninDef.Day day = dayOf(cycleDay);
        int cost = day.makeupCost();
        List<DropDef.Item> rewards = sharedConfig.dropItems(day.dropId());
        if (rewards.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "signin.json 第 " + cycleDay + " 天没有配奖励（dropId=" + day.dropId() + "）");
        }

        // 3. 连续天数：把漏签那天接回链上
        int streak;
        String lastDay;
        if (target0 != null && target0.lastDay.compareTo(target) > 0) {
            // 今天已经签过（同一月的行，last_day 已经是今天）：连续天数是当时算出来的
            // 历史值，不追溯修改；这里只把档位往后挪一格。
            streak = target0.streak;
            lastDay = target0.lastDay;
        } else {
            Row before = dayBeforePeriod.equals(targetPeriod) ? target0 : row(playerId, dayBeforePeriod);
            int base = (before != null && dayBefore.equals(before.lastDay)) ? before.streak : 0;
            streak = base > 0 ? base + 1 : 1;
            lastDay = target;
        }

        // 4. 扣 coin。余额不足由 SettleService 抛（消息里带当前余额与需要多少）
        settle.settle(playerId, List.of(new SettleService.Change(SettleService.COIN, -cost)),
                REASON_SIGNIN_MAKEUP_COST, rid);

        // 5. 写逐日记录：主键 (player_id, sign_date) 兜底「一天只能有一条」
        try {
            jdbc.update("INSERT INTO signin_day_record "
                    + "(player_id, server_id, sign_date, day_no, makeup, makeup_cost, created_at) "
                    + "SELECT id, server_id, ?, ?, 1, ?, NOW() FROM player WHERE id = ?",
                    target, cycleDay, cost, playerId);
        } catch (DuplicateKeyException e) {
            throw new BizException(ErrorCode.BIZ_ERROR, "昨天已经签过了，不需要补签");
        }

        // 6. 更新月度行（档位 +1，连续天数接回链上）
        if (target0 == null) {
            jdbc.update("INSERT INTO signin_record (player_id, server_id, period, sign_days, streak, last_day) "
                    + "SELECT id, server_id, ?, 1, ?, ? FROM player WHERE id = ?",
                    targetPeriod, streak, lastDay, playerId);
        } else {
            jdbc.update("UPDATE signin_record SET sign_days = sign_days + 1, streak = ?, last_day = ? "
                    + "WHERE player_id = ? AND period = ?", streak, lastDay, playerId, targetPeriod);
        }

        // 7. 发奖
        Map<String, Long> balances = settle.settle(playerId,
                changes(rewards, "签到第 " + cycleDay + " 天（补签）"), REASON_SIGNIN, rid);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("period", targetPeriod);
        out.put("signDate", target);
        out.put("makeup", true);
        out.put("makeupCost", cost);
        out.put("day", cycleDay);
        out.put("nameTerm", day.nameTerm());
        out.put("signDays", signDaysBefore + 1);
        out.put("streak", streak);
        out.put("rewards", rewardRows(rewards));
        out.put("balances", balances);
        return out;
    }

    /**
     * 今天是否已签到（<b>自然日口径</b>）。
     *
     * <p>签到面板用这个：玩家心智是「今天签了没」，面板就按自然日历回答。
     *
     * <p>每日任务的 {@code SIGNIN} 条件<b>不用这个</b>，用 {@link #signedSince}：
     * 每日任务的周期按 05:00 切（见 {@code DailyPeriod}），
     * 00:00~05:00 之间「自然日今天」是 D，而每日任务此刻属 D−1 周期——
     * 两个口径错开 5 小时，同一件事会算出两个答案。
     *
     * @param playerId 玩家
     * @return true = 自然日今天签过
     */
    public boolean signedToday(long playerId) {
        Row r = row(playerId, Wave1Time.monthPeriod());
        return r != null && today().equals(r.lastDay);
    }

    /**
     * <b>本周期内是否签过</b>（每日任务的 {@code SIGNIN} 条件用这个口径）。
     *
     * <p><b>判据：{@code signin_day_record.sign_date >= 周期起点日期}</b>，
     * <b>不是</b>「自然日今天签没签」。理由：
     *
     * <ul>
     *   <li><b>不冲突</b>：签到面板按自然日历（今天签了没），每日任务按周期窗口
     *       （这个周期内签过没）。00:00~05:00 之间签到记在自然日 D，
     *       而此刻每日任务属 D−1 周期——用周期窗口判，D 的那次签到<b>正好落在 D−1 周期里</b>
     *       （{@code sign_date=D >= 周期起点 D−1}），两边不打架。</li>
     *   <li><b>不把上一个周期的签到算进来</b>：上一周期签的 {@code sign_date} 小于本周期起点，
     *       判据不成立，进度为 0。</li>
     *   <li><b>真相只有一份</b>：{@code signin_day_record} 是逐日明细，
     *       正常签到与补签都写在这里；不看 {@code signin_record.last_day}，
     *       免得「补签昨天」在自然日口径下被算成「今天签了」。</li>
     * </ul>
     *
     * <p><b>粒度说明</b>：{@code sign_date} 是<b>自然日</b>，周期起点也是<b>日期</b>
     * （周期标签就是周期起始那一天），两者同为 {@code yyyy-MM-dd}，可直接按字符串比较。
     * 边界情形：某次签到发生在 04:59，它的 {@code sign_date} 是那一天，
     * 而那一刻的周期还是前一天——这条签到会同时落在「前一天周期」和「当天周期」，
     * 因为按天粒度无法区分同一天的两次切分。要精确到时刻只能用
     * {@code signin_day_record.created_at}，但那会把「补签」（补的是昨天、记录写在今天）
     * 算进今天，与「这天签没签」不是一回事，故不采用。
     *
     * @param playerId       玩家
     * @param periodStartDate 周期起点日期（{@code yyyy-MM-dd}，即周期标签本身）
     * @return true = 本周期内签过（正常签到与补签都看；补签按<b>被补的那一天</b>落点，
     *         所以「补昨天」在昨天的那个周期里算、在今天这个周期里不算）
     */
    public boolean signedSince(long playerId, String periodStartDate) {
        if (periodStartDate == null || periodStartDate.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "周期起点不能为空");
        }
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM signin_day_record WHERE player_id = ? AND sign_date >= ?",
                Integer.class, playerId, periodStartDate);
        return n != null && n > 0;
    }

    /**
     * 昨天能不能补签：昨天没有签过、也没有补过。
     *
     * <p>「每日限 1 次」不需要单独判——能补的只有昨天，而昨天一天只能有一条记录。
     *
     * @param playerId 玩家
     * @return true = 昨天漏签了，可以补
     */
    public boolean makeupAvailable(long playerId) {
        String target = yesterday();
        if (dayRecordExists(playerId, target)) {
            return false;
        }
        Row r = row(playerId, YearMonth.from(LocalDate.parse(target)).toString());
        return r == null || !target.equals(r.lastDay);
    }

    // ---------------------------------------------------------------- 内部

    /** 某一天是否已有签到/补签记录。 */
    private boolean dayRecordExists(long playerId, String signDate) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM signin_day_record WHERE player_id = ? AND sign_date = ?",
                Integer.class, playerId, signDate);
        return n != null && n > 0;
    }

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
