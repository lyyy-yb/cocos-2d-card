package com.game.config;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/**
 * buff / debuff 定义（配置表 buff.json 的一行）。文案走 term.json，这里只留词条 id。
 *
 * <p>v2 起 buff 不再是「单条属性平加」，而是三件套：
 * <ul>
 *   <li>{@code modifiers}：属性修正列表，支持 FLAT（平加）与 PCT（百分比）；</li>
 *   <li>{@code state}：状态标记（STUN / TAUNT / BLOCK …），见 {@link com.game.sim.BuffSpec#STATES}；</li>
 *   <li>{@code tick}：每回合触发一次的效果引用，DOT / HOT 靠它承载。</li>
 * </ul>
 *
 * <p><b>老字段没删</b>：{@code attr} + {@code value} 仍然是合法的 buff 写法，
 * {@code modifiers} 为空时它就是唯一的属性修正（等价于一条 FLAT）。
 * 两种写法可以同时出现，但必须一致——装配期会核对，不一致直接失败。
 *
 * <p>设计来源：doc/10-战斗引擎扩展设计.md §5。
 *
 * @param attr      老口径单条属性（可选）。{@code modifiers} 非空时它只是 v1 读数路径的兜底。
 * @param value     老口径单条属性值（可选）。
 * @param maxStacks 叠加上限；1 = 不可叠。老配置不填时按 {@code stackable} 推。
 * @param refreshPolicy 同 id 再挂时的策略（MAX / REPLACE / INDEPENDENT）。
 * @param state      状态标记列表；JSON 里写作 {@code state}。
 * @param dotSchool  DOT 表现分类（BURN / POISON / BLEED）。
 * @param guardTargetId GUARD 代伤目标；-1 = 未指定。
 * @param absorbPct  BARRIER 吸收比例，万分比。
 * @param blockRate  BLOCK 触发概率，万分比。
 * @param blockPct   BLOCK 减伤比例，万分比。
 * @param eatPct     SPELL_EAT 吞噬比例，万分比。
 * @param wakeChance SLEEP 受击唤醒概率，万分比。
 */
public record BuffDef(
        int id,
        int nameTerm,
        String type,
        String attr,
        long value,
        String target,
        int rounds,
        boolean stackable,
        boolean dispelable,
        int descTerm,
        Integer maxStacks,
        String refreshPolicy,
        List<Modifier> modifiers,
        @JsonProperty("state") @JsonAlias({"states"}) List<String> states,
        Tick tick,
        String dotSchool,
        Long guardTargetId,
        Long absorbPct,
        Long blockRate,
        Long blockPct,
        Long eatPct,
        Long wakeChance) {

    /**
     * 紧凑构造器：把两个集合字段补成非空的不可变列表。
     *
     * <p>不补成 {@code List.of()} 的话，缺省的 buff 行会带着 {@code null} 出去，
     * 遍历它的工具代码当场 NPE——而"这行没写 state"是正常配置，不是错误。
     */
    public BuffDef {
        modifiers = modifiers == null
                ? List.of() : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(modifiers));
        states = states == null
                ? List.of() : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(states));
    }

    /**
     * v1 口径的构造器（10 个参数）。
     *
     * <p>老调用方（单测、临时构造坏数据）按 v1 的形状 new 一个 BuffDef；
     * v2 的 12 个新字段在这里补成默认值。新老两条构造器给出**同样的语义**，
     * 所以调用方不需要关心数据是哪个年代的。
     */
    public BuffDef(int id, int nameTerm, String type, String attr, long value, String target,
                   int rounds, boolean stackable, boolean dispelable, int descTerm) {
        this(id, nameTerm, type, attr, value, target, rounds, stackable, dispelable, descTerm,
                stackable ? 5 : 1, "MAX", List.of(), List.of(), null, null,
                null, null, null, null, null, null);
    }

    /** 一条属性修正。{@code mode} 只能是 FLAT（平加）或 PCT（百分比，万分比）。 */
    public record Modifier(String attr, String mode, long value) {
    }

    /**
     * 每回合触发一次的效果引用（DOT / HOT 靠它承载）。
     *
     * @param effectId 触发的效果 id（引擎侧解释；DOT / HOT 的效果 id 由引擎登记）。
     * @param onRound  OWNER_END（持有者回合结束时）/ ROUND_END（回合边界）。
     * @param canCrit 该次 tick 能否暴击；不填按 false。
     */
    public record Tick(int effectId, String onRound, Boolean canCrit) {
    }
}
