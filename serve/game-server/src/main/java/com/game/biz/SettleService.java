package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.ItemDef;
import com.game.config.ItemKeys;
import com.game.config.SharedConfig;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 唯一的资产结算入口（铁律第 5 条、02 §3.3）。
 *
 * <p><b>全项目只有这一个类能改玩家资产。</b>理由不是洁癖：这类游戏出客诉的第一名
 * 就是「我的元宝少了」「我买了两个东西只扣了一份」，而这类问题的根因几乎都是
 * 某处业务代码图方便直接 UPDATE 了 wallet，绕过了记账与事务。
 *
 * <p>三条硬规则：
 * <ol>
 *   <li><b>一个事务</b>：扣/加与记流水要么全成，要么全不成。</li>
 *   <li><b>必须记流水</b>：每一笔变动写一行 {@code asset_log}，含变动前后余额。</li>
 *   <li><b>扣减走条件更新</b>：{@code UPDATE ... WHERE balance >= x}，
 *       靠影响行数判断成败，不做「先查再扣」——那两步之间会被并发插进来。</li>
 * </ol>
 *
 * <p>幂等由调用方用 {@link IdempotentService#claim} 在<b>外层</b>包住整个业务方法；
 * 若业务失败，调用方必须 {@link IdempotentService#release}，否则该 rid 会被
 * 永久占住、客户端再也重试不了。
 */
@Profile("!local")
@Service
public class SettleService {

    /** 货币：直接对应 wallet 表列。名单定义在 {@link ItemKeys}，与配置校验共用一份。 */
    public static final String COIN = ItemKeys.COIN;
    public static final String SILVER = ItemKeys.SILVER;
    public static final String STAMINA = ItemKeys.STAMINA;
    public static final String DIAMOND = ItemKeys.DIAMOND;

    /** 结算来源，写进 asset_log.reason，便于日报与客诉按来源聚合。 */
    public static final String REASON_INIT = "INIT";
    public static final String REASON_GM_GRANT = "GM_GRANT";
    public static final String REASON_BATTLE_REWARD = "BATTLE_REWARD";
    public static final String REASON_SHOP_BUY = "SHOP_BUY";
    public static final String REASON_CARD_UPGRADE = "CARD_UPGRADE";
    public static final String REASON_GACHA = "GACHA";
    public static final String REASON_IDLE = "IDLE";
    public static final String REASON_QUICK_IDLE = "QUICK_IDLE";
    public static final String REASON_STAMINA_REGEN = "STAMINA_REGEN";
    public static final String REASON_SWEEP = "SWEEP";
    public static final String REASON_TASK = "TASK";

    private final JdbcTemplate jdbc;
    private final SharedConfig config;

    public SettleService(JdbcTemplate jdbc, SharedConfig config) {
        this.jdbc = jdbc;
        this.config = config;
    }

    /**
     * 一笔资产变动。
     *
     * @param itemKey {@code coin/silver/stamina/diamond} 或道具 id
     * @param delta   正入负出；不允许为 0（那是一条毫无意义的流水）
     */
    public record Change(String itemKey, long delta) {
        public Change {
            if (itemKey == null || itemKey.isBlank()) {
                throw new BizException(ErrorCode.PARAM_INVALID, "itemKey 不能为空");
            }
            if (delta == 0) {
                throw new BizException(ErrorCode.PARAM_INVALID,
                        "delta 不能为 0：delta=0 的流水只会污染对账，却查不出任何问题");
            }
        }
    }

    /**
     * 结算一次资产变动。
     *
     * @param playerId 玩家
     * @param reason   来源，如 {@link #REASON_INIT}
     * @param rid      触发本次变动的请求 id，可为空（如系统初始化）
     * @return 变动后的各项余额，供接口直接回给客户端
     */
    @Transactional
    public Map<String, Long> settle(long playerId, List<Change> changes, String reason, String rid) {
        if (changes == null || changes.isEmpty()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "结算内容为空，没有任何资产要变动");
        }
        if (reason == null || reason.isBlank()) {
            // 没有来源的流水等于没有流水：出事时不知道是谁发的
            throw new BizException(ErrorCode.PARAM_INVALID, "结算必须带 reason（来源）");
        }

        long serverId = requireServerId(playerId);
        Map<String, Long> balances = new LinkedHashMap<>();

        // 同一 itemKey 出现在多条里时先合并：合并后的每一次都是原子的，
        // 分开扣则可能出现「先加后扣」把余额短暂抬高的窗口。
        Map<String, Long> merged = new LinkedHashMap<>();
        for (Change c : changes) {
            merged.merge(c.itemKey(), c.delta(), Long::sum);
        }

        for (Map.Entry<String, Long> e : merged.entrySet()) {
            String key = e.getKey();
            long delta = e.getValue();
            if (delta == 0) {
                continue; // 加了又减抵掉了，不记流水
            }
            long after = isCurrency(key)
                    ? applyCurrency(playerId, key, delta)
                    : applyItem(playerId, key, delta);
            balances.put(key, after);
            writeLog(playerId, serverId, key, delta, after - delta, after, reason, rid);
        }
        return balances;
    }

    /** 新角色初始资源。走 settle 而不是直接 INSERT——初始资源也必须有流水。 */
    @Transactional
    public Map<String, Long> grantInitial(long playerId, String rid) {
        return settle(playerId, List.of(
                new Change(COIN, config.requireConst("player.initial_coin")),
                new Change(SILVER, config.requireConst("player.initial_silver")),
                new Change(STAMINA, config.requireConst("player.initial_stamina"))),
                REASON_INIT, rid);
    }

    // ---------------------------------------------------------------- 内部

    private long requireServerId(long playerId) {
        // queryForObject 查不到会抛 EmptyResultDataAccessException 而不是返回 null，
        // 那样「玩家不存在」会变成看不懂的 99999。用 queryForList 才能自己判空。
        List<Long> rows = jdbc.queryForList(
                "SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    public static boolean isCurrency(String key) {
        return key != null && ItemKeys.CURRENCIES.contains(key);
    }

    /** 货币：用条件更新做原子扣减，靠影响行数判成败，绝不「先查再扣」。 */
    private long applyCurrency(long playerId, String key, long delta) {
        String col = key; // key 就是列名，白名单在上面 isCurrency 收窄过了
        int rows;
        if (delta > 0) {
            rows = jdbc.update("UPDATE wallet SET `" + col + "` = `" + col + "` + ? WHERE player_id = ?",
                    delta, playerId);
        } else {
            rows = jdbc.update("UPDATE wallet SET `" + col + "` = `" + col + "` + ? "
                    + "WHERE player_id = ? AND `" + col + "` >= ?",
                    delta, playerId, -delta);
        }
        if (rows != 1) {
            if (delta < 0) {
                Long bal = jdbc.queryForObject(
                        "SELECT `" + col + "` FROM wallet WHERE player_id = ?", Long.class, playerId);
                throw new BizException(ErrorCode.BIZ_ERROR,
                        key + " 余额不足，当前 " + (bal == null ? 0 : bal) + "，需要 " + (-delta));
            }
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "钱包不存在或更新失败 player_id=" + playerId);
        }
        return readBalance(playerId, key);
    }

    /**
     * 道具：不存在则建行；扣到 0 保留 0 行（历史流水要能查到它曾存在）。
     *
     * <p><b>装备走另一条路</b>（波 4）：装备是<b>实例</b>，不是背包里的数量。
     * 发放即创建 {@code player_equip} 行（契约 schema-equipment.md §2.1）。
     *
     * <p>为什么分派点在这里而不是各个发放处：发放点有十几处（副本、邮件、活动……），
     * 各改一遍必然出现「副本发的装备是实例、邮件发的还是堆」。
     * 这里是全项目唯一的资产入口，分派一次就一致。
     */
    private long applyItem(long playerId, String key, long delta) {
        ItemDef def = config.item(key).orElse(null);
        if (def != null && def.isEquip()) {
            return applyEquip(playerId, def, delta);
        }
        try {
            jdbc.update("INSERT INTO player_item (player_id, item_key, count) VALUES (?, ?, 0) "
                    + "ON DUPLICATE KEY UPDATE player_id = player_id", playerId, key);
        } catch (DuplicateKeyException ignored) {
            // 已存在，走下面的条件更新
        }

        int rows;
        if (delta > 0) {
            rows = jdbc.update("UPDATE player_item SET `count` = `count` + ? "
                    + "WHERE player_id = ? AND item_key = ?", delta, playerId, key);
        } else {
            rows = jdbc.update("UPDATE player_item SET `count` = `count` + ? "
                    + "WHERE player_id = ? AND item_key = ? AND `count` >= ?",
                    delta, playerId, key, -delta);
        }
        if (rows != 1) {
            if (delta < 0) {
                Long cnt = jdbc.queryForObject(
                        "SELECT `count` FROM player_item WHERE player_id = ? AND item_key = ?",
                        Long.class, playerId, key);
                throw new BizException(ErrorCode.BIZ_ERROR,
                        "道具 " + key + " 数量不足，当前 " + (cnt == null ? 0 : cnt) + "，需要 " + (-delta));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "道具写入失败 player_id=" + playerId);
        }
        return readBalance(playerId, key);
    }

    private long readBalance(long playerId, String key) {
        Long v = isCurrency(key)
                ? jdbc.queryForObject("SELECT `" + key + "` FROM wallet WHERE player_id = ?",
                Long.class, playerId)
                : jdbc.queryForObject(
                "SELECT `count` FROM player_item WHERE player_id = ? AND item_key = ?",
                Long.class, playerId, key);
        return v == null ? 0L : v;
    }

    private void writeLog(long playerId, long serverId, String itemKey, long delta,
                          long before, long after, String reason, String rid) {
        jdbc.update("INSERT INTO asset_log "
                        + "(player_id, server_id, item_key, delta, balance_before, balance, reason, rid) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                playerId, serverId, itemKey, delta, before, after, reason, rid);
    }

    /**
     * 装备发放：创建实例行（波 4）。
     *
     * <p>回收（负数）本期不支持——装备分解的产出口径由内容线出表后再开，
     * 没有口径就不能凭空给玩家发碎片。
     */
    private long applyEquip(long playerId, ItemDef def, long delta) {
        if (delta <= 0) {
            throw new BizException(ErrorCode.BIZ_ERROR, "装备暂不支持回收（本期未开放装备分解）");
        }
        long serverId = requireServerId(playerId);
        for (long i = 0; i < delta; i++) {
            jdbc.update("INSERT INTO player_equip (player_id, server_id, item_key) VALUES (?, ?, ?)",
                    playerId, serverId, def.key());
        }
        Long cnt = jdbc.queryForObject(
                "SELECT COUNT(*) FROM player_equip WHERE player_id = ? AND item_key = ?",
                Long.class, playerId, def.key());
        return cnt == null ? 0L : cnt;
    }

    /** 玩家全部货币余额，用于接口回包。 */
    public Map<String, Long> walletOf(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT coin, silver, stamina, diamond FROM wallet WHERE player_id = ?", playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "钱包不存在: " + playerId);
        }
        Map<String, Long> out = new LinkedHashMap<>();
        Map<String, Object> r = rows.get(0);
        for (String k : List.of(COIN, SILVER, STAMINA, DIAMOND)) {
            out.put(k, ((Number) r.get(k)).longValue());
        }
        return out;
    }

    /** 玩家道具列表。 */
    public List<Map<String, Object>> itemsOf(long playerId) {
        return jdbc.queryForList(
                "SELECT item_key, `count` FROM player_item WHERE player_id = ? AND `count` > 0 "
                        + "ORDER BY item_key", playerId);
    }

    /** 某资源的变动流水，倒序，用于客诉排查。 */
    public List<Map<String, Object>> logsOf(long playerId, String itemKey, int limit) {
        return jdbc.queryForList(
                "SELECT item_key, delta, balance_before, balance, reason, rid, created_at "
                        + "FROM asset_log WHERE player_id = ? AND item_key = ? "
                        + "ORDER BY id DESC LIMIT ?", playerId, itemKey, limit);
    }
}
