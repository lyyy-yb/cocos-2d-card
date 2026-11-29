package com.game.wave2.activity;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave2.activity.ActivityRegistry.ActivityInstance;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 签到模板（{@code SIGNIN}）：活动窗口里的 7 天，一天一档，可补签。
 *
 * <p><b>口径（冻结）</b>：
 * <ul>
 *   <li><b>哪一档 = 窗口内的第几个自然日</b>：第 d 档对应「活动开始日 + (d-1) 天」，
 *       时区 Asia/Shanghai、{@code resetHour=0}（自然日 00:00 切天）。</li>
 *   <li><b>领「今天」免费</b>：目标档位的日期 == 今天。</li>
 *   <li><b>领「过去」是补签</b>：目标档位的日期 &lt; 今天 → 扣 {@code makeupCost} 数量的
 *       {@code makeupCostKey}（默认 coin）。</li>
 *   <li><b>领「未来」拒绝</b>：目标档位的日期 &gt; 今天 → 还没到，不能提前领。</li>
 * </ul>
 *
 * <p><b>为什么不用波 1 的 {@code SigninService}</b>：波 1 的签到是「自然月周期 +
 * 签到次数决定档位 + 只能补昨天」（{@code day = ((N-1) % 周期长度) + 1}），
 * 它的记录也是按 {@code period=yyyy-MM} 落的，跟活动实例无关。
 * 本模板的口径是「活动窗口内固定 7 个自然日、各领各的」，两者对不上：
 * 委托过去就等于把「补昨天」变成「补任意一天」、把「第几天」变成「第几次」，
 * 且会把活动领奖写进波 1 的月度签到记录里（两套活动互相污染）。
 * 所以这里<b>自实现</b>，奖励内容仍走同一份 drop（9901~9907），与波 1 的签到奖励一致。
 *
 * <p><b>判重</b>：{@code activity_record.claimed} 是槽位位图，装不下「按天」的语义
 * （7 天共 7 个「天」，单档位图表达不了），所以另建 {@code activity_signin_record}
 * （主键 player_id + activity_id + day），判重用 INSERT 的影响行数，不做「先查再插」。
 * 位图第 0 位只当「当日已领」的<b>兜底镜像</b>（跨天后它不会自动清，
 * 判断「今天领没领」一律以按天表为准）。
 */
@Profile("!local")
@Component
public class SigninTemplate extends AbstractActivityTemplate {

    /** 活动类型名。 */
    public static final String TYPE = ActivityRegistry.TYPE_SIGNIN;

    /** 结算来源：签到奖励。 */
    public static final String REASON_SIGNIN = "ACTIVITY_SIGNIN";

    /** 结算来源：补签扣费。与奖励分开，日报按来源聚合时看得出补签净花了多少。 */
    public static final String REASON_MAKEUP_COST = "ACTIVITY_SIGNIN_MAKEUP_COST";

    public SigninTemplate(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                          ActivityTemplateConfig templates, ObjectMapper json) {
        super(jdbc, config, settle, templates, json);
    }

    /** 签到的一档（{@code params.days} 的一行）。 */
    record DayDef(int day, int nameTerm, int dropId, int makeupCost) {
    }

    /** 签到模板的参数。 */
    record Params(String makeupCostKey, List<Integer> claimedBits, List<DayDef> days) {
    }

    // ---------------------------------------------------------------- 天数

    /**
     * 「今天」是窗口内的第几天（1 起，可以大于档位数——那表示窗口比 7 天长）。
     *
     * @return 窗口内的自然日序号
     */
    public int todayIndex(ActivityInstance instance) {
        LocalDate today = LocalDate.now(ActivityTemplateConfig.ZONE);
        LocalDate start = startDate(instance);
        return (int) (today.toEpochDay() - start.toEpochDay() + 1);
    }

