package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.GuideDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 功能开放与新手引导（M3）。
 *
 * <p>开放规则全在 guide.json：通关某关即开放某功能。<b>服务端是唯一防线</b>——
 * 招募、升级、挂机、快速挂机、扫荡的入口都先调 {@link #requireOpen}，客户端藏按钮只是体验。
 * 开放状态按通关进度现查，不存库；库里只记哪些开放引导已经弹过（V11）。
 */
@Profile("!local")
@Service
public class GuideService {

    private final JdbcTemplate jdbc;
    private final SharedConfig config;

    public GuideService(JdbcTemplate jdbc, SharedConfig config) {
        this.jdbc = jdbc;
        this.config = config;
    }

    /** 功能没开放就拒绝，提示"通关「X」后开放"。没配置开放规则的功能不受限。 */
    public void requireOpen(long playerId, String feature) {
        GuideDef g = config.guideOf(feature);
        if (g != null && !isOpen(g, clearedStages(playerId))) {
            throw new BizException(ErrorCode.FEATURE_LOCKED, unlockHint(g));
        }
    }

    /**
     * 全部功能的开放状态 + 下一个该弹的引导。
     *
     * <p>{@code pending}：已开放、还没弹过的引导里 order 最小的一个；没有为 null。
     * 一次只弹一个——连过几关同时开放两个功能时，玩家看完一个再看下一个，不会叠一堆弹窗。
     */
    public Map<String, Object> state(long playerId) {
        Set<Integer> cleared = clearedStages(playerId);
        Set<Integer> acked = Set.copyOf(jdbc.queryForList(
                "SELECT guide_id FROM guide_progress WHERE player_id = ?", Integer.class, playerId));
        List<Map<String, Object>> features = new ArrayList<>();
        Integer pending = null;
        for (GuideDef g : config.guides().values()) {
            boolean open = isOpen(g, cleared);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("guideId", g.id());
            m.put("feature", g.feature());
            m.put("open", open);
            m.put("stageId", g.stageId());
            m.put("nameTerm", g.nameTerm());
            m.put("descTerm", g.descTerm());
            m.put("tab", g.tab());
            m.put("acked", acked.contains(g.id()));
            features.add(m);
            if (pending == null && open && !acked.contains(g.id())) {
                pending = g.id();
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("features", features);
        out.put("pending", pending);
        return out;
    }

    /** 标记引导已弹过。重复调用无副作用；没开放的功能不允许提前标记（否则开放时就不弹了）。 */
    public Map<String, Object> ack(long playerId, int guideId) {
        GuideDef g = config.guides().get(guideId);
        if (g == null) {
            throw new BizException(ErrorCode.PARAM_INVALID, "引导不存在: " + guideId);
        }
        if (!isOpen(g, clearedStages(playerId))) {
            throw new BizException(ErrorCode.FEATURE_LOCKED, unlockHint(g));
        }
        jdbc.update("INSERT IGNORE INTO guide_progress (player_id, guide_id, server_id) "
                + "SELECT id, ?, server_id FROM player WHERE id = ?", guideId, playerId);
        return state(playerId);
    }

    private static boolean isOpen(GuideDef g, Set<Integer> cleared) {
        return g.stageId() == StageDef.NONE || cleared.contains(g.stageId());
    }

    private String unlockHint(GuideDef g) {
        StageDef st = config.requireStage(g.stageId());
        return "通关「" + config.terms().get(st.nameTerm()).text() + "」后开放";
    }

    private Set<Integer> clearedStages(long playerId) {
        return Set.copyOf(jdbc.queryForList(
                "SELECT stage_id FROM player_stage WHERE player_id = ? AND clear_count > 0", Integer.class, playerId));
    }
}
