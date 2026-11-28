package com.game.sim;

import java.util.List;
import java.util.Map;

/**
 * 属性读取层：<b>单位最终属性 = 配置快照 + 当前生效的 buff</b>。
 *
 * <p>本类是 buff「数值生效」的唯一实现处。伤害公式、治疗上限、行动条速度
 * 一律通过这里取属性，<b>不允许在调用点自己把 buff 加一遍</b>——
 * 散着加的话，「张飞挂 501 之后被打，掉的是不是 buff 后的防御」这种问题
 * 根本测不出来：三个调用点三个写法，漏一个就是一个数值 bug，而且极难复现。
 *
 * <p><b>为什么不能开战时一次性折算</b>（与阵营加成不同）：阵营加成是全场静态的，
 * 折算进 UnitDef 合理；buff 是随回合生效、到点失效的，512 号（maxHp+1500，99 回合）
 * 在第 30 回合仍然有效，而 502 号（atk−2000，2 回合）两回合后必须掉回去。
 * 折算进 UnitDef 就永远没有"到期"这个概念了。
 *
 * <p><b>v2 读数公式</b>（doc/10-战斗引擎扩展设计.md §5）：
 * <pre>
 *   base + Σ(flat × stacks) → ×(SCALE + Σpct) / SCALE → 属性上下限
 * </pre>
 * 万分比用定点数（{@link SkillSpec#SCALE} = 10000），全程无浮点。
 *
 * <p><b>v1 与 v2 两套 buff 容器并存</b>：{@link SkillExecutor.BuffStack}（兼容模式）
 * 与 {@link BuffState}（新机制）同时存在，但<b>互不混用</b>——
 * 同一个值被读两次就会翻倍。兼容模式只走 v1 路径，因此读数与 v1 逐位相同。
 */
public final class StatResolver {

    private StatResolver() {
    }

    // ============================================================ v1 路径（保留）

    /** 当前生效的某属性加值（万分比或定点数，按 attr 语义）。 */
    public static long bonusOf(int attrSlot, List<SkillExecutor.BuffStack> stacks,
                                Map<Integer, BuffSpec> specs) {
        long sum = 0L;
        for (int i = 0; i < stacks.size(); i++) {
            SkillExecutor.BuffStack b = stacks.get(i);
            BuffSpec spec = specs.get(b.buffId);
            if (spec == null) {
                throw new IllegalArgumentException("buff id 未配置: " + b.buffId);
            }
            if (attrSlot != slotOf(spec.attr)) {
                continue;
            }
            // 层数参与加成，但**不可叠的 buff 层数一律按 1 算**。
            // addBuff 已经保证过这一点，这里再兜一次是因为 BuffStack 是可变公开类：
            // 读侧一旦默默信任"stacks 一定是对的"，将来任何一处构造出错
            // 都会变成"def+3000 挂两次等于 +6000"的数值 bug，而且极难查。
            int n = spec.stackable ? b.stacks : 1;
            sum += spec.value * n;
        }
        return sum;
    }

    /** attr 名到槽位下标的映射。表本身即白名单，未知 attr 在这里抛。 */
    private static int slotOf(String attr) {
        switch (attr) {
            case BuffSpec.A_ATK:
                return 0;
            case BuffSpec.A_DEF:
                return 1;
            case BuffSpec.A_SPD:
                return 2;
            case BuffSpec.A_HP:
                return 3;
            case BuffSpec.A_CRIT:
                return 4;
            default:
                throw new IllegalArgumentException(
                        "未知 buff attr: " + attr + "，合法取值 " + BuffSpec.ATTRS);
        }
    }

    /** 攻击力（含 buff）。 */
    public static long atk(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                            Map<Integer, BuffSpec> specs) {
        return compose(u.atk, bonusOf(0, stacks, specs),
                pctOfStack(stacks, specs, BuffSpec.A_ATK), BuffSpec.A_ATK);
    }

