package com.game.sim;

import java.util.List;

/**
 * 条件表达式树求值器（v2）。
 *
 * <p>v1 只有一条白名单条件（{@code TARGET_COUNT_LT_3}），且是字符串形态；
 * v2 升级成表达式树：组合节点用 {@code op}（AND / OR / NOT），叶子节点用 {@code type}
 * （11 种）。设计来源：doc/10-战斗引擎扩展设计.md §6.2；
 * 契约：doc/contracts/battle-core-v2-api.md §4.1 / §4.2。
 *
 * <p><b>为什么未知 type 要抛异常而不是当成不成立</b>：条件表达式是配置驱动的，
 * 拼错一个 type 若是静默返回 false，表现是「技能偶尔不触发」——查起来几乎无从下手。
 * 抛异常让装配期/首次触发时当场失败，比事后追一个"为什么这招偶尔不放"要便宜得多。
 *
 * <p><b>RANDOM_PCT 的位置固定</b>：随机叶子在条件组里<b>永远最后求值</b>，
 * 且组合节点不做短路——所有非随机子条件先全部算完，再算随机子条件。
 * 这样一来，一次求值消费的随机数个数与顺序<b>只由条件树的结构决定</b>，
 * 与当时的战况无关：同一个树在任何一局里消费的随机数都一模一样。
 * 短路会破坏这一点：某个兄弟条件恰好为 false 时，随机数就不消费了，
 * 随机序列会随战况漂移，战报重放对不上。
 *
 * <p><b>CAMP_IS 的阵营口径</b>：sim-core 是零依赖模块，{@link UnitDef} 里没有 camp 字段，
 * 真实阵营（WEI / SHU / WU / GOD / DEMON）需要由 game-server 在<b>装配期</b>
 * 映射成 side（1 = 玩家方 / 2 = 敌方）后再进来。因此本类只认 camp = 1 / 2，
 * 其余值一律抛异常——宁可炸，也不要拿一个猜出来的阵营值去判真假。
 *
 * <p>全程 {@code long} 定点数，无浮点（万分比基数 {@link SkillSpec#SCALE}）。
 */
public final class ConditionEvaluator {

    private ConditionEvaluator() {
    }

    /**
     * 求值一棵条件树。
     *
     * @param c       条件树；null 表示「没有条件」，恒成立
     * @param ctx     技能执行上下文（读血量 / buff / 能量）
     * @param actor   施法者下标
     * @param targets 本次效果的目标下标；null 视为空列表
     * @param round   当前回合号（通常是 {@code ctx.round}）
     * @param random  随机源；只有 {@code RANDOM_PCT} 会消费它
     * @return 条件是否成立
     */
    public static boolean evaluate(ConditionSpec c, SkillExecutor.Context ctx, int actor,
                                   List<Integer> targets, int round,
                                   DeterministicRandom random) {
        if (ctx == null) {
            throw new IllegalArgumentException("条件求值需要 SkillExecutor.Context");
        }
        return eval(c, ctx, actor, targets, round, random);
    }

    /** 递归求值入口：组合节点走 {@link #evalComposite}，叶子走 {@link #evalLeaf}。 */
    private static boolean eval(ConditionSpec c, SkillExecutor.Context ctx, int actor,
                                 List<Integer> targets, int round,
                                 DeterministicRandom random) {
        if (c == null) {
            // 没有条件 = 恒成立。配置里没写 cond 的技能不能因此永远不放。
            return true;
        }
        if (c.isComposite()) {
            return evalComposite(c, ctx, actor, targets, round, random);
        }
        return evalLeaf(c, ctx, actor, targets, round, random);
    }

