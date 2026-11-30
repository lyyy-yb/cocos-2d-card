package com.game.wave2.activity;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.SharedConfig;
import com.game.wave1.signin.SigninDef;
import com.game.wave1.signin.SigninService;
import com.game.wave2.activity.ActivityRegistry.ActivityInstance;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 签到模板（{@code SIGNIN}）——活动页的<b>适配层</b>，不再独立发奖。
 *
 * <p><b>波 5 签到合并后的架构</b>（方案见 {@code doc/contracts/wave5-signin-merge-plan.md} §2）：
 * 签到的<b>唯一权威</b>是波 1 的 {@link SigninService}（自然月周期 + 第 N 次签到对应
 * {@code day = ((N-1) % 周期长度) + 1} + 只能补昨天 + 跨月续连 + streak）。
 * 活动页的 SIGNIN 在这里只是把那份权威状态<b>翻译</b>成活动列表的形状：
 *
 * <pre>
 * 活动页展示  /api/activity/describe?type=SIGNIN → ActivityService → 本类 describe() → SigninService.state()
 * 活动页领取  /api/activity/claim                → ActivityService → 本类 claim()    → SigninService.claim()
 * 签到面板    /api/signin/**                                                 → SigninService 直接服务
 * </pre>
 *
 * <p><b>为什么不保留原来的「活动窗口内第几个自然日」口径</b>：两套口径并行发奖时，
 * 玩家同一天能在活动页和签到面板各领一份，而每日任务只认其中一份（波 1 的
 * {@code signin_day_record}）。合并的含义就是<b>只留一份真相</b>：
 * 活动页领取 = 面板领取（同一天只能领一份，重复领取与面板一样被拒），
 * 活动页展示 = 面板状态（同一个 cycleDay、同一份奖励表）。
 * 活动实例的<b>时间窗仍由活动框架把守</b>（{@code ActivityService.claimLocked} 的
 * {@code state == RUNNING} 校验），窗内哪天能领完全听权威表的周期口径。
 *
 * <p><b>镜像写</b>：{@code activity_signin_record}（params {@code mirrorRecord}）在成功发奖后
 * 同步写一行「这个玩家在这期活动领到了第几档」，<b>只是兼容镜像，不是第二套真相</b>——
 * 判重、连签、补签一律以 {@code signin_record} / {@code signin_day_record} 为准（项目铁律）。
 * 镜像写失败只打 warn 不回滚：发奖已经完成，不能因为一张兼容表把奖励收回去。
 *
 * <p><b>重复领取的口径与面板一致</b>：同一天第二次领取<b>报错</b>
 * （「今天已经签到过了」），不再返回 {@code replayed=true} 的假成功——
 * 面板对重复签到的回答就是拒绝，活动页必须给同一个答案。
 */
@Profile("!local")
@Component
public class SigninTemplate extends AbstractActivityTemplate {

    private static final Logger log = LoggerFactory.getLogger(SigninTemplate.class);

    /** 活动类型名。 */
    public static final String TYPE = ActivityRegistry.TYPE_SIGNIN;

    /** params.authority 的唯一合法值：签到发奖的唯一权威是波 1 的 {@link SigninService}。 */
    public static final String AUTHORITY = "SIGNIN_SERVICE";

    /** params.mirrorRecord 的唯一合法值：镜像表名。改成别的表名 = 出现第二套真相，直接拒绝。 */
    public static final String MIRROR_RECORD = "activity_signin_record";

    private final SigninService signin;

    public SigninTemplate(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                          ActivityTemplateConfig templates, ObjectMapper json, SigninService signin) {
        super(jdbc, config, settle, templates, json);
        this.signin = signin;
    }

    /** 签到模板的参数（合并后的形状：口径校验用 + 展示词条 + 位图槽位）。 */
    record Params(String authority, String mirrorRecord, int cycleDays, String makeupCostKey,
                  int makeupTipTerm, int signedTipTerm, int makeupSuccessTerm,
                  int cycleTipTerm, int syncTipTerm, List<Integer> claimedBits) {
    }

    // ---------------------------------------------------------------- 展示

