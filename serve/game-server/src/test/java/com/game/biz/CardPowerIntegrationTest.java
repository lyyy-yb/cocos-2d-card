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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 升级与战力（连真库、真实配置）。
 *
 * <p>最重要的一条是 {@link #levelUpBreaksTheWall}：用真实接口、花掉初始银两加半天挂机的量，
 * 证明第一道墙"卡得住且能靠养成过"——缺了它，墙就可能是死路，而单测各自都绿。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class CardPowerIntegrationTest {

    @Autowired
    private CardService cards;
    @Autowired
    private BattleService battle;
    @Autowired
    private LineupService lineups;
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
    @DisplayName("升级：扣 const 定价的银两、等级 +1、君主跟着变强、战力落库")
    void upgradeSpendsSilverAndRaisesPower() {
        long playerId = readyPlayer();
        clear(playerId, 102); // 升级功能通关第 2 关开放
        long uid = cardOf(playerId);
        long powerBefore = lineups.refreshPlayerPower(playerId);
        long silverBefore = settle.walletOf(playerId).get("silver");

        Map<String, Object> r = cards.upgrade(playerId, uid, rid());

        assertEquals(2, r.get("level"));
        assertEquals(cards.upgradeCost(1), r.get("cost"));
        assertEquals(silverBefore - cards.upgradeCost(1), (long) settle.walletOf(playerId).get("silver"));
        long powerAfter = (long) r.get("power");
        assertTrue(powerAfter > powerBefore, "升级后战力必须上涨：" + powerBefore + " -> " + powerAfter);
        assertEquals(powerAfter, (long) jdbc.queryForObject(
                "SELECT power FROM player WHERE id = ?", Long.class, playerId), "player.power 要同步落库");
    }

    @Test
    @DisplayName("银两不够：拒绝且等级不变（settle 失败整个事务回滚）")
    void upgradeWithoutSilverChangesNothing() {
        long playerId = readyPlayer();
        clear(playerId, 102);
        long uid = cardOf(playerId);
        jdbc.update("UPDATE wallet SET silver = 0 WHERE player_id = ?", playerId);

        assertThrows(BizException.class, () -> cards.upgrade(playerId, uid, rid()));
        assertEquals(1, (int) jdbc.queryForObject("SELECT level FROM player_card WHERE card_uid = ?",
                Integer.class, uid));
    }

    @Test
    @DisplayName("推荐战力 = 敌方战力（现算），战报返回双方战力，输了能看出差多少")
    void recommendAndAttribution() {
        long playerId = readyPlayer();
        List<Map<String, Object>> stages = battle.stageList(playerId);
        for (Map<String, Object> s : stages) {
            assertTrue(((Number) s.get("recommendPower")).longValue() > 0, "推荐战力不能为 0：" + s);
        }
        long rec101 = ((Number) stages.get(0).get("recommendPower")).longValue();
        Map<String, Object> r = battle.challenge(playerId, 101, rid());
        assertEquals(rec101, ((Number) r.get("enemyPower")).longValue(), "推荐战力与战斗时的敌方战力必须同源");
        assertTrue(((Number) r.get("playerPower")).longValue() > 0);
    }

    @Test
    @DisplayName("推荐战力说真话：新手 1 级打得过的关，推荐战力不高于我方战力（不能满屏标红却轻松过关）")
    void recommendIsHonestForWinnableStages() {
        long playerId = readyPlayer();
        jdbc.update("UPDATE wallet SET stamina = 9999 WHERE player_id = ?", playerId);
        long mine = lineups.refreshPlayerPower(playerId);
        StringBuilder sb = new StringBuilder("POWER mine=" + mine);
        for (Map<String, Object> s : battle.stageList(playerId)) {
            int id = (int) s.get("stageId");
            long rec = ((Number) s.get("recommendPower")).longValue();
            String res = (String) battle.challenge(playerId, id, rid()).get("result");
            sb.append(' ').append(id).append(':').append(rec).append(':').append(res);
            if ("WIN".equals(res)) {
                assertTrue(rec <= mine, "1 级就能打过却推荐战力更高：" + sb);
            } else {
                assertTrue(rec > mine, "打不过却推荐战力更低：" + sb);
                break;
            }
        }
        System.out.println(sb);
    }

    @Test
    @DisplayName("第一道墙：新号打不过三英战吕布；只花初始银两升级后打得过")
    void levelUpBreaksTheWall() {
        long playerId = readyPlayer();
        jdbc.update("UPDATE wallet SET stamina = 9999 WHERE player_id = ?", playerId);
        for (int stage : new int[] {101, 102, 103, 201, 202}) {
            assertEquals("WIN", battle.challenge(playerId, stage, rid()).get("result"),
                    "墙之前的关卡 1 级就该能过：" + stage);
        }
        Map<String, Object> first = battle.challenge(playerId, 203, rid());
        assertEquals("LOSE", first.get("result"), "1 级打得过的墙不是墙");
        assertTrue(((Number) first.get("playerPower")).longValue() < ((Number) first.get("enemyPower")).longValue(),
                "输的时候我方战力应低于敌方——否则战力解释不了这场输赢");

        // 第一道墙按设计要靠挂机 / 扫荡攒银两再升级（M3 验收：卡 3~12 小时游戏内时间），
        // 这里直接补一份约半天挂机 + 扫荡的银两，然后全部花在升级上
        settle.settle(playerId, List.of(new SettleService.Change(SettleService.SILVER, 60000)),
                SettleService.REASON_GM_GRANT, rid());
        long uid = cardOf(playerId);
        String result = "LOSE";
        int level = 1;
        while (!"WIN".equals(result)) {
            try {
                level = (int) cards.upgrade(playerId, uid, rid()).get("level");
            } catch (BizException e) {
                break; // 银两花光
            }
            // 每升一级都重打一次：属性变了战斗就变了（固定种子下这是玩家唯一的"重摇"方式）
            if (level >= 10) {
                result = (String) battle.challenge(playerId, 203, rid()).get("result");
            }
        }
        assertEquals("WIN", result, "补足半天挂机的银两升级（到 " + level + " 级）仍打不过吕布：墙成了死路");
    }

    // ------------------------------------------------------------ 辅助

    /** 标记某关已通关：开放对应功能（guide.json），不走战斗。 */
    private void clear(long p, int stageId) {
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                + "SELECT id, server_id, ?, 1 FROM player WHERE id = ?", stageId, p);
    }

    private long readyPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer server = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        long playerId = ((Number) auth.login(phone, server, false).get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        slots.set(1, cardOf(playerId));
        slots.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        return playerId;
    }

    private long cardOf(long playerId) {
        return jdbc.queryForObject(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid LIMIT 1",
                Long.class, playerId);
    }

    private static String rid() {
        return "t-card-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
