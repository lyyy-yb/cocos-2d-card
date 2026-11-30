package com.game.wave4.card;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.LineupService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.CardGrowthDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 卡牌养成：升星 / 突破 / 碎片合成 / 分解 / 锁定。
 *
 * <p>契约见 {@code doc/contracts/schema-card-growth.md}。
 *
 * <p><b>三条硬规则</b>：
 * <ol>
 * <li>养成数值一律来自配置表（{@code card-growth}），服务端不现编、客户端不自算；</li>
 * <li>所有资产变动走 {@link SettleService}——全项目唯一的资产入口（记账 + 事务）；</li>
 * <li>并发写用条件更新兜住：{@code WHERE star = 旧值}，影响行数不是 1 就回滚。</li>
 * </ol>
 *
 * <p><b>为什么扣费在前、写在后</b>：{@code SettleService} 与本方法同事务，
 * 扣费成功而写入失败会整体回滚；而反过来（先写后扣）会留下「升了星没扣钱」的卡。
 */
@Profile("!local")
@Service
public class CardGrowthService {

    /** 结算来源码：升星。 */
    public static final String REASON_STAR = "CARD_STAR";
    /** 结算来源码：突破。 */
    public static final String REASON_BREAKTHROUGH = "CARD_BREAKTHROUGH";
    /** 结算来源码：碎片合成。 */
    public static final String REASON_COMPOSE = "CARD_COMPOSE";
    /** 结算来源码：分解。 */
    public static final String REASON_DECOMPOSE = "CARD_DECOMPOSE";

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;
    private final LineupService lineups;
    private final ObjectMapper json;

    public CardGrowthService(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                             LineupService lineups, ObjectMapper json) {
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
        this.lineups = lineups;
        this.json = json;
    }

    // ---------------------------------------------------------------- 预览

    /**
     * 成长预览：客户端显示「再升一星要多少」。
     *
     * <p>花费一律服务端下发（铁律：养成数值客户端不自算）。
     * <p>养成配置整表缺失时也要能返回——预览不能因为内容线还没出表就报错。
     */
    public Map<String, Object> preview(long playerId, long cardUid) {
        Map<String, Object> card = cardOf(playerId, cardUid);
        int roleId = intOf(card.get("role_id"));
        int star = intOf(card.get("star"));
        int breakthrough = intOf(card.get("breakthrough"));
        int maxStar = config.requireConstInt("card.max_star");
        int maxBreakthrough = config.requireConstInt("card.max_breakthrough");

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cardUid", cardUid);
        out.put("roleId", roleId);
        out.put("star", star);
        out.put("breakthrough", breakthrough);
        out.put("maxStar", maxStar);
        out.put("maxBreakthrough", maxBreakthrough);
        out.put("locked", intOf(card.get("locked")) == 1);

        CardGrowthDef g = config.cardGrowthOf(roleId).orElse(null);
        if (g == null) {
            out.put("available", false);
            out.put("shardKey", null);
            out.put("shardOwned", 0L);
            out.put("nextStarCost", null);
            out.put("nextBreakthroughCost", null);
            out.put("decomposeGain", null);
            return out;
        }
        out.put("available", true);
        out.put("shardKey", g.shardKey());
        out.put("shardOwned", itemCount(playerId, g.shardKey()));
        out.put("nextStarCost", nextStarCost(g, star, maxStar));
        out.put("nextBreakthroughCost", nextBreakthroughCost(g, breakthrough, maxBreakthrough));
        out.put("decomposeGain", decomposeGain(g, star));
        return out;
    }

    // ---------------------------------------------------------------- 写操作