    /**
     * 当前该领的那一档（客户端不传 target 时用它）。
     *
     * <p>窗口比档位数长时（比如窗口一个月、只有 7 档），夹到最后一档：
     * 玩家仍然可以补领前面漏掉的档位，但那几档都要付补签费。
     */
    public int currentDay(ActivityInstance instance) {
        Params p = signinParams(instance);
        int idx = todayIndex(instance);
        if (idx < 1) {
            return 1;
        }
        return Math.min(idx, p.days().size());
    }

    // ---------------------------------------------------------------- 展示

    /** 签到在活动列表里的样子：今天第几天 + 每一档的状态。 */
    public Map<String, Object> describe(long playerId, String activityId, ActivityInstance instance) {
        Params p = signinParams(instance);
        LocalDate today = LocalDate.now(ActivityTemplateConfig.ZONE);
        LocalDate start = startDate(instance);
        Set<Integer> claimed = claimedDays(playerId, activityId);
        List<Map<String, Object>> items = new ArrayList<>();
        for (DayDef d : p.days()) {
            LocalDate dayDate = start.plusDays(d.day() - 1L);
            boolean isClaimed = claimed.contains(d.day());
            boolean isToday = dayDate.equals(today);
            boolean future = dayDate.isAfter(today);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("day", d.day());
            m.put("nameTerm", d.nameTerm());
            m.put("dropId", d.dropId());
            m.put("makeupCost", d.makeupCost());
            m.put("claimed", isClaimed);
            m.put("today", isToday);
            // 过去的档位也能领，但那是补签：要扣币，所以标成 makeup
            m.put("makeup", !isToday && !future && !isClaimed);
            m.put("claimable", !isClaimed && !future);
            items.add(m);
        }
        int idx = todayIndex(instance);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("currentDay", currentDay(instance));
        out.put("maxDay", p.days().size());
        out.put("todayIndex", idx);
        out.put("todayClaimed", idx >= 1 && idx <= p.days().size() && claimed.contains(idx));
        out.put("makeupCostKey", p.makeupCostKey());
        out.put("targets", items);
        return out;
    }

    // ---------------------------------------------------------------- 领奖

