package com.game.sim;

import java.util.Collections;
import java.util.List;

/** 一场战斗的完整结果：事件流 + 胜负 + 校验和。 */
public final class BattleResult {

    public enum Outcome {
        /** 玩家方胜。 */
        WIN,
        /** 玩家方负。 */
        LOSE,
        /** 回合耗尽且血量持平。平局在挑战类关卡中按防守方胜处理，由调用方决定。 */
        DRAW
    }

    public final String battleId;
    public final long seed;
    public final String configVersion;
    public final Outcome outcome;
    public final int rounds;
    /** 逻辑总时长（毫秒），客户端按它播放动画节奏。 */
    public final long durationMs;
    public final List<BattleEvent> events;
    /** 事件序列哈希，客户端播放结束后重算比对。 */
    public final long checksum;

    public BattleResult(String battleId, long seed, String configVersion,
                        Outcome outcome, int rounds, long durationMs,
                        List<BattleEvent> events, long checksum) {
        this.battleId = battleId;
        this.seed = seed;
        this.configVersion = configVersion;
        this.outcome = outcome;
        this.rounds = rounds;
        this.durationMs = durationMs;
        this.events = Collections.unmodifiableList(events);
        this.checksum = checksum;
    }

    public boolean isWin() {
        return outcome == Outcome.WIN;
    }
}