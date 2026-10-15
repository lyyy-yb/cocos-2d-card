package com.game.sim;

/**
 * 确定性随机数（xorshift64*）。
 *
 * <p>架构铁律：战斗模拟器内禁止出现 {@code Math.random()}、{@code ThreadLocalRandom}
 * 或任何以时间为种子的随机源。任何一次随机都必须来自本类，且种子必须来自外部传入，
 * 否则「同 seed 必同结果」这条保证就不成立。
 *
 * <p>本类不是线程安全的：一个实例只服务于一场战斗，禁止跨线程共享。
 */
public final class DeterministicRandom {

    private long state;

    public DeterministicRandom(long seed) {
        // xorshift 的状态不能为 0，否则输出恒为 0。
        this.state = (seed == 0L) ? 0x9E3779B97F4A7C15L : seed;
    }

    /** 下一个 64 位随机值。 */
    public long nextLong() {
        long x = state;
        x ^= x >>> 12;
        x ^= x << 25;
        x ^= x >>> 27;
        state = x;
        return x * 0x2545F4914F6CDD1DL;
    }

    /**
     * 返回 [0, bound) 区间内的值。
     *
     * <p>取无符号余数而不是 {@code (int)(nextLong() % bound)}：后者在负数上会返回负值，
     * 且不同取模行为对结果的直觉预期不一致。
     */
    public int nextInt(int bound) {
        if (bound <= 0) {
            throw new IllegalArgumentException("bound must be positive, got " + bound);
        }
        return (int) Long.remainderUnsigned(nextLong() >>> 1, (long) bound);
    }

    /** 返回 [min, max] 闭区间内的值，用于伤害浮动这类需要闭区间的场景。 */
    public int nextIntInclusive(int min, int max) {
        if (max < min) {
            throw new IllegalArgumentException("max(" + max + ") < min(" + min + ")");
        }
        return min + nextInt(max - min + 1);
    }

    /** 概率判定：pct 为万分比。true 概率为 pct / 10000。 */
    public boolean hit(long pct) {
        return nextInt(10000) < pct;
    }

    /**
     * 由若干业务因子派生出稳定的战斗种子。
     *
     * <p>把玩家、场次、配置版本、阵容快照都揉进种子，好处是：
     * 任何一个变了，这场战斗的随机序列就整体不同，不会出现「换了阵容但暴击序列完全一样」
     * 这种看起来像作弊的巧合。
     */
    public static long deriveSeed(long... factors) {
        long h = 0xCBF29CE484222325L;
        for (long f : factors) {
            h ^= f + 0x9E3779B97F4A7C15L + (h << 6) + (h >>> 2);
        }
        return h == 0L ? 0x9E3779B97F4A7C15L : h;
    }
}