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
 * 兑换模板（{@code EXCHANGE}）：用游戏内货币换档位奖励。
 *
 * <p><b>口径（冻结）</b>：消耗 {@code params.currencyKey}（默认 coin）换
 * {@code params.tiers[n].dropId} 的奖励；每档一次，位图第 n 档用
 * {@code params.claimedBits[n-1]} 号槽位（现在是 {@code [0,1,2]}）。
 *
 * <p><b>扣币与发奖的事务边界</b>：扣币与发奖是<b>同一次结算事务</b>里的两笔
 * （{@link ActivityService#claim} 开的事务，两次 {@code settle} 调用都并进它）。
 * 扣币先、发奖后：扣币用的是条件更新（{@code UPDATE ... WHERE balance >= x}），
 * 余额不够直接抛；万一发奖那一步失败，两笔一起回滚，不会出现「扣了币没拿到东西」。
 *
 * <p><b>不受理通总开关约束</b>：兑换用的是游戏内货币，不是充值通道；
 * {@code const.payment.enabled} 管的是「现在还能不能充值」，与兑换无关。
 */
@Profile("!local")
@Component
public class ExchangeTemplate extends AbstractActivityTemplate {

    /** 活动类型名。 */
    public static final String TYPE = ActivityRegistry.TYPE_EXCHANGE;

    /** 结算来源：兑换扣费。 */
    public static final String REASON_COST = "ACTIVITY_EXCHANGE_COST";

    /** 结算来源：兑换奖励。 */
    public static final String REASON_REWARD = "ACTIVITY_EXCHANGE";

    public ExchangeTemplate(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                            ActivityTemplateConfig templates, ObjectMapper json) {
        super(jdbc, config, settle, templates, json);
    }

    /** 兑换的一档（{@code params.tiers} 的一行）。cost 单位 = currencyKey 的单位。 */
    record Tier(int cost, int nameTerm, int dropId) {
    }

    /** 兑换模板的参数。 */
    record Params(String currencyKey, List<Integer> claimedBits, List<Tier> tiers) {
    }

    // ---------------------------------------------------------------- 展示

    /** 兑换在活动列表里的样子：余额 + 每一档的状态。 */
    public Map<String, Object> describe(long playerId, String activityId, ActivityInstance instance) {
        Params p = exParams(instance);
        int mask = claimedMask(playerId, activityId);
        List<Map<String, Object>> items = new ArrayList<>();
        for (int i = 0; i < p.tiers().size(); i++) {
            Tier tier = p.tiers().get(i);
            boolean claimed = (mask & bitOf(p.claimedBits(), i + 1)) != 0;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("tier", i + 1);
            m.put("nameTerm", tier.nameTerm());
            m.put("cost", tier.cost());
            m.put("dropId", tier.dropId());
            m.put("claimed", claimed);
            m.put("claimable", !claimed);
            items.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("currencyKey", p.currencyKey());
        out.put("balance", balanceOf(playerId, p.currencyKey()));
        out.put("targets", items);
        return out;
    }

    /** 当前该领的那一档：第一个没领过的档位。 */
    public int currentTier(long playerId, String activityId, ActivityInstance instance) {
        Params p = exParams(instance);
        int mask = claimedMask(playerId, activityId);
        for (int i = 0; i < p.tiers().size(); i++) {
            if ((mask & bitOf(p.claimedBits(), i + 1)) == 0) {
                return i + 1;
            }
        }
        return 1;
    }

    // ---------------------------------------------------------------- 领奖

    /**
     * 兑换某一档。
     *
     * @param target 第几档（1 起）
     * @param rid    请求 id（幂等与资产流水用）
     */
    public Map<String, Object> claim(long playerId, long serverId, String activityId, int target,
                                     String rid, ActivityInstance instance) {
        Params p = exParams(instance);
        if (target < 1 || target > p.tiers().size()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "兑换档位不合法：" + target + "（本活动共 " + p.tiers().size() + " 档）");
        }
        Tier tier = p.tiers().get(target - 1);
        List<DropDef.Item> rewards = rewardsOf(tier.dropId(), "兑换第 " + target + " 档");

        ensureRecord(playerId, activityId, serverId);
        int bit = bitOf(p.claimedBits(), target);
        // 判重放在 WHERE 里：并发两个兑换只有一个能把这一位置成 1。
        // 位置成功之前不扣币——输了并发的那笔会在下面抛异常回滚，扣的币也会一起回滚。
        int updated = jdbc.update("UPDATE activity_record SET claimed = claimed | ? "
                        + "WHERE player_id = ? AND activity_id = ? AND (claimed & ?) = 0",
                bit, playerId, activityId, bit);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("activityId", activityId);
        out.put("target", target);
        out.put("tier", target);
        out.put("nameTerm", tier.nameTerm());
        out.put("cost", tier.cost());
        out.put("currencyKey", p.currencyKey());
        out.put("rewards", rewardRows(rewards));
        out.put("claimed", true);

        if (updated == 0) {
            // 已经兑换过：回放同一份业务结果，不二次扣币、不二次发奖
            out.put("balances", settle.walletOf(playerId));
            out.put("replayed", true);
            return out;
        }

        // 余额先查一遍只是为了给玩家一句人话；真正的原子保证在 SettleService 的条件更新里
        long balance = balanceOf(playerId, p.currencyKey());
        if (balance < tier.cost()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    p.currencyKey() + " 余额不足，兑换这一档需要 " + tier.cost() + "，当前只有 " + balance);
        }
        settle.settle(playerId, List.of(new SettleService.Change(p.currencyKey(), -tier.cost())),
                REASON_COST, rid);
        out.put("balances", settle.settle(playerId, changesOf(rewards, "兑换第 " + target + " 档"),
                REASON_REWARD, rid));
        out.put("replayed", false);
        return out;
    }

    // ---------------------------------------------------------------- 内部

    private Params exParams(ActivityInstance instance) {
        Map<String, Object> raw = rawParams(instance);
        List<Map<String, Object>> tierRows = mapListOf(raw, "tiers");
        if (tierRows.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "兑换活动 " + instance.activityId() + " 的参数里没有 tiers（兑换档位）");
        }
        List<Tier> tiers = new ArrayList<>();
        for (Map<String, Object> row : tierRows) {
            tiers.add(new Tier(intOf(row, "cost", 0), intOf(row, "nameTerm", 0), intOf(row, "dropId", 0)));
        }
        return new Params(textOf(raw, "currencyKey", "coin"), intListOf(raw, "claimedBits"),
                List.copyOf(tiers));
    }

    /** 余额（货币走 wallet，道具走 player_item）。 */
    private long balanceOf(long playerId, String key) {
        if (SettleService.isCurrency(key)) {
            Long v = settle.walletOf(playerId).get(key);
            return v == null ? 0L : v;
        }
        List<Long> rows = jdbc.queryForList(
                "SELECT `count` FROM player_item WHERE player_id = ? AND item_key = ?",
                Long.class, playerId, key);
        return rows.isEmpty() ? 0L : rows.get(0);
    }
}
