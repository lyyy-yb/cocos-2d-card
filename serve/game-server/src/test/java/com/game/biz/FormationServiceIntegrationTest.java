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

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link FormationService} 集成测试（连真库）。
 *
 * <p>九宫格的三条约束（≤5 将、君主必上、同角色不同版本不能同时上）**每条都配了反例**——
 * 只测合法阵容通过，证明不了服务端真的在拦。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class FormationServiceIntegrationTest {

    @Autowired
    private FormationService formation;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private LineupService lineups;

    private static final AtomicLong SEQ = new AtomicLong();

    private static final int GRID = 9;
    private static final String MAIN = FormationService.TYPE_MAIN;

    // ------------------------------------------------------------ 正向

    @Test
    @DisplayName("未存过阵容时返回全空九宫格，而不是报错")
    void emptyFormationByDefault() {
        long playerId = newInitializedPlayer();
        List<Object> slots = formation.load(playerId, MAIN);
        assertEquals(GRID, slots.size());
        for (Object o : slots) {
            assertNull(o);
        }
    }

    @Test
    @DisplayName("君主 + 一张卡的合法阵容能存能读回来")
    void saveAndLoadRoundTrip() {
        long playerId = newInitializedPlayer();
        long cardUid = onlyCardOf(playerId);

        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cardUid);
        formation.save(playerId, MAIN, slots);

        List<Object> loaded = formation.load(playerId, MAIN);
        assertEquals(GRID, loaded.size());
        assertEquals(FormationService.LORD_MARK, loaded.get(4));
        assertEquals(cardUid, ((Number) loaded.get(0)).longValue());
        assertEquals(List.of(cardUid), formation.cardUidsOf(playerId, MAIN));
    }

    @Test
    @DisplayName("保存是整段覆盖：旧格子的残留必须被清掉")
    void saveOverwritesWholeGrid() {
        long playerId = newInitializedPlayer();
        long cardUid = onlyCardOf(playerId);

        List<Object> first = empty();
        first.set(0, cardUid);
        first.set(4, FormationService.LORD_MARK);
        formation.save(playerId, MAIN, first);

        List<Object> second = empty();
        second.set(8, FormationService.LORD_MARK);
        formation.save(playerId, MAIN, second);

        List<Object> loaded = formation.load(playerId, MAIN);
        assertNull(loaded.get(0), "第二次保存没放这格，旧数据必须被清掉——"
                + "残留一张已经不在阵容里的卡，开战时会算进战力");
        assertEquals(FormationService.LORD_MARK, loaded.get(8));
    }

    @Test
    @DisplayName("不同 type 互不干扰（主线 / 天梯防守分开存）")
    void typesAreIndependent() {
        long playerId = newInitializedPlayer();
        long cardUid = onlyCardOf(playerId);

        List<Object> main = empty();
        main.set(4, FormationService.LORD_MARK);
        main.set(0, cardUid);
        formation.save(playerId, MAIN, main);

        List<Object> ladder = empty();
        ladder.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_LADDER, ladder);

        assertEquals(1, formation.cardUidsOf(playerId, MAIN).size());
        assertEquals(0, formation.cardUidsOf(playerId, FormationService.TYPE_LADDER).size());
    }

    // ------------------------------------------------------------ 三条硬约束的反例

    @Test
    @DisplayName("超过 5 张将卡被拒（const.formation.max_warriors）")
    void tooManyWarriorsIsRejected() {
        long playerId = newInitializedPlayer();
        List<Long> cards = grantCards(playerId, 6);

        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        for (int i = 0; i < cards.size(); i++) {
            slots.set(i, cards.get(i));
        }

        BizException e = assertThrows(BizException.class, () -> formation.save(playerId, MAIN, slots));
        assertTrue(e.getMessage().contains("上限"), "实际: " + e.getMessage());
        assertEquals(0, formation.cardUidsOf(playerId, MAIN).size(), "被拒时不该留下半套阵容");
    }

    @Test
    @DisplayName("君主不上阵被拒（const.formation.lord_must_present=1）")
    void lordMissingIsRejected() {
        long playerId = newInitializedPlayer();
        long cardUid = onlyCardOf(playerId);

        List<Object> slots = empty();
        slots.set(0, cardUid);

        BizException e = assertThrows(BizException.class, () -> formation.save(playerId, MAIN, slots));
        assertTrue(e.getMessage().contains("君主必须上阵"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("放两个君主被拒")
    void twoLordsIsRejected() {
        long playerId = newInitializedPlayer();
        List<Object> slots = empty();
        slots.set(0, FormationService.LORD_MARK);
        slots.set(8, FormationService.LORD_MARK);

        BizException e = assertThrows(BizException.class, () -> formation.save(playerId, MAIN, slots));
        assertTrue(e.getMessage().contains("君主只能上阵一个"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("同一角色的两张卡不能同时上阵")
    void duplicateRoleIsRejected() {
        long playerId = newInitializedPlayer();
        List<Long> cards = grantCards(playerId, 2);
        // grantCards 连发同一 roleId = 两个卡实例、同一个人物
        assertEquals(roleOf(playerId, cards.get(0)), roleOf(playerId, cards.get(1)),
                "前置条件：两张卡应是同一角色，否则这条测的就不是那件事");

        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cards.get(0));
        slots.set(1, cards.get(1));

        BizException e = assertThrows(BizException.class, () -> formation.save(playerId, MAIN, slots));
        assertTrue(e.getMessage().contains("不能同时上阵"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("别人的卡不能上阵（也不暴露那张卡是否存在）")
    void otherPlayersCardIsRejected() {
        long me = newInitializedPlayer();
        long other = newInitializedPlayer();
        long otherCard = onlyCardOf(other);

        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, otherCard);

        BizException e = assertThrows(BizException.class, () -> formation.save(me, MAIN, slots));
        assertTrue(e.getMessage().contains("不可用"),
                "报错要说「不可用」而不是「这是别人的卡」，否则就成了探测他人卡片的接口");
    }

    @Test
    @DisplayName("格子数不对被拒")
    void wrongGridSizeIsRejected() {
        long playerId = newInitializedPlayer();
        List<Object> tooFew = empty();
        tooFew.remove(8);
        assertThrows(BizException.class, () -> formation.save(playerId, MAIN, tooFew));

        List<Object> tooMany = empty();
        tooMany.add(null);
        assertThrows(BizException.class, () -> formation.save(playerId, MAIN, tooMany));
    }

    @Test
    @DisplayName("非法 type 与非法格子内容被拒")
    void badTypeAndBadCellIsRejected() {
        long playerId = newInitializedPlayer();
        assertThrows(BizException.class,
                () -> formation.save(playerId, "NOT_A_TYPE", empty()));

        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, "乱七八糟");
        assertThrows(BizException.class, () -> formation.save(playerId, MAIN, slots));
    }

    // ------------------------------------------------------------ 开战自检

    @Test
    @DisplayName("没设阵容就开战会被拦")
    void battleRequiresFormation() {
        long playerId = newInitializedPlayer();
        BizException e = assertThrows(BizException.class,
                () -> formation.requireBattleReady(playerId, MAIN));
        assertTrue(e.getMessage().contains("尚未设置阵容"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("合法阵容可以开战")
    void battleAcceptsValidFormation() {
        long playerId = newInitializedPlayer();
        long cardUid = onlyCardOf(playerId);
        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cardUid);
        formation.save(playerId, MAIN, slots);

        formation.requireBattleReady(playerId, MAIN);
    }

    // ------------------------------------------------------------ 空白格归一（线上事故回归）

    @Test
    @DisplayName("客户端把空位传成空字符串：存进去的必须是 null，读出来也是 null")
    void blankSlotsAreNormalizedOnSave() {
        long playerId = newInitializedPlayer();
        long cardUid = onlyCardOf(playerId);

        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cardUid);
        slots.set(1, "");     // 客户端的空位写法之一
        slots.set(2, "   ");  // 带空格的空位
        formation.save(playerId, MAIN, slots);

        List<Object> loaded = formation.load(playerId, MAIN);
        assertNull(loaded.get(1), "空字符串格不该原样落库——它会被当成\"不是数字的字符串\"");
        assertNull(loaded.get(2), "空白格不该原样落库");
        assertEquals(FormationService.LORD_MARK, loaded.get(4));
        assertEquals(List.of(cardUid), formation.cardUidsOf(playerId, MAIN));
    }

    @Test
    @DisplayName("库里存坏成空字符串的老数据：读出来当空位，开战不崩")
    void legacyBlankRowsAreTolerated() {
        long playerId = newInitializedPlayer();
        // 绕过 save() 直接写一行老数据：线上事故就是这么存进去的
        jdbc.update("INSERT INTO formation (player_id, type, slots_json) VALUES (?, ?, ?)",
                playerId, MAIN, "[\"LORD\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\"]");

        List<Object> loaded = formation.load(playerId, MAIN);
        assertEquals(GRID, loaded.size());
        for (int i = 1; i < GRID; i++) {
            assertNull(loaded.get(i), "第 " + i + " 格应被归一成空位");
        }
        assertEquals(FormationService.LORD_MARK, loaded.get(0));
        assertEquals(List.of(), formation.cardUidsOf(playerId, MAIN));
        // 取阵容不能抛异常：线上事故是 Long.parseLong("") 抛成 500（WS cmd 1060 开战崩）
        assertDoesNotThrow(() -> lineups.playerSide(playerId));
        formation.requireBattleReady(playerId, MAIN);
    }

    // ------------------------------------------------------------ 辅助

    /** 走完登录 + 初始化的新玩家。 */
    private long newInitializedPlayer() {
        long playerId = newPlayer();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }

    /** 初始化赠送的那张卡。 */
    private long onlyCardOf(long playerId) {
        List<Long> uids = jdbc.queryForList(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid",
                Long.class, playerId);
        assertEquals(1, uids.size(), "初始化后应只有 1 张卡");
        return uids.get(0);
    }

    /** 再给玩家 n 张卡（复用 roleId 10001，便于测"同一角色两张卡"）。 */
    private List<Long> grantCards(long playerId, int n) {
        List<Long> out = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            jdbc.update("INSERT INTO player_card (player_id, server_id, role_id) "
                            + "SELECT ?, server_id, 10001 FROM player WHERE id = ?",
                    playerId, playerId);
            out.add(jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class));
        }
        return out;
    }

    private int roleOf(long playerId, long cardUid) {
        return jdbc.queryForObject("SELECT role_id FROM player_card WHERE card_uid = ?",
                Integer.class, cardUid);
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < GRID; i++) {
            slots.add(null);
        }
        return slots;
    }

    private long newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, one, false);
        return ((Number) r.get("playerId")).longValue();
    }
}