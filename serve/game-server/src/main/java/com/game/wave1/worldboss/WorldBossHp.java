package com.game.wave1.worldboss;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 世界 Boss 的<b>全服共享血条</b>（{@code world_boss_hp}）。
 *
 * <p><b>口径（表注原文）</b>：「每周 3 次挑战机会（周一/周三/周五各开一次），全服按累计伤害排名结算。
 * hp 为全服共享血条总量，单次伤害上限 = hp/10 防止一人秒杀。」
 *
 * <p>于是三件事同时成立：
 * <ol>
 *   <li><b>血条是全服共享的一条</b>，不是每个玩家各有一条：行按
 *       {@code (boss_id, server_id, period)} 存，同区服同周同 Boss 的所有玩家打同一条血；</li>
 *   <li><b>单次挑战最多计入 hp/10</b>：一次挑战能扣掉的血封顶在总血量的 1/10，
 *       一个人打不满整条血条（要打空至少 10 个满额挑战，全服一起打才打得空）；</li>
 *   <li><b>血条打空 = 本周期该 Boss 已被击杀</b>：本周期不再接受挑战，下周（period 变）自动开新的一条。</li>
 * </ol>
 *
 * <p><b>为什么「单次伤害上限」按「一次挑战最多计入 hp/10」实现</b>：表注的落点是
 * 「防止一人秒杀」——限制的是<b>计入共享血条</b>的量，不是战斗里飘的数字。
 * 战斗里玩家该打多少还打多少（事件流是客户端播的那一份），但<b>记账</b>时封顶。
 * 这样「一个人打 30 回合」最多也只能啃掉血条的 1/10，
 * 而榜单与血条用的是同一个被封顶后的数——不会出现「榜单算你 3000 万、血条只认 1200 万」的分叉。
 *
 * <p><b>扣血必须原子</b>：并发挑战如果「先查剩余、再写剩余」，两个请求都读到 1 亿，
 * 各写 0.9 亿，血条就多扣了一次。所以扣血一律走
 * {@code UPDATE ... SET hp_left = hp_left - ? WHERE ... AND hp_left >= ?}，
 * 靠影响行数判成败；扣不动（血被并发扣空）就按 0 算，交给调用方在结果里说明。
 */
@Component
public class WorldBossHp {

    /**
     * 单次挑战计入血条的上限比例：{@code hp / 10}。
     *
     * <p>为什么是 10 而不是别的数：表注写死的（{@code 单次伤害上限 = hp/10}），
     * 服务端不自己定这个比例——数值归内容线。
     */
    public static final int CAP_DIVISOR = 10;

    /** 扣血并发重试的上限次数（读一次扣一次，最多 3 次）。 */
    public static final int MAX_DEDUCT_RETRY = 3;

    private final JdbcTemplate jdbc;

    public WorldBossHp(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * 某条血条的一行。
     *
     * @param bossId   Boss id
     * @param serverId 区服
     * @param period   ISO 周
     * @param totalHp  本周期血条总量（取自配置 hp）
     * @param hpLeft   剩余血量
     */
    public record Bar(int bossId, int serverId, String period, long totalHp, long hpLeft) {

        /** 本周期是否已被打杀（血条打空）。 */
        public boolean killed() {
            return hpLeft <= 0;
        }
    }

    /**
     * 一次挑战最多能计入血条的伤害。
     *
     * @param rawDamage 战报事件流里累加出来的原始伤害
     * @param totalHp   血条总量
     * @return 封顶后的伤害（{@code min(rawDamage, totalHp/10)}）
     */
    public static long capForBar(long rawDamage, long totalHp) {
        return Math.min(rawDamage, cap(totalHp));
    }

    /**
     * 单次挑战的上限值（{@code totalHp/10}）。
     *
     * @param totalHp 血条总量
     * @return 一次挑战最多计入血条的伤害
     */
    public static long cap(long totalHp) {
        return totalHp / CAP_DIVISOR;
    }

    /**
     * 读本周期该服该 Boss 的血条。
     *
     * <p><b>没有行就按配置 hp 现算一条虚拟血条</b>：本周第一次挑战时才会真正建行
     * （见 {@link #ensure}）。读路径不建行——列表接口不该因为「看一眼」就往库里写。
     *
     * @param bossId   Boss id
     * @param serverId 区服
     * @param period   ISO 周
     * @param configHp 配置里的 hp（血条总量）
     * @return 血条
     */
    public Bar load(int bossId, int serverId, String period, long configHp) {
        List<Bar> rows = jdbc.query(
                "SELECT boss_id, server_id, period, total_hp, hp_left FROM world_boss_hp "
                        + "WHERE boss_id = ? AND server_id = ? AND period = ?",
                (rs, i) -> new Bar(rs.getInt("boss_id"), rs.getInt("server_id"),
                        rs.getString("period"), rs.getLong("total_hp"), rs.getLong("hp_left")),
                bossId, serverId, period);
        if (rows.isEmpty()) {
            return new Bar(bossId, serverId, period, configHp, configHp);
        }
        return rows.get(0);
    }

    /**
     * 确保本周期该服该 Boss 有血条行：本周第一次挑战时按配置 {@code hp} 建行。
     *
     * <p>{@code ON DUPLICATE KEY UPDATE} 的更新列写成自己：表示「行存在就什么都不改」。
     * 跨周（period 变）自然就是新的一行，<b>不需要定时任务去清零</b>。
     *
     * @param bossId   Boss id
     * @param serverId 区服
     * @param period   ISO 周
     * @param configHp 配置里的 hp（血条总量）
     * @return 血条
     */
    public Bar ensure(int bossId, int serverId, String period, long configHp) {
        jdbc.update("INSERT INTO world_boss_hp (boss_id, server_id, period, total_hp, hp_left) "
                        + "VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE boss_id = boss_id",
                bossId, serverId, period, configHp, configHp);
        return load(bossId, serverId, period, configHp);
    }

    /**
     * 从共享血条上原子扣血。
     *
     * <p>扣血走<b>条件更新</b>（{@code AND hp_left >= ?}），靠影响行数判成败：
     * 扣不动说明血被并发扣空了，返回 0，由调用方在结果里说明「本次伤害没计入」。
     *
     * <p>并发重试：第一次扣失败时重新读一次剩余血量再扣（上限 {@link #MAX_DEDUCT_RETRY} 次），
     * 这样「两个人同时打最后一点血」不会有一方白打——它会按当时真正剩下的量计入。
     *
     * @param bossId   Boss id
     * @param serverId 区服
     * @param period   ISO 周
     * @param want     想扣的量（调用方已按 {@link #capForBar} 封顶）
     * @return 真正扣掉的量（0 = 血条已空或扣不动）
     */
    public long deduct(int bossId, int serverId, String period, long want) {
        if (want <= 0) {
            return 0;
        }
        for (int attempt = 0; attempt < MAX_DEDUCT_RETRY; attempt++) {
            Bar bar = load(bossId, serverId, period, 0);
            long amount = Math.min(want, bar.hpLeft());
            if (amount <= 0) {
                return 0;
            }
            int updated = jdbc.update("UPDATE world_boss_hp SET hp_left = hp_left - ? "
                            + "WHERE boss_id = ? AND server_id = ? AND period = ? AND hp_left >= ?",
                    amount, bossId, serverId, period, amount);
            if (updated == 1) {
                return amount;
            }
            // 并发：血量刚被别人扣走了，重读一次再扣
        }
        return 0;
    }
}
