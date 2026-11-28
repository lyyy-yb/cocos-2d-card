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
    /**
     * 能量变化（v2）。
     *
     * <p>设计稿 §4 说能量走「5 类事件」（加 buff 语义），但真用 BUFF_ADD 承载会出现
     * 一个具体 bug：客户端的加 buff 分支会把 {@code buffId=0} 当成真 buff 加进图标集，
     * 玩家看到「状态×1」的幻影。所以这里开一个专属事件类型，
     * 事件里的 {@code hurtType} 仍然按 HURT_TYPE 表记 5，契约口径不变。
     *
     * <p>字段：{@code unitId} / {@code energy}（变化后的能量）/ {@code energyDelta}。
     */
    ENERGY_CHANGE,
    UNIT_DEAD,
    POSITION_SHIFT,
    BATTLE_END
}