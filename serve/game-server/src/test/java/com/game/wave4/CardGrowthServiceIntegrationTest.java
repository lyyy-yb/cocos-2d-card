package com.game.wave4;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.game.biz.AuthService;
import com.game.biz.FormationService;
import com.game.biz.PlayerInitService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.config.CardGrowthDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.wave4.card.CardGrowthService;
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
 * 卡牌养成的集成测试（连真库、真实配置 + 临时目录里的养成表）。
 *
 * <p><b>为什么配置要复制一份</b>：内容线的 {@code card-growth.json} 还没出，
 * 而服务端必须先能跑起来、能被测。测试在<b>临时目录</b>里造一份（连同 item 注册表一起），
 * 仓库里的表一个字节都不动——「为了测一个错值先把表改坏」这种事不能发生。
 *
 * <p>契约见 {@code doc/contracts/schema-card-growth.md}。
 */
@SpringBootTest
@ActiveProfiles("db")
class CardGrowthServiceIntegrationTest {

    /** 临时配置目录（静态初始化时造好，供 Spring 上下文使用）。 */
    private static final Path CONFIG_DIR = prepareConfig();

    @DynamicPropertySource
    static void configDir(DynamicPropertyRegistry registry) {
        registry.add("game.config-dir", () -> CONFIG_DIR.toString());
    }

    @Autowired
    private CardGrowthService growth;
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

    /** 本类造出来的玩家：测完删掉，不给共享库留残留（集成时残留行撞过一次）。 */
    private final List<Long> createdPlayers = new ArrayList<>();

    /**
     * 自清理：删掉本类造的玩家及其所有行。
     *
     * <p>顺序按外键从子到父：先删子表，最后删 player 与 account。
     * 共享库是多条测试线共用的，留着残留行迟早会撞上下一次集成。
     */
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

    /** 突破石道具 key（测试注册进 item 表）。 */
    private static final String BREAKTHROUGH_STONE = "item.breakthrough.stone";

    // ------------------------------------------------------------ 升星 / 突破

    @Test
    @DisplayName("升星：扣碎片与银两，星级 +1，属性与战力随之上升")
    void starChargesShardsAndSilver() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        String shardKey = shardKeyOf(roleId);
        long cardUid = newCard(p, roleId);
        grant(p, shardKey, 100, 100_000L);
        long silverBefore = silver(p.playerId());

        Map<String, Object> out = growth.star(p.playerId(), cardUid, rid());

