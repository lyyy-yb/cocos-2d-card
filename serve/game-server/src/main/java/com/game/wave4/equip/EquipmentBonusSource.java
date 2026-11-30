package com.game.wave4.equip;

import com.game.config.RoleDef;

/**
 * 装备加成来源（给 {@code LineupService} 用）。
 *
 * <p><b>为什么是接口而不是直接依赖 {@link EquipmentService}</b>：
 * {@code LineupService} 是战斗属性的唯一构造处，它要读装备加成；
 * 而单测里有手工 {@code new LineupService(...)} 的地方（见 RankServiceIntegrationTest），
 * 那些测试不关心装备。抽一个接口后，旧构造照旧能用，
 * 单测里没有装备就传 {@link #NONE}。
 */
public interface EquipmentBonusSource {

    /** 没有装备系统时的空实现：永远给零加成。 */
    EquipmentBonusSource NONE = (playerId, cardUid) -> RoleDef.Stats.ZERO;

    /** 某张卡身上的装备与套装带来的属性加成。 */
    RoleDef.Stats bonusOf(long playerId, long cardUid);
}