package com.game.wave2.activity;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave2.activity.ActivityRegistry.ActivityInstance;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 累充模板（{@code ACCUMULATE}）：按<b>角色</b>累计已支付金额，达标领档位奖励。
 *
 * <p><b>进度口径（冻结）</b>：该玩家在 {@code commercial_order} 里
 * {@code status = 'PAID'} 的订单金额之和，<b>单位分</b>。
 * 内容线评审 §5 第 5 条写死「本包按 player 累计」，账号级首充仍走 {@code FIRST_RECHARGE}。
 *
 * <p><b>为什么进度取 max(订单实付, 库里存的进度)</b>：
 * 订单是唯一真相，但订单可能因补录、对账修正等原因比库里存的进度少。
 * 直接用订单值会让玩家的进度<b>倒退</b>——已经领过的档位会重新变成「未达」，
 * 客户端红点乱跳、客诉说「我明明充过了」。
 * 取两者较大值保证进度<b>单调不减</b>：宁可多算不可少算，少算会让玩家白充一次。
 *
 * <p><b>判重</b>：{@code activity_record.claimed} 的位图，第 n 档用
 * {@code params.claimedBits[n-1]} 号槽位（现在是 {@code [0,1,2,3]}，即第 1 档用第 0 位）。
 * 判重放在 WHERE 里（{@code (claimed & bit) = 0}），靠影响行数判断「是不是我领的」，
 * 不做「先查再改」——那两步之间会被并发插进来。
 *
 * <p><b>不受付通总开关约束</b>：进度来自历史订单（钱早就付过了），
 * {@code const.payment.enabled} 管的是「现在还能不能下单」，不是「已付的钱能不能领奖」。
 */
@Profile("!local")
@Component
public class AccumulateTemplate extends AbstractActivityTemplate {

    /** 活动类型名。 */
    public static final String TYPE = ActivityRegistry.TYPE_ACCUMULATE;

    /** 结算来源：累充奖励。 */
    public static final String REASON_ACCUMULATE = "ACTIVITY_ACCUMULATE";

    public AccumulateTemplate(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                              ActivityTemplateConfig templates, ObjectMapper json) {
        super(jdbc, config, settle, templates, json);
    }

    /** 累充的一档（{@code params.tiers} 的一行）。target 单位分。 */
    record Tier(int target, int nameTerm, int dropId) {
    }

    /** 累充模板的参数。 */
    record Params(List<Integer> claimedBits, List<Tier> tiers, String progressSource, String amountUnit) {
    }

    // ---------------------------------------------------------------- 进度

