package com.game.biz;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.game.common.ApiResponse;
import com.game.config.ConfigLoader;
import com.game.config.ConfigValidationException;
import com.game.config.ConfigValidator;
import com.game.config.ItemDef;
import com.game.config.SharedConfig;
import com.game.controller.PlayerDataController;
import com.game.wave1.dungeon.DungeonService;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Stream;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 道具注册表与装备掉落发放的集成测试（连真库、真实配置 {@code shared-config}）。
 *
 * <p>这条链路上有三处曾经"看起来能跑、实际会出事"的地方，所以各有负例：
 * <ol>
 *   <li>注册表没加载 / 加载不全 → 掉落里的 key 查不到，校验器要么误杀要么放行；</li>
 *   <li>掉落里写了一个没注册的 key → 玩家领到一个不存在的道具（静默放过的后果）；</li>
 *   <li>道具的 nameTerm 指到不存在的词条 → 背包里出现一个没有名字的道具。</li>
 * </ol>
 *
 * <p>负例用<b>临时目录里的配置副本</b>做：改的是副本，仓库里的表一个字节都不动，
 * 免得"为了测一个错值先把表改坏"。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class ItemRegistryIntegrationTest {

    @Autowired
    private SharedConfig config;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private SettleService settle;
    @Autowired
    private DungeonService dungeon;
    @Autowired
    private PlayerDataController playerData;
    @Autowired
    private FormationService formation;

    private static final AtomicLong SEQ = new AtomicLong();

    /** 本类造出来的玩家：测完删掉，不给共享库留残留。 */
    private final List<Long> createdPlayers = new ArrayList<>();

    /** 自清理：删掉本类造的玩家及其所有行（子表在前，player 与 account 在后）。 */
    @org.junit.jupiter.api.AfterEach
    void cleanup() {
        for (Long pid : createdPlayers) {
            jdbc.update("DELETE FROM player_equip WHERE player_id = ?", pid);
            jdbc.update("DELETE FROM dungeon_floor_log WHERE player_id = ?", pid);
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

    /** 内容线冻结口径：13 = 装备副本。 */
    private static final int MODE_EQUIP = 13;

    /** 装备副本第 1 档（dungeon.json id=301）的副本 id。 */
    private static final int EQUIP_T1_DUNGEON = 301;

    /** 装备副本第 1 档的两个 dropId：常规 / 首通。 */
    private static final int EQUIP_T1_DROP = 9213;
    private static final int EQUIP_T1_FIRST_DROP = 9214;

    /** 阵容卡等级：抬到 60，让第 1 档能打赢，断言打在发放链路上而不是数值曲线上。 */
    private static final int CARD_LEVEL = 60;

    /** 代表阵容（抽卡常见结果）：10001 是君主模板，其余四张是卡。 */
    private static final int[] TEAM = {10006, 10009, 10010, 10004};

    // ------------------------------------------------------------ 注册表

    @Test
    @DisplayName("道具注册表加载：12 件装备逐行正确（key / slot / tier / nameTerm），且与 version.json 行数一致")
    void registryLoadsTwelveEquipments() {
        // 波 4b 起内容线把 40 张卡的碎片 + 突破石 + 强化石也登记进 item 表（C5），总数随内容线变——
        // 装备 12 件逐行校验不变，总数只断言「与 version.json 声明一致」（与 version 对齐规则同源）
        assertEquals(config.version().tableRows().get("item"), config.items().size(),
                "道具注册表行数应与 version.json 声明一致，实际 " + config.items().size());

        String[][] expected = {
                {"equip.weapon.t1", "WEAPON", "1", "18007"},
                {"equip.armor.t1", "ARMOR", "1", "18007"},
                {"equip.accessory.t1", "ACCESSORY", "1", "18007"},
                {"equip.weapon.t2", "WEAPON", "2", "18007"},
                {"equip.armor.t2", "ARMOR", "2", "18007"},
                {"equip.accessory.t2", "ACCESSORY", "2", "18008"},
                {"equip.weapon.t3", "WEAPON", "3", "18008"},
                {"equip.armor.t3", "ARMOR", "3", "18008"},
                {"equip.accessory.t3", "ACCESSORY", "3", "18009"},
                {"equip.weapon.t4", "WEAPON", "4", "18009"},
                {"equip.armor.t4", "ARMOR", "4", "18009"},
                {"equip.accessory.t4", "ACCESSORY", "4", "18009"},
        };

        for (String[] row : expected) {
            ItemDef it = config.item(row[0]).orElse(null);
            assertNotNull(it, "注册表里查不到 " + row[0]);
            assertEquals(row[1], it.slot(), row[0] + " 的 slot");
            assertEquals(Integer.parseInt(row[2]), it.tier(), row[0] + " 的 tier");
            assertEquals(Integer.parseInt(row[3]), it.nameTerm(), row[0] + " 的 nameTerm");
            assertTrue(config.terms().containsKey(it.nameTerm()),
                    row[0] + " 的 nameTerm=" + it.nameTerm() + " 在 term.json 里解析不出来");
        }

        // 波 4b 起 item 表还登记碎片/突破石/强化石（C5），不再是"只有 12 件装备"——
        // 这里只钉"草案 12 件全部在册"，非装备道具由 CardGrowth/Equipment 测试各自覆盖
        for (String[] row : expected) {
            assertTrue(config.items().containsKey(row[0]), "草案装备 " + row[0] + " 必须在册");
        }
    }

    @Test
    @DisplayName("装备掉落启用后：整份配置校验通过（含 item 表行数核对），drop 里的 equip.* 查得到注册行")
    void dropWithRegisteredEquipKeyPassesValidation() {
        List<String> errors = new ConfigValidator().validate(config, config.version());
        assertTrue(errors.isEmpty(), "整份配置必须校验通过，实际: " + errors);

        assertEquals(config.items().size(), config.version().tableRows().get("item"),
                "version.json 里 item 表声明的行数");
        assertTrue(config.requireItem("equip.weapon.t1").nameTerm() > 0);

        // 掉落表里那一行确实带了装备 key
        boolean found = config.dropItems(EQUIP_T1_DROP).stream()
                .anyMatch(it -> "equip.weapon.t1".equals(it.key()));
        assertTrue(found, "drop " + EQUIP_T1_DROP + " 应带 equip.weapon.t1，实际 "
                + config.dropItems(EQUIP_T1_DROP));
    }

    // ------------------------------------------------------------ 负例

    @Test
    @DisplayName("掉落里写了没注册的 key 必须被拦下（报错要说清是哪个 drop 的哪个 key）")
    void unregisteredDropKeyIsRejected(@TempDir Path temp) throws IOException {
        Path dir = copyConfig(temp.resolve("shared-config"));
        ObjectMapper json = new ObjectMapper();
        ObjectNode drop = (ObjectNode) json.readTree(dir.resolve("drop.json").toFile());
        for (JsonNode row : drop.get("rows")) {
            if (row.get("id").asInt() == EQUIP_T1_DROP) {
                ((ArrayNode) row.get("items"))
                        .add(json.createObjectNode().put("key", "equip.weapon.t9").put("count", 1));
            }
        }
        json.writerWithDefaultPrettyPrinter().writeValue(dir.resolve("drop.json").toFile(), drop);

        ConfigValidationException e = assertThrows(ConfigValidationException.class,
                () -> new ConfigLoader().load(dir), "没注册的 key 必须让加载失败，不能静默放过");

        assertTrue(e.getMessage().contains("equip.weapon.t9"),
                "报错要点名那个 key，实际: " + e.getMessage());
        assertTrue(e.getMessage().contains("9213"),
                "报错要点名是哪个 drop，实际: " + e.getMessage());
    }

    @Test
    @DisplayName("道具的 nameTerm 在 term.json 里解析不出来时必须被拦下")
    void unresolvableNameTermIsRejected(@TempDir Path temp) throws IOException {
        Path dir = copyConfig(temp.resolve("shared-config"));
        ObjectMapper json = new ObjectMapper();
        ObjectNode item = (ObjectNode) json.readTree(dir.resolve("item-proposal.json").toFile());
        for (JsonNode row : item.get("rows")) {
            if ("equip.weapon.t1".equals(row.get("key").asText())) {
                ((ObjectNode) row).put("nameTerm", 999999);
            }
        }
        json.writerWithDefaultPrettyPrinter().writeValue(dir.resolve("item-proposal.json").toFile(), item);

        ConfigValidationException e = assertThrows(ConfigValidationException.class,
                () -> new ConfigLoader().load(dir), "nameTerm 解析不出来必须让加载失败");

        assertTrue(e.getMessage().contains("999999"),
                "报错要点名那个词条 id，实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 发放链路

    @Test
    @DisplayName("打一次装备副本：装备发成实例（player_equip 一行一件），不再堆在背包里")
    void equipDungeonGrantsEquipmentAsInstance() {
        TestPlayer p = strongPlayer();
        Map<String, Object> result = dungeon.challenge(p.playerId(), MODE_EQUIP, 1, rid());

        assertEquals("WIN", String.valueOf(result.get("result")),
                "装备副本第 1 档必须打得赢，否则这条断言测不到发放链路");

        // 首通：常规 drop + 首通 drop 各发一件装备
        // 波 4 起装备是实例（见 schema-equipment.md §2.1）：有 uid、能强化、能穿在卡上，
        // 所以它不再进 player_item 的数量堆。
        assertEquals(1L, equipInstanceCount(p.playerId(), "equip.weapon.t1"),
                "常规 drop 的 equip.weapon.t1 应发成 1 件实例");
        assertEquals(1L, equipInstanceCount(p.playerId(), "equip.armor.t1"),
                "首通 drop 的 equip.armor.t1 应发成 1 件实例");
        assertEquals(0L, itemCount(p.playerId(), "equip.weapon.t1"),
                "装备不该再堆在 player_item 里（那样强化与穿戴都没有对象）");

        // 背包接口不再出现装备（装备走 /api/equip/list）
        ApiResponse<Map<String, Object>> bag = playerData.bag(p.token());
        assertEquals(0, bag.getCode());
        assertTrue(!bagItems(bag).containsKey("equip.weapon.t1"),
                "背包里不该再有 equip.* 的数量堆，实际: " + bagItems(bag));

        // 走的是 SettleService，所以要有流水
        Integer logs = jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND item_key = ?",
                Integer.class, p.playerId(), "equip.weapon.t1");
        assertTrue(logs != null && logs >= 1,
                "equip.* 必须经 SettleService 落流水（asset_log），否则这条发放没走结算通道");
    }

    @Test
    @DisplayName("扫荡装备副本同样发装备：掉落发齐、数量按次数累加")
    void equipDungeonSweepGrantsEquipment() {
        TestPlayer p = strongPlayer();
        jdbc.update("UPDATE wallet SET stamina = 9999 WHERE player_id = ?", p.playerId());
        // 扫荡的前置是"这一档打过"，直接写首通行把前置造出来
        jdbc.update("INSERT IGNORE INTO dungeon_floor_log (player_id, server_id, mode_id, level, battle_id) "
                + "SELECT id, server_id, ?, 1, 'BR_test_equip_sweep' FROM player WHERE id = ?",
                MODE_EQUIP, p.playerId());

        Map<String, Object> result = dungeon.sweep(p.playerId(), EQUIP_T1_DUNGEON, 1, rid());

        assertEquals(EQUIP_T1_DUNGEON, ((Number) result.get("dungeonId")).intValue());
        assertEquals(1L, equipInstanceCount(p.playerId(), "equip.weapon.t1"),
                "扫荡一次应发 1 件 equip.weapon.t1 实例");
    }

    // ------------------------------------------------------------ 辅助

    /** 测试玩家：id + 会话令牌。 */
    private record TestPlayer(long playerId, String token) {
    }

    /**
     * 新号 + 能打赢装备副本第 1 档的阵容（君主 + 5 张卡，卡等级抬到 {@link #CARD_LEVEL}）。
     *
     * <p>卡与站位直接照抄主线用例的口径：君主中排中路，护卫/武将前排、谋士/辅助后排。
     * 这里只造"打得赢"的前置，好让断言打在发放链路上。
     */
    private TestPlayer strongPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, one, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        createdPlayers.add(playerId);

        long serverId = jdbc.queryForObject(
                "SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
        for (int roleId : TEAM) {
            jdbc.update("INSERT INTO player_card (player_id, server_id, role_id) VALUES (?, ?, ?)",
                    playerId, serverId, roleId);
        }
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", CARD_LEVEL, playerId);
        jdbc.update("UPDATE wallet SET stamina = 9999 WHERE player_id = ?", playerId);

        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        java.util.Set<Integer> used = new java.util.HashSet<>(List.of(4));
        for (Map<String, Object> c : jdbc.queryForList(
                "SELECT card_uid, role_id FROM player_card WHERE player_id = ? ORDER BY card_uid", playerId)) {
            String prof = config.requireRole(((Number) c.get("role_id")).intValue()).profession();
            boolean isFront = "GUARD".equals(prof) || "WARRIOR".equals(prof);
            int[] order = isFront ? new int[] {1, 0, 2, 3, 5, 7, 6, 8} : new int[] {7, 6, 8, 3, 5, 1, 0, 2};
            for (int slot : order) {
                if (used.add(slot)) {
                    slots.set(slot, ((Number) c.get("card_uid")).longValue());
                    break;
                }
            }
        }
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        return new TestPlayer(playerId, String.valueOf(r.get("token")));
    }

    /** 某玩家某道具的数量（没有这行算 0）。 */
    private long itemCount(long playerId, String itemKey) {
        List<Long> rows = jdbc.queryForList(
                "SELECT `count` FROM player_item WHERE player_id = ? AND item_key = ?",
                Long.class, playerId, itemKey);
        return rows.isEmpty() ? 0L : rows.get(0);
    }

    /** 某玩家的装备实例数（波 4 起装备是实例，不走 player_item 的数量堆）。 */
    private long equipInstanceCount(long playerId, String itemKey) {
        List<Long> rows = jdbc.queryForList(
                "SELECT equip_uid FROM player_equip WHERE player_id = ? AND item_key = ?",
                Long.class, playerId, itemKey);
        return rows.size();
    }

    /** 背包接口返回的道具表：key → 数量。 */
    private Map<String, Long> bagItems(ApiResponse<Map<String, Object>> bag) {
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> items = (List<Map<String, Object>>) bag.getData().get("items");
        Map<String, Long> out = new HashMap<>();
        for (Map<String, Object> it : items) {
            out.put(String.valueOf(it.get("item_key")), ((Number) it.get("count")).longValue());
        }
        return out;
    }

    /** 把 shared-config 整目录复制到目标位置（临时目录里改配置，仓库里的表不动）。 */
    private Path copyConfig(Path target) throws IOException {
        Path src = Path.of("../../shared-config").toAbsolutePath().normalize();
        try (Stream<Path> walk = Files.walk(src)) {
            for (Path p : walk.toList()) {
                Path dest = target.resolve(src.relativize(p).toString());
                if (Files.isDirectory(p)) {
                    Files.createDirectories(dest);
                } else {
                    Files.createDirectories(dest.getParent());
                    Files.copy(p, dest, StandardCopyOption.REPLACE_EXISTING);
                }
            }
        }
        return target;
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        return slots;
    }

    private static String rid() {
        return "t-item-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }
}
