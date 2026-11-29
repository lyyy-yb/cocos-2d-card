package com.game.pipeline;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.config.ConfigLoader;
import com.game.config.SharedConfig;
import com.game.config.SkillDef;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 阶段 1 内容 v1 的完整性测试。
 *
 * <p>这里不重新计算任何数值，只检查「内容有没有写进配置、Excel 源在不在、
 * 导表门禁有没有被绕过」。数值本身由战斗 v2 单测与验收机器人负责。
 */
class ContentV1Test {

    private static final Path ROOT = Path.of("../../");
    private static final Path CONFIG_DIR = ROOT.resolve("shared-config");
    private static final Path CONTRACT = ROOT.resolve("doc/assets/content-asset-contract.json");

    @Test
    @DisplayName("13 张内容表都有 Excel 源（内容改动只能从 Excel 进来）")
    void allTablesHaveExcelSource() throws Exception {
        for (String table : ContentV1Main.TABLES) {
            assertTrue(Files.exists(ROOT.resolve("config-excel").resolve(table + ".xlsx")),
                    "缺少 Excel 源表 config-excel/" + table + ".xlsx");
        }
    }

    @Test
    @DisplayName("内容工具能一次性重建全部 Excel 源，且不会新增 ID")
    void contentToolRegeneratesAllSources() throws Exception {
        Path tmp = Files.createTempDirectory("content-v1");
        try {
            List<String> written = ContentV1Main.writeSources(CONFIG_DIR, tmp);
            assertEquals(ContentV1Main.TABLES.size(), written.size(),
                    "生成的 Excel 源表数量不对");
            for (String name : written) {
                assertTrue(Files.size(tmp.resolve(name)) > 0, "Excel 源表为空：" + name);
            }
        } finally {
            ExportMain.deleteTree(tmp);
        }
    }

    @Test
    @DisplayName("全部技能显式写 energyCost=0，不再依赖 Java 缺省值")
    void energyCostIsExplicitZero() {
        SharedConfig cfg = new ConfigLoader().load(CONFIG_DIR);
        assertEquals(139, cfg.skills().size(), "技能 ID 数量变化（内容线扩容后应同步更新）");
        for (SkillDef s : cfg.skills().values()) {
            assertNotNull(s.energyCost(), "skill id=" + s.id() + " 没有显式 energyCost");
            assertEquals(0, s.energyCost().intValue(),
                    "当前 allowEnergy=false，skill id=" + s.id() + " 的 energyCost 必须为 0");
        }
    }

    @Test
    @DisplayName("成长 / 星级 / 突破 / 能量 / 行动条口径常量齐全")
    void progressionConstantsArePresent() {
        SharedConfig cfg = new ConfigLoader().load(CONFIG_DIR);
        for (String key : List.of("card.max_star", "card.max_breakthrough",
                "growth.star_attr_pct", "growth.breakthrough_attr_pct",
                "battle.energy_start", "battle.action_bar_start")) {
            assertNotNull(cfg.consts().get(key), "缺少内容常量 " + key);
        }
        assertTrue(cfg.requireConstInt("growth.exp_num") > cfg.requireConstInt("growth.exp_den"),
                "成长曲线指数必须大于 1");
        assertTrue(cfg.requireConstInt("card.max_star") >= 5, "星级上限不能低于 5");
    }

    @Test
    @DisplayName("武将属性/阵营/职业/稀有度齐全（MVP 32 + 波 3 扩容 30），稀有度即初始星级")
    void roleContentIsComplete() {
        SharedConfig cfg = new ConfigLoader().load(CONFIG_DIR);
        assertEquals(62, cfg.roles().size(), "武将 ID 数量变化（内容线扩容后应同步更新）");
        for (var role : cfg.roles().values()) {
            assertTrue(RoleDefProbe.campValid(role.camp()), "非法阵营：" + role.camp());
            assertTrue(RoleDefProbe.professionValid(role.profession()), "非法职业：" + role.profession());
            assertTrue(role.base() != null && role.base().hp() > 0 && role.base().atk() > 0,
                    "role id=" + role.id() + " 基础属性不完整");
            if ("HERO".equals(role.roleType())) {
                assertTrue(role.rarity() >= 4 && role.rarity() <= 6,
                        "role id=" + role.id() + " 的稀有度（初始星级）越界");
                assertEquals(4, role.skills().size(), "role id=" + role.id() + " 必须有 4 个技能槽");
            }
        }
    }

    @Test
    @DisplayName("内容资产契约的 ID 集合与配置完全一致")
    void contractIdsMatchConfig() throws Exception {
        JsonNode contract = new ObjectMapper().readTree(CONTRACT.toFile());
        Set<Integer> roles = new java.util.HashSet<>();
        contract.get("roles").forEach(n -> roles.add(n.get("roleId").asInt()));
        Set<Integer> skills = new java.util.HashSet<>();
        contract.get("skills").forEach(n -> skills.add(n.get("skillId").asInt()));

        SharedConfig cfg = new ConfigLoader().load(CONFIG_DIR);
        assertEquals(cfg.roles().keySet(), roles, "契约里的 roleId 与配置不一致");
        assertEquals(cfg.skills().keySet(), skills, "契约里的 skillId 与配置不一致");
        assertEquals("frozen", contract.get("status").asText(), "内容资产契约必须已冻结");
    }

    @Test
    @DisplayName("负向：未评审的新列仍然被导表拒绝")
    void undeclaredColumnIsStillRejected() throws Exception {
        Path tmp = Files.createTempDirectory("content-v1-neg");
        try {
            Path configDir = tmp.resolve("config");
            Path xlsxDir = tmp.resolve("xlsx");
            Files.createDirectories(configDir);
            Files.createDirectories(xlsxDir);
            Files.writeString(configDir.resolve("const.json"),
                    "{\n  \"table\": \"const\",\n  \"rows\": [ {\"key\": \"a.b\", \"value\": 1,"
                            + " \"type\": \"int\", \"desc\": \"d\"} ]\n}\n",
                    StandardCharsets.UTF_8);

            Map<String, Object> row = new LinkedHashMap<>();
            row.put("key", "a.b");
            row.put("value", 1);
            row.put("type", "int");
            row.put("desc", "d");
            row.put("bogus", "未评审的列");
            List<Map<String, Object>> rows = new ArrayList<>();
            rows.add(row);
            ExcelWriter.write(xlsxDir.resolve("const.xlsx"), "const", rows);

            PipelineException e = assertThrows(PipelineException.class,
                    () -> ExportMain.export(xlsxDir, configDir, List.of("const")),
                    "未评审的新列必须被导表拒绝");
            assertTrue(e.getMessage().contains("多了列"), "报错要点名新列，实际: " + e.getMessage());
            assertTrue(e.getMessage().contains("bogus"), "报错要带上列名，实际: " + e.getMessage());
        } finally {
            ExportMain.deleteTree(tmp);
        }
    }

    /** 只做枚举判断，避免为了测试把 config-loader 的常量再抄一遍。 */
    private static final class RoleDefProbe {
        private static final Set<String> CAMPS = Set.of("WEI", "SHU", "WU", "GOD", "DEMON", "ANY");
        private static final Set<String> PROFESSIONS =
                Set.of("WARRIOR", "STRATEGIST", "SUPPORT", "GUARD");

        static boolean campValid(String camp) {
            return CAMPS.contains(camp);
        }

        static boolean professionValid(String profession) {
            return PROFESSIONS.contains(profession);
        }
    }
}
