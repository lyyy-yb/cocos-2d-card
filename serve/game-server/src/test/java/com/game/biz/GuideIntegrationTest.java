package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.GuideDef;
import com.game.config.SharedConfig;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 功能开放与引导（连真库、真实配置）。 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class GuideIntegrationTest {

    @Autowired
    private GuideService guide;
    @Autowired
    private GachaService gacha;
    @Autowired
    private CardService cards;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private SharedConfig config;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    @Test
    @DisplayName("未开放的功能服务端直接拒绝（FEATURE_LOCKED + 通关提示），通关对应关卡后放行")
    void lockedFeaturesAreRejectedByServer() {
        long p = newPlayer();
        BizException e = assertThrows(BizException.class, () -> gacha.draw(p, 1, 1, rid()));
        assertEquals(ErrorCode.FEATURE_LOCKED, e.code());
        assertTrue(e.getMessage().contains("三英战吕布"), "提示要说清通关哪一关：" + e.getMessage());
        long uid = jdbc.queryForObject("SELECT linked_card_uid FROM player_lord WHERE player_id = ?", Long.class, p);
        assertThrows(BizException.class, () -> cards.upgrade(p, uid, rid()));

        clear(p, 102);
        assertEquals(2, cards.upgrade(p, uid, rid()).get("level"), "通关第 2 关后升级开放");
        clear(p, 203); // 招募在第一道墙之后开放
        gacha.draw(p, 1, 1, rid());
    }

    @Test
    @DisplayName("引导：开场引导一开始就弹；一次只弹一个，确认后弹下一个；没开放的引导不能提前确认")
    void guidesPopOneAtATime() {
        long p = newPlayer();
        Map<String, Object> s = guide.state(p);
        int intro = config.guideOf(GuideDef.INTRO).id();
        assertEquals(intro, s.get("pending"), "新号先弹开场引导");

        int gachaGuide = config.guideOf(GuideDef.GACHA).id();
        assertThrows(BizException.class, () -> guide.ack(p, gachaGuide), "没开放不能提前确认");

        guide.ack(p, intro);
        assertNull(guide.state(p).get("pending"), "开场确认后、通关前没有可弹的引导");

        clear(p, 101);
        clear(p, 102);
        assertEquals(config.guideOf(GuideDef.IDLE).id(), guide.state(p).get("pending"), "同时开放两个时按 order 先弹一个");
        guide.ack(p, config.guideOf(GuideDef.IDLE).id());
        guide.ack(p, config.guideOf(GuideDef.IDLE).id()); // 重复确认无副作用
        assertEquals(config.guideOf(GuideDef.UPGRADE).id(), guide.state(p).get("pending"));

        List<?> features = (List<?>) guide.state(p).get("features");
        assertEquals(config.guides().size(), features.size());
    }

    private void clear(long p, int stageId) {
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                + "SELECT id, server_id, ?, 1 FROM player WHERE id = ?", stageId, p);
    }

    private long newPlayer() {
        String phone = "15" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer server = jdbc.queryForObject("SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        long playerId = ((Number) auth.login(phone, server, false).get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    private static String rid() {
        return "t-guide-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