    /**
     * 组合节点：AND / OR / NOT。
     *
     * <p><b>不做短路</b>：所有子条件都要求值一遍（非随机的前面、随机的后面），
     * 随机数的消费才只取决于树的结构。
     */
    private static boolean evalComposite(ConditionSpec c, SkillExecutor.Context ctx, int actor,
                                         List<Integer> targets, int round,
                                         DeterministicRandom random) {
        String op = c.op;
        if (op == null) {
            throw new IllegalArgumentException("条件节点既没有 op 也没有 type");
        }
        if (!ConditionSpec.OPS.contains(op)) {
            throw new IllegalArgumentException(
                    "未知条件 op: " + op + "，合法取值 " + ConditionSpec.OPS);
        }
        switch (op) {
            case ConditionSpec.OP_AND: {
                boolean all = true;
                for (ConditionSpec child : c.children) {
                    if (containsRandom(child)) {
                        continue;
                    }
                    boolean r = eval(child, ctx, actor, targets, round, random);
                    all = all & r;
                }
                for (ConditionSpec child : c.children) {
                    if (!containsRandom(child)) {
                        continue;
                    }
                    boolean r = eval(child, ctx, actor, targets, round, random);
                    all = all & r;
                }
                return all;
            }
            case ConditionSpec.OP_OR: {
                boolean any = false;
                for (ConditionSpec child : c.children) {
                    if (containsRandom(child)) {
                        continue;
                    }
                    boolean r = eval(child, ctx, actor, targets, round, random);
                    any = any | r;
                }
                for (ConditionSpec child : c.children) {
                    if (!containsRandom(child)) {
                        continue;
                    }
                    boolean r = eval(child, ctx, actor, targets, round, random);
                    any = any | r;
                }
                return any;
            }
            case ConditionSpec.OP_NOT: {
                // NOT 作用于它的子条件整体：所有子条件都不成立时成立。
                // 单子节点的 NOT 就是最直白的取反。
                boolean anyTrue = false;
                for (ConditionSpec child : c.children) {
                    if (containsRandom(child)) {
                        continue;
                    }
                    boolean r = eval(child, ctx, actor, targets, round, random);
                    anyTrue = anyTrue | r;
                }
                for (ConditionSpec child : c.children) {
                    if (!containsRandom(child)) {
                        continue;
                    }
                    boolean r = eval(child, ctx, actor, targets, round, random);
                    anyTrue = anyTrue | r;
                }
                return !anyTrue;
            }
            default:
                throw new IllegalArgumentException(
                        "未知条件 op: " + op + "，合法取值 " + ConditionSpec.OPS);
        }
    }

    /** 叶子节点：11 种条件类型。 */
    private static boolean evalLeaf(ConditionSpec c, SkillExecutor.Context ctx, int actor,
                                    List<Integer> targets, int round,
                                    DeterministicRandom random) {
        String type = c.type;
        if (type == null) {
            throw new IllegalArgumentException("条件叶子节点缺少 type");
        }
        switch (type) {
            case ConditionSpec.HP_PCT_LT: {
                int t = resolveTarget(c, ctx, actor, targets);
                if (t < 0) {
                    return false;
                }
                return hpPct(ctx, t) < c.value;
            }
            case ConditionSpec.HP_PCT_GE: {
                int t = resolveTarget(c, ctx, actor, targets);
                if (t < 0) {
                    return false;
                }
                return hpPct(ctx, t) >= c.value;
            }
            case ConditionSpec.ROUND_GE:
                return round >= c.value;
            case ConditionSpec.ROUND_LT:
                return round < c.value;
            case ConditionSpec.TARGET_COUNT_LT:
                return sizeOf(targets) < c.value;
            case ConditionSpec.TARGET_COUNT_GT:
                return sizeOf(targets) > c.value;
            case ConditionSpec.HAS_BUFF: {
                int t = resolveTarget(c, ctx, actor, targets);
                if (t < 0) {
                    return false;
                }
                return hasBuff(ctx, t, c.buffId);
            }
            case ConditionSpec.HAS_STATE: {
                int t = resolveTarget(c, ctx, actor, targets);
                if (t < 0) {
                    return false;
                }
                if (c.state == null) {
                    throw new IllegalArgumentException("HAS_STATE 缺少 state");
                }
                return hasState(ctx, t, c.state);
            }
            case ConditionSpec.CAMP_IS: {
                // 阵营口径见类注释：sim-core 只认 side（1 / 2）。
                if (c.camp != 1 && c.camp != 2) {
                    throw new IllegalArgumentException(
                            "CAMP_IS 的 camp 口径未定义: " + c.camp
                                    + "——sim-core 只认 side（1=玩家方 / 2=敌方）；"
                                    + "真实阵营（WEI/SHU/WU/GOD/DEMON）必须由 game-server "
                                    + "在装配期映射成 side");
                }
                int t = resolveTarget(c, ctx, actor, targets);
                if (t < 0) {
                    return false;
                }
                return sideOf(ctx, t) == c.camp;
            }
            case ConditionSpec.ENERGY_GE: {
                // 能量数组在兼容模式下是 null（那边根本没有能量这个概念），按 0 处理。
                int[] energy = ctx.energy;
                long e = 0L;
                if (energy != null && actor >= 0 && actor < energy.length) {
                    e = energy[actor];
                }
                return e >= c.value;
            }
            case ConditionSpec.RANDOM_PCT: {
                if (random == null) {
                    throw new IllegalArgumentException("RANDOM_PCT 需要随机源");
                }
                // 消耗一次随机数；value 是万分比，0 恒不成立、10000 恒成立。
                return random.hit(c.value);
            }
            default:
                throw new IllegalArgumentException(
                        "未知条件 type: " + type + "，合法取值 " + ConditionSpec.TYPES);
        }
    }

