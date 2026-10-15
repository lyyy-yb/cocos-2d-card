package com.game.biz;

import com.game.common.BizException;
import com.game.config.GachaDef;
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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 抽卡（连真库、真实卡池）。
 *
 * <p>保底规则用可控随机源测（{@link GachaService#roll}）：真随机下"第 90 抽必出"几乎测不到。
 * 分布用真随机抽 1000 次测（M2 验收"抽 1000 次，实际分布与公示概率在容差内"）。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class GachaIntegrationTest {

    @Autowired
    private GachaService gacha;
    @Autowired
    private SharedConfig config;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private SettleService settle;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    private GachaDef pool() {
        return config.gachas().get(1);
    }

    @Test
    @DisplayName("硬保底：已连续 89 抽没出 ★6，第 90 抽即使随机数最差也必出 ★6，计数清零")
    void hardPity() {
        int[] after = new int[1];
        List<GachaService.Pull> r = GachaService.roll(pool(), config, 1, pool().pityCount() - 1, n -> 0, after);
        assertEquals(6, r.get(0).rarity());
        assertEquals(GachaService.G_HARD, r.get(0).guarantee());
        assertEquals(0, after[0]);
    }

    @Test
    @DisplayName("十连保底：随机数永远抽到最低档时，第 10 抽强制 ≥★5；单抽不触发")
    void tenGuarantee() {
        int[] after = new int[1];
        List<GachaService.Pull> ten = GachaService.roll(pool(), config, 10, 0, n -> 0, after);
        for (int i = 0; i < 9; i++) {
            assertEquals(4, ten.get(i).rarity(), "随机数为 0 时前 9 抽都应是池里第一张（★4）");
        }
        assertTrue(ten.get(9).rarity() >= 5);
        assertEquals(GachaService.G_TEN, ten.get(9).guarantee());
        assertEquals(10, after[0], "十连保底出的是 ★5，不清零 ★6 的保底计数");

        List<GachaService.Pull> single = GachaService.roll(pool(), config, 1, 0, n -> 0, after);
        assertEquals(4, single.get(0).rarity());
    }

    @Test
    @DisplayName("抽 1000 次（单抽，真随机）：各星级占比在公示概率的容差内，每抽都生成卡并留记录")
    void distributionMatchesDisclosure() {
        long playerId = newPlayer();
        jdbc.update("UPDATE wallet SET coin = 1000000 WHERE player_id = ?", playerId);
        int[] byRarity = new int[7];
        for (int i = 0; i < 1000; i++) {
            Map<String, Object> r = gacha.draw(playerId, 1, 1, rid());
            byRarity[(int) ((List<Map<String, Object>>) r.get("results")).get(0).get("rarity")]++;
        }
        // 公示：★4 80% / ★5 18.5% / ★6 1.5%（硬保底只会让 ★6 略高）。容差取约 4 个标准差，误报率可以忽略
        assertTrue(Math.abs(byRarity[4] - 800) <= 55, "★4 " + byRarity[4] + "/1000，公示 80%");
        assertTrue(Math.abs(byRarity[5] - 185) <= 50, "★5 " + byRarity[5] + "/1000，公示 18.5%");
        assertTrue(byRarity[6] >= 5 && byRarity[6] <= 35, "★6 " + byRarity[6] + "/1000，公示 1.5%（含保底）");

        assertEquals(1001, (int) jdbc.queryForObject(
                "SELECT COUNT(*) FROM player_card WHERE player_id = ?", Integer.class, playerId),
                "初始卡 1 张 + 每抽 1 张实例（重复卡也保留为实例）");
        assertEquals(1000, (int) jdbc.queryForObject(
                "SELECT COUNT(*) FROM gacha_log WHERE player_id = ?", Integer.class, playerId));
        assertEquals(1000000 - 1000 * pool().costSingle(), (long) settle.walletOf(playerId).get("coin"));
    }

    @Test
    @DisplayName("元宝不够：拒绝，且不生成卡、不动保底、不留记录（整事务回滚）")
    void notEnoughCoin() {
        long playerId = newPlayer();
        jdbc.update("UPDATE wallet SET coin = 100 WHERE player_id = ?", playerId);
        assertThrows(BizException.class, () -> gacha.draw(playerId, 1, 10, rid()));
        assertEquals(1, (int) jdbc.queryForObject(
                "SELECT COUNT(*) FROM player_card WHERE player_id = ?", Integer.class, playerId));
        assertEquals(0, (int) jdbc.queryForObject(
                "SELECT COUNT(*) FROM gacha_log WHERE player_id = ?", Integer.class, playerId));
    }

    @Test
    @DisplayName("公示接口：百分比由权重直接得出，合计 100%")
    void poolsDisclosure() {
        long playerId = newPlayer();
        Map<String, Object> p = gacha.pools(playerId).get(0);
        int sum = 0;
        for (Map<String, Object> it : (List<Map<String, Object>>) p.get("items")) {
            sum += (int) it.get("weight");
            assertTrue(String.valueOf(it.get("percent")).endsWith("%"));
        }
        assertEquals(GachaDef.TOTAL_WEIGHT, sum);
        assertEquals(pool().pityCount(), p.get("pityRemaining"));
    }

    private long newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer server = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        long playerId = ((Number) auth.login(phone, server, false).get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        // 招募通关第一道墙（203）后开放（guide.json）；这里只测抽卡本身，直接标记已通关
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                + "SELECT id, server_id, 203, 1 FROM player WHERE id = ?", playerId);
        return playerId;
    }

    private static String rid() {
        return "t-gacha-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