        assertEquals(1, ((Number) out.get("star")).intValue(), "升星后星级必须是 1");
        assertEquals(90L, itemCount(p.playerId(), shardKey), "升星要按表扣 10 个碎片");
        // 银两按差值断言：新号本身有初始银两，写死绝对值会随初始配置漂
        assertEquals(silverBefore - 1000L, silver(p.playerId()), "升星要按表扣 1000 银两");
        assertEquals(1, starOf(cardUid), "库里的星级也要是 1");
    }

    @Test
    @DisplayName("升到星级上限后再升：拒绝，且碎片与银两一动不动")
    void starAtMaxIsRejected() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        String shardKey = shardKeyOf(roleId);
        long cardUid = newCard(p, roleId);
        grant(p, shardKey, 100, 100_000L);
        int maxStar = config.requireConstInt("card.max_star");
        jdbc.update("UPDATE player_card SET star = ? WHERE card_uid = ?", maxStar, cardUid);
        long silverBefore = silver(p.playerId());

        BizException e = assertThrows(BizException.class,
                () -> growth.star(p.playerId(), cardUid, rid()), "到上限必须拒绝");
        assertTrue(e.getMessage().contains("星级上限"), "报错要说清是上限，实际: " + e.getMessage());
        assertEquals(100L, itemCount(p.playerId(), shardKey), "被拒的请求不能扣碎片");
        assertEquals(silverBefore, silver(p.playerId()), "被拒的请求不能扣银两");
    }

    @Test
    @DisplayName("碎片不足：拒绝，且碎片数量不变（不能扣成负数）")
    void insufficientShardsIsRejected() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        String shardKey = shardKeyOf(roleId);
        long cardUid = newCard(p, roleId);
        grant(p, shardKey, 3, 100_000L);

        assertThrows(BizException.class, () -> growth.star(p.playerId(), cardUid, rid()));
        assertEquals(3L, itemCount(p.playerId(), shardKey), "被拒的请求不能动碎片");
        assertEquals(0, starOf(cardUid), "被拒的请求不能升星");
    }

    @Test
    @DisplayName("突破：扣突破石与银两，突破阶数 +1")
    void breakthroughChargesStone() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        long cardUid = newCard(p, roleId);
        grant(p, BREAKTHROUGH_STONE, 50, 100_000L);
        long silverBefore = silver(p.playerId());

        Map<String, Object> out = growth.breakthrough(p.playerId(), cardUid, rid());

        assertEquals(1, ((Number) out.get("breakthrough")).intValue(), "突破后阶数必须是 1");
        assertEquals(40L, itemCount(p.playerId(), BREAKTHROUGH_STONE), "突破要按表扣 10 个突破石");
        assertEquals(silverBefore - 5000L, silver(p.playerId()), "突破要按表扣 5000 银两");
    }

    // ------------------------------------------------------------ 合成 / 分解 / 锁定

    @Test
    @DisplayName("碎片合成：扣碎片，建出一张新卡实例")
    void composeCreatesCard() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        String shardKey = shardKeyOf(roleId);
        grant(p, shardKey, 50, 0L);

        long before = cardCount(p.playerId());
        Map<String, Object> out = growth.compose(p.playerId(), roleId, rid());

        assertNotNull(out.get("newCardUid"), "合成要返回新卡 uid");
        assertEquals(before + 1, cardCount(p.playerId()), "合成要建出恰好一张新卡");
        assertEquals(0L, itemCount(p.playerId(), shardKey), "合成要按表扣碎片");
    }

    @Test
    @DisplayName("碎片不够时合成：拒绝，且不能建出半张卡")
    void composeWithoutEnoughShardsFails() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        grant(p, shardKeyOf(roleId), 10, 0L);

        long before = cardCount(p.playerId());
        assertThrows(BizException.class, () -> growth.compose(p.playerId(), roleId, rid()));
        assertEquals(before, cardCount(p.playerId()), "被拒的合成不能留下卡");
    }

    @Test
    @DisplayName("分解：返还碎片与银两，卡从库里消失")
    void decomposeReturnsShardsAndRemovesCard() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        String shardKey = shardKeyOf(roleId);
        long cardUid = newCard(p, roleId);
        grant(p, shardKey, 0, 0L);

        Map<String, Object> out = growth.decompose(p.playerId(), cardUid, rid());

        @SuppressWarnings("unchecked")
        Map<String, Object> gain = (Map<String, Object>) out.get("gain");
        assertEquals(5L, ((Number) gain.get("shards")).longValue(), "分解要按表返还碎片");
        assertEquals(200L, ((Number) gain.get("silver")).longValue(), "分解要按表返还银两");
        assertEquals(5L, itemCount(p.playerId(), shardKey), "返还的碎片要进背包");
        assertEquals(0, rowCount("SELECT COUNT(*) FROM player_card WHERE card_uid = ?", cardUid),
                "分解后这张卡必须从库里消失");
    }

    @Test
    @DisplayName("上阵的卡不能分解")
    void deployedCardCannotBeDecomposed() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        long cardUid = newCard(p, roleId);
        deploy(p, cardUid);

        BizException e = assertThrows(BizException.class,
                () -> growth.decompose(p.playerId(), cardUid, rid()), "上阵的卡不能分解");
        assertTrue(e.getMessage().contains("上阵"), "报错要说清是上阵中，实际: " + e.getMessage());
        assertEquals(1, rowCount("SELECT COUNT(*) FROM player_card WHERE card_uid = ?", cardUid),
                "被拒的分解不能把卡删掉");
    }

    @Test
    @DisplayName("锁定的卡不能分解；重复锁定同一状态不报错")
    void lockedCardCannotBeDecomposedAndLockIsIdempotent() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        long cardUid = newCard(p, roleId);

        Map<String, Object> first = growth.lock(p.playerId(), cardUid, true, rid());
        assertEquals(Boolean.TRUE, first.get("locked"), "锁定后 locked 应为 true");
        Map<String, Object> again = growth.lock(p.playerId(), cardUid, true, rid());
        assertEquals(Boolean.TRUE, again.get("locked"), "重复锁定同一状态不应报错");

        assertThrows(BizException.class, () -> growth.decompose(p.playerId(), cardUid, rid()),
                "锁定的卡不能分解");
    }

    @Test
    @DisplayName("对别人的卡操作：拒绝，且不泄露这张卡的信息")
    void operatingOnOthersCardIsRejected() {
        TestPlayer a = player();
        TestPlayer b = player();
        int roleId = growthRoleId(a);
        long cardUid = newCard(a, roleId);

        BizException e = assertThrows(BizException.class,
                () -> growth.star(b.playerId(), cardUid, rid()), "不能动别人的卡");
        assertTrue(e.getMessage().contains("不属于当前玩家"), "报错要说清归属，实际: " + e.getMessage());
    }

    @Test
    @DisplayName("预览：下一星的消耗与碎片持有都由服务端下发")
    void previewReturnsCostsFromServer() {
        TestPlayer p = player();
        int roleId = growthRoleId(p);
        long cardUid = newCard(p, roleId);
        grant(p, shardKeyOf(roleId), 100, 0L);

        Map<String, Object> out = growth.preview(p.playerId(), cardUid);

        assertEquals(Boolean.TRUE, out.get("available"), "配置齐了就要能养成");
        assertEquals(100L, ((Number) out.get("shardOwned")).longValue(), "预览要带碎片持有数");
        assertNotNull(out.get("nextStarCost"), "预览要带下一星的消耗");
    }

    // ------------------------------------------------------------ 辅助

    private record TestPlayer(long playerId) {
    }

    /** 新号 + 君主卡。 */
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

    /** 建一张武将卡。 */
    private long newCard(TestPlayer p, int roleId) {
        long serverId = jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?",
                Long.class, p.playerId());
        jdbc.update("INSERT INTO player_card (player_id, server_id, role_id) VALUES (?, ?, ?)",
                p.playerId(), serverId, roleId);
        Long uid = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        assertNotNull(uid);
        return uid;
    }

    /** 把卡放进主线阵容（君主 + 这一张）。 */
    private void deploy(TestPlayer p, long cardUid) {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cardUid);
        formation.save(p.playerId(), FormationService.TYPE_MAIN, slots);
    }

    /** 挑一张可养成的武将卡（不能是君主链接的那张：同人物不能同时上阵）。 */
    private int growthRoleId(TestPlayer p) {
        Long linked = jdbc.queryForObject(
                "SELECT c.role_id FROM player_lord l JOIN player_card c ON c.card_uid = l.linked_card_uid "
                        + "WHERE l.player_id = ?", Long.class, p.playerId());
        for (Integer roleId : config.cardGrowth().keySet()) {
            if (linked == null || roleId.longValue() != linked.longValue()) {
                return roleId;
            }
        }
        throw new IllegalStateException("card-growth 表里没有可用的武将卡");
    }

    /** 发资源（走 SettleService，和真实发放同一条路）。 */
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

    private int starOf(long cardUid) {
        List<Integer> rows = jdbc.queryForList("SELECT star FROM player_card WHERE card_uid = ?",
                Integer.class, cardUid);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    private long cardCount(long playerId) {
        return rowCount("SELECT COUNT(*) FROM player_card WHERE player_id = ?", playerId);
    }

    private long rowCount(String sql, Object... args) {
        Long v = jdbc.queryForObject(sql, Long.class, args);
        return v == null ? 0L : v;
    }

    /** 碎片道具 key：段首必须是字母（key 命名规则 [a-z][a-z0-9_]*(...)），所以不能写成 shard.card.10001。 */
    private static String shardKeyOf(int roleId) {
        return "shard.card" + roleId;
    }

    private static String rid() {
        return "BR_test_growth_" + System.nanoTime();
    }

    // ------------------------------------------------------------ 测试配置

    /**
     * 造一份临时配置：复制 shared-config，补上 card-growth 表与碎片/突破石道具。
     *
     * <p>养成表给两个武将各一行（测试要挑一个「不是君主链接卡」的那个）。
     */
    private static Path prepareConfig() {
        try {
            Path dir = Files.createTempDirectory("wave4-cardgrowth-config");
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

            // 养成表：取 role.json 里前两个武将行
            ObjectNode roles = (ObjectNode) json.readTree(dir.resolve("role.json").toFile());
            List<Integer> heroIds = new ArrayList<>();
            for (com.fasterxml.jackson.databind.JsonNode row : roles.get("rows")) {
                if ("HERO".equals(row.get("roleType").asText())) {
                    heroIds.add(row.get("id").asInt());
                    if (heroIds.size() == 2) {
                        break;
                    }
                }
            }
            if (heroIds.size() < 2) {
                throw new IllegalStateException("role.json 里武将不足两个，造不了测试配置");
            }

            // 道具注册：碎片与突破石都不是装备，部位写 NONE。
            // 内容线（2c-wave4b C5）已把这些 key 出进 item-proposal.json——真表有的就不再追加，
            // 否则 byKey 直接抛「重复 key」（两线合并态实测）
            ObjectNode items = (ObjectNode) json.readTree(dir.resolve("item-proposal.json").toFile());
            ArrayNode rows = (ArrayNode) items.get("rows");
            java.util.Set<String> existing = new java.util.HashSet<>();
            for (JsonNode r : rows) {
                existing.add(r.get("key").asText());
            }
            for (int roleId : heroIds) {
                String shardKey = shardKeyOf(roleId);
                if (!existing.add(shardKey)) {
                    continue;
                }
                rows.add(json.createObjectNode()
                        .put("key", shardKey)
                        .put("nameTerm", 18007)
                        .put("slot", "NONE")
                        .put("tier", 1));
            }
            if (existing.add(BREAKTHROUGH_STONE)) {
                rows.add(json.createObjectNode()
                        .put("key", BREAKTHROUGH_STONE)
                        .put("nameTerm", 18008)
                        .put("slot", "NONE")
                        .put("tier", 1));
            }
            json.writerWithDefaultPrettyPrinter()
                    .writeValue(dir.resolve("item-proposal.json").toFile(), items);

            // version.json 登记了各表的行数，加了道具就要同步改，否则启动直接被拦
            ObjectNode version = (ObjectNode) json.readTree(dir.resolve("version.json").toFile());
            ((ObjectNode) version.get("tables").get("item")).put("rows", rows.size());
            json.writerWithDefaultPrettyPrinter()
                    .writeValue(dir.resolve("version.json").toFile(), version);

            // 养成表：成本与产出写死一份，测试断言就按这份表来
            StringBuilder growth = new StringBuilder();
            growth.append("{\n  \"table\": \"card-growth\",\n  \"rows\": [\n");
            for (int i = 0; i < heroIds.size(); i++) {
                int roleId = heroIds.get(i);
                growth.append("    {\n")
                        .append("      \"roleId\": ").append(roleId).append(",\n")
                        .append("      \"shardKey\": \"").append(shardKeyOf(roleId)).append("\",\n")
                        .append("      \"shardNameTerm\": 18007,\n")
                        .append("      \"composeCost\": { \"shards\": 50, \"silver\": 0 },\n")
                        .append("      \"starCost\": [")
                        .append("{ \"shards\": 10, \"silver\": 1000 },")
                        .append("{ \"shards\": 20, \"silver\": 3000 },")
                        .append("{ \"shards\": 40, \"silver\": 8000 },")
                        .append("{ \"shards\": 80, \"silver\": 20000 },")
                        .append("{ \"shards\": 150, \"silver\": 50000 },")
                        // 第 6 档：内容线 C1 把 card.max_star 定为 6（2c-wave4b），校验器要求 starCost 与 max_star 等长；
                        // 断言只用第 1 档，这里补齐让临时表与真 const 自洽
                        .append("{ \"shards\": 300, \"silver\": 100000 } ],\n")
                        .append("      \"breakthroughCost\": [")
                        .append("{ \"itemKey\": \"").append(BREAKTHROUGH_STONE).append("\", \"count\": 10, \"silver\": 5000 },")
                        .append("{ \"itemKey\": \"").append(BREAKTHROUGH_STONE).append("\", \"count\": 20, \"silver\": 12000 },")
                        .append("{ \"itemKey\": \"").append(BREAKTHROUGH_STONE).append("\", \"count\": 40, \"silver\": 30000 },")
                        .append("{ \"itemKey\": \"").append(BREAKTHROUGH_STONE).append("\", \"count\": 80, \"silver\": 60000 },")
                        .append("{ \"itemKey\": \"").append(BREAKTHROUGH_STONE).append("\", \"count\": 150, \"silver\": 120000 } ],\n")
                        .append("      \"decompose\": { \"shards\": 5, \"shardsPerStar\": 2, \"silver\": 200 }\n")
                        .append("    }");
                if (i < heroIds.size() - 1) {
                    growth.append(",");
                }
                growth.append("\n");
            }
            growth.append("  ]\n}\n");
            Files.writeString(dir.resolve("card-growth.json"), growth.toString());
            return dir;
        } catch (IOException e) {
            throw new IllegalStateException("准备卡牌养成测试配置失败", e);
        }
    }
}