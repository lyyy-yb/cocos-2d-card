package com.game.config;

/**
 * 卡牌养成加成（星级 / 突破）→ 战斗属性。
 *
 * <p><b>口径</b>：
 * <pre>
 * 属性 = 等级成长属性 × (1 + star × starPct) × (1 + breakthrough × btPct)
 * </pre>
 * 万分比整数、<b>一次算完</b>：先把两个乘区合成分母一次除，
 * 不逐步取整——逐步取整会随星级累积误差，
 * 而「战力涨了多少」必须能被人手算复核。
 *
 * <p><b>为什么加成在乘区而装备在加法</b>（见 {@code schema-equipment.md} §6）：
 * 星级/突破是「养得更强」，与等级同性质，所以进乘区；
 * 装备与套装是「额外奖励」，进乘区会被等级稀释。
 *
 * <p>系数取自 const 表（{@code growth.star_attr_pct} / {@code growth.breakthrough_attr_pct}），
 * 服务端不写死数字。
 */
public final class CardBonus {

    /** 万分比基数。 */
    private static final long SCALE = 10000L;

    private final long starPct;
    private final long btPct;

    public CardBonus(SharedConfig cfg) {
        this.starPct = cfg.requireConst("growth.star_attr_pct");
        this.btPct = cfg.requireConst("growth.breakthrough_attr_pct");
    }

    /**
     * 给属性加上星级与突破的加成。
     *
     * @param base        等级成长后的属性
     * @param star        星级（0 起）
     * @param breakthrough 突破阶数（0 起）
     */
    public RoleDef.Stats apply(RoleDef.Stats base, int star, int breakthrough) {
        if (base == null) {
            return null;
        }
        long sp = Math.max(0, star) * starPct;
        long bp = Math.max(0, breakthrough) * btPct;
        if (sp == 0 && bp == 0) {
            return base;
        }
        return new RoleDef.Stats(
                mul(base.hp(), sp, bp),
                mul(base.atk(), sp, bp),
                mul(base.pdef(), sp, bp),
                mul(base.mdef(), sp, bp),
                mul(base.spd(), sp, bp));
    }

    /** 溢出直接抛：属性算错了要当场炸，不能悄悄截断出一个偏小的数。 */
    private static long mul(long v, long starPct, long btPct) {
        long a = Math.multiplyExact(v, SCALE + starPct);
        long b = Math.multiplyExact(a, SCALE + btPct);
        return b / (SCALE * SCALE);
    }
}