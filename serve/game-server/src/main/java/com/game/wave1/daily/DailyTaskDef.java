package com.game.wave1.daily;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 每日任务配置（dailytask.json）。
 *
 * <p><b>为什么 type 用字符串而不是枚举</b>：这张表的作者是内容线。
 * 他们把 SIGNIN 写成 SIGN_IN 时，报错必须直接说「这个类型不认识」，
 * 而不是让 Jackson 在反序列化阶段抛一个跟业务无关的栈。
 * 真正解析成枚举的地方在 {@code DailyTaskService}。
 *
 * <p><b>为什么有 nameTerm / descTerm 两个可选字段</b>：项目铁律是
 * 「数值表里不允许出现字面文案，只能写词条 id」。provisional 表里的 {@code name}
 * 只是占位（中文直接写在配置里），内容线出 shared-config/dailytask.json 时
 * 应当改写词条 id。这两个字段是给内容线留的接口，服务端两个都支持。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record DailyTaskDef(List<Task> tasks) {

    /** 一条每日任务。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Task(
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
     * @param key   资源 key，走 {@code ItemKeys} 口径（coin/silver/stamina/diamond 或道具 id）
     * @param count 数量，必须为正
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Reward(String key, long count) {
    }
}
