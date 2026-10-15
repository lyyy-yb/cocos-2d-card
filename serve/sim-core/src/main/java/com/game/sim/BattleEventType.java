package com.game.sim;

/**
 * 战报事件类型。客户端播放器只认这些类型，不认任何其他字段语义。
 *
 * <p>新增类型时必须同步更新：客户端播放器的 case 分支、事件字段说明文档、
 * 以及 {@link BattleEvent} 里对应的字段写入方法。
 */
public enum BattleEventType {

    BATTLE_START,
    ROUND_START,
    SKILL_CAST,
    DAMAGE,
    HEAL,
    BUFF_ADD,
    BUFF_REMOVE,
    UNIT_DEAD,
    POSITION_SHIFT,
    BATTLE_END
}