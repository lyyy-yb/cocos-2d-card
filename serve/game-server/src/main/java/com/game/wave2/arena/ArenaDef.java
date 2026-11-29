package com.game.wave2.arena;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 擂台配置（{@code shared-config/arena.json} 的一行，形状照契约 §1.3）。
 *
 * <p><b>这张表是内容线的，也是唯一一份</b>：数值（赛季天数、每日次数、匹配档、积分、
 * 奖励、机器人阶梯）全在表里，服务端只消费。jar 内<b>不再</b>打包 provisional 副本——
 * 两份表并存就是两份真相（收口决定，见 {@link ArenaConfig}）。
 *
 * <p>契约 §1.3 的示例行（数字已被内容线更新为权威表的值）：
 * <pre>{@code
 * {"id":1,"nameTerm":18501,"seasonDays":7,"dailyCount":5,
 *  "matchRangePct":30,"winScore":10,"loseScore":-2,
 *  "winDropId":9801,"loseDropId":9802,"seasonRewardDropIds":[9810,9811,9812],
 *  "botPowerBase":100000,"botPowerStep":20000,"botCount":20,"modeId":41}
 * }</pre>
 *
 * @param id                 配置行 id（当前只有 1 行）
 * @param nameTerm           擂台名字条 id
 * @param seasonDays         赛季天数（赛季按这个长度滚动，见 {@code ArenaSeasonService}）
 * @param dailyCount         每日挑战次数上限
 * @param matchRangePct      匹配档百分比（30 = 只列战力落在自己 ±30% 的真人对手）
 * @param winScore           胜一场加多少积分
 * @param loseScore          负一场加多少积分（可为负）
 * @param winDropId          胜利奖励（引用 drop.json；0 = 不发）
 * @param loseDropId         失败安慰奖（引用 drop.json；0 = 不发）
 * @param seasonRewardDropIds 赛季结算奖励，<b>数组顺序 = 名次档：第 1 项 = 第 1 名</b>
 *                        （见 {@code ArenaSeasonService#settleSeason}）
 * @param botPowerBase       机器人阶梯的<b>形状参数</b>之一：与 {@code botPowerStep} 一起
 *                        决定档间相对步长 {@code botPowerStep / botPowerBase}（表值 20%）；
 *                        不再是绝对档位的起点（收口决定，见 {@code ArenaService#botLadder}）
 * @param botPowerStep       机器人阶梯的<b>形状参数</b>之一：档间相对步长的分子
 * @param botCount           机器人阶梯有多少档（档数）
 * @param modeId             战斗模式 id（进 {@code battle_report.battle_mode}，只能追加不能改）
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record ArenaDef(
        int id,
        int nameTerm,
        int seasonDays,
        int dailyCount,
        int matchRangePct,
        int winScore,
        int loseScore,
        int winDropId,
        int loseDropId,
        List<Integer> seasonRewardDropIds,
        long botPowerBase,
        long botPowerStep,
        int botCount,
        int modeId) {

    public ArenaDef {
        seasonRewardDropIds = seasonRewardDropIds == null ? List.of() : List.copyOf(seasonRewardDropIds);
    }

    /**
     * 配置文件（{@code shared-config/arena.json}）的表形状：{@code {"table":"arena","rows":[...]}}。
     *
     * <p>与服务端其它玩法表（tower / dungeon）同形，所以读法一样：
     * <b>行在 {@code rows} 里</b>，不是平铺一层。
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Table(List<ArenaDef> rows) {
        public Table {
            rows = rows == null ? List.of() : List.copyOf(rows);
        }
    }
}
