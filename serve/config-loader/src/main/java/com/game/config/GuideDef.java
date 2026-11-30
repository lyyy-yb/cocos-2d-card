package com.game.config;

import java.util.Set;

/**
 * 功能开放与引导（配置表 guide.json 的一行，00 §3.3「功能按章节逐个开放，每次开放都有引导」）。
 *
 * <p>一行 = 一个功能：通关 {@code stageId} 后开放，开放时弹一次引导（名字 + 说明 + 跳转到 {@code tab}）；
 * 没开放时客户端用同一行做预告（"通关「X」后开放"）。{@code stageId = 0} 表示一开始就开放（如开场引导）。
 *
 * <p><b>开放与否只由服务端判定</b>：各业务入口调 GuideService#requireOpen，客户端藏按钮只是体验，不是防线。
 *
 * @param feature 功能码，见 {@link #FEATURES}；业务代码按这个码查开放状态
 * @param tab     引导"前往"跳到的大厅页签，见 {@link #TABS}
 */
public record GuideDef(
        int id,
        int order,
        String feature,
        int stageId,
        int nameTerm,
        int descTerm,
        String tab) {

    public static final String INTRO = "INTRO";
    public static final String IDLE = "IDLE";
    public static final String UPGRADE = "UPGRADE";
    public static final String GACHA = "GACHA";
    public static final String SWEEP = "SWEEP";
    public static final String QUICK_IDLE = "QUICK_IDLE";
    /** 波 5：聊天功能开放码。 */
    public static final String CHAT = "CHAT";
    /** 波 5：好友功能开放码。 */
    public static final String FRIEND = "FRIEND";

    public static final Set<String> FEATURES = Set.of(INTRO, IDLE, UPGRADE, GACHA, SWEEP, QUICK_IDLE,
            CHAT, FRIEND);

    /** 与客户端大厅页签码一致（LobbyScreen TABS）。 */
    public static final Set<String> TABS = Set.of("hero", "formation", "bag", "stage", "shop");

    /** 引导说明上限：弹窗一屏两行放得下。 */
    public static final int DESC_MAX_CHARS = 40;
}
