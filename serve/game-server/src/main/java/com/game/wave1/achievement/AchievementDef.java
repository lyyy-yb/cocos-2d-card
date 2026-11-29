package com.game.wave1.achievement;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 成就配置（achievement.json）。
 *
 * <p>形状与 {@code dailytask.json} 一致：{@code id/name/type/target/rewards}。
 * {@code nameTerm} / {@code descTerm} 是给内容线用的可选词条 id
 * （provisional 表里的中文 {@code name} 只是占位）。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record AchievementDef(List<Achievement> achievements) {

    /** 一条成就。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Achievement(
            int id,
            String name,
            Integer nameTerm,
            Integer descTerm,
            String type,
            long target,
            List<Reward> rewards) {
    }

    /**
     * 一份奖励。
     *
     * @param key   资源 key，走 {@code ItemKeys} 口径
     * @param count 数量，必须为正
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Reward(String key, long count) {
    }
}
