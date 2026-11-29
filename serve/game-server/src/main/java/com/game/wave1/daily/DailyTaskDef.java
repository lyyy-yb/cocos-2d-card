package com.game.wave1.daily;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 每日任务配置（{@code shared-config/daily-task.json} 的形状，<b>内容线权威表 schema</b>）。
 *
 * <p>表是<b>扁平的 rows</b>：一行一条任务，每天 05:00 重置。{@code cond} 复用
 * {@code TaskDef.CONDS} 口径（现状类条件，不需要埋点），进度怎么查见
 * {@link com.game.wave1.Wave1Progress}。
 *
 * <p><b>为什么 cond 用字符串而不是枚举</b>：这张表的作者是内容线。
 * 他们把 {@code IDLE_CLAIM} 写成 {@code IDLE} 时，报错必须直接说「这个条件不认识」，
 * 而不是让 Jackson 在反序列化阶段抛一个跟业务无关的栈。
 * 真正解析的地方在 {@code Wave1Progress}。
 *
 * <p>奖励只写 {@code dropId}，由 {@code SharedConfig.dropItems} 从 drop.json 解；
 * 文案只有词条 id（{@code descTerm}），配置里不允许出现字面文案（铁律 8）。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record DailyTaskDef(List<Task> rows) {

    public DailyTaskDef {
        rows = rows == null ? List.of() : List.copyOf(rows);
    }

    /**
     * 一条每日任务。
     *
     * @param id       任务 id
     * @param descTerm 描述词条 id
     * @param cond     完成条件，见 {@link com.game.config.TaskDef#CONDS}
     * @param target   条件对象：{@code CLEAR_STAGE} 填关卡 id，其它条件填 0
     * @param goal     当日累计目标
     * @param activity 完成后获得的活跃度（宝箱档位见 activity-box.json，本工作包不接）
     * @param dropId   奖励，引用 drop.json
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Task(int id, int descTerm, String cond, int target, long goal, int activity, int dropId) {
    }
}
