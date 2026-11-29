package com.game.wave1.exp;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.ConfigValidationException;
import com.game.config.SharedConfig;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * 玩家等级经验曲线（权威公式来自内容线契约 {@code doc/contracts/wave2b-content-gaps.md} §2）。
 *
 * <p><b>公式</b>（L = 当前等级，升到 L+1 需要的经验）：
 * <pre>
 * expToNext(L) = player.exp_base
 *              + player.exp_step × (L − 1)
 *              + floor(player.exp_quad_pct × (L − 1)² / 10000)
 * </pre>
 *
 * <p>四个常量只从 {@code shared-config/const.json} 读（{@link SharedConfig#requireConst}），
 * <b>不写死</b>：内容线改升级节奏或满级上限时服务端自动跟上。
 * 写死就会出现「表里改了、线上没变」——而等级是玩家直接看得见的东西，
 * 这种错玩家当天就会发现，排查成本极高。
 *
 * <p><b>缺 key 直接炸，不按 0 算</b>：{@code requireConst} 对缺失的 key 抛
 * {@link ConfigValidationException}，本类在<b>构造期</b>读常量（Spring 启动即建 bean），
 * 所以 {@code const.json} 少配 {@code player.exp_base} 这类 key 时<b>应用起不来</b>。
 * 若按 0 兜底，表现是所有人的经验条永远不动，线上根本看不出来是配置问题。
 *
 * <p><b>锚点</b>（内容线给的自测值，本类必须复现得一模一样）：
 * 1→2 = 200；40→41 = 1415；1→40 累计 = 30582；1→100 累计 = 174841；99→100 = 3428。
 */
@Profile("!local")
@Component
public class ExpCurve {

    /** 1→2 级所需经验（曲线截距）。 */
    public static final String KEY_EXP_BASE = "player.exp_base";

    /** 曲线线性步长。 */
    public static final String KEY_EXP_STEP = "player.exp_step";

    /** 曲线二次项系数（万分比，300 = 0.03）。 */
    public static final String KEY_EXP_QUAD_PCT = "player.exp_quad_pct";

    /** 玩家等级上限（到 99→100 为止，满级不再吃经验）。 */
    public static final String KEY_MAX_LEVEL = "player.max_level";

    /** 二次项的万分比基数：{@code quad_pct × (L−1)²} 按它折算成整数经验。 */
    private static final long QUAD_SCALE = 10_000L;

    /**
     * 等级上限的防御性天花板。
     *
     * <p>配置写错成 {@code 1000000} 时升级循环会跑一百万圈——配置错误要报错，不该变成 CPU 尖峰。
     */
    private static final int MAX_LEVEL_HARD_CAP = 10_000;

    private final long base;
    private final long step;
    private final long quadPct;
    private final int maxLevel;

    /**
     * 累计表：{@code cumulative[L]} = 从 1 级（0 经验）升到 L 级所需的<b>总</b>经验。
     *
     * <p>构造期一次算好：升级时要反复问「离满级还差多少」，每次重算 O(等级) 纯属浪费。
     */
    private final long[] cumulative;

    /**
     * 从权威表读常量建曲线。
     *
     * <p>常量缺失 / 非法都在这里炸（构造期 = Spring 启动期）：
     * 「配置漏了一个常量」如果被默认值兜住，上线后表现为某个旋钮怎么调都不动，
     * 比启动失败难查一百倍（与 {@code SharedConfig#requireConst} 同一个理由）。
     *
     * @param config 共享配置（const.json）
     */
    public ExpCurve(SharedConfig config) {
        this.base = config.requireConst(KEY_EXP_BASE);
        this.step = config.requireConst(KEY_EXP_STEP);
        this.quadPct = config.requireConst(KEY_EXP_QUAD_PCT);
        this.maxLevel = readMaxLevel(config);
        validateConstants();
        this.cumulative = buildCumulative();
    }

    /** 等级上限：用 requireConst 而不是 requireConstInt——不跟表里的 type 声明耦合（long 也认）。 */
    private int readMaxLevel(SharedConfig config) {
        long v = config.requireConst(KEY_MAX_LEVEL);
        if (v > Integer.MAX_VALUE) {
            throw new ConfigValidationException("常量 " + KEY_MAX_LEVEL + " 过大：" + v);
        }
        return (int) v;
    }

    /** 常量本身的合法性：负数 / 零会让曲线没有意义，必须在启动期就报错。 */
    private void validateConstants() {
        if (base <= 0) {
            throw new ConfigValidationException("常量 " + KEY_EXP_BASE + " 必须为正数，实际 " + base);
        }
        if (step < 0) {
            throw new ConfigValidationException("常量 " + KEY_EXP_STEP + " 不能为负，实际 " + step);
        }
        if (quadPct < 0) {
            throw new ConfigValidationException("常量 " + KEY_EXP_QUAD_PCT + " 不能为负，实际 " + quadPct);
        }
        if (maxLevel < 2) {
            throw new ConfigValidationException("常量 " + KEY_MAX_LEVEL + " 至少为 2（1→2 级要有一档经验），实际 " + maxLevel);
        }
        if (maxLevel > MAX_LEVEL_HARD_CAP) {
            throw new ConfigValidationException("常量 " + KEY_MAX_LEVEL + " 超过防御性上限 " + MAX_LEVEL_HARD_CAP
                    + "，实际 " + maxLevel + "（多半是把 100 写成了 100000）");
        }
    }

    /** 预计算累计表：{@code cumulative[L+1] = cumulative[L] + expToNext(L)}。 */
    private long[] buildCumulative() {
        long[] c = new long[maxLevel + 1];
        c[1] = 0L;
        for (int l = 1; l < maxLevel; l++) {
            c[l + 1] = Math.addExact(c[l], computeExpToNext(l));
        }
        return c;
    }

    /**
     * 从当前等级升到下一级需要的经验。
     *
     * <p><b>越界行为</b>（写清楚是为了让调用方不用猜）：
     * <ul>
     *   <li>{@code level < 1} → 抛 {@link BizException}（非法等级，是调用方的 bug）；</li>
     *   <li>{@code level == maxLevel} → 返回 <b>0</b>，不抛异常：满级没有「下一档」，
     *       「还差多少经验」在满级时的自然答案就是 0（客户端据此显示「已满级」）；</li>
     *   <li>{@code level > maxLevel} → 抛 {@link BizException}（越界，说明调用方算错了，
     *       按上限截断会把 bug 藏起来）。</li>
     * </ul>
     *
     * @param level 当前等级（1 起）
     * @return 升到下一级所需经验
     */
    public long expToNext(int level) {
        if (level < 1) {
            throw new BizException(ErrorCode.PARAM_INVALID, "等级非法：" + level + "（最小 1）");
        }
        if (level == maxLevel) {
            return 0L;
        }
        if (level > maxLevel) {
            throw new BizException(ErrorCode.PARAM_INVALID, "等级越界：" + level + "（上限 " + maxLevel + "）");
        }
        return computeExpToNext(level);
    }

    /**
     * 从 1 级（0 经验）升到 {@code level} 级所需的<b>总</b>经验。
     *
     * <p>与 {@link #expToNext} 同样的越界口径：{@code level < 1} 与 {@code level > maxLevel} 抛
     * {@link BizException}；{@code level == 1} 返回 0（起点没有累计）。
     *
     * @param level 目标等级（1 起）
     * @return 累计经验
     */
    public long totalExpTo(int level) {
        if (level < 1) {
            throw new BizException(ErrorCode.PARAM_INVALID, "等级非法：" + level + "（最小 1）");
        }
        if (level > maxLevel) {
            throw new BizException(ErrorCode.PARAM_INVALID, "等级越界：" + level + "（上限 " + maxLevel + "）");
        }
        return cumulative[level];
    }

    /** 玩家等级上限（{@code player.max_level}）。 */
    public int maxLevel() {
        return maxLevel;
    }

    /** 曲线的原始公式（不含越界判断，构造期与运行期共用一份实现，避免两处算成两套）。 */
    private long computeExpToNext(int level) {
        long k = level - 1L;
        long quad;
        try {
            quad = Math.floorDiv(Math.multiplyExact(quadPct, Math.multiplyExact(k, k)), QUAD_SCALE);
        } catch (ArithmeticException e) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "经验曲线常量过大，算出溢出（level=" + level + "）");
        }
        try {
            return Math.addExact(Math.addExact(base, Math.multiplyExact(step, k)), quad);
        } catch (ArithmeticException e) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "经验曲线常量过大，算出溢出（level=" + level + "）");
        }
    }
}
