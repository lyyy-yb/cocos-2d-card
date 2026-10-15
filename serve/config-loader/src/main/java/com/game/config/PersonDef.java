package com.game.config;

/**
 * 人物定义（配置表 person.json 的一行）。
 *
 * <p><b>人物与卡牌为什么要分开</b>（02 §4.1）：一个人物可以有多个版本
 * （BASE 蜀赵云 / GOD 神·关羽 / SOUL 魂·赵云），每个版本是独立卡牌——
 * 独立阵营、独立数值、独立技能。但这些版本的「这个人是谁」是同一份：
 * 姓名、图鉴传记、演义定位标签。
 *
 * <p>不拆的后果不是"表变丑"，而是<b>约束失去正确依据</b>：
 * 「同一人物两个版本不能同时上阵」这条阵容硬约束，在没有 personId 时
 * 只能按 roleId 判。单版本时两者恰好等价，一旦同人物出三个版本，
 * 按 roleId 判就完全失效——玩家能同时上阵同一人物的三个版本。
 *
 * <p><b>字段全是人物级</b>，所有版本共用。这里**不许**出现任何数值字段：
 * 属性、技能、阵营都属于卡牌，放进来就变成两份真相的第一份。
 */
public record PersonDef(
        int id,
        int nameTerm,
        String alignment,
        int bioTerm,
        Art art) {

    /**
     * 人物立绘。
     *
     * <p>{@code placeholder=true} 表示当前是占位资源，美术就绪后改 false
     * 并热更同名资源——客户端**不因这个字段产生任何逻辑分支**。
     */
    public record Art(String portrait, boolean placeholder) {
    }

    /** 允许的定位标签。与 {@link RoleDef#ALLOWED_ALIGNMENTS} 同一份口径。 */
    public static final java.util.Set<String> ALLOWED_ALIGNMENTS = RoleDef.ALLOWED_ALIGNMENTS;
}