    /** 玩家累计已支付金额（分）。 */
    private long paidAmount(long playerId) {
        // CAST(... AS SIGNED)：SUM 出来的是 DECIMAL，直接映射 Long 在不同驱动上不稳
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT CAST(COALESCE(SUM(amount), 0) AS SIGNED) AS total "
                        + "FROM commercial_order WHERE player_id = ? AND status = 'PAID'",
                playerId);
        if (rows.isEmpty()) {
            return 0L;
        }
        Object v = rows.get(0).get("total");
        return v instanceof Number n ? n.longValue() : 0L;
    }

    /** 有效进度 = max(订单实付, 库里存的进度)。只读，不落库。 */
    public long progress(long playerId, String activityId) {
        return Math.max(paidAmount(playerId), storedProgress(playerId, activityId));
    }

    /** 把有效进度落进 activity_record（进度单调不减）。 */
    private long syncProgress(long playerId, String activityId, long serverId) {
        long paid = paidAmount(playerId);
        long stored = storedProgress(playerId, activityId);
        long effective = Math.max(paid, stored);
        if (effective > stored) {
            jdbc.update("INSERT INTO activity_record "
                            + "(player_id, activity_id, server_id, progress, claimed) VALUES (?, ?, ?, ?, 0) "
                            + "ON DUPLICATE KEY UPDATE progress = GREATEST(progress, VALUES(progress))",
                    playerId, activityId, serverId, effective);
        }
        return effective;
    }

    // ---------------------------------------------------------------- 展示

    /** 累充在活动列表里的样子：累计进度 + 每一档的状态。 */
    public Map<String, Object> describe(long playerId, String activityId, ActivityInstance instance) {
        Params p = accParams(instance);
        long progress = progress(playerId, activityId);
        int mask = claimedMask(playerId, activityId);
        List<Map<String, Object>> items = new ArrayList<>();
        for (int i = 0; i < p.tiers().size(); i++) {
            Tier tier = p.tiers().get(i);
            boolean claimed = (mask & bitOf(p.claimedBits(), i + 1)) != 0;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("tier", i + 1);
            m.put("nameTerm", tier.nameTerm());
            m.put("target", tier.target());
            m.put("targetYuan", yuan(tier.target()));
            m.put("dropId", tier.dropId());
            m.put("claimed", claimed);
            m.put("claimable", !claimed && progress >= tier.target());
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("progress", progress);
        out.put("progressYuan", yuan(progress));
        out.put("amountUnit", p.amountUnit());
        out.put("progressSource", p.progressSource());
        out.put("targets", items);
        return out;
    }

    /** 当前该领的那一档：第一个「没领过且已达到」的档位。 */
    public int currentTier(long playerId, String activityId, ActivityInstance instance) {
        Params p = accParams(instance);
        long progress = progress(playerId, activityId);
        int mask = claimedMask(playerId, activityId);
        for (int i = 0; i < p.tiers().size(); i++) {
            Tier tier = p.tiers().get(i);
            boolean claimed = (mask & bitOf(p.claimedBits(), i + 1)) != 0;
            if (!claimed && progress >= tier.target()) {
                return i + 1;
            }
        }
        return 1;
    }

    // ---------------------------------------------------------------- 领奖

    /**
     * 领某一档累充奖励。
     *
     * @param target 第几档（1 起）
     * @param rid    请求 id（幂等与资产流水用）
     */
    public Map<String, Object> claim(long playerId, long serverId, String activityId, int target,
                                     String rid, ActivityInstance instance) {
        Params p = accParams(instance);
        if (target < 1 || target > p.tiers().size()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "累充档位不合法：" + target + "（本活动共 " + p.tiers().size() + " 档）");
        }
        Tier tier = p.tiers().get(target - 1);
        long progress = syncProgress(playerId, activityId, serverId);
        if (progress < tier.target()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "累计充值未达到 " + yuan(tier.target()) + " 元档位（当前累计 " + yuan(progress) + " 元）");
        }
        List<DropDef.Item> rewards = rewardsOf(tier.dropId(), "累充第 " + target + " 档");

        ensureRecord(playerId, activityId, serverId);
        int bit = bitOf(p.claimedBits(), target);
        // 判重放在 WHERE 里：并发两个领奖只有一个能把这一位置成 1
        int updated = jdbc.update("UPDATE activity_record SET claimed = claimed | ? "
                        + "WHERE player_id = ? AND activity_id = ? AND (claimed & ?) = 0",
                bit, playerId, activityId, bit);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("activityId", activityId);
        out.put("target", target);
        out.put("tier", target);
        out.put("nameTerm", tier.nameTerm());
        out.put("targetFen", tier.target());
        out.put("targetYuan", yuan(tier.target()));
        out.put("progress", progress);
        out.put("progressYuan", yuan(progress));
        out.put("rewards", rewardRows(rewards));
        out.put("claimed", true);
        if (updated == 1) {
            out.put("balances", settle.settle(playerId, changesOf(rewards, "累充第 " + target + " 档"),
                    REASON_ACCUMULATE, rid));
            out.put("replayed", false);
        } else {
            // 已经领过了：回放同一份业务结果，绝不二次发奖。余额给当前值——
            // activity_record 没存当时的余额快照，还原不出原值，这里写死。
            out.put("balances", settle.walletOf(playerId));
            out.put("replayed", true);
        }
        return out;
    }

    // ---------------------------------------------------------------- 内部

    private Params accParams(ActivityInstance instance) {
        Map<String, Object> raw = rawParams(instance);
        List<Map<String, Object>> tierRows = mapListOf(raw, "tiers");
        if (tierRows.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "累充活动 " + instance.activityId() + " 的参数里没有 tiers（累充档位）");
        }
        List<Tier> tiers = new ArrayList<>();
        for (Map<String, Object> row : tierRows) {
            tiers.add(new Tier(intOf(row, "target", 0), intOf(row, "nameTerm", 0),
                    intOf(row, "dropId", 0)));
        }
        return new Params(intListOf(raw, "claimedBits"), List.copyOf(tiers),
                textOf(raw, "progressSource", "COMMERCIAL_ORDER_PAID"),
                textOf(raw, "amountUnit", "FEN"));
    }
}