    /**
     * 签到在活动列表里的样子：数据源是 {@link SigninService#state}（唯一权威），
     * 档位定义（名字词条 / dropId / 补签价）读权威表 {@code signin.json}。
     */
    public Map<String, Object> describe(long playerId, String activityId, ActivityInstance instance) {
        Params p = paramsOf(instance);
        requireMergedParams(p);
        Map<String, Object> st = signin.state(playerId);
        int signDays = asInt(st.get("signDays"));
        int cycleDay = asInt(st.get("cycleDay"));
        int cycleDays = asInt(st.get("cycleDays"));
        int cycleRound = asInt(st.get("cycleRound"));
        boolean signedToday = (Boolean) st.get("signedToday");

        // 每一档：已领 = 本轮已签次数覆盖到它（signDays ≥ 已整轮数×周期长度 + 该档序号）。
        // 签满一轮（signDays=7）后新一轮从头开始，7 档全部回到「未领」——与面板口径一致。
        List<Map<String, Object>> targets = new ArrayList<>();
        for (SigninDef.Day d : signin.days()) {
            boolean claimed = signDays >= cycleRound * cycleDays + d.day();
            boolean current = d.day() == cycleDay;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("day", d.day());
            m.put("nameTerm", d.nameTerm());
            m.put("dropId", d.dropId());
            m.put("makeupCost", d.makeupCost());
            m.put("claimed", claimed);
            m.put("current", current);
            m.put("claimable", current && !signedToday);
            targets.add(m);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("authority", AUTHORITY);
        out.put("currentDay", cycleDay);
        out.put("maxDay", cycleDays);
        out.put("signDays", signDays);
        out.put("streak", st.get("streak"));
        out.put("cycleRound", cycleRound);
        out.put("cycleProgress", st.get("cycleProgress"));
        out.put("signedToday", signedToday);
        out.put("todayClaimed", signedToday);
        out.put("canSign", st.get("canSign"));
        out.put("makeupAvailable", st.get("makeupAvailable"));
        out.put("makeupDate", st.get("makeupDate"));
        out.put("makeupCostKey", p.makeupCostKey());
        out.put("tips", tipsOf(p));
        out.put("targets", targets);
        return out;
    }

    /** 当前该领的那一档（客户端不传 target 时用它）= 权威表的周期第几天。 */
    public int currentDay(long playerId) {
        return asInt(signin.state(playerId).get("cycleDay"));
    }

    // ---------------------------------------------------------------- 领奖

    /**
     * 领签到奖励——<b>转发给 {@link SigninService#claim}</b>，本方法不碰钱包。
     *
     * <p>{@code target} 只起校验作用：合并后不再有「领窗口内任意一天」，
     * 只能领权威表指到的当前那一档。跳档（领还没轮到的天）、回领（领已消耗的档）、
     * 同日重复领取都被拒——与签到面板同口径。
     *
     * @param target 第几档（1~周期长度）；必须等于权威表当前的 cycleDay
     * @param rid    请求 id（幂等与资产流水用）
     */
    public Map<String, Object> claim(long playerId, long serverId, String activityId, int target,
                                     String rid, ActivityInstance instance) {
        Params p = paramsOf(instance);
        requireMergedParams(p);
        Map<String, Object> st = signin.state(playerId);
        int cycleDay = asInt(st.get("cycleDay"));
        int cycleDays = asInt(st.get("cycleDays"));
        boolean signedToday = (Boolean) st.get("signedToday");
        if (target < 1 || target > cycleDays) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "签到天数不合法：" + target + "（一轮共 " + cycleDays + " 天）");
        }
        if (signedToday) {
            // 与面板同一句话：同一天只能领一份，这是合并的核心承诺
            throw new BizException(ErrorCode.BIZ_ERROR, "今天已经签到过了，明天再来");
        }
        if (target != cycleDay) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "当前该领第 " + cycleDay + " 天，不能跳领第 " + target + " 天");
        }

        // 唯一发奖源：波 1 签到（signin_record + signin_day_record + SettleService 都在它那里）。
        // 时间窗校验已由 ActivityService.claimLocked 的 state==RUNNING 做过，这里不再重复。
        Map<String, Object> r = signin.claim(playerId, rid);
        int grantedDay = asInt(r.get("day"));
        SigninDef.Day day = dayOf(grantedDay);

        mirror(playerId, serverId, activityId, grantedDay, p);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("activityId", activityId);
        out.put("target", grantedDay);
        out.put("day", grantedDay);
        out.put("period", r.get("period"));
        out.put("signDays", r.get("signDays"));
        out.put("streak", r.get("streak"));
        out.put("nameTerm", day.nameTerm());
        out.put("dropId", day.dropId());
        // 活动页领取永远是「今天」这一档；补昨天是面板的 makeup，不在这条路上
        out.put("makeup", false);
        out.put("makeupCost", 0);
        out.put("makeupCostKey", p.makeupCostKey());
        out.put("claimed", true);
        out.put("replayed", false);
        out.put("authority", AUTHORITY);
        out.put("rewards", r.get("rewards"));
        out.put("balances", r.get("balances"));
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 镜像写（失败不回滚发奖）：{@code activity_signin_record} 与兜底位图都只是镜像。
     *
     * <p>为什么整个包在 try/catch 里：走到这里时 {@link SigninService#claim} 已经成功，
     * 奖励已经落账——镜像表写不进去（表被人动了、约束炸了）只损失「兼容层的可查性」，
     * 损失不了真相。把整笔事务回滚等于让一张兼容表否决权威表。
     */
    private void mirror(long playerId, long serverId, String activityId, int grantedDay, Params p) {
        try {
            ensureRecord(playerId, activityId, serverId);
            jdbc.update("INSERT IGNORE INTO " + MIRROR_RECORD
                            + " (player_id, activity_id, server_id, day) VALUES (?, ?, ?, ?)",
                    playerId, activityId, serverId, grantedDay);
            // 兜底位图：第 0 位 = 「当日已领」（沿用旧槽位约定）。
            // 判断「今天领没领」一律以权威表为准，位图只是给客户端一个快查。
            jdbc.update("UPDATE activity_record SET claimed = claimed | ? "
                            + "WHERE player_id = ? AND activity_id = ?",
                    bitOf(p.claimedBits(), 1), playerId, activityId);
        } catch (RuntimeException e) {
            log.warn("签到镜像写失败（发奖不受影响）player={} activity={} day={}: {}",
                    playerId, activityId, grantedDay, e.getMessage());
        }
    }

    /** 展示词条（内容线在 params 里配的 18970~18974），原样下发给客户端。 */
    private Map<String, Object> tipsOf(Params p) {
        Map<String, Object> tips = new LinkedHashMap<>();
        tips.put("makeup", p.makeupTipTerm());
        tips.put("signed", p.signedTipTerm());
        tips.put("makeupSuccess", p.makeupSuccessTerm());
        tips.put("cycle", p.cycleTipTerm());
        tips.put("sync", p.syncTipTerm());
        return tips;
    }

    private Params paramsOf(ActivityInstance instance) {
        Map<String, Object> raw = rawParams(instance);
        return new Params(
                textOf(raw, "authority", AUTHORITY),
                textOf(raw, "mirrorRecord", MIRROR_RECORD),
                intOf(raw, "cycleDays", signin.cycleDays()),
                textOf(raw, "makeupCostKey", SettleService.COIN),
                intOf(raw, "makeupTipTerm", 0),
                intOf(raw, "signedTipTerm", 0),
                intOf(raw, "makeupSuccessTerm", 0),
                intOf(raw, "cycleTipTerm", 0),
                intOf(raw, "syncTipTerm", 0),
                intListOf(raw, "claimedBits"));
    }

    /**
     * 合并口径的配置校验：authority / mirrorRecord / cycleDays 与权威表对不上就炸出来。
     *
     * <p>为什么不能静默将就：这三个字段任何一个「照旧按老口径走」，
     * 等于把刚拆掉的第二套真相又请回来（发奖分叉、每日任务只认一边）。
     * 配置坏了必须让这次请求失败，逼人修表。
     */
    private void requireMergedParams(Params p) {
        if (!AUTHORITY.equals(p.authority())) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "签到活动的 params.authority 必须是 " + AUTHORITY
                            + "（唯一发奖权威是 SigninService），实际：" + p.authority());
        }
        if (!MIRROR_RECORD.equals(p.mirrorRecord())) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "签到活动的 params.mirrorRecord 必须是 " + MIRROR_RECORD
                            + "（镜像表改名 = 出现第二套真相），实际：" + p.mirrorRecord());
        }
        if (p.cycleDays() != signin.cycleDays()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "签到活动的 params.cycleDays=" + p.cycleDays()
                            + " 与权威表 signin.json 的周期长度 " + signin.cycleDays() + " 不一致");
        }
    }

    /** 权威表里周期第 {@code day} 天那一行（构造时已校验 day 连续，所以一定能取到）。 */
    private SigninDef.Day dayOf(int day) {
        for (SigninDef.Day d : signin.days()) {
            if (d.day() == day) {
                return d;
            }
        }
        throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                "signin.json 里没有第 " + day + " 天的奖励档位");
    }

    private static int asInt(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }
}
