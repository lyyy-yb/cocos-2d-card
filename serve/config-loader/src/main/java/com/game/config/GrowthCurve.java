package com.game.config;

import java.math.BigInteger;

/**
 * 等级成长曲线（02 §2.5）：{@code 属性(lv) = base × (1 + k × (lv−1)^p)}，p = {@code exp_num / exp_den}。
 *
 * <p><b>为什么不是线性</b>：原来的 {@code base + growth × (lv−1)} 太平（1→60 级生命只 +30%），
 * 升级几乎不改变战局，卡关墙附近的胜负全看暴击运气。幂次曲线前期平缓、后期变陡，
 * 让「升 10 级」在墙前是看得见的变化，又不至于让 1 级时的数值失去意义。
 *
 * <p><b>为什么用 (lv−1) 而不是 lv</b>：这样 1 级属性恰好等于 role 表里的 {@code base}，
 * 配表时看到的数就是新卡上阵时的数；文档里的 {@code lv^1.35} 是同一条曲线平移一级。
 *
 * <p><b>确定性</b>：战斗与战力不允许出现浮点（铁律）。这里把 {@code (lv−1)^p} 用
 * BigInteger 整数开 den 次方算成万分比整数表：{@code floor((n^num × S^den)^(1/den))}，
 * 任何平台、任何语言照同一算法都得到同一张表。表在加载时一次算完，查表是 O(1)。
 *
 * <p><b>k 按属性分开、全局一份</b>：旧 role 表里每张卡的 growth/base 比例几乎一致
 * （武将生命 ≈0.5%/级、攻击 ≈1.4%/级……），逐卡填 growth 只是在复制同一个比例，
 * 还多了一个配错的口子。所以 k 收进 const 表，各卡差异只体现在 base。
 */
public final class GrowthCurve {

    /** 万分比基数：k 与幂表都按它缩放。 */
    static final long SCALE = 10000L;

    private final long kHp;
    private final long kAtk;
    private final long kPdef;
    private final long kMdef;
    private final long kSpd;
    /** pow[lv] = floor(SCALE × (lv−1)^p)，下标 1..maxLevel。 */
    private final long[] pow;

    GrowthCurve(long kHp, long kAtk, long kPdef, long kMdef, long kSpd,
                int expNum, int expDen, int maxLevel) {
        if (expNum <= 0 || expDen <= 0 || maxLevel <= 0) {
            throw new IllegalArgumentException("成长曲线参数必须为正：exp=" + expNum + "/" + expDen
                    + " maxLevel=" + maxLevel);
        }
        this.kHp = kHp;
        this.kAtk = kAtk;
        this.kPdef = kPdef;
        this.kMdef = kMdef;
        this.kSpd = kSpd;
        this.pow = new long[maxLevel + 1];
        BigInteger scaleDen = BigInteger.valueOf(SCALE).pow(expDen);
        for (int lv = 1; lv <= maxLevel; lv++) {
            BigInteger radicand = BigInteger.valueOf(lv - 1L).pow(expNum).multiply(scaleDen);
            pow[lv] = nthRoot(radicand, expDen).longValueExact();
        }
    }

    /** 从 const 表构造；缺 key 直接抛（启动失败，不降级）。 */
    public static GrowthCurve from(SharedConfig cfg) {
        return new GrowthCurve(
                cfg.requireConst("growth.k_hp"), cfg.requireConst("growth.k_atk"),
                cfg.requireConst("growth.k_pdef"), cfg.requireConst("growth.k_mdef"),
                cfg.requireConst("growth.k_spd"),
                cfg.requireConstInt("growth.exp_num"), cfg.requireConstInt("growth.exp_den"),
                cfg.requireConstInt("card.max_level"));
    }

    public int maxLevel() {
        return pow.length - 1;
    }

    /** {@code SCALE × (lv−1)^p}，给文档 / 工具打印曲线用。 */
    public long powAt(int level) {
        checkLevel(level);
        return pow[level];
    }

    public RoleDef.Stats statsAt(RoleDef.Stats base, int level) {
        checkLevel(level);
        long p = pow[level];
        return new RoleDef.Stats(
                grow(base.hp(), kHp, p),
                grow(base.atk(), kAtk, p),
                grow(base.pdef(), kPdef, p),
                grow(base.mdef(), kMdef, p),
                grow(base.spd(), kSpd, p));
    }

    /** base + base × k × pow / SCALE²。溢出直接抛：校验器会在启动时用满级把它跑一遍。 */
    private static long grow(long base, long k, long p) {
        return base + Math.multiplyExact(Math.multiplyExact(base, k), p) / (SCALE * SCALE);
    }

    private void checkLevel(int level) {
        if (level < 1 || level >= pow.length) {
            throw new IllegalArgumentException("等级越界：" + level + "（1~" + maxLevel() + "）");
        }
    }

    /** floor(x^(1/n))，整数二分。 */
    static BigInteger nthRoot(BigInteger x, int n) {
        if (x.signum() == 0) {
            return BigInteger.ZERO;
        }
        BigInteger lo = BigInteger.ZERO;
        BigInteger hi = BigInteger.ONE.shiftLeft(x.bitLength() / n + 1);
        while (lo.compareTo(hi) < 0) {
            BigInteger mid = lo.add(hi).add(BigInteger.ONE).shiftRight(1);
            if (mid.pow(n).compareTo(x) <= 0) {
                lo = mid;
            } else {
                hi = mid.subtract(BigInteger.ONE);
            }
        }
        return lo;
    }
}
