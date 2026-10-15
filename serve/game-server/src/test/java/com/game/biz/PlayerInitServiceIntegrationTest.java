package com.game.biz;

import com.game.common.BizException;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link PlayerInitService} 集成测试（连真库）。
 *
 * <p>重点不是"能建出来"，而是三条边界：
 * <ul>
 *   <li>君主卡与初始人物卡必须<b>同时</b>存在——只建成一个都是坏数据；</li>
 *   <li>等级与职业<b>不能</b>落进 player_lord，那是两份真相；</li>
 *   <li>重复初始化必须被挡掉，且挡掉时不能留下半截数据。</li>
 * </ul>
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class PlayerInitServiceIntegrationTest {

    @Autowired
    private PlayerInitService init;

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    /** 保证每次运行造出的玩家都不重复，否则会复用上一轮已初始化过的账号。 */
    private static final java.util.concurrent.atomic.AtomicLong SEQ =
            new java.util.concurrent.atomic.AtomicLong();

    // ------------------------------------------------------------ 正向

    @Test
    @DisplayName("初始化同时建出君主卡与初始人物卡，且二者正确链接")
    void initCreatesLordAndInitialCard() {
        long playerId = newPlayer();

        Map<String, Object> r = init.init(playerId, "WARRIOR", "SHU");

        assertEquals("WARRIOR", r.get("lordProfession"));
        assertEquals("SHU", r.get("camp"));
        // 君主模板 id 来自 role.json 的 roleType=LORD 行，不是代码里写死的
        assertEquals(90001L, ((Number) r.get("lordRoleId")).longValue());

        long cardUid = ((Number) r.get("linkedCardUid")).longValue();
        assertTrue(cardUid > 0, "初始人物卡必须有 card_uid");

        List<Map<String, Object>> cards = init.cardsOf(playerId);
        assertEquals(1, cards.size(), "初始化后应有且仅有 1 张卡（君主卡不进 player_card）");
        assertEquals(10001L, ((Number) cards.get(0).get("role_id")).longValue(),
                "初始卡 roleId 应取自 const.player.initial_card_role_id");

        Map<String, Object> lord = init.lordOf(playerId);
        assertEquals(cardUid, ((Number) lord.get("linked_card_uid")).longValue());
        assertEquals("SHU", lord.get("camp"));
    }

    @Test
    @DisplayName("君主卡的等级与职业实时取自链接卡，不落库")
    void lordReadsLevelAndProfessionFromLinkedCard() {
        long playerId = newPlayer();
        long cardUid = ((Number) init.init(playerId, "GUARD", "WEI").get("linkedCardUid")).longValue();

        Map<String, Object> lord = init.lordOf(playerId);
        assertEquals(10001L, ((Number) lord.get("linkedRoleId")).longValue());
        assertEquals("GUARD", lord.get("linkedProfession"), "职业应来自 role.json 里链接卡的配置");

        // 把链接卡升到 7 级，君主那边必须立刻跟着变——因为它压根没存
        jdbc.update("UPDATE player_card SET level = 7 WHERE card_uid = ?", cardUid);

        Map<String, Object> after = init.lordOf(playerId);
        assertEquals(7, ((Number) after.get("linkedLevel")).intValue(),
                "君主等级应实时反映链接卡；存了就说明出现了第二份真相");

        List<String> cols = jdbc.queryForList(
                "SELECT column_name FROM information_schema.columns "
                        + "WHERE table_schema = DATABASE() AND table_name = 'player_lord'", String.class);
        assertFalse(cols.contains("level"), "player_lord 不该有 level 列（等级归链接卡）");
        assertFalse(cols.contains("profession"), "player_lord 不该有 profession 列（职业归链接卡）");
    }

    @Test
    @DisplayName("四个职业都能各自建出对应的君主模板")
    void allFourProfessionsResolve() {
        for (String p : List.of("WARRIOR", "STRATEGIST", "SUPPORT", "GUARD")) {
            long playerId = newPlayer();
            Map<String, Object> r = init.init(playerId, p, "WU");
            assertEquals(p, r.get("lordProfession"));

            Integer tplRoleId = jdbc.queryForObject(
                    "SELECT role_id FROM player_card WHERE player_id = ? ORDER BY card_uid LIMIT 1",
                    Integer.class, playerId);
            Long lookId = jdbc.queryForObject(
                    "SELECT look_id FROM player_lord WHERE player_id = ?", Long.class, playerId);
            assertNotNull(lookId, p + " 职业应能建出君主卡");
            // 君主模板与赠送的人物卡是两张不同的 role，不是同一行
            assertFalse(tplRoleId.longValue() == lookId,
                    "君主模板 role 与人物卡 role 不应是同一个（君主卡在 player_lord 里，不在 player_card）");
        }
    }

    // ------------------------------------------------------------ 反向

    @Test
    @DisplayName("重复初始化被拒，且不会留下第二张卡")
    void duplicateInitIsRejected() {
        long playerId = newPlayer();
        init.init(playerId, "WARRIOR", "SHU");

        assertThrows(BizException.class, () -> init.init(playerId, "STRATEGIST", "WU"),
                "同一玩家不能建出第二个君主卡");

        assertEquals(1, init.cardsOf(playerId).size(),
                "重复初始化失败后不能多出一张卡（事务必须整体回滚）");
        Integer lords = jdbc.queryForObject(
                "SELECT COUNT(*) FROM player_lord WHERE player_id = ?", Integer.class, playerId);
        assertEquals(1, lords, "player_lord 每个玩家只能有一行");
    }

    @Test
    @DisplayName("camp 传 ANY 必须被拒（ANY 是「由玩家选」，不是已选好的阵营）")
    void anyCampIsRejected() {
        long playerId = newPlayer();
        BizException e = assertThrows(BizException.class,
                () -> init.init(playerId, "WARRIOR", "ANY"));
        assertTrue(e.getMessage().contains("ANY"), "报错应说清为什么 ANY 不行，实际: " + e.getMessage());
        assertEquals(0, init.cardsOf(playerId).size(), "被拒时不应留下卡");
    }

    @Test
    @DisplayName("非法职业被拒")
    void illegalProfessionIsRejected() {
        long playerId = newPlayer();
        assertThrows(BizException.class, () -> init.init(playerId, "TANK", "SHU"));
        assertThrows(BizException.class, () -> init.init(playerId, null, "SHU"));
    }

    @Test
    @DisplayName("不存在的玩家被拒，不静默建出孤儿数据")
    void unknownPlayerIsRejected() {
        assertThrows(BizException.class, () -> init.init(999999999L, "WARRIOR", "SHU"));
    }

    @Test
    @DisplayName("未初始化就查君主卡报「尚未初始化」，而不是返回空壳")
    void lordOfUninitializedPlayerIsRejected() {
        long playerId = newPlayer();
        BizException e = assertThrows(BizException.class, () -> init.lordOf(playerId));
        assertTrue(e.getMessage().contains("尚未初始化"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 辅助

    /**
     * 造一个全新玩家。
     *
     * <p>手机号必须**每次运行都不重复**：{@code auth.login} 对同一 (account, server)
     * 是复用角色的，如果生成的号码撞上上一轮跑出来的账号，拿到的就是一个已经初始化过的
     * 旧玩家，测试会以「该玩家已完成初始化」这种看不懂的方式失败。
     * 所以用计数器 + 纳秒时间混合，而不是常见的 {@code nanoTime() % 10000}。
     */
private long newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(SEQ.incrementAndGet() * 1_000_003L
                + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        assertNotNull(one, "V1__init.sql 应已插入首个区服");
        Map<String, Object> r = auth.login(phone, one, false);
        return ((Number) r.get("playerId")).longValue();
    }
}