    /**
     * 子树里是否含随机叶子。
     *
     * <p>用来把组合节点的子条件分成两拨：不含随机的那拨先算，含随机的后算。
     */
    private static boolean containsRandom(ConditionSpec c) {
        if (c == null) {
            return false;
        }
        if (c.isComposite()) {
            for (ConditionSpec child : c.children) {
                if (containsRandom(child)) {
                    return true;
                }
            }
            return false;
        }
        return ConditionSpec.RANDOM_PCT.equals(c.type);
    }

    /**
     * 解析条件作用的目标。
     *
     * <ul>
     *   <li>{@code SELF} = 施法者自己。</li>
     *   <li>{@code ALLY} / {@code ENEMY} = 从 {@code targets} 里挑一个对应阵营的代表：
     *       多目标时取<b>血量百分比最低</b>的那个（并列取 {@code targets} 里靠前的一个）。
     *       为什么要挑代表而不是"第一个"：同一个条件挂在多目标效果上时，
     *       口径必须与"这条效果实际打在谁身上"有关，血量最低者是最贴近
     *       「谁最虚弱、谁最需要被救」的那个代表。</li>
     * </ul>
     *
     * @return 目标下标；没有对应阵营的目标时返回 -1（条件判为不成立）
     */
    private static int resolveTarget(ConditionSpec c, SkillExecutor.Context ctx, int actor,
                                     List<Integer> targets) {
        String t = c.target == null ? ConditionSpec.TGT_SELF : c.target;
        switch (t) {
            case ConditionSpec.TGT_SELF:
                return actor;
            case ConditionSpec.TGT_ALLY:
            case ConditionSpec.TGT_ENEMY: {
                if (targets == null || targets.isEmpty()) {
                    return -1;
                }
                boolean wantAlly = ConditionSpec.TGT_ALLY.equals(t);
                int actorSide = sideOf(ctx, actor);
                int best = -1;
                long bestPct = Long.MAX_VALUE;
                for (int i = 0; i < targets.size(); i++) {
                    int idx = targets.get(i);
                    if (idx < 0 || idx >= ctx.units.size()) {
                        continue;
                    }
                    boolean sameSide = sideOf(ctx, idx) == actorSide;
                    if (wantAlly != sameSide) {
                        continue;
                    }
                    long pct = hpPct(ctx, idx);
                    if (best < 0 || pct < bestPct) {
                        best = idx;
                        bestPct = pct;
                    }
                }
                return best;
            }
            default:
                throw new IllegalArgumentException(
                        "未知条件 target: " + t + "，合法取值 " + ConditionSpec.TARGETS);
        }
    }

    /**
     * 血量百分比，万分比，向下取整。
     *
     * <p>全程 long 定点数，不用浮点：浮点在不同平台上的舍入差异会渗进
     * 「血线以下才触发」这种开关型判定里，表现为同一场战斗在不同机器上结果不同。
     */
    private static long hpPct(SkillExecutor.Context ctx, int unit) {
        if (unit < 0 || unit >= ctx.units.size()) {
            throw new IllegalArgumentException("单位下标越界: " + unit);
        }
        long maxHp = ctx.units.get(unit).maxHp;
        if (maxHp <= 0) {
            return 0L;
        }
        long hp = ctx.hp[unit];
        if (hp < 0) {
            hp = 0L;
        }
        return hp * SkillSpec.SCALE / maxHp;
    }

