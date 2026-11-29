package com.game.wave1.signin;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 签到配置（{@code shared-config/signin.json} 的形状，<b>内容线权威表 schema</b>）。
 *
 * <p>表是<b>扁平的 rows</b>：一行 = 一轮里的第 {@code day} 天（7 行 = 7 天一轮，
 * 第 7 天大奖），循环轮次无上限。表里没有 {@code cycleDays}——周期长度就是行数，
 * 第 N 次签到对应 {@code day = ((N-1) % 行数) + 1} 那一行。
 *
 * <p>奖励只写 {@code dropId}，由 {@code SharedConfig.dropItems} 从 drop.json 解。
 * {@code makeupCost} 是补签那一天消耗的 coin（补签的实现见
 * {@code com.game.wave1.signin.SigninService#makeup}）。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record SigninDef(List<Day> rows) {

    public SigninDef {
        rows = rows == null ? List.of() : List.copyOf(rows);
    }

    /**
     * 周期里的一天。
     *
     * @param day        周期第几天，从 1 开始
     * @param nameTerm   奖励名词条 id
     * @param dropId     当天的奖励，引用 drop.json
     * @param makeupCost 补签这一天消耗的 coin
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Day(int day, int nameTerm, int dropId, int makeupCost) {
    }
}
