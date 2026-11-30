package com.game.config;

/**
 * 装备分解口径（波 5，equip-decompose-proposal.json，内容线 C4 出表）。
 *
 * <p>按装备 tier 定「分解产出」：强化石数量 + 银两；
 * 已强化过的再按万分比返还一部分强化消耗（silver/stone 各自一个 pct）。
 *
 * @param tier                     装备阶（1~4）
 * @param stoneItemKey             产出强化石的道具 key
 * @param stoneCount               产出的强化石数量
 * @param silver                   产出的银两
 * @param enhanceSilverRefundPct   已强化的银两返还比例（万分比，5000 = 50%）
 * @param enhanceStoneRefundPct    已强化的强化石返还比例（万分比）
 */
public record EquipDecomposeDef(
        int tier,
        String stoneItemKey,
        int stoneCount,
        long silver,
        int enhanceSilverRefundPct,
        int enhanceStoneRefundPct) {
}