    /** 物防（含 buff）。attr=def 同时作用于物防与法防。 */
    public static long pdef(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                            Map<Integer, BuffSpec> specs) {
        return compose(u.pdef, bonusOf(1, stacks, specs),
                pctOfStack(stacks, specs, BuffSpec.A_DEF), BuffSpec.A_DEF);
    }

    /** 法防（含 buff）。attr=def 同时作用于物防与法防。 */
    public static long mdef(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                            Map<Integer, BuffSpec> specs) {
        return compose(u.mdef, bonusOf(1, stacks, specs),
                pctOfStack(stacks, specs, BuffSpec.A_DEF), BuffSpec.A_DEF);
    }

    /** 速度（含 buff）。行动条每次行动后按它累加。 */
    public static long spd(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                            Map<Integer, BuffSpec> specs) {
        return compose(u.spd, bonusOf(2, stacks, specs),
                pctOfStack(stacks, specs, BuffSpec.A_SPD), BuffSpec.A_SPD);
    }

    /** 暴击率（含 buff，万分比）。 */
    public static long crit(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                            Map<Integer, BuffSpec> specs) {
        return compose(u.crit, bonusOf(4, stacks, specs),
                pctOfStack(stacks, specs, BuffSpec.A_CRIT), BuffSpec.A_CRIT);
    }

    /**
     * 最大生命（含 buff）。
     *
     * <p>加 maxHp 时<b>按比例补当前血量</b>，不是把当前血量也直接顶上去：
     * 直接加会让一个 10% 血的人瞬间回满，等于给了一个免费的满血复活。
     * 这里按"缺口同比例放大"，血线位置不变，玩家看到的仍是"变厚了"而不是"回血了"。
     */
    public static long maxHp(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                              Map<Integer, BuffSpec> specs) {
        return compose(u.maxHp, bonusOf(3, stacks, specs),
                pctOfStack(stacks, specs, BuffSpec.A_HP), BuffSpec.A_HP);
    }

    /**
     * maxHp 变化时，当前血量按<b>原血线比例</b>跟随。
     *
     * <p>加上限时不能把当前血量也直接加上：512 号给全队 +1500 上限，
     * 若在挂上瞬间直接 +1500，一个 10% 血的人会瞬间变成"血量接近满"——
     * 那不是加血 buff，那是群体满血复活。比例跟随让血线位置不变。
     *
     * <p>上限下降（buff 到期）时同样等比下调，而不是保留旧血量：
     * 保留就等于"加的 1500 白赚"，buff 一过期人就凭空多出 1500 血。
     */
    public static long scaleHp(long hp, long oldMax, long newMax) {
        if (oldMax <= 0 || newMax == oldMax) {
            return Math.min(hp, newMax);
        }
        long scaled = hp * newMax / oldMax;
        if (scaled < 0L) {
            scaled = 0L;
        }
        return Math.min(scaled, newMax);
    }

    // ============================================================ v2 路径（modifier 体系）

    /**
     * 属性读数（v2 统一入口）。
     *
     * <p>读数顺序固定：{@code base + Σ(flat×stacks) → ×(SCALE+Σpct)/SCALE → 上下限}。
     *
     * <p><b>纯修正属性</b>（{@code dmgDealt} / {@code hit} / {@code energy} 等 8 种）
     * 没有面板基数，返回的是修正量之和（flat + pct）；
     * 有面板基数的 5 种（atk / def / spd / hp / crit）返回合成后的最终值。
     *
     * @throws IllegalArgumentException buff id 未配置，或 modifier 的 mode 不认识
     */
    public static long stat(UnitDef u, List<BuffState> states, Map<Integer, BuffSpec> specs,
                            String attr) {
        return stat(u, states, specs, attr, baseOf(u, attr));
    }

