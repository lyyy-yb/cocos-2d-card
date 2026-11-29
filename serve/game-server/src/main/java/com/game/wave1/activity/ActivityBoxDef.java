package com.game.wave1.activity;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 活跃度宝箱配置（{@code shared-config/activity-box.json} 的形状，<b>内容线权威表 schema</b>）。
 *
 * <p>表是<b>扁平的 rows</b>：一行一档，{@code activity} 是这一档的活跃度门槛。
 * 表注释写明「每日 05:00 随任务重置」「每档每日限领 1 次」「总活跃度上限 120（10 条任务全做）」。
 *
 * <p>奖励只写 {@code dropId}，由 {@code SharedConfig.dropItems} 从 drop.json 解；
 * 文案只有词条 id（{@code nameTerm}），配置里不允许出现字面文案（铁律 8）。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record ActivityBoxDef(List<Box> rows) {

    public ActivityBoxDef {
        rows = rows == null ? List.of() : List.copyOf(rows);
    }

    /**
     * 一档宝箱。
     *
     * @param id       宝箱档位 id
     * @param nameTerm 名称词条 id
     * @param activity 领取门槛（玩家当日活跃度达到该值才可领）
     * @param dropId   奖励，引用 drop.json
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Box(int id, int nameTerm, int activity, int dropId) {
    }
}
