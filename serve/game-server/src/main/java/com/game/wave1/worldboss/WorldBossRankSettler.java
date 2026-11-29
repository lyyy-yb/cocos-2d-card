package com.game.wave1.worldboss;

import com.game.biz.SettleService;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 世界 Boss 的<b>排名结算</b>：{@code rankDropIds} 按本周全服累计伤害排名分档发奖。
 *
 * <p><b>名次怎么来的</b>：同一区服、同一周、同一个 Boss，按 {@code world_boss_battle}
 * 里每个玩家的 {@code SUM(damage)} 降序排；分数相同时按 {@code player_id} 升序
 * ——名次必须稳定，否则玩家每次刷新看到名次乱跳，会以为榜单坏了。
 * 第 1 名拿 {@code rankDropIds[0]}，第 2 名拿 {@code rankDropIds[1]}，前 5 名有奖。
 *
 * <p><b>结算时机</b>：<b>周期结束后的首次访问触发上一周期的惰性结算</b>。
 * 「访问」= 玩家打开世界 Boss 列表或发起挑战（{@link WorldBossService#list} /
 * {@link WorldBossService#challenge} 都会触发），所以不需要定时任务，
 * 也不需要「周期切换那一瞬间准点跑」这种脆弱设计：没人访问就没人拿，
 * 下次访问时一次性补上。周期跨周后 {@code period} 变，{@code world_boss_battle}
 * 里的旧数据仍在，排名可以照常算出来。
 *
 * <p><b>幂等</b>：结算过一次不能重复发。这里的做法是
 * <b>「固定 rid 的资产流水 + 收奖人钱包行锁」</b>：
 * <ul>
 *   <li>每次发奖都用一个<b>可复算</b>的 rid（{@code worldboss-rank:{bossId}:{period}:{playerId}}），
 *       它写进 {@code asset_log}；这个 rid 就是「这个玩家的这一档名次已经发过」的标记；</li>
 *   <li>发之前先锁住收奖人的钱包行，再做一次<b>加锁读</b>（{@code SELECT ... FOR UPDATE}）
 *       看标记在不在。加锁读读的是<b>最新已提交</b>的数据，不是事务快照——
 *       否则两个并发结算都读到「没发过」，就会各发一份奖励；</li>
 *   <li>锁的顺序固定（按名次从小到大），两个并发结算不会互相等死。</li>
 * </ul>
 *
 * <p><b>为什么不用 {@code IdempotentService}</b>：它的记录有 TTL（{@code idempotency.ttl_seconds}，
 * 默认 600 秒）会被定时清理，拿它当「本周结算过一次」的永久标记，
 * 十分钟后标记就没了，下次访问会再发一份。
 *
 * <p><b>参战奖不在这里发</b>：{@code participateDropId} 是「打了就有」，
 * 挑战成功当场发（见 {@link WorldBossService}），不等结算——
 * 让玩家打完就能拿到手，比「等下周回来领」少一次客诉。
 */
@Component
public class WorldBossRankSettler {

    private static final Logger log = LoggerFactory.getLogger(WorldBossRankSettler.class);

    /**
     * 排名奖励的结算来源，写进 {@code asset_log.reason}。
     *
     * <p>刻意用字面量而不往 {@link SettleService} 加常量：那是公共类，本工作包不碰它；
     * 而日报与客诉要能把「参战奖」与「名次奖」分开统计，两个来源必须不同。
     */
    public static final String REASON_WORLD_BOSS_RANK = "WORLD_BOSS_RANK";

    /** 一次结算最多回溯几个已结束的周期（玩家几周没上线时别把历史全翻一遍）。 */
    private static final int MAX_PERIODS = 8;

    private final JdbcTemplate jdbc;
    private final SharedConfig sharedConfig;
    private final SettleService settle;
    private final WorldBossClock clock;
    private final TransactionTemplate tx;

    public WorldBossRankSettler(JdbcTemplate jdbc, SharedConfig sharedConfig, SettleService settle,
                                 WorldBossClock clock, PlatformTransactionManager txManager) {
        this.jdbc = jdbc;
        this.sharedConfig = sharedConfig;
        this.settle = settle;
        this.clock = clock;
        this.tx = new TransactionTemplate(txManager);
    }

    /**
     * 一次结算的结果（给接口与日志看的）。
     *
     * @param periods        参与结算的已结束周期数
     * @param grantedPlayers 本次真正发出奖励的玩家数
     */
    public record SettleResult(int periods, int grantedPlayers) {

        /** 没有可结算的周期。 */
        public static SettleResult none() {
            return new SettleResult(0, 0);
        }
    }

    /**
     * 结算本区服所有<b>已结束</b>周期的排名奖励。
     *
     * @param serverId 区服
     * @param def      世界 Boss 配置（名次奖取 {@code rankDropIds}）
     * @return 结算结果
     */
    public SettleResult settle(int serverId, WorldBossDef def) {
        String current = clock.weekPeriod();
        List<String> periods = jdbc.queryForList(
                "SELECT DISTINCT period FROM world_boss_battle "
                        + "WHERE server_id = ? AND period < ? ORDER BY period LIMIT ?",
                String.class, serverId, current, MAX_PERIODS);
        if (periods.isEmpty()) {
            return SettleResult.none();
        }
        SettleResult result = tx.execute(status -> doSettle(serverId, def, periods));
        return result == null ? SettleResult.none() : result;
    }

    /**
     * 结算本体（独立事务）。
     *
     * <p><b>为什么单独一个事务</b>：结算要动的是<b>别的玩家</b>的钱包。
     * 跟挑战流程挤在一个事务里，会出现「A 打 B 时锁着 A 的钱包，又去锁 B 的钱包」这种交叉，
     * 死锁一旦发生就是客诉。单独一个事务 + 固定的加锁顺序（按名次从小到大），
     * 并发结算之间不会互相等死。
     */
    private SettleResult doSettle(int serverId, WorldBossDef def, List<String> periods) {
        int granted = 0;
        for (String period : periods) {
            for (WorldBossDef.Boss boss : def.rows()) {
                if (boss.rankDropIds().isEmpty()) {
                    continue;
                }
                granted += settleBoss(serverId, boss, period);
            }
        }
        return new SettleResult(periods.size(), granted);
    }

    /** 结算一个 Boss 一个周期的名次奖，返回真正发出去的人数。 */
    private int settleBoss(int serverId, WorldBossDef.Boss boss, String period) {
        List<Map<String, Object>> ranking = rankingOf(serverId, boss.id(), period, boss.rankDropIds().size());
        int granted = 0;
        int rankNo = 0;
        for (Map<String, Object> row : ranking) {
            rankNo++;
            long playerId = longOf(row.get("player_id"));
            if (grantRankReward(playerId, boss, period, rankNo)) {
                granted++;
            }
        }
        return granted;
    }

    /**
     * 某个 Boss 某个周期的全服排名（前 N 名）。
     *
     * @param serverId 区服
     * @param bossId   Boss id
     * @param period   ISO 周
     * @param limit    取前几名
     * @return 按 (累计伤害 DESC, player_id ASC) 排的名次行
     */
    private List<Map<String, Object>> rankingOf(int serverId, int bossId, String period, int limit) {
        return jdbc.queryForList(
                "SELECT player_id, SUM(damage) AS damage FROM world_boss_battle "
                        + "WHERE server_id = ? AND boss_id = ? AND period = ? "
                        + "GROUP BY player_id ORDER BY SUM(damage) DESC, player_id ASC LIMIT ?",
                serverId, bossId, period, limit);
    }

    /**
     * 给第 {@code rank} 名发名次奖。
     *
     * @return 真正发出（而不是早已发过）返回 true
     */
    private boolean grantRankReward(long playerId, WorldBossDef.Boss boss, String period, int rank) {
        if (rank < 1 || rank > boss.rankDropIds().size()) {
            return false;
        }
        int dropId = boss.rankDropIds().get(rank - 1);
        List<DropDef.Item> items = grantedItems(sharedConfig.dropItems(dropId));
        if (items.isEmpty()) {
            return false;
        }
        String marker = markerRid(boss.id(), period, playerId);

        // 锁住收奖人的钱包行：同一玩家同一 Boss 同一周期的结算串行化。
        // 不锁的话两个并发结算都读到「没发过」，就会各发一份名次奖。
        lockWallet(playerId);
        if (alreadyGranted(playerId, marker)) {
            return false;
        }

        List<SettleService.Change> changes = new ArrayList<>(items.size());
        for (DropDef.Item it : items) {
            changes.add(new SettleService.Change(it.key(), it.count()));
        }
        settle.settle(playerId, changes, REASON_WORLD_BOSS_RANK, marker);
        log.info("世界 Boss 名次奖励已发：boss={} period={} rank={} player={} drop={}",
                boss.id(), period, rank, playerId, dropId);
        return true;
    }

    /**
     * 名次奖的标记 rid。
     *
     * <p>必须<b>可复算</b>：同一个玩家、同一个 Boss、同一个周期，不管结算跑几遍，
     * 算出来的 rid 都一样——它就是「这一档名次已经发过」的凭据。
     */
    static String markerRid(int bossId, String period, long playerId) {
        return "worldboss-rank:" + bossId + ":" + period + ":" + playerId;
    }

    /** 锁住玩家的钱包行（没有钱包行说明玩家不存在，锁不到也就没有奖励可发）。 */
    private void lockWallet(long playerId) {
        jdbc.queryForList("SELECT player_id FROM wallet WHERE player_id = ? FOR UPDATE", playerId);
    }

    /**
     * 这一档名次是否已经发过。
     *
     * <p><b>必须是加锁读</b>（{@code FOR UPDATE}）：普通读走的是事务快照，
     * 并发结算在快照里看不到对方刚提交的流水，就会重复发奖。
     */
    private boolean alreadyGranted(long playerId, String marker) {
        List<Long> rows = jdbc.queryForList(
                "SELECT id FROM asset_log WHERE player_id = ? AND reason = ? AND rid = ? FOR UPDATE",
                Long.class, playerId, REASON_WORLD_BOSS_RANK, marker);
        return !rows.isEmpty();
    }

    /** {@code count<=0} 的条目是「不发」，不是「发 0」（后者会被结算层当成无效流水拒掉）。 */
    private static List<DropDef.Item> grantedItems(List<DropDef.Item> items) {
        List<DropDef.Item> out = new ArrayList<>();
        if (items == null) {
            return out;
        }
        for (DropDef.Item it : items) {
            if (it == null || it.key() == null || it.key().isBlank() || it.count() <= 0) {
                continue;
            }
            out.add(it);
        }
        return out;
    }

    private static long longOf(Object v) {
        if (v instanceof Number n) {
            return n.longValue();
        }
        if (v == null) {
            return 0L;
        }
        try {
            return Long.parseLong(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }
}
