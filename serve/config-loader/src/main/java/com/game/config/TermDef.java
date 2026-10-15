package com.game.config;

import java.util.Set;

/**
 * 词条定义（配置表 term.json 的一行）。
 *
 * <p>文案单独成表的理由不是"整洁"，而是三条硬需求（04 §2.1）：
 * 三国题材文案要考据、要区分正史与演义，写错了要改表；
 * 出图鉴要出处、要分语言；
 * 文案和数值混在一张表里，改一句台词要动数值表，review 时互相干扰。
 *
 * <p>配套约束：<b>数值表里不允许出现任何字面量文案</b>，只能写 {@code *Term} 词条 id。
 * 这条由 {@link ConfigValidator} 强制（扫描所有字符串字段里的中日韩字符），
 * 不靠人记。
 *
 * @param zh   简体中文正文
 * @param exZh 扩展中文（异体、繁体、评书说法等；没有就留空串，不要填 null）
 */
public record TermDef(
        int id,
        String zh,
        String exZh,
        String type) {

    /** 词条类型。新增类型要同时更新导出脚本与客户端的图标/样式映射。 */
    public static final Set<String> TYPES = Set.of(
            "NAME", "SKILL_NAME", "SKILL_DESC", "BUFF_NAME", "BUFF_DESC", "BIO",
            "CHAPTER_NAME", "STAGE_NAME", "PLOT", "GACHA_NAME", "TASK_DESC",
            "FEATURE_NAME", "GUIDE_DESC");

    /** 剧情对白：一行一句，格式「说话人：台词」（全角冒号）。客户端按这个格式逐句播放。 */
    public static final int PLOT_MAX_LINES = 8;
    public static final int PLOT_MAX_SPEAKER = 6;
    public static final int PLOT_MAX_LINE_CHARS = 40;
    /** 任务描述上限：关卡页任务条一行放得下（模拟器上 22 字的描述直接溢出了面板）。 */
    public static final int TASK_DESC_MAX_CHARS = 16;

    /** 显示文本。exZh 有值时用它（异体优先），否则回退 zh。 */
    public String text() {
        return (exZh == null || exZh.isBlank()) ? zh : exZh;
    }
}
