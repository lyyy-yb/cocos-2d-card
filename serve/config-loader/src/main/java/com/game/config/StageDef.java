package com.game.config;

import java.util.List;

/**
 * 关卡（配置表 stage.json 的一行）。
 *
 * <p>怪物直接引用 {@code role.json} 的卡（按 {@code level} 取属性、带原卡 4 技能）：
 * 怪物不另开数值表，"关卡难度"只由站位、等级与阵容组合决定，
 * 调难度时改的是这里的 level 与 slot，而不是另一套怪物属性（铁律 2）。
 *
 * @param order          章内顺序，从 1 开始且不重复
 * @param plotBefore     关前对白词条（PLOT 类型）；0 = 无对白
 * @param plotAfter      关后对白词条；0 = 无对白
 * @param stamina        胜利时扣的体力（失败不扣，00 §3.1 "失败不扣资源"）
 *                       （推荐战力不在这里：由服务端按怪物现算 = 敌方战力，见 BattleService#stageList）
 * @param maxRounds      回合上限；不超过 {@code const.battle.max_rounds}
 * @param wall           <b>这一关是不是验收墙</b>（守关关卡）。
 *                       为什么由配置声明、而不是「偶数章末关」那种公式推导：内容线的第 3 道墙
 *                       定在 703（第 7 章 = 奇数章）、第 4 道墙定在 1003（第 10 章），公式推不出
 *                       这两道墙；硬推出来的 603/803 是错的关卡，而且错得静悄悄——墙照样推得
 *                       出来，只是推出来的不是那一关。一行都没声明时按旧公式回退，
 *                       保证 203/403 不因服务端先改表结构而漂移。
 * @param firstDropId    首通奖励 drop id；0 = 无
 * @param dropId         每次通关奖励 drop id；0 = 无（扫荡发的也是这一份 × 次数）
 * @param idleDropId     挂机收益：<b>每小时</b>的产出（drop 的 count 即每小时数量）。
 *                       挂机按"推到的最远一关"计，所以推关本身就在提高挂机收入；0 = 本关不产挂机收益
 */
public record StageDef(
        int id,
        int chapterId,
        int order,
        int nameTerm,
        int plotBefore,
        int plotAfter,
        int stamina,
        int maxRounds,
        int firstDropId,
        int dropId,
        int idleDropId,
        boolean wall,
        List<Monster> monsters) {

    /** 无对白 / 无掉落的占位值。 */
    public static final int NONE = 0;

    /** 一个怪物：九宫格 slot + 引用的卡 + 等级。 */
    public record Monster(int slot, int roleId, int level) {
    }
}
