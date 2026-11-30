package com.game.wave4;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.game.biz.AuthService;
import com.game.biz.FormationService;
import com.game.biz.PlayerInitService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.wave4.equip.EquipmentService;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 装备系统的集成测试（连真库、真实配置 + 临时目录里的装备表）。
 *
 * <p>契约见 {@code doc/contracts/schema-equipment.md}。
 *
 * <p><b>这一波改了波 3 的口径</b>：装备不再是背包里的一个数量，而是<b>实例</b>
 * （{@code player_equip} 一行一件，有 uid、能强化、能穿在卡上）。
 * 所以这里测的第一件事就是「发放出来的是实例，不是堆」。
 */
@SpringBootTest
@ActiveProfiles("db")
class EquipmentIntegrationTest {

    /** 临时配置目录（静态初始化时造好）。 */
    private static final Path CONFIG_DIR = prepareConfig();

    @DynamicPropertySource
    static void configDir(DynamicPropertyRegistry registry) {
        registry.add("game.config-dir", () -> CONFIG_DIR.toString());
    }

    @Autowired
    private EquipmentService equips;
    @Autowired
    private SettleService settle;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private FormationService formation;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private SharedConfig config;

    private static final AtomicLong SEQ = new AtomicLong();

    /** 强化石道具 key。 */
    private static final String ENHANCE_STONE = "item.enhance.stone";
    /** 套装 1：武器 + 衣 两件档。 */
    private static final int SET_ID = 1;

    // ------------------------------------------------------------ 分解（波 5）

    @Test
    @DisplayName("分解：tier1 装备按口径产出强化石 + 银两，实例销毁")
    void decomposeGainsPerTierRule() {
        TestPlayer p = player();
        grantEquip(p, "equip.weapon.t1", 1);   // t1 口径：1 石 + 200 银两
        long uid = equipUidOf(p.playerId(), "equip.weapon.t1");

        var r = equips.decompose(p.playerId(), uid, rid());

        assertEquals(0L, equipCount(p.playerId(), "equip.weapon.t1"), "实例要销毁");
        assertEquals(1L, itemCount(p.playerId(), ENHANCE_STONE), "强化石按口径 +1");
        assertEquals("equip.weapon.t1", r.get("itemKey"));
    }

    @Test
    @DisplayName("分解别人的装备被拒（只能分解自己名下的实例）")
    void decomposeOthersEquipmentIsRejected() {
        TestPlayer p = player();
        TestPlayer other = player();
        grantEquip(p, "equip.weapon.t1", 1);
        long uid = equipUidOf(p.playerId(), "equip.weapon.t1");

        assertThrows(BizException.class, () -> equips.decompose(other.playerId(), uid, rid()),
                "只能分解自己名下的装备实例");
        assertEquals(1L, equipCount(p.playerId(), "equip.weapon.t1"), "被拒后装备还在");
    }

    // ------------------------------------------------------------ 发放

    @Test
    @DisplayName("装备发放即实例：进 player_equip，不再是背包里的数量")
    void equipmentIsIssuedAsInstance() {
        TestPlayer p = player();

        grantEquip(p, "equip.weapon.t1", 1);

        assertEquals(1L, equipCount(p.playerId(), "equip.weapon.t1"),
                "装备要发成实例（player_equip 一行一件）");
        assertEquals(0L, itemCount(p.playerId(), "equip.weapon.t1"),
                "装备不该再堆在 player_item 里（那样强化与穿戴都没有对象）");
    }

    @Test
    @DisplayName("同款装备发两件 = 两个独立实例（各有 uid，互不影响）")
    void sameEquipmentTwiceGivesTwoInstances() {
        TestPlayer p = player();

        grantEquip(p, "equip.weapon.t1", 2);

        assertEquals(2L, equipCount(p.playerId(), "equip.weapon.t1"), "两件装备应是两行实例");
    }

    // ------------------------------------------------------------ 穿戴

