package com.game.sim;

import java.util.Collections;
import java.util.List;

/**
 * 战斗模式（v2）。
 *
 * <p>同一个引擎要跑主线、扫荡、试炼塔、世界 Boss，差别在「怎么算赢、允不允许什么、
 * 要不要能量条、要不要天平」。把这些差异收进一个模式对象，引擎里就没有
 * 「如果是世界 Boss 就……」这种分支。
 *
 * <p>设计来源：doc/10-战斗引擎扩展设计.md §7。
 *
 * <p><b>兼容模式是硬要求</b>：{@link #compat} 的行为必须与 v1 逐位一致，
 * 旧 46 条技能在兼容模式下算出的 checksum 与 v1 基线相同。
 */
public final class BattleMode {

    // ---- 胜负规则
    /** 一方全灭即结束。 */
    public static final String WIN_ANNIHILATE = "ANNIHILATE";
    /** 撑满回合数即结束。 */
    public static final String WIN_SURVIVE_ROUNDS = "SURVIVE_ROUNDS";
    /** 按造成伤害排名。 */
    public static final String WIN_DAMAGE_RANK = "DAMAGE_RANK";

    public static final List<String> WIN_RULES = List.of(
            WIN_ANNIHILATE, WIN_SURVIVE_ROUNDS, WIN_DAMAGE_RANK);

    public final int modeId;
    public final int maxRounds;
    public final int teamSize;
    public final int enemySize;
    /** 是否允许替补上阵（ALTERNATE 效果）。 */
    public final boolean allowAlternate;
    /** 是否启用能量条。false 时 energyCost 必须全 0（装配期校验）。 */
    public final boolean allowEnergy;
    /** 是否启用助战位（神兵 / 神龙 / 美人）。 */
    public final boolean allowAssist;
    /** 胜负规则，见 {@link #WIN_RULES}。 */
    public final String winRule;
    /** 平局是否判防守方胜。 */
    public final boolean drawWinnerIsDefender;
    /** 剩余血量百分比差小于此值判平；0 = 必须完全相等。 */
    public final long drawMargin;
    /** 天平模式起始回合；0 = 不启用。 */
    public final int balanceStartRound;
    /** 天平模式每回合伤害加成，万分比。 */
    public final long balancePctPerRound;
    /** 开场环境 buff。 */
    public final List<Integer> entryBuffs;
    /** Boss 阶段切换。 */
    public final List<BossPhase> bossPhases;

    /** Boss 阶段：血量降到某个比例时挂一个入场 buff。 */
    public static final class BossPhase {
        public final long hpPctBelow;
        public final int entryBuff;

        public BossPhase(long hpPctBelow, int entryBuff) {
            this.hpPctBelow = hpPctBelow;
            this.entryBuff = entryBuff;
        }
    }

    @SuppressWarnings("checkstyle:ParameterNumber")
    public BattleMode(int modeId, int maxRounds, int teamSize, int enemySize,
                      boolean allowAlternate, boolean allowEnergy, boolean allowAssist,
                      String winRule, boolean drawWinnerIsDefender, long drawMargin,
                      int balanceStartRound, long balancePctPerRound,
                      List<Integer> entryBuffs, List<BossPhase> bossPhases) {
        this.modeId = modeId;
        this.maxRounds = maxRounds;
        this.teamSize = teamSize;
        this.enemySize = enemySize;
        this.allowAlternate = allowAlternate;
        this.allowEnergy = allowEnergy;
        this.allowAssist = allowAssist;
        this.winRule = winRule;
        this.drawWinnerIsDefender = drawWinnerIsDefender;
        this.drawMargin = drawMargin;
        this.balanceStartRound = balanceStartRound;
        this.balancePctPerRound = balancePctPerRound;
        this.entryBuffs = Collections.unmodifiableList(entryBuffs);
        this.bossPhases = Collections.unmodifiableList(bossPhases);
    }

    /**
     * 兼容模式：行为与 v1 完全一致。
     *
     * <p>无能量条、无替补、无助战、无天平、无入场 buff、无 Boss 阶段，
     * 胜负规则就是「一方全灭」，平局按剩余血量精确比较。
     */
    public static BattleMode compat(int maxRounds, boolean drawWinnerIsDefender, long drawMargin) {
        return new BattleMode(0, maxRounds, 6, 6,
                false, false, false,
                WIN_ANNIHILATE, drawWinnerIsDefender, drawMargin,
                0, 0L, List.of(), List.of());
    }
}
