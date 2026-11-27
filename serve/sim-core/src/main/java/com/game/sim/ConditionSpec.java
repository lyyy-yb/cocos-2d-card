package com.game.sim;

import java.util.Collections;
import java.util.List;

/**
 * 条件表达式树（v2）。
 *
 * <p>v1 只有一条白名单条件（{@code TARGET_COUNT_LT_3}），且是字符串形态。
 * v2 升级成表达式树：组合节点用 {@code op}，叶子节点用 {@code type}。
 *
 * <p>设计来源：doc/10-战斗引擎扩展设计.md §6.2。
 *
 * <p><b>为什么不用字符串表达式</b>：字符串要解析，解析失败要么抛异常要么兜底，
 * 两者都把「配错」这件事推迟到运行时；而树结构在<b>装配期</b>就能校验未知 type，
 * 配错当场失败。配置里仍然写 JSON，解析由 config-loader 负责。
 */
public final class ConditionSpec {

    // ---- 组合节点
    public static final String OP_AND = "AND";
    public static final String OP_OR = "OR";
    public static final String OP_NOT = "NOT";

    public static final List<String> OPS = List.of(OP_AND, OP_OR, OP_NOT);

    // ---- 叶子节点
    /** 目标血量百分比 < value（万分比）。 */
    public static final String HP_PCT_LT = "HP_PCT_LT";
    /** 目标血量百分比 >= value（万分比）。 */
    public static final String HP_PCT_GE = "HP_PCT_GE";
    /** 当前回合 >= value。 */
    public static final String ROUND_GE = "ROUND_GE";
    /** 当前回合 < value。 */
    public static final String ROUND_LT = "ROUND_LT";
    /** 目标数量 < value。 */
    public static final String TARGET_COUNT_LT = "TARGET_COUNT_LT";
    /** 目标数量 > value。 */
    public static final String TARGET_COUNT_GT = "TARGET_COUNT_GT";
    /** 目标身上有指定 buff。 */
    public static final String HAS_BUFF = "HAS_BUFF";
    /** 目标身上有指定状态标记。 */
    public static final String HAS_STATE = "HAS_STATE";
    /** 目标阵营 == camp。 */
    public static final String CAMP_IS = "CAMP_IS";
    /** 能量 >= value。 */
    public static final String ENERGY_GE = "ENERGY_GE";
    /** 随机百分比命中（万分比）。<b>消耗一次随机数</b>。 */
    public static final String RANDOM_PCT = "RANDOM_PCT";

    public static final List<String> TYPES = List.of(
            HP_PCT_LT, HP_PCT_GE, ROUND_GE, ROUND_LT,
            TARGET_COUNT_LT, TARGET_COUNT_GT,
            HAS_BUFF, HAS_STATE, CAMP_IS, ENERGY_GE, RANDOM_PCT);

    // ---- 目标范围
    public static final String TGT_SELF = "SELF";
    public static final String TGT_ALLY = "ALLY";
    public static final String TGT_ENEMY = "ENEMY";

    public static final List<String> TARGETS = List.of(TGT_SELF, TGT_ALLY, TGT_ENEMY);

    /** 组合节点的操作符；叶子节点为 null。 */
    public final String op;
    /** 组合节点的子节点；叶子节点为空列表。 */
    public final List<ConditionSpec> children;
    /** 叶子节点类型；组合节点为 null。 */
    public final String type;
    /** 叶子节点的目标范围；默认 SELF。 */
    public final String target;
    /** 叶子节点的数值。 */
    public final long value;
    /** HAS_BUFF 的 buff id。 */
    public final int buffId;
    /** CAMP_IS 的阵营。 */
    public final int camp;
    /** HAS_STATE 的状态标记。 */
    public final String state;

    public ConditionSpec(String op, List<ConditionSpec> children) {
        this.op = op;
        this.children = Collections.unmodifiableList(children);
        this.type = null;
        this.target = TGT_SELF;
        this.value = 0L;
        this.buffId = 0;
        this.camp = 0;
        this.state = null;
    }

    public ConditionSpec(String type, String target, long value, int buffId, int camp, String state) {
        this.op = null;
        this.children = List.of();
        this.type = type;
        this.target = target;
        this.value = value;
        this.buffId = buffId;
        this.camp = camp;
        this.state = state;
    }

    public boolean isComposite() {
        return op != null;
    }
}
