package com.game.wave1.worldboss;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.game.config.DropDef;
import com.game.config.StageDef;
import java.util.List;

/**
 * 世界 Boss 的配置形状（worldboss.json）。
 *
 * <p><b>形状由服务端定义，数值由内容线出。</b>
 * 内容线把 {@code shared-config/worldboss.json} 落位后，
 * {@link com.game.wave1.Wave1Config} 会优先读它，jar 内置的 provisional 表只作兜底——
 * 上线前必须由内容线的同名文件覆盖（见 doc/reports/2a-wave1-3-世界Boss.md 的配置契约）。
 *
 * <p><b>为什么 Boss 的属性直接引用 role 表</b>（{@link StageDef.Monster}）而不是另开一张 Boss 数值表：
 * 与主线怪物共用同一套属性算法（{@code LineupService.enemySide}），
 * 不存在「主线怪物一套、Boss 怪物另一套」的两套数值真相。
 * 难度只由站位（slot）、等级（level）与阵容组合决定，调难度改的是这里的 level 与 slot。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record WorldBossDef(int weeklyAttempts, int maxRounds, List<Boss> bosses) {

    /**
     * 一个世界 Boss。
     *
     * @param bossId        Boss id（客户端用它请求挑战）
     * @param name          Boss 名字
     * @param weeklyAttempts 该 Boss 每周可挑战次数；&lt;= 0 表示沿用表级默认值
     * @param maxRounds     回合上限；&lt;= 0 表示沿用表级默认值
     * @param rewards       参战奖励（不论胜负都发）
     * @param enemies       敌方阵容（引用 role 表）
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Boss(int bossId, String name, int weeklyAttempts, int maxRounds,
                       List<DropDef.Item> rewards, List<StageDef.Monster> enemies) {

        /**
         * 生效的每周次数。
         *
         * @param fallback 表级默认值
         * @return Boss 自己配了就用自己的，否则回落表级
         */
        public int weeklyAttempts(int fallback) {
            return weeklyAttempts > 0 ? weeklyAttempts : fallback;
        }

        /**
         * 生效的回合上限。
         *
         * @param fallback 表级默认值
         * @return Boss 自己配了就用自己的，否则回落表级
         */
        public int maxRounds(int fallback) {
            return maxRounds > 0 ? maxRounds : fallback;
        }
    }
}