    /** 升 1 星：扣碎片 + 银两，星级 +1。 */
    @Transactional
    public Map<String, Object> star(long playerId, long cardUid, String rid) {
        Map<String, Object> card = cardOf(playerId, cardUid);
        int roleId = intOf(card.get("role_id"));
        CardGrowthDef g = growthOf(roleId);
        int star = intOf(card.get("star"));
        int maxStar = config.requireConstInt("card.max_star");
        if (star >= maxStar) {
            throw new BizException(ErrorCode.BIZ_ERROR, "已达星级上限 " + maxStar);
        }
        CardGrowthDef.Cost cost = nextStarCost(g, star, maxStar);
        if (cost == null) {
            throw new BizException(ErrorCode.BIZ_ERROR, "缺少第 " + (star + 1) + " 星的消耗配置");
        }
        List<SettleService.Change> changes = new ArrayList<>();
        if (cost.silver() > 0) {
            changes.add(new SettleService.Change(SettleService.SILVER, -cost.silver()));
        }
        if (cost.shards() > 0) {
            changes.add(new SettleService.Change(g.shardKey(), -cost.shards()));
        }
        if (changes.isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "升星消耗配置为空，拒绝白嫖升星");
        }
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_STAR, rid);
        int updated = jdbc.update(
                "UPDATE player_card SET star = star + 1 WHERE card_uid = ? AND player_id = ? AND star = ?",
                cardUid, playerId, star);
        if (updated != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "卡牌星级已被其它请求修改，请重试");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cardUid", cardUid);
        out.put("roleId", roleId);
        out.put("star", star + 1);
        out.put("breakthrough", intOf(card.get("breakthrough")));
        out.put("balances", balances);
        out.put("power", lineups.refreshPlayerPower(playerId));
        return out;
    }

    /** 突破 1 阶：扣突破石 + 银两，突破阶数 +1。 */
    @Transactional
    public Map<String, Object> breakthrough(long playerId, long cardUid, String rid) {
        Map<String, Object> card = cardOf(playerId, cardUid);
        int roleId = intOf(card.get("role_id"));
        CardGrowthDef g = growthOf(roleId);
        int bt = intOf(card.get("breakthrough"));
        int maxBt = config.requireConstInt("card.max_breakthrough");
        if (bt >= maxBt) {
            throw new BizException(ErrorCode.BIZ_ERROR, "已达突破上限 " + maxBt);
        }
        CardGrowthDef.BreakthroughCost cost = nextBreakthroughCost(g, bt, maxBt);
        if (cost == null) {
            throw new BizException(ErrorCode.BIZ_ERROR, "缺少第 " + (bt + 1) + " 阶的消耗配置");
        }
        List<SettleService.Change> changes = new ArrayList<>();
        if (cost.silver() > 0) {
            changes.add(new SettleService.Change(SettleService.SILVER, -cost.silver()));
        }
        if (cost.count() > 0) {
            changes.add(new SettleService.Change(cost.itemKey(), -cost.count()));
        }
        if (changes.isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "突破消耗配置为空，拒绝白嫖突破");
        }
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_BREAKTHROUGH, rid);
        int updated = jdbc.update(
                "UPDATE player_card SET breakthrough = breakthrough + 1 "
                        + "WHERE card_uid = ? AND player_id = ? AND breakthrough = ?",
                cardUid, playerId, bt);
        if (updated != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "卡牌突破阶数已被其它请求修改，请重试");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cardUid", cardUid);
        out.put("roleId", roleId);
        out.put("star", intOf(card.get("star")));
        out.put("breakthrough", bt + 1);
        out.put("balances", balances);
        out.put("power", lineups.refreshPlayerPower(playerId));
        return out;
    }

    /** 碎片合成：用碎片换 1 张新卡实例（指定武将，不做随机池）。 */
    @Transactional
    public Map<String, Object> compose(long playerId, int roleId, String rid) {
        RoleDef role = config.roles().get(roleId);
        if (role == null || !role.isHero()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "只能合成武将卡：roleId=" + roleId);
        }
        CardGrowthDef g = growthOf(roleId);
        CardGrowthDef.Cost cost = g.composeCost();
        if (cost == null || cost.shards() <= 0) {
            throw new BizException(ErrorCode.BIZ_ERROR, "缺少该武将的碎片合成配置");
        }
        List<SettleService.Change> changes = new ArrayList<>();
        if (cost.silver() > 0) {
            changes.add(new SettleService.Change(SettleService.SILVER, -cost.silver()));
        }
        changes.add(new SettleService.Change(g.shardKey(), -cost.shards()));
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_COMPOSE, rid);

        long serverId = serverIdOf(playerId);
        jdbc.update("INSERT INTO player_card (player_id, server_id, role_id) VALUES (?, ?, ?)",
                playerId, serverId, roleId);
        Long uid = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        if (uid == null || uid <= 0) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "碎片合成失败：拿不到 card_uid");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("newCardUid", uid);
        out.put("roleId", roleId);
        out.put("balances", balances);
        out.put("power", lineups.refreshPlayerPower(playerId));
        return out;
    }

    /** 分解：卡 → 碎片 + 银两。锁定卡与上阵卡一律拒绝。 */
    @Transactional
    public Map<String, Object> decompose(long playerId, long cardUid, String rid) {
        Map<String, Object> card = cardOf(playerId, cardUid);
        int roleId = intOf(card.get("role_id"));
        if (intOf(card.get("locked")) == 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "已锁定的卡不能分解");
        }
        requireNotOnDuty(playerId, cardUid);
        CardGrowthDef g = growthOf(roleId);
        int star = intOf(card.get("star"));
        Map<String, Long> gain = decomposeGain(g, star);
        List<SettleService.Change> changes = new ArrayList<>();
        if (gain.get("shards") > 0) {
            changes.add(new SettleService.Change(g.shardKey(), gain.get("shards")));
        }
        if (gain.get("silver") > 0) {
            changes.add(new SettleService.Change(SettleService.SILVER, gain.get("silver")));
        }
        if (changes.isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "分解产出配置为空，拒绝删卡");
        }
        Map<String, Long> balances = settle.settle(playerId, changes, REASON_DECOMPOSE, rid);
        int deleted = jdbc.update(
                "DELETE FROM player_card WHERE card_uid = ? AND player_id = ? AND locked = 0",
                cardUid, playerId);
        if (deleted != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "分解失败：卡的状态已变化，请重试");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cardUid", cardUid);
        out.put("roleId", roleId);
        out.put("gain", gain);
        out.put("balances", balances);
        out.put("power", lineups.refreshPlayerPower(playerId));
        return out;
    }

    /** 锁定 / 解锁。重复锁定同一状态直接回当前状态，不报错。 */
    @Transactional
    public Map<String, Object> lock(long playerId, long cardUid, boolean locked, String rid) {
        Map<String, Object> card = cardOf(playerId, cardUid);
        boolean now = intOf(card.get("locked")) == 1;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cardUid", cardUid);
        out.put("roleId", intOf(card.get("role_id")));
        out.put("locked", locked);
        if (now == locked) {
            // 已经是这个状态：不重复写，也不报错——客户端重试不该收到失败
            return out;
        }
        int updated = jdbc.update(
                "UPDATE player_card SET locked = ? WHERE card_uid = ? AND player_id = ?",
                locked ? 1 : 0, cardUid, playerId);
        if (updated != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "锁定状态已被其它请求修改，请重试");
        }
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /** 读卡（带归属校验）。查不到一律回「卡不存在或不属于当前玩家」，不区分两者。 */
    private Map<String, Object> cardOf(long playerId, long cardUid) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT role_id, level, star, breakthrough, locked FROM player_card "
                        + "WHERE card_uid = ? AND player_id = ?",
                cardUid, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "卡不存在或不属于当前玩家: " + cardUid);
        }
        return rows.get(0);
    }

    /** 取养成配置；缺表或缺这一行都回「未开放」，不 500。 */
    private CardGrowthDef growthOf(int roleId) {
        if (config.cardGrowth().isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "卡牌养成未开放：内容线还没出 card-growth 表");
        }
        return config.cardGrowthOf(roleId).orElseThrow(() -> new BizException(
                ErrorCode.BIZ_ERROR, "该武将还没有养成配置（card-growth 缺 roleId=" + roleId + "）"));
    }

    /** 升到下一星的消耗；已到上限返回 null。 */
    private CardGrowthDef.Cost nextStarCost(CardGrowthDef g, int star, int maxStar) {
        if (star >= maxStar || g.starCost() == null || g.starCost().size() <= star) {
            return null;
        }
        return g.starCost().get(star);
    }

    /** 突破到下一阶的消耗；已到上限返回 null。 */
    private CardGrowthDef.BreakthroughCost nextBreakthroughCost(CardGrowthDef g, int bt, int maxBt) {
        if (bt >= maxBt || g.breakthroughCost() == null || g.breakthroughCost().size() <= bt) {
            return null;
        }
        return g.breakthroughCost().get(bt);
    }

    /** 分解产出：基础碎片 + 每星碎片；银两另算。 */
    private Map<String, Long> decomposeGain(CardGrowthDef g, int star) {
        Map<String, Long> gain = new LinkedHashMap<>();
        long shards = 0;
        long silver = 0;
        if (g.decompose() != null) {
            shards = g.decompose().shards() + g.decompose().shardsPerStar() * Math.max(0, star);
            silver = g.decompose().silver();
        }
        gain.put("shards", shards);
        gain.put("silver", silver);
        return gain;
    }

    /**
     * 拦截「正在服役」的卡：任何阵容类型里上阵的卡、君主链接的卡。
     *
     * <p>阵容存的是 JSON 数组（数字=card_uid、字符串 "LORD"=君主），
     * 所以这里要<b>遍历所有阵容类型</b>——只查主线阵容会漏掉擂台防守阵容。
     */
    private void requireNotOnDuty(long playerId, long cardUid) {
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT type, slots_json FROM formation WHERE player_id = ?", playerId)) {
            if (slotsContain(row.get("slots_json"), cardUid)) {
                throw new BizException(ErrorCode.BIZ_ERROR,
                        "上阵中的卡不能分解，请先撤下（阵容 " + row.get("type") + "）");
            }
        }
        List<Long> linked = jdbc.queryForList(
                "SELECT linked_card_uid FROM player_lord WHERE player_id = ? AND linked_card_uid = ?",
                Long.class, playerId, cardUid);
        if (!linked.isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "君主链接的卡不能分解");
        }
    }

    /** 阵容 JSON 里有没有这张卡。 */
    private boolean slotsContain(Object raw, long cardUid) {
        if (raw == null) {
            return false;
        }
        try {
            List<Object> slots = json.readValue(String.valueOf(raw),
                    json.getTypeFactory().constructCollectionType(List.class, Object.class));
            for (Object cell : slots) {
                if (cell instanceof Number n && n.longValue() == cardUid) {
                    return true;
                }
            }
        } catch (Exception e) {
            // 阵容数据坏了不该让分解接口整个挂掉：当作「解析不出来 = 不在上阵」，
            // 真要保护这张卡，放进锁定即可（锁定是显式意图，比解析更可靠）。
            return false;
        }
        return false;
    }

    /** 玩家某个道具的数量。 */
    private long itemCount(long playerId, String itemKey) {
        List<Long> rows = jdbc.queryForList(
                "SELECT `count` FROM player_item WHERE player_id = ? AND item_key = ?",
                Long.class, playerId, itemKey);
        return rows.isEmpty() ? 0L : rows.get(0);
    }

    /** 玩家所在服。 */
    private long serverIdOf(long playerId) {
        List<Long> rows = jdbc.queryForList("SELECT server_id FROM player WHERE id = ?",
                Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    /**
     * 取 int 值。
     *
     * <p><b>为什么还要认 Boolean</b>：{@code player_card.locked} 是 {@code TINYINT(1)}，
     * MySQL 驱动把它映射成 Boolean（不是 Integer）——
     * 直接当 Number 强转会抛 ClassCastException，
     * 而这类错只在真的锁过一次卡之后才出现，测不出来。
     */
    private static int intOf(Object v) {
        if (v == null) {
            return 0;
        }
        if (v instanceof Boolean b) {
            return b ? 1 : 0;
        }
        if (v instanceof Number n) {
            return n.intValue();
        }
        return 0;
    }
}