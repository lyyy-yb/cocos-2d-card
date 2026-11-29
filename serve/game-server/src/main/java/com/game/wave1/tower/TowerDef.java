package com.game.wave1.tower;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.game.config.DropDef;
import com.game.config.StageDef;
import java.util.List;

/**
 * 试炼塔配置（tower.json 的一行）。
 *
 * <p><b>层数来源只有两条路</b>：显式 {@code floors} 里列出的层按配置走；
 * 没列出的层按 {@code pattern} 的公式推导（槽位、角色、等级、银两各有一条线性公式）。
 * 做成这样而不是手写 100 条，是为了让内容线改难度时只改一个公式——
 * 100 行手写数值里改错一行，谁也看不出来，而玩家会在那一层莫名卡住。
 *
 * <p>数值口径全部在这里声明，服务端不内置任何「层数上限 100」之类的常量：
 * 数值归内容线，服务端只消费（与 Wave1Config 的两层来源是同一件事）。
 *
 * @param maxFloor          塔的总层数（当前 provisional 表为 100）
 * @param dailyAttemptLimit 每日挑战次数上限
 * @param maxRounds         每场战斗的回合上限
 * @param teamSize          我方上场人数上限；null = 取默认（{@code formation.max_warriors} 同口径的 5）
 * @param enemySize         敌方上场人数上限；null = 取该层实际敌人个数
 * @param floors            显式层表；null / 空 = 全部层都走 pattern 推导
 * @param pattern           兜底公式；null = 只能玩显式层
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record TowerDef(
        int maxFloor,
        int dailyAttemptLimit,
        int maxRounds,
        Integer teamSize,
        Integer enemySize,
        List<Floor> floors,
        Pattern pattern) {

    /**
     * 显式的一层。
     *
     * @param floor   层号，从 1 开始
     * @param rewards 通关奖励；空 = 这一层不发奖
     * @param enemies 敌人（槽位 + 角色 + 等级）；空 = 这一层没有敌人
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Floor(int floor, List<DropDef.Item> rewards, List<StageDef.Monster> enemies) {
    }

    /**
     * 兜底公式：没显式列出的层按它推导。
     *
     * <p>推导口径（服务端与内容线必须一致，否则玩家看到的层数和打的层数对不上）：
     * <ul>
     *   <li>敌人槽位取 {@code enemySlots}，第 i 个槽位配 {@code roleIds} 的第 (i mod 角色数) 个角色；</li>
     *   <li>敌人等级 = {@code baseLevel} + (层号 − 1) × {@code levelStep}；</li>
     *   <li>银两 = {@code rewardSilverBase} + (层号 − 1) × {@code rewardSilverStep}。</li>
     * </ul>
     *
     * @param enemySlots        敌方槽位
     * @param roleIds           敌方角色池，按顺序取用
     * @param baseLevel         起始等级
     * @param levelStep         每层等级增量
     * @param rewardSilverBase  起始银两
     * @param rewardSilverStep  每层银两增量
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Pattern(List<Integer> enemySlots, List<Integer> roleIds, int baseLevel, int levelStep,
                          long rewardSilverBase, long rewardSilverStep) {
    }
}