    /**
     * 领某一档签到奖励。
     *
     * @param target 第几天（1~档位数）
     * @param rid    请求 id（幂等与资产流水用）
     */
    public Map<String, Object> claim(long playerId, long serverId, String activityId, int target,
                                     String rid, ActivityInstance instance) {
        Params p = signinParams(instance);
        if (target < 1 || target > p.days().size()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "签到天数不合法：" + target + "（本活动共 " + p.days().size() + " 天）");
        }
        DayDef d = dayOf(p, target);
        LocalDate today = LocalDate.now(ActivityTemplateConfig.ZONE);
        LocalDate start = startDate(instance);
        LocalDate end = instance.endAt().toLocalDate();
        if (today.isBefore(start)) {
            throw new BizException(ErrorCode.BIZ_ERROR, "活动还没开始（" + start + " 起）");
        }
        if (today.isAfter(end)) {
            throw new BizException(ErrorCode.BIZ_ERROR, "活动已结束（" + end + " 止）");
        }
        LocalDate dayDate = start.plusDays(target - 1L);
        if (dayDate.isAfter(today)) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "第 " + target + " 天还没开始（" + dayDate + "），不能提前领");
        }
        boolean makeup = dayDate.isBefore(today);
        int cost = makeup ? d.makeupCost() : 0;
        List<DropDef.Item> rewards = rewardsOf(d.dropId(), "签到第 " + target + " 天");

        ensureRecord(playerId, activityId, serverId);

        // 判重：按天记一行。INSERT IGNORE 的影响行数就是判重结果（0 = 这一天已经领过）。
        // 不做「先查再插」：那两步之间会被并发插进来，两个人同时领到两份奖励。
        int inserted = jdbc.update("INSERT IGNORE INTO activity_signin_record "
                        + "(player_id, activity_id, server_id, day) VALUES (?, ?, ?, ?)",
                playerId, activityId, serverId, target);
        if (inserted == 0) {
            // 已经领过：回放同一份业务结果——不二次发奖，也不二次扣补签费
            Map<String, Object> out = baseResult(activityId, target, d, makeup, cost, p);
            out.put("rewards", rewardRows(rewards));
            out.put("balances", settle.walletOf(playerId));
            out.put("replayed", true);
            return out;
        }

        // 扣补签费与发奖励在同一事务里（ActivityService.claim 开的事务）：
        // 扣成功但发奖失败会一起回滚，不会出现「扣了币没拿到奖励」。
        if (cost > 0) {
            settle.settle(playerId, List.of(new SettleService.Change(p.makeupCostKey(), -cost)),
                    REASON_MAKEUP_COST, rid);
        }
        Map<String, Long> balances = settle.settle(playerId,
                changesOf(rewards, "签到第 " + target + " 天"), REASON_SIGNIN, rid);

        // 兜底位图：第 0 位 = 「当日已领」。只领今天的档位时置位；跨天后它不会自动清，
        // 所以判断「今天领没领」一律以按天表为准，位图只是给客户端一个快查。
        if (!makeup) {
            jdbc.update("UPDATE activity_record SET claimed = claimed | ? "
                            + "WHERE player_id = ? AND activity_id = ?",
                    bitOf(p.claimedBits(), 1), playerId, activityId);
        }

        Map<String, Object> out = baseResult(activityId, target, d, makeup, cost, p);
        out.put("rewards", rewardRows(rewards));
        out.put("balances", balances);
        out.put("replayed", false);
        return out;
    }

    // ---------------------------------------------------------------- 内部

    private Map<String, Object> baseResult(String activityId, int target, DayDef d, boolean makeup,
                                           int cost, Params p) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("activityId", activityId);
        out.put("target", target);
        out.put("day", target);
        out.put("nameTerm", d.nameTerm());
        out.put("dropId", d.dropId());
        out.put("makeup", makeup);
        out.put("makeupCost", cost);
        out.put("makeupCostKey", p.makeupCostKey());
        out.put("claimed", true);
        return out;
    }

    /**
     * 第 target 档（按 {@code params.days[].day} 找，不按下标）。
     *
     * <p>按 day 字段找而不是按下标：表里的 day 万一不连续（少配一天），
     * 按下标会拿错档——玩家领「第 2 天」拿到的是「第 3 天」的奖励，
     * 而服务端看起来一切正常。这种错只有在玩家投诉时才发现。
     */
    private static DayDef dayOf(Params p, int target) {
        for (DayDef d : p.days()) {
            if (d.day() == target) {
                return d;
            }
        }
        throw new BizException(ErrorCode.PARAM_INVALID,
                "签到天数不合法：" + target + "（本活动配了 " + p.days().size() + " 天，没有第 " + target + " 天）");
    }

    private Params signinParams(ActivityInstance instance) {
        Map<String, Object> raw = rawParams(instance);
        List<Map<String, Object>> dayRows = mapListOf(raw, "days");
        if (dayRows.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "签到活动 " + instance.activityId() + " 的参数里没有 days（签到档位）");
        }
        List<DayDef> days = new ArrayList<>();
        for (Map<String, Object> row : dayRows) {
            days.add(new DayDef(intOf(row, "day", 0), intOf(row, "nameTerm", 0),
                    intOf(row, "dropId", 0), intOf(row, "makeupCost", 0)));
        }
        days.sort(Comparator.comparingInt(DayDef::day));
        return new Params(textOf(raw, "makeupCostKey", "coin"),
                intListOf(raw, "claimedBits"), List.copyOf(days));
    }

    /** 活动开始日（运营时区的自然日）。 */
    private static LocalDate startDate(ActivityInstance instance) {
        return instance.startAt().toLocalDate();
    }

    /** 这个玩家在这个活动里领过哪些天。 */
    private Set<Integer> claimedDays(long playerId, String activityId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT day FROM activity_signin_record WHERE player_id = ? AND activity_id = ?",
                Integer.class, playerId, activityId);
        return new LinkedHashSet<>(rows);
    }
}