    /**
     * 属性读数（v2，基数可覆盖）。
     *
     * <p>覆盖基数是为了法防：{@code attr=def} 的修正同时作用于物防与法防，
     * 但两者面板基数不同，所以读法防时要传 {@code u.mdef} 当基数。
     */
    public static long stat(UnitDef u, List<BuffState> states, Map<Integer, BuffSpec> specs,
                            String attr, long base) {
        if (attr == null) {
            throw new IllegalArgumentException("attr 不能为空");
        }
        long flat = bonusOfState(attr, states, specs);
        long pct = pctOfState(attr, states, specs);
        if (!hasPanelBase(attr)) {
            // 纯修正属性：没有面板可乘，返回修正量之和
            return flat + pct;
        }
        return compose(base, flat, pct, attr);
    }

    /**
     * v2 的平加修正量之和（读 {@link BuffState}）。
     *
     * <p>与 v1 的 {@link #bonusOf} 并存：v1 那条读 {@code BuffStack}，这条读 {@code BuffState}，
     * 两条路径不会同时生效，因此同一个值不会被算两遍。
     */
    public static long bonusOfState(String attr, List<BuffState> states,
                                     Map<Integer, BuffSpec> specs) {
        long sum = 0L;
        for (BuffState b : states) {
            BuffSpec spec = specOf(specs, b.buffId);
            int n = stacksOf(spec, b);
            for (BuffSpec.Modifier m : spec.effectiveModifiers()) {
                if (!attr.equals(m.attr)) {
                    continue;
                }
                if (!BuffSpec.M_FLAT.equals(m.mode)) {
                    continue;
                }
                sum += m.value * n;
            }
        }
        return sum;
    }

    /** v2 的百分比修正量之和（读 {@link BuffState}），单位万分比。 */
    public static long pctOfState(String attr, List<BuffState> states,
                                   Map<Integer, BuffSpec> specs) {
        long sum = 0L;
        for (BuffState b : states) {
            BuffSpec spec = specOf(specs, b.buffId);
            int n = stacksOf(spec, b);
            for (BuffSpec.Modifier m : spec.effectiveModifiers()) {
                if (!attr.equals(m.attr)) {
                    continue;
                }
                if (BuffSpec.M_FLAT.equals(m.mode)) {
                    continue;   // 平加由 bonusOfState 负责，这里只统计百分比
                }
                if (!BuffSpec.M_PCT.equals(m.mode)) {
                    // 未知 mode 在这里必须抛：静默跳过会让"配了但不生效"变成常态
                    throw new IllegalArgumentException(
                            "未知 modifier mode: " + m.mode + "，合法取值 " + BuffSpec.MODIFIER_MODES);
                }
                sum += m.value * n;
            }
        }
        return sum;
    }

    /**
     * 读数核心：{@code base + flat → ×(SCALE+pct)/SCALE → 上下限}。
     *
     * <p>v1 与 v2 共用这一段算术，所以"上限修正"只有一处实现，
     * 不会出现 v1 路径与 v2 路径对同一个属性给出不同上下界的偏差。
     */
    private static long compose(long base, long flat, long pct, String attr) {
        long v = base + flat;
        if (pct != 0L) {
            v = v * (SkillSpec.SCALE + pct) / SkillSpec.SCALE;
        }
        return clamp(v, attr);
    }

    /**
     * 属性上下限。
     *
     * <ul>
     *   <li>{@code spd} 下限 1：减益叠满把速度压到 0 会让行动条永不推进，
     *       那不是"变慢"，是"卡死"。</li>
     *   <li>{@code crit} 封顶 10000（必定暴击的加成是废掉随机性，不是强化）、下限 0。</li>
     *   <li>{@code hp} 下限 1：上限为 0 的单位没法参与任何结算。</li>
     * </ul>
     * atk / def <b>不兜底</b>：负攻击与负防御是配置问题，引擎不该悄悄改数值。
     */
    private static long clamp(long v, String attr) {
        if (BuffSpec.A_SPD.equals(attr)) {
            return v < 1L ? 1L : v;
        }
        if (BuffSpec.A_CRIT.equals(attr)) {
            if (v < 0L) {
                return 0L;
            }
            return Math.min(v, SkillSpec.SCALE);
        }
        if (BuffSpec.A_HP.equals(attr)) {
            return v < 1L ? 1L : v;
        }
        return v;
    }