    @Test
    @DisplayName("穿戴后属性加成生效，卸下后回落")
    void equipAndUnequipChangeBonus() {
        TestPlayer p = player();
        long cardUid = newCard(p);
        grantEquip(p, "equip.weapon.t1", 1);
        long equipUid = equipUidOf(p.playerId(), "equip.weapon.t1");

        assertEquals(0L, equips.bonusOf(p.playerId(), cardUid).hp(), "没穿装备时没有加成");

        equips.equip(p.playerId(), equipUid, cardUid, rid());
        assertEquals(100L, equips.bonusOf(p.playerId(), cardUid).hp(), "穿上后要有装备的生命加成");

        equips.unequip(p.playerId(), equipUid, rid());
        assertEquals(0L, equips.bonusOf(p.playerId(), cardUid).hp(), "卸下后加成要回落");
    }

    @Test
    @DisplayName("同一张卡的同一部位只能穿一件：穿新的会把旧的脱下来")
    void sameSlotReplacesOldEquip() {
        TestPlayer p = player();
        long cardUid = newCard(p);
        grantEquip(p, "equip.weapon.t1", 1);
        grantEquip(p, "equip.weapon.t2", 1);
        long t1 = equipUidOf(p.playerId(), "equip.weapon.t1");
        long t2 = equipUidOf(p.playerId(), "equip.weapon.t2");

        equips.equip(p.playerId(), t1, cardUid, rid());
        equips.equip(p.playerId(), t2, cardUid, rid());

        assertEquals(0L, equippedCardOf(t1), "同部位替换后旧装备应该回到背包");
        assertEquals(cardUid, equippedCardOf(t2), "新装备应该穿在这张卡上");
    }

    @Test
    @DisplayName("套装：同一张卡上同套装满 2 件给 2 件档加成")
    void setBonusAppliesOnTwoPieces() {
        TestPlayer p = player();
        long cardUid = newCard(p);
        grantEquip(p, "equip.weapon.t1", 1);
        grantEquip(p, "equip.armor.t1", 1);

        equips.equip(p.playerId(), equipUidOf(p.playerId(), "equip.weapon.t1"), cardUid, rid());
        assertEquals(100L, equips.bonusOf(p.playerId(), cardUid).hp(), "只有一件时不该给套装加成");

        equips.equip(p.playerId(), equipUidOf(p.playerId(), "equip.armor.t1"), cardUid, rid());
        assertEquals(100L + 200L + 500L, equips.bonusOf(p.playerId(), cardUid).hp(),
                "两件同套装要加上 2 件档的生命加成");
    }

    @Test
    @DisplayName("穿到别人的卡上：拒绝")
    void equippingOnOthersCardIsRejected() {
        TestPlayer a = player();
        TestPlayer b = player();
        long cardUid = newCard(b);
        grantEquip(a, "equip.weapon.t1", 1);
        long equipUid = equipUidOf(a.playerId(), "equip.weapon.t1");

        assertThrows(BizException.class, () -> equips.equip(a.playerId(), equipUid, cardUid, rid()),
                "不能把装备穿到别人的卡上");
    }

    @Test
    @DisplayName("穿别人的装备：拒绝")
    void equippingOthersEquipmentIsRejected() {
        TestPlayer a = player();
        TestPlayer b = player();
        long cardUid = newCard(b);
        grantEquip(a, "equip.weapon.t1", 1);
        long equipUid = equipUidOf(a.playerId(), "equip.weapon.t1");

        assertThrows(BizException.class, () -> equips.equip(b.playerId(), equipUid, cardUid, rid()),
                "不能穿别人的装备");
    }

    // ------------------------------------------------------------ 强化

