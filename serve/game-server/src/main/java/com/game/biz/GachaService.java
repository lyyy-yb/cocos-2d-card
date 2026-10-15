package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.GachaDef;
import com.game.config.GuideDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import java.security.SecureRandom;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.IntUnaryOperator;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 抽卡（M2）：单抽 / 十连、硬保底、十连保底，每抽生成一张卡牌实例并逐抽落库。
 *
 * <p><b>概率只来自 gacha.json 的权重</b>：抽取、公示（{@link #pools}）、分布验收测试读的是同一份数据。
 * 随机源是 {@link SecureRandom}——抽卡不需要可重放（不像战斗），需要的是不可预测：
 * 可预测的随机源会让"卡点抽"成为攻略。
 *
 * <p>扣费走 settle（铁律 5），与生成卡牌、更新保底计数、写抽卡记录在<b>同一事务</b>：
 * 任何一步失败都整体回滚，不会出现"钱扣了卡没给"或"卡给了保底没记"。
 */
@Profile("!local")
@Service
public class GachaService {

    public static final String G_HARD = "HARD";
    public static final String G_TEN = "TEN";

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;
    private final SecureRandom random = new SecureRandom();
    private final GuideService guide;

    public GachaService(JdbcTemplate jdbc, SharedConfig config, SettleService settle, GuideService guide) {
        this.guide = guide;
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
    }

    /** 一抽的结果。 */
    public record Pull(int roleId, int rarity, String guarantee) {
    }

    /**
     * 纯函数：按卡池规则连抽 {@code count} 次，返回结果与抽完后的保底计数。
     *
     * <p>规则（顺序固定）：
     * <ol>
     *   <li><b>硬保底</b>：本抽前已连续 {@code pityCount − 1} 抽没出 ≥ pityRarity，本抽只在 ≥ pityRarity 的卡里按权重抽；</li>
     *   <li><b>十连保底</b>：十连的最后一抽，若前 9 抽都没有 ≥ tenRarity，本抽只在 ≥ tenRarity 的卡里按权重抽；</li>
     *   <li>否则全池按权重抽。出了 ≥ pityRarity 就把计数清零，否则 +1。</li>
     * </ol>
     *
     * @param rng 给定上界 n 返回 [0, n) 的随机数；测试传固定序列
     */
    static List<Pull> roll(GachaDef pool, SharedConfig cfg, int count, int pityCounter, IntUnaryOperator rng,
                           int[] counterOut) {
        List<Pull> out = new ArrayList<>();
        int counter = pityCounter;
        boolean gotTen = false;
        for (int i = 0; i < count; i++) {
            String guarantee = null;
            int minRarity = 0;
            if (counter + 1 >= pool.pityCount()) {
                guarantee = G_HARD;
                minRarity = pool.pityRarity();
            } else if (count == 10 && i == 9 && !gotTen) {
                guarantee = G_TEN;
                minRarity = pool.tenRarity();
            }
            RoleDef r = pick(pool, cfg, minRarity, rng);
            out.add(new Pull(r.id(), r.rarity(), guarantee));
            counter = r.rarity() >= pool.pityRarity() ? 0 : counter + 1;
            gotTen |= r.rarity() >= pool.tenRarity();
        }
        counterOut[0] = counter;
        return out;
    }

    /** 在稀有度 ≥ minRarity 的卡里按权重抽一张（minRarity = 0 即全池）。 */
    private static RoleDef pick(GachaDef pool, SharedConfig cfg, int minRarity, IntUnaryOperator rng) {
        int total = 0;
        for (GachaDef.Item it : pool.items()) {
            if (cfg.requireRole(it.roleId()).rarity() >= minRarity) {
                total += it.weight();
            }
        }
        int x = rng.applyAsInt(total);
        for (GachaDef.Item it : pool.items()) {
            RoleDef r = cfg.requireRole(it.roleId());
            if (r.rarity() < minRarity) {
                continue;
            }
            x -= it.weight();
            if (x < 0) {
                return r;
            }
        }
        throw new IllegalStateException("权重区间计算错误：pool=" + pool.id());
    }

    /** 抽卡。{@code count} 只能是 1 或 10。 */
    @Transactional
    public Map<String, Object> draw(long playerId, int poolId, int count, String rid) {
        GachaDef pool = requirePool(poolId);
        guide.requireOpen(playerId, GuideDef.GACHA);
        if (count != 1 && count != 10) {
            throw new BizException(ErrorCode.PARAM_INVALID, "只支持单抽或十连，实际 " + count);
        }
        long cost = count == 1 ? pool.costSingle() : pool.costTen();
        Map<String, Long> balances = settle.settle(playerId,
                List.of(new SettleService.Change(pool.costKey(), -cost)), SettleService.REASON_GACHA, rid);

        long serverId = jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
        // 先确保有行，再 FOR UPDATE 锁住：同一玩家并发抽同一池时，保底计数不会被两次读到同一个旧值
        jdbc.update("INSERT IGNORE INTO player_gacha (player_id, pool_id, server_id) VALUES (?, ?, ?)",
                playerId, poolId, serverId);
        int counter = jdbc.queryForObject(
                "SELECT pity_counter FROM player_gacha WHERE player_id = ? AND pool_id = ? FOR UPDATE",
                Integer.class, playerId, poolId);

        int[] after = new int[1];
        List<Pull> pulls = roll(pool, config, count, counter, random::nextInt, after);

        List<Map<String, Object>> results = new ArrayList<>();
        for (int i = 0; i < pulls.size(); i++) {
            Pull p = pulls.get(i);
            long cardUid = insertCard(playerId, serverId, p.roleId());
            jdbc.update("INSERT INTO gacha_log (player_id, server_id, pool_id, rid, seq, role_id, rarity, card_uid, guarantee) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    playerId, serverId, poolId, rid, i, p.roleId(), p.rarity(), cardUid, p.guarantee());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("roleId", p.roleId());
            m.put("rarity", p.rarity());
            m.put("cardUid", cardUid);
            m.put("guarantee", p.guarantee());
            results.add(m);
        }
        jdbc.update("UPDATE player_gacha SET pity_counter = ?, total_draws = total_draws + ? "
                + "WHERE player_id = ? AND pool_id = ?", after[0], count, playerId, poolId);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("poolId", poolId);
        out.put("results", results);
        out.put("balances", balances);
        out.put("pityCounter", after[0]);
        out.put("pityRemaining", pool.pityCount() - after[0]);
        return out;
    }

    /**
     * 卡池列表与公示概率（合规：公示所有可抽物品及概率，00 §5.1）。
     *
     * <p>百分比由权重直接得出（weight / 100），与抽取用的是同一个数，不存在第二份手写概率。
     */
    public List<Map<String, Object>> pools(long playerId) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (GachaDef g : config.gachas().values()) {
            List<Integer> counters = jdbc.queryForList(
                    "SELECT pity_counter FROM player_gacha WHERE player_id = ? AND pool_id = ?",
                    Integer.class, playerId, g.id());
            int counter = counters.isEmpty() ? 0 : counters.get(0);
            List<Map<String, Object>> items = new ArrayList<>();
            for (GachaDef.Item it : g.items()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("roleId", it.roleId());
                m.put("rarity", config.requireRole(it.roleId()).rarity());
                m.put("weight", it.weight());
                m.put("percent", String.format("%d.%02d%%", it.weight() / 100, it.weight() % 100));
                items.add(m);
            }
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("poolId", g.id());
            p.put("nameTerm", g.nameTerm());
            p.put("costKey", g.costKey());
            p.put("costSingle", g.costSingle());
            p.put("costTen", g.costTen());
            p.put("pityRarity", g.pityRarity());
            p.put("pityCount", g.pityCount());
            p.put("tenRarity", g.tenRarity());
            p.put("pityRemaining", g.pityCount() - counter);
            p.put("items", items);
            out.add(p);
        }
        return out;
    }

    private GachaDef requirePool(int poolId) {
        GachaDef g = config.gachas().get(poolId);
        if (g == null) {
            throw new BizException(ErrorCode.PARAM_INVALID, "卡池不存在: " + poolId);
        }
        return g;
    }

    private long insertCard(long playerId, long serverId, int roleId) {
        KeyHolder kh = new GeneratedKeyHolder();
        jdbc.update(con -> {
            PreparedStatement ps = con.prepareStatement(
                    "INSERT INTO player_card (player_id, server_id, role_id) VALUES (?, ?, ?)",
                    Statement.RETURN_GENERATED_KEYS);
            ps.setLong(1, playerId);
            ps.setLong(2, serverId);
            ps.setInt(3, roleId);
            return ps;
        }, kh);
        return kh.getKey().longValue();
    }
}