    /** v1 路径的百分比修正之和：v1 的 buff 没有 PCT modifier，这里恒为 0，但保留读法以便统一。 */
    private static long pctOfStack(List<SkillExecutor.BuffStack> stacks,
                                    Map<Integer, BuffSpec> specs, String attr) {
        long sum = 0L;
        for (int i = 0; i < stacks.size(); i++) {
            SkillExecutor.BuffStack b = stacks.get(i);
            BuffSpec spec = specs.get(b.buffId);
            if (spec == null) {
                throw new IllegalArgumentException("buff id 未配置: " + b.buffId);
            }
            int n = spec.stackable ? b.stacks : 1;
            for (BuffSpec.Modifier m : spec.effectiveModifiers()) {
                if (!attr.equals(m.attr)) {
                    continue;
                }
                if (!BuffSpec.M_PCT.equals(m.mode)) {
                    if (BuffSpec.M_FLAT.equals(m.mode)) {
                        continue;   // 平加不走百分比这条路
                    }
                    throw new IllegalArgumentException(
                            "未知 modifier mode: " + m.mode + "，合法取值 " + BuffSpec.MODIFIER_MODES);
                }
                sum += m.value * n;
            }
        }
        return sum;
    }

    /** 有面板基数的属性：只有这 5 种能做"base + 修正"的合成。 */
    private static boolean hasPanelBase(String attr) {
        return BuffSpec.A_ATK.equals(attr)
                || BuffSpec.A_DEF.equals(attr)
                || BuffSpec.A_SPD.equals(attr)
                || BuffSpec.A_HP.equals(attr)
                || BuffSpec.A_CRIT.equals(attr);
    }

    /** 属性的面板基数；纯修正属性返回 0。 */
    private static long baseOf(UnitDef u, String attr) {
        switch (attr) {
            case BuffSpec.A_ATK:
                return u.atk;
            case BuffSpec.A_DEF:
                // attr=def 同时加物防与法防；这里给物防口径，法防由调用方覆盖基数
                return u.pdef;
            case BuffSpec.A_SPD:
                return u.spd;
            case BuffSpec.A_HP:
                return u.maxHp;
            case BuffSpec.A_CRIT:
                return u.crit;
            case BuffSpec.A_DMG_DEALT:
            case BuffSpec.A_DMG_TAKEN:
            case BuffSpec.A_HEAL_DEALT:
            case BuffSpec.A_HEAL_TAKEN:
            case BuffSpec.A_CRIT_DMG:
            case BuffSpec.A_HIT:
            case BuffSpec.A_DODGE:
            case BuffSpec.A_ENERGY:
                return 0L;
            default:
                throw new IllegalArgumentException(
                        "未知 buff attr: " + attr + "，合法取值 " + BuffSpec.ATTRS);
        }
    }

    /** 层数参与读数的方式：不可叠的 buff 一律按 1 算（与 v1 口径一致）。 */
    private static int stacksOf(BuffSpec spec, BuffState b) {
        if (!spec.stackable) {
            return 1;
        }
        return b.stacks < 1 ? 1 : b.stacks;
    }

    /** 取 buff 配置；没配就抛（配置缺条目是真问题，不能静默）。 */
    private static BuffSpec specOf(Map<Integer, BuffSpec> specs, int buffId) {
        BuffSpec spec = specs == null ? null : specs.get(buffId);
        if (spec == null) {
            throw new IllegalArgumentException("buff id 未配置: " + buffId);
        }
        return spec;
    }
}
