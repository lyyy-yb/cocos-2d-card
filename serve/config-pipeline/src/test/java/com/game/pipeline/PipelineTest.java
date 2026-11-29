package com.game.pipeline;

import com.game.config.ConfigLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 导表管线的测试。
 *
 * <p><b>round-trip 是这一批最要紧的一条</b>：从 JSON 生成 Excel、再从 Excel 导回 JSON，
 * 结果必须跟原来的 JSON <b>逐字节</b>一样。
 *
 * <p>为什么非得较这个真：配置表是客户端与服务端共用的同一份文件，
 * 导表工具只要改动了一个字节的排版，全服的配置版本号就得跟着变，
 * 客户端全部要重新拉包。一次「顺手格式化」就是一次全服更新——
 * 所以这里宁可有工具，也不让人手改。
 *
 * <p>负向用例同样重要：一个永远通过的导表工具比没有工具更危险。
 */
class PipelineTest {

    /** 仓库里的真实配置表目录（测试工作目录是 serve/config-pipeline）。 */
    private static final Path CONFIG_DIR = Path.of("../../shared-config");

    @Test
    @DisplayName("person 表：JSON -> Excel -> JSON 逐字节等价")
    void personRoundTripIsByteIdentical() throws Exception {
        assertRoundTrip("person");
    }

    @Test
    @DisplayName("term 表：JSON -> Excel -> JSON 逐字节等价")
    void termRoundTripIsByteIdentical() throws Exception {
        assertRoundTrip("term");
    }

    @Test
    @DisplayName("导表两次的结果必须完全一样（幂等）")
    void exportIsIdempotent() throws Exception {
        Path tmp = Files.createTempDirectory("pipeline-idem");
        try {
            byte[] first = exportToTemp(tmp, "term");
            byte[] second = exportToTemp(tmp, "term");
            assertArrayEquals(first, second, "导表两次的结果必须一致");
        } finally {
            ExportMain.deleteTree(tmp);
        }
    }

    @Test
    @DisplayName("导出的配置必须能通过全量校验")
    void exportedConfigPassesFullValidation() throws Exception {
        Path tmp = Files.createTempDirectory("pipeline-valid");
        try {
            exportToTemp(tmp, "person");
            exportToTemp(tmp, "term");
            // ConfigLoader 会跑全表校验：配置不干净就抛异常
            new ConfigLoader().load(tmp.resolve("config"));
        } finally {
            ExportMain.deleteTree(tmp);
        }
    }

    @Test
    @DisplayName("词条正文被清空：导表必须拒绝，并指出是哪一行")
    void emptyZhIsRejectedWithRowNumber() throws Exception {
        Path tmp = Files.createTempDirectory("pipeline-zh");
        try {
            Path configDir = tmp.resolve("config");
            Path xlsxDir = tmp.resolve("xlsx");
            Files.createDirectories(configDir);
            Files.createDirectories(xlsxDir);

            Files.writeString(configDir.resolve("term.json"), termJson(), StandardCharsets.UTF_8);

            List<Map<String, Object>> rows = new ArrayList<>();
            rows.add(row(1L, "关羽", ""));
            rows.add(row(2L, "", ""));
            ExcelWriter.write(xlsxDir.resolve("term.xlsx"), "term", rows);

            PipelineException e = assertThrows(PipelineException.class,
                    () -> ExportMain.export(xlsxDir, configDir, List.of("term")),
                    "词条正文清空必须被拒绝");
            assertTrue(e.getMessage().contains("第 3 行"),
                    "报错要指出是哪一行，实际: " + e.getMessage());
            assertTrue(e.getMessage().contains("zh"),
                    "报错要指出是哪一列，实际: " + e.getMessage());
        } finally {
            ExportMain.deleteTree(tmp);
        }
    }

    @Test
    @DisplayName("数值列里塞中文：导表必须拒绝，并指出是哪一行哪一列")
    void chineseInNumericColumnIsRejectedWithRowNumber() throws Exception {
        Path tmp = Files.createTempDirectory("pipeline-cn");
        try {
            Path configDir = tmp.resolve("config");
            Path xlsxDir = tmp.resolve("xlsx");
            Files.createDirectories(configDir);
            Files.createDirectories(xlsxDir);

            Files.writeString(configDir.resolve("role.json"), roleJson(), StandardCharsets.UTF_8);

            List<Map<String, Object>> rows = new ArrayList<>();
            Map<String, Object> good = new LinkedHashMap<>();
            good.put("id", 1L);
            good.put("hp", 100L);
            rows.add(good);
            Map<String, Object> bad = new LinkedHashMap<>();
            bad.put("id", 2L);
            bad.put("hp", "一百");
            rows.add(bad);
            ExcelWriter.write(xlsxDir.resolve("role.xlsx"), "role", rows);

            PipelineException e = assertThrows(PipelineException.class,
                    () -> ExportMain.export(xlsxDir, configDir, List.of("role")),
                    "数值列里塞中文必须被拒绝");
            assertTrue(e.getMessage().contains("第 3 行"),
                    "报错要指出是哪一行，实际: " + e.getMessage());
            assertTrue(e.getMessage().contains("hp"),
                    "报错要指出是哪一列，实际: " + e.getMessage());
            assertTrue(e.getMessage().contains("一百"),
                    "报错要带上填错的内容，实际: " + e.getMessage());
        } finally {
            ExportMain.deleteTree(tmp);
        }
    }

