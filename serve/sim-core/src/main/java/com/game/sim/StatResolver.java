package com.game.sim;

import java.util.List;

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
 * <p>全部 {@code long} 定点数，无浮点。
 */
public final class StatResolver {

    private StatResolver() {
    }

    /** 当前生效的某属性加值（万分比或定点数，按 attr 语义）。 */
    public static long bonusOf(int attrSlot, List<SkillExecutor.BuffStack> stacks,
                                java.util.Map<Integer, BuffSpec> specs) {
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
                            java.util.Map<Integer, BuffSpec> specs) {
        return u.atk + bonusOf(0, stacks, specs);
    }

    /** 物防（含 buff）。attr=def 同时作用于物防与法防。 */
    public static long pdef(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                            java.util.Map<Integer, BuffSpec> specs) {
        return u.pdef + bonusOf(1, stacks, specs);
    }

    /** 法防（含 buff）。 */
    public static long mdef(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                            java.util.Map<Integer, BuffSpec> specs) {
        return u.mdef + bonusOf(1, stacks, specs);
    }

    /** 速度（含 buff）。行动条每次行动后按它累加。 */
    public static long spd(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                            java.util.Map<Integer, BuffSpec> specs) {
        long v = u.spd + bonusOf(2, stacks, specs);
        // 速度下限是 1 而不是 0：减益叠满把速度压到 0 会让行动条永不推进，
        // 那不是"变慢"，是"卡死"。role.json 现有的 505 只减 3000（万分比口径之外），
        // 但护甲类减益一旦叠加就可能触底，所以这里必须兜。
        return v < 1L ? 1L : v;
    }

    /** 暴击率（含 buff，万分比）。 */
    public static long crit(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                            java.util.Map<Integer, BuffSpec> specs) {
        long v = u.crit + bonusOf(4, stacks, specs);
        // 万分比封顶 10000：超过就必定暴击，那不是强化而是废掉随机性。
        return v < 0L ? 0L : Math.min(v, SkillSpec.SCALE);
    }

    /**
     * 最大生命（含 buff）。
     *
     * <p>加 maxHp 时<b>按比例补当前血量</b>，不是把当前血量也直接顶上去：
     * 直接加会让一个 10% 血的人瞬间回满，等于给了一个免费的满血复活。
     * 这里按"缺口同比例放大"，血线位置不变，玩家看到的仍是"变厚了"而不是"回血了"。
     */
    public static long maxHp(UnitDef u, List<SkillExecutor.BuffStack> stacks,
                              java.util.Map<Integer, BuffSpec> specs) {
        return Math.max(1L, u.maxHp + bonusOf(3, stacks, specs));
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
}
