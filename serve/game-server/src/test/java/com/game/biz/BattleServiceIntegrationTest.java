package com.game.biz;

import com.game.common.BizException;
import java.util.ArrayList;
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
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link BattleService} 集成测试（连真库、真实配置）：新号从布阵到推关结算的整条链路。
 *
 * <p>断言都打在"资产与进度真的变了 / 真的没变"上：只断言接口返回 WIN，
 * 证明不了体力扣了、首通奖励只发一次、失败一分没动。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class BattleServiceIntegrationTest {

    @Autowired
    private BattleService battle;
    @Autowired
    private FormationService formation;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private SettleService settle;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    @Test
    @DisplayName("新号（君主 + 初始卡）能打过第一关：扣体力、发首通 + 常规奖励、记进度")
    void newPlayerClearsFirstStage() {
        long playerId = readyPlayer();
        Map<String, Long> before = settle.walletOf(playerId);

        Map<String, Object> r = battle.challenge(playerId, 101, rid());

        assertEquals("WIN", r.get("result"), "新手第一关必须打得过，否则新手流程直接卡死");
        assertEquals(true, r.get("firstClear"));
        Map<String, Long> after = settle.walletOf(playerId);
        // 101：体力 6；首通 drop 1001（元宝 50 / 银两 2000）+ 常规 drop 1002（银两 300）
        assertEquals(before.get("stamina") - 6, after.get("stamina"));
        assertEquals(before.get("coin") + 50, after.get("coin"));
        assertEquals(before.get("silver") + 2300, after.get("silver"));
        assertEquals(1, clearCount(playerId, 101));
    }

    @Test
    @DisplayName("新手阵容不养成也能打通第 1 章（00 §3.4：第 1 章是教学章，第一道墙在第 2 章）")
    void starterTeamClearsChapterOne() {
        long playerId = readyPlayer();
        for (int stage : new int[] {101, 102, 103}) {
            assertEquals("WIN", battle.challenge(playerId, stage, rid()).get("result"),
                    "教学章 stage " + stage + " 打不过：新手会卡在第一道墙之前");
        }
    }

    @Test
    @DisplayName("再次通关不再发首通奖励，只发常规那份")
    void firstClearRewardOnlyOnce() {
        long playerId = readyPlayer();
        battle.challenge(playerId, 101, rid());
        Map<String, Long> before = settle.walletOf(playerId);

        Map<String, Object> r = battle.challenge(playerId, 101, rid());

        assertEquals(false, r.get("firstClear"));
        Map<String, Long> after = settle.walletOf(playerId);
        assertEquals(before.get("coin"), after.get("coin"), "首通元宝不该再发");
        assertEquals(before.get("silver") + 300, after.get("silver"));
        assertEquals(2, clearCount(playerId, 101));
    }

    @Test
    @DisplayName("同阵容重打同一关结果完全一样（固定种子：不能靠重试刷出胜利）")
    void sameFormationSameResult() {
        long playerId = readyPlayer();
        Map<String, Object> a = report(battle.challenge(playerId, 101, rid()));
        Map<String, Object> b = report(battle.challenge(playerId, 101, rid()));
        assertEquals(a.get("checksum"), b.get("checksum"));
        assertEquals(a.get("seed"), b.get("seed"));
    }

    @Test
    @DisplayName("跳关被拒：没通关上一关不能打下一关")
    void cannotSkipStages() {
        long playerId = readyPlayer();
        BizException e = assertThrows(BizException.class, () -> battle.challenge(playerId, 102, rid()));
        assertTrue(e.getMessage().contains("未解锁"), e.getMessage());
    }

    @Test
    @DisplayName("体力不足开打前就拒绝，什么都不变")
    void notEnoughStamina() {
        long playerId = readyPlayer();
        jdbc.update("UPDATE wallet SET stamina = 0 WHERE player_id = ?", playerId);
        Map<String, Long> before = settle.walletOf(playerId);

        assertThrows(BizException.class, () -> battle.challenge(playerId, 101, rid()));

        assertEquals(before, settle.walletOf(playerId));
        assertEquals(0, clearCount(playerId, 101));
    }

    @Test
    @DisplayName("失败不扣资源、不记进度；单人君主打不过章末关（卡关墙要卡得住）")
    void lossChangesNothing() {
        long playerId = newInitializedPlayer();
        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        // 直接解锁到 103（章末），只派一个 1 级君主上
        for (int stage : new int[] {101, 102}) {
            jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                    + "SELECT id, server_id, ?, 1 FROM player WHERE id = ?", stage, playerId);
        }
        Map<String, Long> before = settle.walletOf(playerId);

        Map<String, Object> r = battle.challenge(playerId, 103, rid());

        assertEquals("LOSE", r.get("result"));
        assertEquals(before, settle.walletOf(playerId), "失败不扣资源（00 §3.1）");
        assertEquals(0, clearCount(playerId, 103));
        assertTrue(((List<?>) r.get("rewards")).isEmpty());
    }

    @Test
    @DisplayName("战报：双方单位快照齐全、unitId 与事件一致、君主带标记")
    @SuppressWarnings("unchecked")
    void reportShape() {
        long playerId = readyPlayer();
        Map<String, Object> rep = report(battle.challenge(playerId, 101, rid()));

        List<Map<String, Object>> units = (List<Map<String, Object>>) rep.get("units");
        assertEquals(4, units.size(), "我方君主 + 1 卡，敌方 2 个黄巾力士");
        assertTrue(units.stream().anyMatch(u -> "p4".equals(u.get("unitId")) && Boolean.TRUE.equals(u.get("isLord"))));
        assertTrue(units.stream().anyMatch(u -> "e0".equals(u.get("unitId")) && ((Number) u.get("cardId")).intValue() == 80001));
        List<Map<String, Object>> events = (List<Map<String, Object>>) rep.get("events");
        assertEquals("BATTLE_START", events.get(0).get("type"));
        assertEquals("BATTLE_END", events.get(events.size() - 1).get("type"));
        assertFalse(String.valueOf(rep.get("checksum")).isBlank());
    }

    @Test
    @DisplayName("关卡列表：通关 101 后 102 解锁、103 仍锁着")
    void stageListProgress() {
        long playerId = readyPlayer();
        battle.challenge(playerId, 101, rid());

        List<Map<String, Object>> list = battle.stageList(playerId);
        assertEquals(List.of(101, 102, 103), list.stream().map(m -> m.get("stageId")).toList());
        assertEquals(true, list.get(0).get("cleared"));
        assertEquals(true, list.get(1).get("unlocked"));
        assertEquals(false, list.get(2).get("unlocked"));
    }

    // ------------------------------------------------------------ 辅助

    @SuppressWarnings("unchecked")
    private static Map<String, Object> report(Map<String, Object> r) {
        return (Map<String, Object>) r.get("report");
    }

    /** 新号 + 默认阵容：初始卡站前排中路（slot 1），君主站中排中路（slot 4）。 */
    private long readyPlayer() {
        long playerId = newInitializedPlayer();
        long cardUid = jdbc.queryForObject(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid LIMIT 1",
                Long.class, playerId);
        List<Object> slots = empty();
        slots.set(1, cardUid);
        slots.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        return playerId;
    }

    private int clearCount(long playerId, int stageId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT clear_count FROM player_stage WHERE player_id = ? AND stage_id = ?",
                Integer.class, playerId, stageId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        return slots;
    }

    private static String rid() {
        return "t-battle-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }

    private long newInitializedPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, one, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }
}
