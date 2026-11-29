package com.game.wave1.dungeon;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.game.config.StageDef;
import java.util.List;

/**
 * 日常副本配置（{@code shared-config/dungeon.json} 的形状，<b>内容线权威表 schema</b>）。
 *
 * <p>表是<b>扁平的 rows</b>：一行 = 一种副本（{@code type}）的一个难度档，9 行 =
 * EXP / COIN / EQUIP × 3 档。同一个 {@code type} 的行共用 {@code modeId}（11 / 12 / 13，
 * 见 {@link com.game.wave1.Wave1Mode}）与 {@code dailyCount}——每日次数按副本记，
 * 不按档记；体力 / 敌人 / 奖励则逐档不同。按 {@code type} 分组成"副本 + 档位"是服务端的事，
 * 见 {@link DungeonService}。
 *
 * <p>三种副本共用这一份流程，差异全在配置里（发什么、几次、多少体力），
 * 写成三份实现早晚会走偏：一种副本漏扣体力、另一种漏记次数。
 *
 * <p>敌人直接引用 role.json 的卡（与主线关卡同一套算法，见
 * {@link com.game.biz.LineupService#enemySide}），所以副本怪物和主线怪物只有
 * 一处数值真相。
 *
 * <p>奖励只写 {@code dropId} / {@code firstDropId}，奖励项由 {@code SharedConfig.dropItems}
 * 从 drop.json 解——与主线、任务、抽卡同一套口径。
 *
 * <p><b>{@code exp} 是可选字段</b>：权威表当前<b>没有</b>这一列，所以它默认 0 = 不发经验。
 * 服务端按"有就用、没有就点名报警"处理，不静默当成 0 蒙混过去——见
 * {@code doc/reports/2a-wave1-5-副本对齐.md} §三。
 *
 * <p>配置来源：{@code shared-config/dungeon.json} 优先，缺失时读 jar 内置的
 * provisional 表（见 {@link com.game.wave1.Wave1Config}）。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record DungeonDef(List<Row> rows) {

    /**
     * 归一化：配置里没写 rows 时给空列表。
     *
     * <p>放在构造器里而不是让每个调用点判 null：配置是外部输入，
     * 空表与缺字段在这里统一成"空"，业务代码就只需要判一次。
     */
    public DungeonDef {
        rows = rows == null ? List.of() : List.copyOf(rows);
    }

    /**
     * 权威表的一行：一种副本的一个难度档。
     *
     * @param id           行 id（101/102/103 = 经验三档，2xx 金币，3xx 装备）
     * @param type         副本类型：EXP / COIN / EQUIP（客户端按它做图标与文案）
     * @param nameTerm     档位名词条 id
     * @param descTerm     档位描述词条 id
     * @param unlockLevel  开放等级（内容线口径；服务端按玩家等级<b>拦截</b>，见 DungeonService）
     * @param stamina      每次挑战消耗的体力；失败不扣（与主线同一口径）
     * @param dailyCount   每日挑战次数上限；同 type 各档必须一致，按副本记
     * @param modeId       战斗模式 id（11/12/13），也进战报表与种子派生
     * @param maxRounds    回合上限；{@code <= 0} 时回落到 const.battle.max_rounds
     * @param enemyPower   内容线估的敌方战力（服务端另算真实战力下发，两值都给）
     * @param monsters     敌人（九宫格 slot + roleId + level），字段与 StageDef.Monster 同形
     * @param dropId       常规奖励（每次胜利都发），引用 drop.json；0 = 无
     * @param firstDropId  首通额外奖励，引用 drop.json；0 = 无（首通就只发常规那份）
     * @param exp          胜利时给玩家的经验；<b>可选字段</b>，表里没写 = 0 = 不发经验。
     *                     经验不走结算（结算只认货币与道具 id），走
     *                     {@code UPDATE player SET exp = exp + ?}
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Row(int id, String type, int nameTerm, int descTerm, int unlockLevel, int stamina,
                      int dailyCount, int modeId, int maxRounds, long enemyPower,
                      List<StageDef.Monster> monsters, int dropId, int firstDropId, long exp) {
        public Row {
            monsters = monsters == null ? List.of() : List.copyOf(monsters);
        }
    }
}
