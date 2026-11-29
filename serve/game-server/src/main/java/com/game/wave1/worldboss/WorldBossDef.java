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
 * <p><b>{@code damageTierThresholds}</b>（可选字段）：按伤害占比结算的<b>备选</b>口径，
 * 万分比、降序，与 {@code rankDropIds} <b>一一对应</b>
 * （{@code [5000, 2000, 1000, 500, 100]} = 50%/20%/10%/5%/1% of {@code hp}）。
 * <b>表里没这一项就是空</b>——空 = 该 Boss 只能用名次口径，不报错、不猜。
 * 口径开关见 {@link WorldBossSettleMode}；两套口径二选一，同一次结算只发一份。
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
     * @param rankDropIds        排名奖励（第 n 名用第 n 个）；分档口径下第 n 档也用它那一个
     * @param damageTierThresholds 分档阈值（万分比，降序，与 rankDropIds 一一对应）；可为空 = 只走名次口径
     * @param participateDropId  参战奖励（不论胜负都发）
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Boss(int id, int nameTerm, int descTerm, int roleId, int level,
                       long hp, long atk, long def, int weeklyAttempts, List<Integer> openDays,
                       int modeId, int maxRounds, List<Phase> bossPhases,
                       List<Integer> rankDropIds, List<Integer> damageTierThresholds,
                       int participateDropId) {
        public Boss {
            openDays = openDays == null ? List.of() : List.copyOf(openDays);
            bossPhases = bossPhases == null ? List.of() : List.copyOf(bossPhases);
            rankDropIds = rankDropIds == null ? List.of() : List.copyOf(rankDropIds);
            damageTierThresholds = damageTierThresholds == null ? List.of() : List.copyOf(damageTierThresholds);
        }

        /**
         * 按伤害占比算落在第几档（<b>分档口径</b>用；名次口径不走这里）。
         *
         * <p><b>占比的分母是 {@code hp}</b>（全服共享血条总量），分子是<b>该玩家本周期
         * 对本 Boss 的累计伤害</b>——不是单次挑战的伤害。理由：内容线表注的口径是
         * 「全服按累计伤害排名结算」，分档是它的备选，两套口径必须看同一份数据，
         * 否则玩家会看到「榜单第 1 名却只拿到第 4 档」这种自相矛盾的结果。
         *
         * <p><b>取满足条件的最高档</b>（不是「数组里第一个满足的」）：
         * 契约写的是降序，但按「最大阈值 ≤ 占比」来算，
         * 就算哪天表里顺序写反了，档位也不会判错。
         *
         * @param damage 该玩家本周期对本 Boss 的累计伤害
         * @return 档位（1 起，与 {@code rankDropIds} 下标对应）；0 = 低于最低阈值，什么都不给
         */
        public int damageTierOf(long damage) {
            if (damageTierThresholds.isEmpty() || hp <= 0 || damage <= 0) {
                return 0;
            }
            long ratio = damage * 10000L / hp;   // 万分比，整数除法（向下取整）
            int bestTier = 0;
            long bestThreshold = -1L;
            int limit = Math.min(damageTierThresholds.size(), rankDropIds.size());
            for (int i = 0; i < limit; i++) {
                int threshold = damageTierThresholds.get(i);
                if (ratio >= threshold && threshold > bestThreshold) {
                    bestThreshold = threshold;
                    bestTier = i + 1;
                }
            }
            return bestTier;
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