    @Test
    @DisplayName("强化：扣银两与强化石，属性按累计加成放大")
    void enhanceChargesAndMultipliesAttrs() {
        TestPlayer p = player();
        long cardUid = newCard(p);
        grantEquip(p, "equip.weapon.t1", 1);
        long equipUid = equipUidOf(p.playerId(), "equip.weapon.t1");
        // 先穿上：强化的是「身上的那件」，加成要立刻反映到卡上
        equips.equip(p.playerId(), equipUid, cardUid, rid());
        grant(p, ENHANCE_STONE, 5, 10_000L);
        long silverBefore = silver(p.playerId());

        Map<String, Object> out = equips.enhance(p.playerId(), equipUid, rid());

        assertEquals(1, ((Number) out.get("enhanceLevel")).intValue(), "强化后等级要是 1");
        assertEquals(4L, itemCount(p.playerId(), ENHANCE_STONE), "强化要按表扣 1 个强化石");
        assertEquals(silverBefore - 500L, silver(p.playerId()), "强化要按表扣 500 银两");
        assertEquals(105L, equips.bonusOf(p.playerId(), cardUid).hp(),
                "强化 +5%：100 × 1.05 = 105（万分比整数一次算完）");
    }

    @Test
    @DisplayName("强化到上限：拒绝，且不扣强化石")
    void enhanceBeyondMaxIsRejected() {
        TestPlayer p = player();
        grantEquip(p, "equip.weapon.t1", 1);
        long equipUid = equipUidOf(p.playerId(), "equip.weapon.t1");
        grant(p, ENHANCE_STONE, 9, 10_000L);
        jdbc.update("UPDATE player_equip SET enhance_level = 3 WHERE equip_uid = ?", equipUid);

        assertThrows(BizException.class, () -> equips.enhance(p.playerId(), equipUid, rid()),
                "到强化上限必须拒绝");
        assertEquals(9L, itemCount(p.playerId(), ENHANCE_STONE), "被拒的强化不能扣石头");
    }

    @Test
    @DisplayName("强化石不足：拒绝，且等级不变")
    void enhanceWithoutStonesIsRejected() {
        TestPlayer p = player();
        grantEquip(p, "equip.weapon.t1", 1);
        long equipUid = equipUidOf(p.playerId(), "equip.weapon.t1");
        grant(p, ENHANCE_STONE, 0, 10_000L);

        assertThrows(BizException.class, () -> equips.enhance(p.playerId(), equipUid, rid()),
                "石头不够必须拒绝");
        assertEquals(0L, enhanceLevelOf(equipUid), "被拒的强化不能改等级");
    }

    // ------------------------------------------------------------ 辅助

    private record TestPlayer(long playerId) {
    }

    /** 本类造出来的玩家：测完删掉，不给共享库留残留。 */
    private final List<Long> createdPlayers = new ArrayList<>();

    @AfterEach
    void cleanup() {
        for (Long pid : createdPlayers) {
            jdbc.update("DELETE FROM player_equip WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM formation WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM player_lord WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM player_card WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM player_item WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM asset_log WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM idem_record WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM wallet WHERE player_id = ?", pid);
            List<Long> accounts = jdbc.queryForList(
                    "SELECT account_id FROM player WHERE id = ?", Long.class, pid);
            jdbc.update("DELETE FROM player WHERE id = ?", pid);
            for (Long acc : accounts) {
                jdbc.update("DELETE FROM account WHERE id = ?", acc);
            }
        }
        createdPlayers.clear();
    }

