package com.game.wave4.equip;

import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.EquipDecomposeDef;
import com.game.config.EquipEnhanceDef;
import com.game.config.EquipSetDef;
import com.game.config.ItemDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 装备：实例的穿戴 / 卸下 / 强化，以及给战斗属性的加成。
 *
 * <p>契约见 {@code doc/contracts/schema-equipment.md}。
 *
 * <p><b>三条口径</b>：
 * <ol>
 * <li>装备是<b>实例</b>（{@code player_equip} 一行一件），不是背包里的数量；</li>
 * <li>部位/档位/套装一律<b>现算</b>（查 item 配置），不在实例行里冗余——
 *     冗余一份就会漂：配置改了、库里还是旧值；</li>
 * <li>装备与套装加成走<b>加法</b>，不进等级成长乘区（见 {@code RoleDef.Stats#plus}）。</li>
 * </ol>
 *
 * <p><b>发放不在这里</b>：装备发放在 {@link SettleService} 里分派（唯一资产入口），
 * 保证副本、邮件、活动发出来的装备形态一致。
 */
@Profile("!local")
@Service
public class EquipmentService implements EquipmentBonusSource {

    /** 结算来源码：装备强化。 */
    public static final String REASON_ENHANCE = "EQUIP_ENHANCE";

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;

    public EquipmentService(JdbcTemplate jdbc, SharedConfig config, SettleService settle) {
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
    }

    // ---------------------------------------------------------------- 查询

    /** 我的装备实例列表。 */
    public List<Map<String, Object>> listOf(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT equip_uid, item_key, enhance_level, equipped_card_uid, locked "
                        + "FROM player_equip WHERE player_id = ? ORDER BY equip_uid",
                playerId);
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            Map<String, Object> m = new LinkedHashMap<>(row);
            ItemDef def = config.item(String.valueOf(row.get("item_key"))).orElse(null);
            m.put("slot", def == null ? null : def.slot());
            m.put("tier", def == null ? null : def.tier());
            m.put("setId", def == null ? null : def.setId());
            m.put("attrs", def == null ? null : statsOf(def, intOf(row.get("enhance_level"))));
            out.add(m);
        }
        return out;
    }

    /**
 * 某张卡的装备加成：穿在身上的装备属性 + 套装加成。
 *
 * <p><b>套装按同一张卡统计</b>：同套装件数 ≥2 给 2 件档，≥4 给 4 件档（取高档，不叠加）。
 *
 * <p>这是战斗与战力共用的入口（{@code LineupService} 调它），
 * 所以「战力按 A 算、战斗按 B 打」这种事不会发生。
 */
    @Override
    public RoleDef.Stats bonusOf(long playerId, long cardUid) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT item_key, enhance_level FROM player_equip "
                        + "WHERE player_id = ? AND equipped_card_uid = ?",
                playerId, cardUid);
        if (rows.isEmpty()) {
            return RoleDef.Stats.ZERO;
        }
        RoleDef.Stats total = RoleDef.Stats.ZERO;
        Map<Integer, Integer> setCounts = new TreeMap<>();
        for (Map<String, Object> row : rows) {
            ItemDef def = config.item(String.valueOf(row.get("item_key"))).orElse(null);
            if (def == null) {
                continue;
            }
            total = total.plus(statsOf(def, intOf(row.get("enhance_level"))));
            if (def.setId() != 0) {
                setCounts.merge(def.setId(), 1, Integer::sum);
            }
        }
        return total.plus(setBonus(setCounts));
    }

    /** 某张卡的装备预览：各部位穿的是什么、套装档位、最终加成。 */
    public Map<String, Object> preview(long playerId, long cardUid) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT equip_uid, item_key, enhance_level FROM player_equip "
                        + "WHERE player_id = ? AND equipped_card_uid = ?",
                playerId, cardUid);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cardUid", cardUid);
        Map<Integer, Integer> setCounts = new TreeMap<>();
        List<Map<String, Object>> worn = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            ItemDef def = config.item(String.valueOf(row.get("item_key"))).orElse(null);
            if (def == null) {
                continue;
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("equipUid", row.get("equip_uid"));
            m.put("itemKey", def.key());
            m.put("slot", def.slot());
            m.put("tier", def.tier());
            m.put("enhanceLevel", row.get("enhance_level"));
            worn.add(m);
            if (def.setId() != 0) {
                setCounts.merge(def.setId(), 1, Integer::sum);
            }
        }
        out.put("equipped", worn);
        Map<String, Object> sets = new LinkedHashMap<>();
        for (Map.Entry<Integer, Integer> e : setCounts.entrySet()) {
            EquipSetDef def = config.equipSets().get(e.getKey());
            if (def == null) {
                continue;
            }
            Map<String, Object> s = new LinkedHashMap<>();
            s.put("setId", e.getKey());
            s.put("count", e.getValue());
            s.put("bonusTier", e.getValue() >= 4 ? 4 : (e.getValue() >= 2 ? 2 : 0));
            sets.put(String.valueOf(e.getKey()), s);
        }
        out.put("sets", sets);
        out.put("bonus", bonusOf(playerId, cardUid));
        return out;
    }

    // ---------------------------------------------------------------- 写操作

    /**
     * 穿戴。
     *
 * <p>两条替换规则（契约 E2/E3）：
     * <ol>
     * <li>同一张卡的同一部位只能穿一件 → 穿新的就把旧的脱下来；</li>
     * <li>同一件装备不能穿在两张卡上 → 穿到新卡时自动脱下来。</li>
     * </ol>
     */
    @Transactional
    public Map<String, Object> equip(long playerId, long equipUid, long cardUid, String rid) {
        Map<String, Object> row = equipOf(playerId, equipUid);
        requireCard(playerId, cardUid);
        ItemDef def = requireItem(row);

        // 同部位替换：把这张卡上同部位的旧装备脱下来
        for (Map<String, Object> worn : jdbc.queryForList(
                "SELECT equip_uid, item_key FROM player_equip "
                        + "WHERE player_id = ? AND equipped_card_uid = ?",
                playerId, cardUid)) {
            ItemDef wornDef = config.item(String.valueOf(worn.get("item_key"))).orElse(null);
            if (wornDef != null && wornDef.slot().equals(def.slot())) {
                jdbc.update("UPDATE player_equip SET equipped_card_uid = NULL "
                                + "WHERE equip_uid = ? AND player_id = ?",
                        worn.get("equip_uid"), playerId);
            }
        }

        int updated = jdbc.update(
                "UPDATE player_equip SET equipped_card_uid = ? WHERE equip_uid = ? AND player_id = ?",
                cardUid, equipUid, playerId);
        if (updated != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "穿戴失败：装备状态已变化，请重试");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("equipUid", equipUid);
        out.put("cardUid", cardUid);
        out.put("slot", def.slot());
        out.put("enhanceLevel", intOf(row.get("enhance_level")));
        out.put("attrs", statsOf(def, intOf(row.get("enhance_level"))));
        out.put("bonus", bonusOf(playerId, cardUid));
        return out;
    }

    /** 卸下：装备回到背包。 */
    @Transactional
    public Map<String, Object> unequip(long playerId, long equipUid, String rid) {
        Map<String, Object> row = equipOf(playerId, equipUid);
        Object on = row.get("equipped_card_uid");
        if (on == null) {
            throw new BizException(ErrorCode.BIZ_ERROR, "这件装备本来就没穿在卡上");
        }
        int updated = jdbc.update(
                "UPDATE player_equip SET equipped_card_uid = NULL "
                        + "WHERE equip_uid = ? AND player_id = ? AND equipped_card_uid IS NOT NULL",
                equipUid, playerId);
        if (updated != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "卸下失败：装备状态已变化，请重试");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("equipUid", equipUid);
        out.put("cardUid", null);
        out.put("bonus", bonusOf(playerId, ((Number) on).longValue()));
        return out;
    }

    /** 强化 +1 级：扣银两 + 强化石，强化等级 +1。 */
    @Transactional
    public Map<String, Object> enhance(long playerId, long equipUid, String rid) {
        Map<String, Object> row = equipOf(playerId, equipUid);
        ItemDef def = requireItem(row);
        int level = intOf(row.get("enhance_level"));
        int max = def.enhanceMax();
        if (max <= 0) {
            throw new BizException(ErrorCode.BIZ_ERROR, "这件装备不能强化（enhanceMax=0）");
        }
        if (level >= max) {
            throw new BizException(ErrorCode.BIZ_ERROR, "已达强化上限 " + max);
        }
        EquipEnhanceDef cost = config.equipEnhance().get(level + 1);
        if (cost == null) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "缺少第 " + (level + 1) + " 级强化的消耗配置（equip-enhance 表还没出？）");
        }
        List<SettleService.Change> changes = new ArrayList<>();
        if (cost.silver() > 0) {
            changes.add(new SettleService.Change(SettleService.SILVER, -cost.silver()));
        }
        if (cost.stoneCount() > 0) {
            changes.add(new SettleService.Change(cost.stoneItemKey(), -cost.stoneCount()));
        }
        if (changes.isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "强化消耗配置为空，拒绝白嫖强化");
        }
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_ENHANCE, rid);
        int updated = jdbc.update(
                "UPDATE player_equip SET enhance_level = ? "
                        + "WHERE equip_uid = ? AND player_id = ? AND enhance_level = ?",
                level + 1, equipUid, playerId, level);
        if (updated != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "装备强化等级已被其它请求修改，请重试");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("equipUid", equipUid);
        out.put("itemKey", def.key());
        out.put("enhanceLevel", level + 1);
        out.put("maxEnhanceLevel", max);
        out.put("attrs", statsOf(def, level + 1));
        out.put("balances", balances);
        return out;
    }

    /**
     * 分解装备（波 5，口径表 equip-decompose-proposal.json）：
     * 产出强化石 + 银两（按 tier），已强化再返 50% 的强化消耗；
     * 已穿戴的必须先卸下；锁定语义本波没有（装备无锁定字段）。
     * 分解即销毁实例（DELETE player_equip 行）——不可逆，前端要二次确认。
     */
    @Transactional
    public Map<String, Object> decompose(long playerId, long equipUid, String rid) {
        Map<String, Object> row = equipOf(playerId, equipUid);
        ItemDef def = requireItem(row);
        int tier = def.tier();
        int enhanceLevel = intOf(row.get("enhance_level"));
        if (row.get("card_uid") != null) {
            throw new BizException(ErrorCode.BIZ_ERROR, "已穿戴的装备要先卸下才能分解");
        }
        EquipDecomposeDef rule = config.equipDecompose().get(tier);
        if (rule == null) {
            throw new BizException(ErrorCode.BIZ_ERROR, "缺少 " + tier + " 阶装备的分解口径（equip-decompose-proposal 表）");
        }
        List<SettleService.Change> changes = new ArrayList<>();
        changes.add(new SettleService.Change(rule.stoneItemKey(), rule.stoneCount()));
        long silver = rule.silver();
        if (enhanceLevel > 0) {
            // 已强化过的返还一部分强化消耗（口径：enhanceSilverRefundPct 万分比）
            var enhanceCost = config.equipEnhance().values().stream()
                    .filter(e -> e.level() == enhanceLevel).findFirst().orElse(null);
            if (enhanceCost != null) {
                silver += enhanceCost.silver() * rule.enhanceSilverRefundPct() / 10000;
                if (enhanceCost.stoneCount() > 0) {
                    long refundStones = enhanceCost.stoneCount() * rule.enhanceStoneRefundPct() / 10000;
                    changes.add(new SettleService.Change(rule.stoneItemKey(), refundStones));
                }
            }
        }
        changes.add(new SettleService.Change(SettleService.SILVER, silver));
        int deleted = jdbc.update("DELETE FROM player_equip WHERE equip_uid = ? AND player_id = ?",
                equipUid, playerId);
        if (deleted != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "装备实例删除失败，请重试");
        }
        Map<String, Long> balances = settle.settle(playerId, changes, "equip_decompose", rid);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("equipUid", equipUid);
        out.put("itemKey", def.key());
        out.put("tier", tier);
        long stonesBack = rule.stoneCount()
                + (enhanceLevel > 0 ? enhanceStonesRefunded(rule, enhanceLevel) : 0);
        out.put("gain", List.of(
                Map.of("key", rule.stoneItemKey(), "count", stonesBack),
                Map.of("key", SettleService.SILVER, "count", silver)));
        out.put("balances", balances);
        return out;
    }

    /** 已强化部分的强化石返还量（口径 pct 万分比，逐级累加的简化实现：只返最高一级的 pct 份）。 */
    private long enhanceStonesRefunded(EquipDecomposeDef rule, int enhanceLevel) {
        var cost = config.equipEnhance().values().stream()
                .filter(e -> e.level() == enhanceLevel).findFirst().orElse(null);
        return cost == null ? 0 : cost.stoneCount() * rule.enhanceStoneRefundPct() / 10000;
    }

    // ---------------------------------------------------------------- 内部

    /** 读装备实例（带归属校验）。 */
    private Map<String, Object> equipOf(long playerId, long equipUid) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT equip_uid, item_key, enhance_level, equipped_card_uid, locked "
                        + "FROM player_equip WHERE equip_uid = ? AND player_id = ?",
                equipUid, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "装备不存在或不属于当前玩家: " + equipUid);
        }
        return rows.get(0);
    }

    /** 卡必须存在且属于当前玩家。君主没有 player_card 行，天然穿不了装备。 */
    private void requireCard(long playerId, long cardUid) {
        List<Long> rows = jdbc.queryForList(
                "SELECT card_uid FROM player_card WHERE card_uid = ? AND player_id = ?",
                Long.class, cardUid, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "卡不存在或不属于当前玩家: " + cardUid);
        }
    }

    /** 装备对应的配置行。配置被删了就是坏数据，要点名。 */
    private ItemDef requireItem(Map<String, Object> equipRow) {
        String key = String.valueOf(equipRow.get("item_key"));
        return config.item(key).orElseThrow(() -> new BizException(
                ErrorCode.BIZ_ERROR, "装备配置缺失（item 表里没有 " + key + "）"));
    }

    /** 单件装备的最终属性：基础属性 × 强化累计加成。 */
    private RoleDef.Stats statsOf(ItemDef def, int enhanceLevel) {
        long pct = enhancePct(enhanceLevel);
        if (pct == 0) {
            return new RoleDef.Stats(def.hp(), def.atk(), def.pdef(), def.mdef(), def.spd());
        }
        return new RoleDef.Stats(
                mul(def.hp(), pct), mul(def.atk(), pct), mul(def.pdef(), pct),
                mul(def.mdef(), pct), mul(def.spd(), pct));
    }

    /** 套装加成：同一张卡上同套装件数达标才给（取高档，不叠加）。 */
    private RoleDef.Stats setBonus(Map<Integer, Integer> setCounts) {
        RoleDef.Stats total = RoleDef.Stats.ZERO;
        for (Map.Entry<Integer, Integer> e : setCounts.entrySet()) {
            EquipSetDef def = config.equipSets().get(e.getKey());
            if (def == null) {
                continue;
            }
            int n = e.getValue();
            if (n >= 4 && def.bonus4() != null) {
                total = total.plus(def.bonus4());
            } else if (n >= 2 && def.bonus2() != null) {
                total = total.plus(def.bonus2());
            }
        }
        return total;
    }

    /** 强化到该级的累计属性加成万分比。 */
    private long enhancePct(int level) {
        if (level <= 0) {
            return 0L;
        }
        EquipEnhanceDef e = config.equipEnhance().get(level);
        return e == null ? 0L : e.attrPct();
    }

    private static long mul(long v, long pct) {
        return v * (10000L + pct) / 10000L;
    }

    private static int intOf(Object v) {
        return v == null ? 0 : ((Number) v).intValue();
    }
}