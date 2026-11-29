package com.game.wave1.worldboss;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 世界 Boss 配置（{@code shared-config/world-boss.json} 的形状，<b>内容线权威表 schema</b>）。
 *
 * <p>表是<b>扁平的 rows</b>：一行 = 一个 Boss，{@code id} 就是 bossId（客户端用它请求挑战）。
 * 每周次数、回合上限、开放日都是逐 Boss 配的，没有表级默认值。
 *
 * <p><b>Boss 的 hp / atk / def 是显式给的</b>，不走 role × level 的成长算法：
 * {@code hp} 是全服共享血条总量（单靠一个玩家打不完是设计意图），
 * {@code atk / def} 是刻意调过的攻防。{@code roleId} 只决定阵营 / 技能 / 伤害类型 / 速度。
 * 显式值怎么落到单位上见 {@link com.game.biz.BattleService.Wave1Enemy}。
 *
 * <p><b>bossPhases</b>：Boss 血量降到 {@code hpPctBelow}（万分比，5000 = 50%）以下时
 * 给 Boss 挂 {@code buffId}（buff.json）。引擎 {@code BattleMode.BossPhase} 的口径完全一致。
 *
 * <p>奖励全部走 drop.json：{@code participateDropId} 参战就发（不论胜负），
 * {@code rankDropIds} 按本周全服伤害排名分档结算（名次 1 起依次对应）。
 *
 * @param rows Boss 表
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record WorldBossDef(List<Boss> rows) {

    public WorldBossDef {
        rows = rows == null ? List.of() : List.copyOf(rows);
    }

    /**
     * 一个世界 Boss。
     *
     * @param id                Boss id（客户端用它请求挑战）
     * @param nameTerm          Boss 名词条 id
     * @param descTerm          Boss 描述词条 id
     * @param roleId            role.json 的卡 id（阵营 / 技能 / 伤害类型 / 速度来源）
     * @param level             等级（未显式覆盖的属性按它算）
     * @param hp                生命上限（全服共享血条总量）
     * @param atk               攻击
     * @param def               防御（物防 = 法防 = def，项目口径）
     * @param weeklyAttempts    每周可挑战次数
     * @param openDays          开放日（ISO 周几：1 = 周一 … 7 = 周日）
     * @param modeId            战斗模式 id（31）
     * @param maxRounds         回合上限；{@code <= 0} 时回落到 const.battle.max_rounds
     * @param bossPhases        Boss 阶段（血量阈值 → 入场 buff）
     * @param rankDropIds       排名奖励（第 n 名用第 n 个）
     * @param participateDropId 参战奖励（不论胜负都发）
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Boss(int id, int nameTerm, int descTerm, int roleId, int level,
                       long hp, long atk, long def, int weeklyAttempts, List<Integer> openDays,
                       int modeId, int maxRounds, List<Phase> bossPhases,
                       List<Integer> rankDropIds, int participateDropId) {
        public Boss {
            openDays = openDays == null ? List.of() : List.copyOf(openDays);
            bossPhases = bossPhases == null ? List.of() : List.copyOf(bossPhases);
            rankDropIds = rankDropIds == null ? List.of() : List.copyOf(rankDropIds);
        }

        /** 今天（ISO 周几）是否开放；没配开放日 = 每天都开。 */
        public boolean openOn(java.time.LocalDate date) {
            if (openDays.isEmpty()) {
                return true;
            }
            return openDays.contains(date.getDayOfWeek().getValue());
        }
    }

    /**
     * Boss 阶段：血量降到 {@code hpPctBelow}（万分比）以下时挂 {@code buffId}。
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Phase(long hpPctBelow, int buffId) {
    }
}
