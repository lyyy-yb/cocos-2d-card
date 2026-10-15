package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.GuideDef;
import com.game.config.SharedConfig;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 卡牌养成（M2 第一步：升级）。
 *
 * <p>先做升级，是因为第 2 章起有卡关墙（00 §3.2）：墙要"卡得住且可归因"，
 * 前提是玩家有办法变强——没有任何成长手段的墙只是死路。
 * 链接给君主的那张卡升级，君主等级同步上涨（等级实时取自链接卡，00 §2.3）。
 */
@Profile("!local")
@Service
public class CardService {

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final SettleService settle;
    private final LineupService lineups;
    private final GuideService guide;

    public CardService(JdbcTemplate jdbc, SharedConfig config, SettleService settle, LineupService lineups,
                       GuideService guide) {
        this.guide = guide;
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
        this.lineups = lineups;
    }

    /** 从 {@code level} 升到 {@code level + 1} 的银两花费，参数全部来自 const 表。 */
    public long upgradeCost(int level) {
        return config.requireConst("card.upgrade_silver_base")
                + config.requireConst("card.upgrade_silver_step") * (level - 1L);
    }

    /**
     * 升 1 级：扣银两（经 settle，留流水）+ 等级 +1，同一事务。
     *
     * <p>等级更新带 {@code WHERE level = 旧等级}：两个并发请求读到同一个旧等级时，
     * 只有一个能更新成功，另一个回滚——不会出现"扣了两次钱只升一级"。
     */
    @Transactional
    public Map<String, Object> upgrade(long playerId, long cardUid, String rid) {
        guide.requireOpen(playerId, GuideDef.UPGRADE);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT level FROM player_card WHERE card_uid = ? AND player_id = ?", cardUid, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "卡不存在或不属于当前玩家: " + cardUid);
        }
        int level = ((Number) rows.get(0).get("level")).intValue();
        int max = config.requireConstInt("card.max_level");
        if (level >= max) {
            throw new BizException(ErrorCode.BIZ_ERROR, "已达等级上限 " + max);
        }
        long cost = upgradeCost(level);
        Map<String, Long> balances = settle.settle(playerId,
                List.of(new SettleService.Change(SettleService.SILVER, -cost)),
                SettleService.REASON_CARD_UPGRADE, rid);
        int updated = jdbc.update(
                "UPDATE player_card SET level = level + 1 WHERE card_uid = ? AND player_id = ? AND level = ?",
                cardUid, playerId, level);
        if (updated != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR, "卡牌等级已被其它请求修改，请重试");
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cardUid", cardUid);
        out.put("level", level + 1);
        out.put("cost", cost);
        out.put("nextCost", level + 1 >= max ? null : upgradeCost(level + 1));
        out.put("balances", balances);
        out.put("power", lineups.refreshPlayerPower(playerId));
        return out;
    }
}
