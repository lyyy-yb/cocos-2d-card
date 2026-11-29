package com.game.wave1.dungeon;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.game.config.DropDef;
import com.game.config.StageDef;
import java.util.List;

/**
 * 日常副本配置（dungeon.json 的形状）。
 *
 * <p>三种副本（经验 / 金币 / 装备）共用一张表，用 {@code modeId} 区分：
 * 2 = 经验、3 = 金币、4 = 装备（见 {@link com.game.wave1.Wave1Mode}）。
 * 三者唯一的差别是"发什么"（经验值 / 银两 / 装备道具）与每日次数、体力开销，
 * 流程完全一样——所以只写一份服务、靠配置区分。
 * 写成三份实现早晚会走偏：一种副本漏扣体力、另一种漏记次数，而玩家看到的
 * 只会是"这个副本的规矩怎么和别的副本不一样"。
 *
 * <p>敌人直接引用 role.json 的卡（与主线关卡同一套算法，见
 * {@link com.game.biz.LineupService#enemySide}），所以副本怪物和主线怪物只有
 * 一处数值真相：改怪物的等级 / 站位不用来回数值的来源。
 *
 * <p>配置来源：{@code shared-config/dungeon.json} 优先，缺失时读 jar 内置的
 * provisional 表（见 {@link com.game.wave1.Wave1Config}）。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record DungeonDef(List<Mode> modes) {

    /**
     * 归一化：配置里没写 modes 时给空列表。
     *
     * <p>放在构造器里而不是让每个调用点判 null：配置是外部输入，
     * 空表与缺字段在这里统一成"空"，业务代码就只需要判一次。
     */
    public DungeonDef {
        modes = modes == null ? List.of() : List.copyOf(modes);
    }

    /**
     * 一种日常副本。
     *
     * @param modeId      战斗模式 id（2/3/4），也进战报表与种子派生
     * @param key         业务键（EXP / GOLD / EQUIP），客户端按它做图标与文案
     * @param name        中文名，直接下发（客户端不查词表也能显示）
     * @param dailyLimit  每日挑战次数上限；{@code <= 0} 表示不限次
     * @param staminaCost 每次挑战消耗的体力；失败不扣（与主线同一口径）
     * @param maxRounds   回合上限；{@code <= 0} 时回落到 const.battle.max_rounds
     * @param levels      层列表（难度档），按配置顺序展示
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Mode(int modeId, String key, String name, int dailyLimit, int staminaCost,
                       int maxRounds, List<Level> levels) {
        public Mode {
            levels = levels == null ? List.of() : List.copyOf(levels);
        }
    }

    /**
     * 一层（难度档）。
     *
     * @param level       层号，从 1 开始
     * @param exp         胜利获得的玩家经验（不是结算资产，见 DungeonService 的说明）
     * @param rewards     常规奖励（每次胜利都发）
     * @param firstRewards 首通额外奖励；为空时首通按"额外再发一份常规奖励"处理
     * @param enemies     敌人（九宫格 slot + roleId + level）
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Level(int level, long exp, List<DropDef.Item> rewards,
                        List<DropDef.Item> firstRewards, List<StageDef.Monster> enemies) {
        public Level {
            rewards = rewards == null ? List.of() : List.copyOf(rewards);
            firstRewards = firstRewards == null ? List.of() : List.copyOf(firstRewards);
            enemies = enemies == null ? List.of() : List.copyOf(enemies);
        }
    }
}
