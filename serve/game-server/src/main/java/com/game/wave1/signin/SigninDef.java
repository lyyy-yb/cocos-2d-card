package com.game.wave1.signin;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 签到配置（signin.json）。
 *
 * <p>{@code cycleDays} 是一轮签到的周期长度（7 天），{@code days} 是周期内每天的奖励档位。
 * 档位按 {@code day} 字段匹配，第 N 次签到对应 {@code day = ((N-1) % cycleDays) + 1} 那一档。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SigninDef(int cycleDays, List<Day> days) {

    /**
     * 周期内的一天。
     *
     * @param day     周期第几天，从 1 开始
     * @param rewards 当天的奖励
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Day(int day, List<Reward> rewards) {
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
