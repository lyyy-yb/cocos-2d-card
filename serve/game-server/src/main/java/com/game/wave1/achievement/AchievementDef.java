package com.game.wave1.achievement;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 成就配置（{@code shared-config/achievement.json} 的形状，<b>内容线权威表 schema</b>）。
 *
 * <p>表是<b>扁平的 rows</b>，一行一条成就，一次性达成、一次性领奖。
 * 完成条件 {@code cond} 复用 {@code TaskDef.CONDS} 口径（现状类条件，不需要埋点）：
 * {@code LORD_LEVEL / POWER / CLEAR_STAGE / SWEEP / GACHA_DRAWS / LINEUP_SIZE / IDLE_CLAIM}，
 * 具体取值以表为准；进度怎么查见 {@link com.game.wave1.Wave1Progress}。
 *
 * <p>奖励只写 {@code dropId}，由 {@code SharedConfig.dropItems} 从 drop.json 解。
 * 名字 / 描述只有词条 id（{@code nameTerm / descTerm}），配置里不允许出现字面文案（铁律 8）。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record AchievementDef(List<Achievement> rows) {

    public AchievementDef {
        rows = rows == null ? List.of() : List.copyOf(rows);
    }

    /**
     * 一条成就。
     *
     * @param id        成就 id
     * @param nameTerm  名词条 id
     * @param descTerm  描述词条 id
     * @param category  分类：GROWTH / STAGE / GACHA / BATTLE / IDLE（客户端分组用）
     * @param cond      完成条件，见 {@link com.game.config.TaskDef#CONDS}
     * @param target    条件对象：{@code CLEAR_STAGE} 填关卡 id，其它条件填 0
     * @param goal      目标值
     * @param dropId    奖励，引用 drop.json
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Achievement(int id, int nameTerm, int descTerm, String category,
                              String cond, int target, long goal, int dropId) {
    }
}
