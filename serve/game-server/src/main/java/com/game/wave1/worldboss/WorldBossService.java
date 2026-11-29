package com.game.wave1.worldboss;

import com.game.biz.BattleService;
import com.game.biz.IdempotentService;
import com.game.biz.LineupService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import com.game.config.DropDef;
import com.game.config.StageDef;
import com.game.sim.BattleMode;
import com.game.wave1.Wave1Config;
import com.game.wave1.Wave1Mode;
import com.game.wave1.Wave1Time;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 世界 Boss：每周 3 次，全服按伤害结算。
 *
 * <p><b>三件事的口径都在这里，只有一份实现</b>：
 * <ol>
 *   <li><b>次数</b>：{@code world_boss_record.attempts} 按 ISO 周（{@link Wave1Time#weekPeriod()}）计，
 *       周期进了主键（player_id, boss_id, period），<b>跨周自动重置</b>——不靠定时任务去清零，
 *       那样跨周那一瞬间必然有一批人还卡在「次数已用完」。</li>
 *   <li><b>伤害</b>：只从战报事件流里统计（{@link #damageOf}），不另算一套。
 *       玩家在客户端看到的飘字数字就是这份事件流，榜单必须与它一致。</li>
 *   <li><b>全服排行</b>：{@code world_boss_battle} 按 (server_id, period) 聚合 SUM(damage)，
 *       同伤害按 player_id 升序——分数相同时顺序必须稳定，否则榜单名次会跳来跳去。</li>
 * </ol>
 *
 * <p><b>为什么幂等做在服务层而不是控制器层</b>：幂等要挡住的是「同一个 rid 重复累计伤害、重复发奖」，
 * 这件事只要有一个调用方绕过控制器就失效了。而幂等的 claim/complete 又不能和业务放进同一个事务：
 * 业务失败回滚会把 idem 记录一起带走，release 就没东西可删，"失败后同一个 rid 永远重试不了"。
 * 所以这里用 {@link TransactionTemplate} 把业务包成独立事务，
 * claim/complete/release 留在事务外，与 {@code BattleController} 的时序完全一致。
 */
@Profile("!local")
@Service
public class WorldBossService {

    /** 结算来源，写进 asset_log.reason，便于日报与客诉按来源聚合。 */
    public static final String REASON_WORLD_BOSS = "WORLD_BOSS";

    /** 幂等接口名，写进 idem_record.endpoint（排障时能看出这笔 rid 当时打的哪个接口）。 */
    private static final String EP_CHALLENGE = "worldboss.challenge";

    /** 全服伤害排行条数。 */
    public static final int RANK_LIMIT = 20;

    /**
     * 世界 Boss 的战报 id 段：{@code 6 段 + bossId}（如 6001）。
     *
     * <p>为什么按 Boss 分段：种子是 (玩家, 战报 id 段, 配置版本, 阵容指纹, 模式 id)，
     * 不同 Boss 必须落在不同的段上，否则同一阵容打两个 Boss 会拿到同一串随机数——
     * 玩家会看到「换个 Boss 伤害一模一样」，像 bug。
     *
     * <p>为什么<b>不</b>把请求 id（rid）放进种子：rid 是客户端每次都新生成的，
     * 放进种子等于允许「换个 rid 重摇一次」，玩家能一直摇到高伤害为止。
     * 种子只由 (玩家, Boss, 配置版本, 阵容) 决定——想要更高伤害只能变强，与主线的卡关墙同一条原则。
     */
    private static final int BATTLE_ID_SEGMENT = Wave1Mode.WORLD_BOSS * 1000;

    /** 玩家侧 side 号（与 {@link LineupService#SIDE_PLAYER} 一致；战报里我方单位 id 前缀是 p）。 */
    private static final int SIDE_PLAYER = 1;

    /** 战报事件类型：伤害。 */
    private static final String EVENT_DAMAGE = "DAMAGE";

    private final JdbcTemplate jdbc;
    private final Wave1Config config;
    private final BattleService battle;
    private final SettleService settle;
    private final LineupService lineups;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final TransactionTemplate tx;

    public WorldBossService(JdbcTemplate jdbc, Wave1Config config, BattleService battle,
                            SettleService settle, LineupService lineups,
                            IdempotentService idem, IdempotentCodec codec,
                            PlatformTransactionManager txManager) {
        this.jdbc = jdbc;
        this.config = config;
        this.battle = battle;
        this.settle = settle;
        this.lineups = lineups;
        this.idem = idem;
        this.codec = codec;
        this.tx = new TransactionTemplate(txManager);
    }

    // ---------------------------------------------------------------- 列表 + 排行

    /**
     * 世界 Boss 列表：每个 Boss 的本周剩余次数、本周累计伤害，加全服伤害排行。
     *
     * @param playerId     玩家
     * @param bossIdFilter 只看某个 Boss 时传它的 id；null = 全部 Boss 合计的全服排行
     * @return 列表响应
     */
    public Map<String, Object> list(long playerId, Integer bossIdFilter) {
        WorldBossDef def = loadDef();
        String period = Wave1Time.weekPeriod();
        int serverId = serverIdOf(playerId);

        Map<Integer, Map<String, Object>> mine = myRecords(playerId, period);
        List<Map<String, Object>> bosses = new ArrayList<>();
        for (WorldBossDef.Boss b : def.bosses()) {
            if (bossIdFilter != null && b.bossId() != bossIdFilter) {
                continue;
            }
            bosses.add(bossView(def, b, mine.get(b.bossId())));
        }

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("period", period);
        data.put("weeklyAttempts", def.weeklyAttempts());
        data.put("bosses", bosses);
        data.put("ranking", ranking(serverId, period, bossIdFilter));
        return data;
    }

    /**
     * 全服伤害排行：按 (server_id, period) 聚合每个玩家的 SUM(damage)，取前 20。
     *
     * <p>聚合口径是「这个玩家在本周期在这个服上，对所有 Boss 造成的总伤害」——
     * 与 {@code world_boss_record.damage} 语义一致，只是这里从明细表现算，
     * 明细表留着才能复核「谁打了一次 500 万」这种单次明细。
     */
    private List<Map<String, Object>> ranking(int serverId, String period, Integer bossIdFilter) {
        StringBuilder sql = new StringBuilder(
                "SELECT b.player_id AS player_id, SUM(b.damage) AS damage, p.name AS name "
                        + "FROM world_boss_battle b JOIN player p ON p.id = b.player_id "
                        + "WHERE b.server_id = ? AND b.period = ?");
        List<Object> args = new ArrayList<>();
        args.add(serverId);
        args.add(period);
        if (bossIdFilter != null) {
            sql.append(" AND b.boss_id = ?");
            args.add(bossIdFilter);
        }
        // 同伤害按 player_id 升序：分数一样时名次必须稳定，
        // 否则玩家每次刷新榜单看到名次乱跳，会以为榜单坏了。
        sql.append(" GROUP BY b.player_id, p.name ORDER BY SUM(b.damage) DESC, b.player_id ASC LIMIT ")
                .append(RANK_LIMIT);

        List<Map<String, Object>> rows = jdbc.queryForList(sql.toString(), args.toArray());
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        int rank = 0;
        for (Map<String, Object> row : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("rank", ++rank);
            m.put("playerId", longOf(row.get("player_id")));
            m.put("name", row.get("name"));
            m.put("damage", longOf(row.get("damage")));
            out.add(m);
        }
        return out;
    }

    /** 一个 Boss 的视图：配置 + 本周自己的记录。 */
    private Map<String, Object> bossView(WorldBossDef def, WorldBossDef.Boss b,
                                         Map<String, Object> rec) {
        int max = b.weeklyAttempts(def.weeklyAttempts());
        int attempts = intOf(rec == null ? null : rec.get("attempts"));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("bossId", b.bossId());
        m.put("name", b.name());
        m.put("maxRounds", b.maxRounds(def.maxRounds()));
        m.put("weeklyAttempts", max);
        m.put("attempts", attempts);
        m.put("remainingAttempts", Math.max(0, max - attempts));
        m.put("damage", longOf(rec == null ? null : rec.get("damage")));
        m.put("bestDamage", longOf(rec == null ? null : rec.get("best_damage")));
        m.put("rewards", rewardRows(grantedItems(b)));
        m.put("enemies", b.enemies());
        return m;
    }

    // ---------------------------------------------------------------- 挑战

    /**
     * 挑战一次世界 Boss。
     *
     * <p>幂等：同一个 rid 重放拿到的是<b>同一份结果</b>，
     * 不会重复累计伤害、不会重复发奖（同 rid 的第二次请求直接回放缓存的响应体）。
     *
     * @param playerId 挑战者
     * @param rid      客户端请求 id（幂等键）
     * @param bossId   世界 Boss id
     * @return 战报 + 结算 + 本周进度
     */
    public Map<String, Object> challenge(long playerId, String rid, int bossId) {
        IdempotentService.Claim claim = idem.claim(rid, EP_CHALLENGE, playerId);
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return codec.readMap(claim.cachedResponse());
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = tx.execute(status -> doChallenge(playerId, rid, bossId));
            if (data == null) {
                throw new BizException(ErrorCode.INTERNAL_ERROR, "世界 Boss 挑战没有产出结果");
            }
            idem.complete(rid, EP_CHALLENGE, playerId, codec.write(data));
            return data;
        } catch (RuntimeException e) {
            // 失败必须 release：否则这个 rid 会被永久占住，客户端再也重试不了
            idem.release(rid, EP_CHALLENGE, playerId);
            throw e;
        }
    }

    /**
     * 一次挑战的业务（独立事务）。
     *
     * <p>顺序是有讲究的：<b>先占次数再开打</b>——
     * 次数用条件更新扣（并发安全），扣成功才开打；战斗失败则整个事务回滚，
     * 次数原样退回，玩家不会因为服务端报错白白少一次机会。
     */
    private Map<String, Object> doChallenge(long playerId, String rid, int bossId) {
        WorldBossDef def = loadDef();
        WorldBossDef.Boss boss = findBoss(def, bossId);
        String period = Wave1Time.weekPeriod();
        int maxAttempts = boss.weeklyAttempts(def.weeklyAttempts());
        int maxRounds = boss.maxRounds(def.maxRounds());
        int serverId = serverIdOf(playerId);

        // 1) 占次数：条件更新（attempts < 上限）保证并发挑战不会超发
        reserveAttempt(playerId, serverId, bossId, period, maxAttempts);

        // 2) 开打：胜负规则用「按伤害排名」，不打输赢只打伤害
        List<StageDef.Monster> enemies = boss.enemies();
        BattleMode mode = new BattleMode(Wave1Mode.WORLD_BOSS, maxRounds,
                lineups.playerSide(playerId).members().size(), enemies.size(),
                false, false, false, BattleMode.WIN_DAMAGE_RANK, true,
                0, 0, 0L, List.of(), List.of());
        // 奖励不在这里交给 challengeWave1：那边是「赢了才发」，而世界 Boss 不论胜负都发，
        // 所以这里传空清单，奖励由本方法自己走 SettleService 发（口径只有一处）。
        BattleService.Wave1BattleRequest req = new BattleService.Wave1BattleRequest(
                Wave1Mode.WORLD_BOSS, BATTLE_ID_SEGMENT + bossId, enemies, mode, maxRounds,
                List.of(), REASON_WORLD_BOSS);
        Map<String, Object> out = battle.challengeWave1(playerId, rid, req);

        // 3) 伤害只从事件流里算
        @SuppressWarnings("unchecked")
        Map<String, Object> report = (Map<String, Object>) out.get("report");
        long damage = damageOf(report);
        String battleId = String.valueOf(report.get("battleId"));
        String result = String.valueOf(report.get("result"));

        // 4) 落明细与累计
        jdbc.update("INSERT INTO world_boss_battle (battle_id, player_id, server_id, boss_id, "
                        + "period, damage, result) VALUES (?, ?, ?, ?, ?, ?, ?)",
                battleId, playerId, serverId, bossId, period, damage, result);
        jdbc.update("UPDATE world_boss_record SET damage = damage + ?, "
                        + "best_damage = GREATEST(best_damage, ?) "
                        + "WHERE player_id = ? AND boss_id = ? AND period = ?",
                damage, damage, playerId, bossId, period);

        // 5) 奖励：不论胜负都发（按伤害参战就有）
        List<DropDef.Item> granted = grantedItems(boss);
        Map<String, Long> balances = grantRewards(playerId, rid, granted);

        Map<String, Object> rec = myRecord(playerId, bossId, period);
        int attempts = intOf(rec.get("attempts"));
        out.put("bossId", bossId);
        out.put("bossName", boss.name());
        out.put("period", period);
        out.put("damage", damage);
        out.put("totalDamage", longOf(rec.get("damage")));
        out.put("attempts", attempts);
        out.put("remainingAttempts", Math.max(0, maxAttempts - attempts));
        out.put("bestDamage", longOf(rec.get("best_damage")));
        out.put("rewards", rewardRows(granted));
        out.put("balances", balances);
        return out;
    }

    /**
     * 占一次挑战机会。
     *
     * <p>用<b>条件更新</b>而不是「先查再改」：查和改之间会被并发插进来，
     * 两个请求都查到 attempts=2，然后都写成 3——次数就多发了一次。
     * {@code WHERE attempts < 上限} 让数据库自己判胜负，影响行数不是 1 就是次数已用完。
     */
    private void reserveAttempt(long playerId, int serverId, int bossId, String period, int maxAttempts) {
        // 先保证行存在（主键 player_id + boss_id + period），后面的条件更新才有行可改
        jdbc.update("INSERT INTO world_boss_record (player_id, server_id, boss_id, period, "
                        + "damage, attempts, best_damage) VALUES (?, ?, ?, ?, 0, 0, 0) "
                        + "ON DUPLICATE KEY UPDATE player_id = player_id",
                playerId, serverId, bossId, period);
        int updated = jdbc.update("UPDATE world_boss_record SET attempts = attempts + 1 "
                        + "WHERE player_id = ? AND boss_id = ? AND period = ? AND attempts < ?",
                playerId, bossId, period, maxAttempts);
        if (updated != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "本周挑战次数已用完（每周 " + maxAttempts + " 次），下周一重置");
        }
    }

    /**
     * 实际要发的奖励项。
     *
     * <p>{@code count<=0} 的条目是「不发」，不是「发 0」——
     * 后者会被 {@link SettleService.Change} 当成无效流水拒掉（它明确禁止 delta=0）。
     */
    private static List<DropDef.Item> grantedItems(WorldBossDef.Boss boss) {
        List<DropDef.Item> out = new ArrayList<>();
        if (boss.rewards() == null) {
            return out;
        }
        for (DropDef.Item it : boss.rewards()) {
            if (it == null || it.key() == null || it.key().isBlank() || it.count() <= 0) {
                continue;
            }
            out.add(it);
        }
        return out;
    }

    /** 发奖励：不论胜负都发配置里的一份。 */
    private Map<String, Long> grantRewards(long playerId, String rid, List<DropDef.Item> items) {
        if (items.isEmpty()) {
            return Map.of();
        }
        List<SettleService.Change> changes = new ArrayList<>();
        for (DropDef.Item it : items) {
            changes.add(new SettleService.Change(it.key(), it.count()));
        }
        return settle.settle(playerId, changes, REASON_WORLD_BOSS, rid);
    }

    // ---------------------------------------------------------------- 伤害统计

    /**
     * 从战报事件流里统计玩家造成的伤害。
     *
     * <p><b>为什么只能从事件流里算</b>：客户端播放的就是这份事件流，
     * 玩家看到的飘字数字是这些 DAMAGE 事件累加出来的。
     * 服务端另算一套（按战力估算、或者让引擎直接吐一个总数），
     * 就会出现「玩家打了 12000，榜单只有 9800」——这种不一致一旦出现就没法解释，
     * 玩家会认为榜单在吞伤害。
     *
     * <p><b>口径与引擎的胜负判定完全一致</b>：{@code BattleEngine.damageBySide(1)} 做的也是
     * 「把 src 属于我方（side=1）的 DAMAGE 事件累加」。所以榜单分数与战报里
     * 「按伤害排名」的 WIN/LOSE 说的是同一件事，不会出现「赢的人伤害更低」。
     *
     * @param report 战报（{@code report.events} + {@code report.units}）
     * @return 我方造成的总伤害
     */
    static long damageOf(Map<String, Object> report) {
        Set<String> mine = playerUnitIds(report);
        long sum = 0L;
        for (Map<String, Object> e : eventsOf(report)) {
            if (!EVENT_DAMAGE.equals(String.valueOf(e.get("type")))) {
                continue;
            }
            Object src = e.get("src");
            if (src == null) {
                continue;
            }
            String srcId = String.valueOf(src);
            // 战报里我方单位 id 是 p{slot}（SkillExecutor.unitIdOf 的约定）。
            // 优先用单位快照判阵营；快照缺失时退回前缀规则——宁可算出一个数，也不要静默算成 0。
            boolean fromPlayer = mine.isEmpty() ? srcId.startsWith("p") : mine.contains(srcId);
            if (fromPlayer) {
                sum += longOf(e.get("value"));
            }
        }
        return sum;
    }

    /** 战报里我方（side=1）的单位 id 集合。 */
    private static Set<String> playerUnitIds(Map<String, Object> report) {
        Set<String> ids = new HashSet<>();
        Object units = report.get("units");
        if (units instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m && intOf(m.get("side")) == SIDE_PLAYER) {
                    Object uid = m.get("unitId");
                    if (uid != null) {
                        ids.add(String.valueOf(uid));
                    }
                }
            }
        }
        return ids;
    }

    /** 战报事件流。 */
    private static List<Map<String, Object>> eventsOf(Map<String, Object> report) {
        List<Map<String, Object>> out = new ArrayList<>();
        Object events = report.get("events");
        if (events instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> row = (Map<String, Object>) m;
                    out.add(row);
                }
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- 查询

    /** 本周自己在各 Boss 上的记录：bossId -> 行。 */
    private Map<Integer, Map<String, Object>> myRecords(long playerId, String period) {
        Map<Integer, Map<String, Object>> out = new LinkedHashMap<>();
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT boss_id, damage, attempts, best_damage FROM world_boss_record "
                        + "WHERE player_id = ? AND period = ?", playerId, period)) {
            out.put(intOf(row.get("boss_id")), row);
        }
        return out;
    }

    /** 本周自己在某个 Boss 上的记录。 */
    private Map<String, Object> myRecord(long playerId, int bossId, String period) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT damage, attempts, best_damage FROM world_boss_record "
                        + "WHERE player_id = ? AND boss_id = ? AND period = ?",
                playerId, bossId, period);
        return rows.isEmpty() ? Map.of() : rows.get(0);
    }

    /** 玩家所在区服。 */
    private int serverIdOf(long playerId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT server_id FROM player WHERE id = ?", Integer.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在：" + playerId);
        }
        return rows.get(0);
    }

    /** 读世界 Boss 配置（shared-config 优先，内置 provisional 兜底）。 */
    private WorldBossDef loadDef() {
        return config.read("worldboss", WorldBossDef.class);
    }

    /** 按 id 找 Boss；找不到直接拒，不静默挑一个近似的。 */
    private WorldBossDef.Boss findBoss(WorldBossDef def, int bossId) {
        for (WorldBossDef.Boss b : def.bosses()) {
            if (b.bossId() == bossId) {
                return b;
            }
        }
        throw new BizException(ErrorCode.PARAM_INVALID, "世界 Boss 不存在：" + bossId);
    }

    /** 奖励行（给客户端展示）。 */
    private static List<Map<String, Object>> rewardRows(List<DropDef.Item> items) {
        List<Map<String, Object>> rows = new ArrayList<>();
        if (items == null) {
            return rows;
        }
        for (DropDef.Item it : items) {
            if (it == null || it.key() == null) {
                continue;
            }
            rows.add(Map.of("key", it.key(), "count", it.count()));
        }
        return rows;
    }

    private static int intOf(Object v) {
        if (v instanceof Number n) {
            return n.intValue();
        }
        if (v == null) {
            return 0;
        }
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0;
        }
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
