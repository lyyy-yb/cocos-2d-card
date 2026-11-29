package com.game.wave1.worldboss;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 世界 Boss 的<b>结算口径开关</b>：名次口径（默认） / 伤害分档口径。
 *
 * <p>内容线权威表 {@code world-boss.json} 给了两套奖励档位：
 * <ul>
 *   <li>{@code rankDropIds}——按本周全服累计伤害<b>名次</b>发（第 n 名拿第 n 个）；</li>
 *   <li>{@code damageTierThresholds}——按伤害占 {@code boss.hp} 的<b>万分比阈值</b>发
 *       （降序，{@code [5000, 2000, 1000, 500, 100]} = 50%/20%/10%/5%/1%，
 *       与 {@code rankDropIds} 一一对应）。</li>
 * </ul>
 *
 * <p><b>两套口径二选一，绝不叠加</b>：一次结算只能发一份奖励。
 * 开关默认 {@link Mode#RANK}（名次口径），与表注「全服按累计伤害排名结算」一致，
 * 也是内容线契约 {@code wave2b-content-gaps.md §5} 写的「未启用前契约仍以 rankDropIds 为准」。
 *
 * <h3>开关为什么放在服务端配置而不是 const 表</h3>
 * <ol>
 *   <li><b>它不是数值平衡，是发布口径</b>。契约写明「是否需要启用由服务端在评审时定」，
 *       属灰度/回滚决策，改动频率与频率都在发布流程里，不在内容线的数值迭代里。</li>
 *   <li><b>单一真相来源</b>。const 表与服务端配置同时能表达「用哪套口径」时，
 *       就会出现「表里说 A、配置说 B」，排查时先要问「到底听谁的」。</li>
 *   <li><b>能按环境覆盖</b>。Spring 属性可以在 {@code application-<profile>.yml} 里按环境改，
 *       灰度只改配置，不改表、不改代码、不用重新导表。</li>
 * </ol>
 *
 * <p><b>不用活动参数</b>：活动参数表带生命周期与活动开关语义，
 * 而 Boss 结算口径是全服常驻行为，借用活动机制会让「活动下线时口径跟着回退」这种意外发生。
 *
 * <h3>配置项</h3>
 * <pre>
 * game:
 *   world-boss:
 *     settle-mode: rank          # 默认值；改成 damage-tier 启用分档口径
 * </pre>
 *
 * <p><b>值写错就启动失败</b>（不静默回落成名次口径）：一个拼错的开关如果静默回落到默认，
 * 运营会以为已经切了分档，实际发的一直是名次奖——这种「以为切了其实没切」最难发现。
 */
@Component
public class WorldBossSettleMode {

    /** 结算口径。 */
    public enum Mode {

        /** 名次口径：{@code rankDropIds[rank-1]}（默认）。 */
        RANK("rank"),

        /** 分档口径：按累计伤害占 {@code boss.hp} 的万分比阈值给档。 */
        DAMAGE_TIER("damage-tier");

        private final String key;

        Mode(String key) {
            this.key = key;
        }

        /** 配置值（写进日志与接口响应，人能看懂）。 */
        public String key() {
            return key;
        }

        /**
         * 解析配置值。
         *
         * @param raw 配置值；null / 空 = 默认名次口径
         * @return 口径
         * @throws IllegalStateException 值不认识（宁可启动失败，也不要静默用成别的口径）
         */
        static Mode parse(String raw) {
            if (raw == null || raw.isBlank()) {
                return RANK;
            }
            String v = raw.trim().toLowerCase(java.util.Locale.ROOT);
            for (Mode m : values()) {
                if (m.key.equals(v)) {
                    return m;
                }
            }
            throw new IllegalStateException("世界 Boss 结算口径不认识：" + raw
                    + "（只能是 rank 或 damage-tier）");
        }
    }

    /** 配置里写的那个口径（用于「恢复默认」）。 */
    private final Mode configured;

    /** 当前生效的口径。 */
    private volatile Mode current;

    /**
     * @param raw 配置值 {@code game.world-boss.settle-mode}，默认 {@code rank}
     */
    public WorldBossSettleMode(@Value("${game.world-boss.settle-mode:rank}") String raw) {
        this.configured = Mode.parse(raw);
        this.current = this.configured;
    }

    /** 当前生效的口径。 */
    public Mode mode() {
        return current;
    }

    /** 是否启用分档口径（还要看 Boss 自己配没配阈值，最终判定在结算器里）。 */
    public boolean damageTierEnabled() {
        return current == Mode.DAMAGE_TIER;
    }

    /**
     * 切换口径（运维灰度与测试用）。
     *
     * <p>幂等与「不叠加」由结算器自己保证（同一玩家同一周期只会拿到一份奖励），
     * 所以这里只是切「下一次结算按哪套口径算」，不需要额外的配对动作。
     *
     * @param m 目标口径
     */
    public void use(Mode m) {
        this.current = m == null ? configured : m;
    }

    /** 恢复到配置里写的那个口径（测试用例结束调它，避免影响同一 JVM 里的其它用例）。 */
    public void reset() {
        this.current = configured;
    }
}