    @Test
    @DisplayName("表头少了一列：导表必须拒绝（少列会丢数据）")
    void missingColumnIsRejected() throws Exception {
        Path tmp = Files.createTempDirectory("pipeline-col");
        try {
            Path configDir = tmp.resolve("config");
            Path xlsxDir = tmp.resolve("xlsx");
            Files.createDirectories(configDir);
            Files.createDirectories(xlsxDir);

            Files.writeString(configDir.resolve("role.json"), roleJson(), StandardCharsets.UTF_8);

            List<Map<String, Object>> rows = new ArrayList<>();
            Map<String, Object> onlyId = new LinkedHashMap<>();
            onlyId.put("id", 1L);
            rows.add(onlyId);
            ExcelWriter.write(xlsxDir.resolve("role.xlsx"), "role", rows);

            PipelineException e = assertThrows(PipelineException.class,
                    () -> ExportMain.export(xlsxDir, configDir, List.of("role")),
                    "少列必须被拒绝");
            assertTrue(e.getMessage().contains("缺少列"),
                    "报错要说清是少了列，实际: " + e.getMessage());
            assertTrue(e.getMessage().contains("hp"),
                    "报错要点名缺了哪一列，实际: " + e.getMessage());
        } finally {
            ExportMain.deleteTree(tmp);
        }
    }

    // ------------------------------------------------------------ 辅助

    /** JSON -> Excel -> JSON，必须与原文件逐字节相同。 */
    private void assertRoundTrip(String table) throws Exception {
        byte[] original = Files.readAllBytes(CONFIG_DIR.resolve(table + ".json"));
        JsonTables.Existing existing = JsonTables.read(CONFIG_DIR.resolve(table + ".json"));
        Path tmp = Files.createTempDirectory("pipeline-rt");
        try {
            Path xlsx = tmp.resolve(table + ".xlsx");
            ExcelWriter.write(xlsx, table, existing.rows());
            TableData data = ExcelReader.read(xlsx, table);
            // 带上逐行排版标志：跟 ExportMain 的真实导出路径保持一致，
            // 表内混排（部分行紧凑、部分行展开）也要逐字节保真。
            String rendered = JsonTableWriter.write(table, data.values(),
                    existing.compactRows(), existing.newline(), existing.rowCompact());
            assertArrayEquals(original, rendered.getBytes(StandardCharsets.UTF_8),
                    table + " 表的 round-trip 不是逐字节等价：" + firstDiff(original,
                            rendered.getBytes(StandardCharsets.UTF_8)));
        } finally {
            ExportMain.deleteTree(tmp);
        }
    }

    /** 把仓库里的一张表导到一个临时目录，返回写出的 JSON 字节。 */
    private byte[] exportToTemp(Path tmp, String table) throws Exception {
        Path configDir = tmp.resolve("config");
        Path xlsxDir = tmp.resolve("xlsx");
        copyTree(CONFIG_DIR, configDir);
        Files.createDirectories(xlsxDir);

        JsonTables.Existing existing = JsonTables.read(CONFIG_DIR.resolve(table + ".json"));
        ExcelWriter.write(xlsxDir.resolve(table + ".xlsx"), table, existing.rows());
        ExportMain.export(xlsxDir, configDir, List.of(table));
        return Files.readAllBytes(configDir.resolve(table + ".json"));
    }

    /** 首个不同的字节，连同上下文一起——不然「字节 8123 不同」谁也看不懂。 */
    private static String firstDiff(byte[] a, byte[] b) {
        int n = Math.min(a.length, b.length);
        for (int i = 0; i < n; i++) {
            if (a[i] != b[i]) {
                int from = Math.max(0, i - 50);
                int toA = Math.min(a.length, i + 50);
                int toB = Math.min(b.length, i + 50);
                return "字节 " + i + " 处开始不同：\n  原: "
                        + new String(a, from, toA - from, StandardCharsets.UTF_8)
                        + "\n  新: "
                        + new String(b, from, toB - from, StandardCharsets.UTF_8);
            }
        }
        return "长度不同：" + a.length + " vs " + b.length;
    }

    private static void copyTree(Path from, Path to) throws Exception {
        try (var walk = Files.walk(from)) {
            walk.forEach(src -> {
                try {
                    Path dst = to.resolve(from.relativize(src).toString());
                    if (Files.isDirectory(src)) {
                        Files.createDirectories(dst);
                    } else {
                        Files.createDirectories(dst.getParent());
                        Files.copy(src, dst,
                                java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                    }
                } catch (java.io.IOException e) {
                    throw new java.io.UncheckedIOException(e);
                }
            });
        } catch (java.io.UncheckedIOException e) {
            throw e.getCause();
        }
    }

    private static Map<String, Object> row(long id, String zh, String exZh) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("zh", zh);
        m.put("exZh", exZh);
        m.put("type", "NAME");
        return m;
    }

    private static String termJson() {
        return "{\r\n  \"table\": \"term\",\r\n  \"rows\": [\r\n"
                + "    { \"id\": 1, \"zh\": \"关羽\", \"exZh\": \"\", \"type\": \"NAME\" },\r\n"
                + "    { \"id\": 2, \"zh\": \"张飞\", \"exZh\": \"\", \"type\": \"NAME\" }\r\n"
                + "  ]\r\n}\r\n";
    }

    private static String roleJson() {
        return "{\r\n  \"table\": \"role\",\r\n  \"rows\": [\r\n"
                + "    { \"id\": 1, \"hp\": 100 },\r\n"
                + "    { \"id\": 2, \"hp\": 200 }\r\n"
                + "  ]\r\n}\r\n";
    }
}
