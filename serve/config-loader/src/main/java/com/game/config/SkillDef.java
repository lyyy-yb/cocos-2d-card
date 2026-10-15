package com.game.config;

import java.util.List;

/**
 * 技能定义（配置表 skill.json 的一行）。
 *
 * <p>口径对齐 {@code 02_数据模型与数值.md} §4.2：<b>每个技能都是「触发条件 + 效果链」</b>，
 * 引擎里不区分主动 / 被动两套执行器。
 * <ul>
 *   <li>{@code slotType} 只是给玩家看的分类，也是君主装配时的槽位归类依据；
 *       引擎真正判断的是 {@code trigger}。</li>
 *   <li>{@code trigger.on == TURN_READY} 就是常规主动技；其余取值是开场 / 回合开始 /
 *       受击 / 血量阈值 / 友方阵亡等事件。触发链要有深度上限，否则反击能无限套娃。</li>
 *   <li>{@code builtIn} 为 true 的是引擎内置技能（如普通攻击），不占用任何技能槽，
 *       也不允许被任何卡牌的 skills 数组引用。</li>
 * </ul>
 */
public record SkillDef(
        int id,
        int nameTerm,
        String slotType,
        Trigger trigger,
        int cooldown,
        int priority,
        String damageType,
        String targetType,
        boolean builtIn,
        int descTerm,
        List<Effect> effects) {

    /**
     * 触发条件。字段按触发类型取用，没用的留空。
     *
     * @param on              TURN_READY / BATTLE_START / ROUND_START / ON_HIT / HP_BELOW / ALLY_DEAD
     * @param pct             HP_BELOW 的血量阈值，万分比（3000 = 30%）
     * @param limitPerBattle  整场战斗内的触发次数上限，1 = 只触发一次
     */
    public record Trigger(String on, Integer pct, Integer limitPerBattle) {
    }

    public record Effect(
            String type,
            String attr,
            long coef,
            boolean crit,
            long variance,
            int buffId,
            String target,
            int rounds,
            long value,
            long penDefPct,
            String cond,
            long condCoefBonus) {
    }
}
