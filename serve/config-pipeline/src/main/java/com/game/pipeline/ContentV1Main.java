package com.game.pipeline;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 阶段 1 内容 v1：把 shared-config 的现有内容整理成可编辑的 Excel 源表。
 *
 * <p>用法：
 * <pre>
 *   java -cp &lt;classpath&gt; com.game.pipeline.ContentV1Main &lt;shared-config目录&gt; &lt;xlsx目录&gt;
 * </pre>
 *
 * <p><b>本工具只写 Excel，不写 JSON。</b>JSON 必须由 {@link ExportMain} 从 Excel 导回，
 * 并经过 {@code ConfigLoader} 的全量校验，才允许落盘。这样保证「策划改 Excel」
 * 是唯一的内容入口，也保证内容线的每一次改动都能被导表链路复现。
 *
 * <p>本次补齐三件内容：
 * <ol>
 *   <li>为阶段 1 用到的全部 13 张表补全 Excel 源（此前只有 person/term 有）；</li>
 *   <li>skill 表补显式 {@code energyCost=0}：能量消耗口径写进配置，而不是靠 Java 默认值；</li>
 *   <li>const 表补星级 / 突破 / 成长 / 能量 / 行动条的口径常量，让养成维度可校验。</li>
 * </ol>
 *
 * <p>ID 纪律：不新增、不删除、不修改任何 roleId / skillId。资产契约里的 ID 集合
 * 必须与本工具处理后的 shared-config 完全一致。
 */
public final class ContentV1Main {

    /** 阶段 1 全部内容表；顺序与 version.json.tables 一致。 */
    public static final List<String> TABLES = List.of(
            "person", "role", "skill", "buff", "camp", "term", "const",
            "chapter", "stage", "drop", "gacha", "task", "guide");

    /** 允许在导表时新增的列；必须与 {@link ExportMain#ALLOWED_NEW_COLUMNS} 保持一致。 */
    public static final Map<String, Set<String>> NEW_COLUMNS =
            Map.of("skill", Set.of("energyCost"));

    /**
     * 新增常量：{@code key -> {value, type, desc}}。
     *
     * <p>这些常量是养成与能量口径的显式声明。服务端已有的 {@code allowEnergy=false}
     * 模式下它们不改变战斗行为；客户端与后续战斗模式可以消费同一份口径。
     */
    private static final List<Map<String, Object>> NEW_CONSTS = List.of(
            constRow("card.max_star", 5, "武将卡星级上限；role.rarity 决定初始星级，升星最多到该上限"),
            constRow("card.max_breakthrough", 5, "武将卡突破上限；每次突破解锁新的等级段与属性加成"),
            constRow("growth.star_attr_pct", 1200, "每提升一星的属性加成，万分比（1200 = 12%）"),
            constRow("growth.breakthrough_attr_pct", 800, "每次突破的属性加成，万分比（800 = 8%）"),
            constRow("battle.energy_start", 0, "能量制战斗的开局能量；allowEnergy=false 时不生效"),
            constRow("battle.action_bar_start", 0, "行动条开局位置；PUSH_BAR 效果在此基础上推移"));

    private ContentV1Main() {
    }

    public static void main(String[] args) {
        if (args.length < 2) {
            System.err.println("用法: ContentV1Main <shared-config目录> <xlsx目录>");
            System.exit(2);
        }
        try {
            writeSources(Path.of(args[0]), Path.of(args[1]));
        } catch (PipelineException e) {
            System.err.println("[内容v1][FAIL] " + e.getMessage());
            System.exit(1);
        }
    }

    /** 生成全部 Excel 源表；返回写出的文件名列表，便于测试与命令行核对。 */
    public static List<String> writeSources(Path configDir, Path xlsxDir) {
        List<String> written = new ArrayList<>();
        for (String table : TABLES) {
            Path json = configDir.resolve(table + ".json");
            if (!Files.exists(json)) {
                throw new PipelineException("找不到配置表：" + json);
            }
            JsonTables.Existing existing = JsonTables.read(json);
            List<Map<String, Object>> rows = new ArrayList<>(existing.rows());
            switch (table) {
                case "skill" -> fillEnergyCost(rows);
                case "const" -> fillConsts(rows);
                default -> {
                    // 其余表只建立 Excel 源，不改内容；缺列的错误留给导表门禁暴露。
                }
            }
            ExcelWriter.write(xlsxDir.resolve(table + ".xlsx"), table, rows);
            written.add(table + ".xlsx");
        }
        return written;
    }

    /** 显式写 0：与 allowEnergy=false 的现行口径一致，但不再依赖 Java 缺省值。 */
    static void fillEnergyCost(List<Map<String, Object>> rows) {
        for (Map<String, Object> row : rows) {
            Object cost = row.get("energyCost");
            if (cost == null) {
                row.put("energyCost", 0);
            } else if (!(cost instanceof Number)) {
                throw new PipelineException("skill id=" + row.get("id")
                        + ": energyCost 必须是数字，实际 " + cost);
            }
        }
    }

    /** 常量按 key 幂等补齐；已存在的 key 绝不覆盖。 */
    static void fillConsts(List<Map<String, Object>> rows) {
        Set<String> present = new java.util.HashSet<>();
        for (Map<String, Object> row : rows) {
            present.add(String.valueOf(row.get("key")));
        }
        for (Map<String, Object> row : NEW_CONSTS) {
            if (present.add(String.valueOf(row.get("key")))) {
                rows.add(new LinkedHashMap<>(row));
            }
        }
    }

    private static Map<String, Object> constRow(String key, int value, String desc) {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("key", key);
        row.put("value", value);
        row.put("type", "int");
        row.put("desc", desc);
        return row;
    }
}