    private TestPlayer player() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer serverId = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, serverId, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        createdPlayers.add(playerId);
        return new TestPlayer(playerId);
    }

    /** 建一张不是君主链接卡的武将卡（否则不能上阵）。 */
    private long newCard(TestPlayer p) {
        Long linked = jdbc.queryForObject(
                "SELECT c.role_id FROM player_lord l JOIN player_card c ON c.card_uid = l.linked_card_uid "
                        + "WHERE l.player_id = ?", Long.class, p.playerId());
        int roleId = 0;
        for (RoleDef r : config.roles().values()) {
            if (r.isHero() && (linked == null || r.id() != linked.longValue())) {
                roleId = r.id();
                break;
            }
        }
        long serverId = jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?",
                Long.class, p.playerId());
        jdbc.update("INSERT INTO player_card (player_id, server_id, role_id) VALUES (?, ?, ?)",
                p.playerId(), serverId, roleId);
        Long uid = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        assertNotNull(uid);
        return uid;
    }

    /** 发放装备（走 SettleService，和真实掉落同一条路）。 */
    private void grantEquip(TestPlayer p, String itemKey, long count) {
        settle.settle(p.playerId(),
                List.of(new SettleService.Change(itemKey, count)), "TEST_GRANT", rid());
    }

    private void grant(TestPlayer p, String itemKey, long count, long silver) {
        List<SettleService.Change> changes = new ArrayList<>();
        if (silver > 0) {
            changes.add(new SettleService.Change(SettleService.SILVER, silver));
        }
        if (count > 0) {
            changes.add(new SettleService.Change(itemKey, count));
        }
        if (!changes.isEmpty()) {
            settle.settle(p.playerId(), changes, "TEST_GRANT", rid());
        }
    }

    private long equipCount(long playerId, String itemKey) {
        Long v = jdbc.queryForObject(
                "SELECT COUNT(*) FROM player_equip WHERE player_id = ? AND item_key = ?",
                Long.class, playerId, itemKey);
        return v == null ? 0L : v;
    }

    private long equipUidOf(long playerId, String itemKey) {
        List<Long> rows = jdbc.queryForList(
                "SELECT equip_uid FROM player_equip WHERE player_id = ? AND item_key = ? ORDER BY equip_uid",
                Long.class, playerId, itemKey);
        assertTrue(!rows.isEmpty(), "没找到装备实例：" + itemKey);
        return rows.get(0);
    }

    private long equippedCardOf(long equipUid) {
        List<Long> rows = jdbc.queryForList(
                "SELECT equipped_card_uid FROM player_equip WHERE equip_uid = ?", Long.class, equipUid);
        if (rows.isEmpty() || rows.get(0) == null) {
            return 0L;
        }
        return rows.get(0);
    }

    private long enhanceLevelOf(long equipUid) {
        List<Long> rows = jdbc.queryForList(
                "SELECT enhance_level FROM player_equip WHERE equip_uid = ?", Long.class, equipUid);
        return rows.isEmpty() ? 0L : rows.get(0);
    }

    private long itemCount(long playerId, String itemKey) {
        List<Long> rows = jdbc.queryForList(
                "SELECT `count` FROM player_item WHERE player_id = ? AND item_key = ?",
                Long.class, playerId, itemKey);
        return rows.isEmpty() ? 0L : rows.get(0);
    }

    private long silver(long playerId) {
        Long v = jdbc.queryForObject("SELECT silver FROM wallet WHERE player_id = ?",
                Long.class, playerId);
        return v == null ? 0L : v;
    }

    private static String rid() {
        return "BR_test_equip_" + System.nanoTime();
    }

    // ------------------------------------------------------------ 测试配置

    /**
     * 造一份临时配置：给两件装备补上属性与套装、加套装表与强化表。
     *
     * <p>内容线的装备属性与套装表还没出（波 3 只做到「能掉、能进背包」），
     * 测试自己造一份——仓库里的表一个字节不动。
     */
    private static Path prepareConfig() {
        try {
            Path dir = Files.createTempDirectory("wave4-equip-config");
            Path src = Path.of("../../shared-config").toAbsolutePath().normalize();
            try (Stream<Path> walk = Files.walk(src)) {
                for (Path p : walk.toList()) {
                    Path dest = dir.resolve(src.relativize(p).toString());
                    if (Files.isDirectory(p)) {
                        Files.createDirectories(dest);
                    } else {
                        Files.createDirectories(dest.getParent());
                        Files.copy(p, dest, StandardCopyOption.REPLACE_EXISTING);
                    }
                }
            }
            ObjectMapper json = new ObjectMapper();

            // 道具表：给两件装备补属性与套装，再登记强化石
            ObjectNode items = (ObjectNode) json.readTree(dir.resolve("item-proposal.json").toFile());
            ArrayNode rows = (ArrayNode) items.get("rows");
            for (JsonNode row : rows) {
                String key = row.get("key").asText();
                if ("equip.weapon.t1".equals(key)) {
                    ((ObjectNode) row).put("hp", 100).put("atk", 50)
                            .put("pdef", 20).put("mdef", 20).put("spd", 5)
                            .put("setId", SET_ID).put("enhanceMax", 3);
                } else if ("equip.armor.t1".equals(key)) {
                    ((ObjectNode) row).put("hp", 200).put("atk", 10)
                            .put("pdef", 40).put("mdef", 40).put("spd", 0)
                            .put("setId", SET_ID).put("enhanceMax", 3);
                } else if ("equip.weapon.t2".equals(key)) {
                    ((ObjectNode) row).put("hp", 180).put("atk", 80)
                            .put("pdef", 30).put("mdef", 30).put("spd", 8)
                            .put("setId", 0).put("enhanceMax", 3);
                }
            }
            // 内容线（2c-wave4b C5）已把强化石出进 item-proposal.json——真表有就不再追加（合并态重复 key 实测）
            boolean hasStone = false;
            for (JsonNode r : rows) {
                if (ENHANCE_STONE.equals(r.get("key").asText())) {
                    hasStone = true;
                    break;
                }
            }
            if (!hasStone) {
                rows.add(json.createObjectNode()
                        .put("key", ENHANCE_STONE)
                        .put("nameTerm", 18008)
                        .put("slot", "NONE")
                        .put("tier", 1));
            }
            json.writerWithDefaultPrettyPrinter()
                    .writeValue(dir.resolve("item-proposal.json").toFile(), items);

            // version.json 登记了各表的行数，加了道具就要同步改
            ObjectNode version = (ObjectNode) json.readTree(dir.resolve("version.json").toFile());
            ((ObjectNode) version.get("tables").get("item")).put("rows", rows.size());
            json.writerWithDefaultPrettyPrinter()
                    .writeValue(dir.resolve("version.json").toFile(), version);

            // 套装表
            Files.writeString(dir.resolve("equip-set.json"), "{\n"
                    + "  \"table\": \"equip-set\",\n"
                    + "  \"rows\": [\n"
                    + "    { \"setId\": " + SET_ID + ", \"nameTerm\": 18701, "
                    + "\"bonus2\": { \"hp\": 500, \"atk\": 100, \"pdef\": 80, \"mdef\": 80, \"spd\": 0 }, "
                    + "\"bonus4\": { \"hp\": 1500, \"atk\": 320, \"pdef\": 260, \"mdef\": 260, \"spd\": 0 } }\n"
                    + "  ]\n"
                    + "}\n");

            // 强化表
            Files.writeString(dir.resolve("equip-enhance.json"), "{\n"
                    + "  \"table\": \"equip-enhance\",\n"
                    + "  \"rows\": [\n"
                    + "    { \"level\": 1, \"silver\": 500, \"stoneItemKey\": \"" + ENHANCE_STONE + "\", \"stoneCount\": 1, \"attrPct\": 500 },\n"
                    + "    { \"level\": 2, \"silver\": 1500, \"stoneItemKey\": \"" + ENHANCE_STONE + "\", \"stoneCount\": 2, \"attrPct\": 1100 },\n"
                    + "    { \"level\": 3, \"silver\": 4000, \"stoneItemKey\": \"" + ENHANCE_STONE + "\", \"stoneCount\": 4, \"attrPct\": 1800 }\n"
                    + "  ]\n"
                    + "}\n");
            return dir;
        } catch (IOException e) {
            throw new IllegalStateException("准备装备测试配置失败", e);
        }
    }
}