    private static int sideOf(SkillExecutor.Context ctx, int unit) {
        if (unit < 0 || unit >= ctx.units.size()) {
            throw new IllegalArgumentException("单位下标越界: " + unit);
        }
        return ctx.units.get(unit).side;
    }

    private static int sizeOf(List<Integer> targets) {
        return targets == null ? 0 : targets.size();
    }

    /**
     * 该单位是否挂着指定 id 的 buff。
     *
     * <p>v1 的 {@code buffs} 与 v2 的 {@code buffStates} 都查：两套并存期
     * （兼容模式只填前者、新机制只填后者）都要能查得到。
     */
    public static boolean hasBuff(SkillExecutor.Context ctx, int unit, int buffId) {
        if (unit < 0 || unit >= ctx.units.size()) {
            throw new IllegalArgumentException("单位下标越界: " + unit);
        }
        List<SkillExecutor.BuffStack>[] stacks = ctx.buffs;
        if (stacks != null && unit < stacks.length && stacks[unit] != null) {
            for (SkillExecutor.BuffStack b : stacks[unit]) {
                if (b.buffId == buffId) {
                    return true;
                }
            }
        }
        List<BuffState>[] states = ctx.buffStates;
        if (states != null && unit < states.length && states[unit] != null) {
            for (BuffState b : states[unit]) {
                if (b.buffId == buffId) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * 该单位是否带着某个状态标记（如 {@link BuffSpec#S_TAUNT}）。
     *
     * <p>状态标记挂在 buff 上，所以要回 {@code buffSpecs} 查那条 buff 带了哪些 state。
     * buff id 没配会抛异常——那说明配置表缺了一条 buff，属于真问题，
     * 静默当成「没有这个状态」只会让技能莫名不触发。
     *
     * <p>对外公开是为了让 {@code TargetSelector} 的调用方能用同一套口径
     * 构造「某单位是否带某状态」的查询函数（{@code TAUNT_TARGET} 要用）。
     */
    public static boolean hasState(SkillExecutor.Context ctx, int unit, String state) {
        if (unit < 0 || unit >= ctx.units.size()) {
            throw new IllegalArgumentException("单位下标越界: " + unit);
        }
        if (state == null) {
            throw new IllegalArgumentException("状态标记不能为空");
        }
        if (hasStateInStacks(ctx, stackListOf(ctx.buffs, unit), state)) {
            return true;
        }
        return hasStateInBuffStates(ctx, stateListOf(ctx.buffStates, unit), state);
    }

    /** 取该单位身上的 v1 buff 列表；数组为空或越界返回 null。 */
    private static List<SkillExecutor.BuffStack> stackListOf(List<SkillExecutor.BuffStack>[] all,
                                                             int unit) {
        if (all == null || unit < 0 || unit >= all.length) {
            return null;
        }
        return all[unit];
    }

    /** 取该单位身上的 v2 buff 状态列表；数组为空或越界返回 null。 */
    private static List<BuffState> stateListOf(List<BuffState>[] all, int unit) {
        if (all == null || unit < 0 || unit >= all.length) {
            return null;
        }
        return all[unit];
    }

    private static boolean hasStateInStacks(SkillExecutor.Context ctx,
                                            List<SkillExecutor.BuffStack> stacks, String state) {
        if (stacks == null) {
            return false;
        }
        for (SkillExecutor.BuffStack b : stacks) {
            if (specOf(ctx, b.buffId).hasState(state)) {
                return true;
            }
        }
        return false;
    }

    private static boolean hasStateInBuffStates(SkillExecutor.Context ctx,
                                                List<BuffState> states, String state) {
        if (states == null) {
            return false;
        }
        for (BuffState b : states) {
            if (specOf(ctx, b.buffId).hasState(state)) {
                return true;
            }
        }
        return false;
    }

    /** 取 buff 配置；没配就抛（配置缺条目是真问题，不能静默）。 */
    private static BuffSpec specOf(SkillExecutor.Context ctx, int buffId) {
        BuffSpec spec = ctx.buffSpecs == null ? null : ctx.buffSpecs.get(buffId);
        if (spec == null) {
            throw new IllegalArgumentException("buff id 未配置: " + buffId);
        }
        return spec;
    }
}
