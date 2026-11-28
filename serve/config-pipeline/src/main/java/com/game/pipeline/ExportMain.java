package com.game.pipeline;

import com.game.config.ConfigLoader;
import com.game.config.ConfigValidationException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 导表 CLI：Excel -&gt; shared-config JSON。
 *
 * <p>用法：
 * <pre>
 *   java -cp &lt;classpath&gt; com.game.pipeline.ExportMain &lt;xlsx目录&gt; &lt;shared-config目录&gt; [表名...]
 * </pre>
 *
 * <p><b>先校验，通过了才写回</b>：写回之前先在临时目录里跑一遍全量配置校验，
 * 不通过就一个字节都不落。半张新表配半张旧表的服务端，
 * 启动时才炸的那种事故最难查——配置表是全有或全无的。
 *
 * <p><b>报错误位到行号与列名</b>：策划改完表还要自己找是哪一格错了，
 * 那这个工具就是负担而不是帮手。
 */
public final class ExportMain {

    /** 阶段 0 只接这两张表；其余 11 张按报告里的顺序后续接入。 */
    static final List<String> DEFAULT_TABLES = List.of("person", "term");

    /**
     * 已经走过表结构评审、允许本次导表新增的列。
     *
     * <p>默认仍然拒绝任何新列——「表结构变了要先走评审」这条门禁不能撤。
     * 这里只放行内容 v1 明确的 {@code skill.energyCost}：Java record 早已支持该字段，
     * 只是历史 JSON 没有显式写出来。放行后仍然要走 {@code ConfigLoader} 全量校验。
     */
    static final Map<String, Set<String>> ALLOWED_NEW_COLUMNS = ContentV1Main.NEW_COLUMNS;

    private ExportMain() {
    }

    public static void main(String[] args) {
        if (args.length < 2) {
            System.err.println("用法: ExportMain <xlsx目录> <shared-config目录> [表名...]");
            System.exit(2);
        }
        Path xlsxDir = Path.of(args[0]);
        Path configDir = Path.of(args[1]);
        List<String> tables = args.length > 2
                ? List.of(args).subList(2, args.length)
                : DEFAULT_TABLES;
        try {
            export(xlsxDir, configDir, tables);
        } catch (PipelineException e) {
            System.err.println("[导表][FAIL] " + e.getMessage());
            System.exit(1);
        }
    }

    /**
     * 导表主流程。任何可预期的失败都抛 {@link PipelineException}，
     * 由 main 统一转成退出码——这样单测能直接调用，不用拿子进程去试退出码。
     */
    static void export(Path xlsxDir, Path configDir, List<String> tables) {
        List<String> errors = new ArrayList<>();
        Map<String, String> rendered = new LinkedHashMap<>();
        Map<String, Map<Long, Integer>> rowsByTable = new LinkedHashMap<>();

        for (String table : tables) {
            Path xlsx = xlsxDir.resolve(table + ".xlsx");
            Path json = configDir.resolve(table + ".json");
            if (!Files.exists(xlsx)) {
                errors.add("找不到表文件：" + xlsx);
                continue;
            }
            if (!Files.exists(json)) {
                errors.add("找不到现有配置表：" + json);
                continue;
            }
            JsonTables.Existing existing = JsonTables.read(json);
            TableData data = ExcelReader.read(xlsx, table);

            errors.addAll(checkColumns(table, data, existing));
            errors.addAll(checkRows(table, data, existing));
            rowsByTable.put(table, idRows(data));

            // 空白格在文本列里等于空串，不等于 null：
            // 校验器要求 exZh 这类字段「没有内容就写空字符串」，写 null 会被打回。
            List<Map<String, Object>> values = normalizeBlanks(data, existing);
            rendered.put(table, JsonTableWriter.write(table, values,
                    existing.compactRows(), existing.newline(), existing.rowCompact()));
        }

        if (!errors.isEmpty()) {
            throw new PipelineException("表内容有错，共 " + errors.size() + " 条：\n  - "
                    + String.join("\n  - ", errors));
        }

        Path staging = null;
        try {
            staging = Files.createTempDirectory("config-staging");
            copyTree(configDir, staging);
            for (Map.Entry<String, String> e : rendered.entrySet()) {
                Files.writeString(staging.resolve(e.getKey() + ".json"),
                        e.getValue(), StandardCharsets.UTF_8);
            }
            try {
                new ConfigLoader().load(staging);
            } catch (ConfigValidationException bad) {
                List<String> annotated = new ArrayList<>();
                for (String line : bad.getMessage().split("\\R")) {
                    if (line.isBlank()) {
                        continue;
                    }
                    annotated.add(annotate(line.trim(), rowsByTable));
                }
                throw new PipelineException("全量配置校验不通过（一个字节都没写），共 "
                        + annotated.size() + " 条：\n  - " + String.join("\n  - ", annotated));
            }
            for (Map.Entry<String, String> e : rendered.entrySet()) {
                Files.writeString(configDir.resolve(e.getKey() + ".json"),
                        e.getValue(), StandardCharsets.UTF_8);
            }
            System.out.println("[导表][OK] 已写回 " + rendered.size() + " 张表："
                    + String.join(", ", rendered.keySet()));
        } catch (IOException e) {
            throw new PipelineException("写回配置表失败：" + e.getMessage());
        } finally {
            if (staging != null) {
                deleteTree(staging);
            }
        }
    }

    /** 表头必须和现有表一致：少列会丢数据，多列说明表结构改了却没走评审。 */
    private static List<String> checkColumns(String table, TableData data,
                                            JsonTables.Existing existing) {
        List<String> errors = new ArrayList<>();
        Set<String> expected = new LinkedHashSet<>();
        for (Map<String, Object> row : existing.rows()) {
            expected.addAll(row.keySet());
        }
        Set<String> actual = new LinkedHashSet<>(data.columns());
        List<String> missing = new ArrayList<>(expected);
        missing.removeAll(actual);
        List<String> extra = new ArrayList<>(actual);
        extra.removeAll(expected);
        extra.removeAll(ALLOWED_NEW_COLUMNS.getOrDefault(table, Set.of()));
        if (!missing.isEmpty()) {
            errors.add("表 " + table + " 缺少列：" + String.join(", ", missing));
        }
        if (!extra.isEmpty()) {
            errors.add("表 " + table + " 多了列：" + String.join(", ", extra)
                    + "（表结构变了要先走评审，别在导表工具里悄悄改）");
        }
        return errors;
    }

    /**
     * 行内容检查。
     *
     * <p><b>数值列里出现文本就是填错了</b>——这正是「数值表出现中文字面量」那条铁律
     * 在导表这一层的落点：错在第几行第几列，当场说出来，
     * 不用等到服务端启动被校验器打回。
     */
    private static List<String> checkRows(String table, TableData data,
                                          JsonTables.Existing existing) {
        List<String> errors = new ArrayList<>();
        Map<String, String> types = existing.columnTypes();
        boolean hasZh = data.columns().contains("zh");
        for (TableData.Row row : data.rows()) {
            for (Map.Entry<String, Object> e : row.values().entrySet()) {
                String column = e.getKey();
                Object value = e.getValue();
                if (value == null) {
                    continue;
                }
                String expected = types.get(column);
                if (expected == null || "any".equals(expected)) {
                    continue;
                }
                String actual = typeOf(value);
                if (!expected.equals(actual)) {
                    errors.add("表 " + table + " 第 " + row.excelRow() + " 行：列「" + column
                            + "」应为 " + expected + "，实际是 " + actual + "「"
                            + preview(value) + "」");
                }
            }
            // 文案主列不许为空：清空一个词条格是最常见的误操作，
            // 报错必须直接指到第几行，而不是让人在 212 行里自己找。
            if (hasZh) {
                Object zh = row.values().get("zh");
                if (zh == null || String.valueOf(zh).isBlank()) {
                    errors.add("表 " + table + " 第 " + row.excelRow()
                            + " 行：列「zh」不能为空");
                }
            }
        }
        return errors;
    }

    /**
     * 文本列里的空白格按空串处理（校验器要求写空串而不是 null）。
     *
     * <p>同时保留「原本没有这个字段」与「原本就是 null」的区别：Excel 的列是全集，
     * 每张表只有部分行会用到某个可选字段。若把空格一律写成 {@code null}/{@code ""}，
     * 一次导表就会给所有行凭空补出几十个可选字段，JSON 字节全变，版本号白涨。
     * 这里的存在性按行号对齐原表——新增行按「字段全集」处理。
     */
    private static List<Map<String, Object>> normalizeBlanks(TableData data,
                                                          JsonTables.Existing existing) {
        Map<String, String> types = existing.columnTypes();
        List<Set<String>> presence = new ArrayList<>(existing.rows().size());
        for (Map<String, Object> row : existing.rows()) {
            presence.add(new LinkedHashSet<>(row.keySet()));
        }
        List<Map<String, Object>> out = new ArrayList<>(data.rows().size());
        for (int i = 0; i < data.rows().size(); i++) {
            TableData.Row row = data.rows().get(i);
            Set<String> had = i < presence.size() ? presence.get(i) : null;
            Map<String, Object> values = new LinkedHashMap<>();
            for (Map.Entry<String, Object> e : row.values().entrySet()) {
                Object v = e.getValue();
                if (v == null && had != null && !had.contains(e.getKey())) {
                    continue;
                }
                if (v == null && "string".equals(types.get(e.getKey()))) {
                    v = "";
                }
                values.put(e.getKey(), v);
            }
            // 字段顺序也是字节的一部分：先按原表这一行的顺序排，
            // 再补本次新增的列（例如 skill.energyCost），避免「没改内容但全表重写」。
            Map<String, Object> ordered = new LinkedHashMap<>();
            if (had != null) {
                for (String key : existing.rows().get(i).keySet()) {
                    if (values.containsKey(key)) {
                        ordered.put(key, values.get(key));
                    }
                }
            }
            for (Map.Entry<String, Object> e : values.entrySet()) {
                ordered.putIfAbsent(e.getKey(), e.getValue());
            }
            out.add(ordered);
        }
        return out;
    }

    /** id 列 → Excel 行号，用来把校验器的报错翻译成「第几行」。 */
    private static Map<Long, Integer> idRows(TableData data) {
        Map<Long, Integer> out = new LinkedHashMap<>();
        for (TableData.Row row : data.rows()) {
            Object id = row.values().get("id");
            if (id instanceof Number n) {
                out.put(n.longValue(), row.excelRow());
            }
        }
        return out;
    }

    /** 把「term id=10001: zh 不能为空」翻译成「…（xlsx 第 42 行）」。 */
    static String annotate(String error, Map<String, Map<Long, Integer>> rowsByTable) {
        int at = error.indexOf(" id=");
        if (at < 0) {
            return error;
        }
        int colon = error.indexOf(':', at);
        if (colon < 0) {
            return error;
        }
        String table = error.substring(0, at).trim();
        Map<Long, Integer> rows = rowsByTable.get(table);
        if (rows == null) {
            return error;
        }
        try {
            Long id = Long.parseLong(error.substring(at + 4, colon).trim());
            Integer row = rows.get(id);
            if (row == null) {
                return error;
            }
            return error + "（xlsx 第 " + row + " 行）";
        } catch (NumberFormatException e) {
            return error;
        }
    }

    private static String typeOf(Object v) {
        if (v instanceof Number) {
            return "number";
        }
        if (v instanceof Boolean) {
            return "boolean";
        }
        if (v instanceof Map) {
            return "object";
        }
        if (v instanceof String) {
            return "string";
        }
        return "any";
    }

    private static String preview(Object v) {
        String s = String.valueOf(v);
        return s.length() <= 20 ? s : s.substring(0, 20) + "…";
    }

    private static void copyTree(Path from, Path to) throws IOException {
        try (var walk = Files.walk(from)) {
            walk.forEach(src -> {
                try {
                    Path dst = to.resolve(from.relativize(src).toString());
                    if (Files.isDirectory(src)) {
                        Files.createDirectories(dst);
                    } else {
                        Files.createDirectories(dst.getParent());
                        Files.copy(src, dst, StandardCopyOption.REPLACE_EXISTING);
                    }
                } catch (IOException e) {
                    throw new java.io.UncheckedIOException(e);
                }
            });
        } catch (java.io.UncheckedIOException e) {
            throw e.getCause();
        }
    }

    static void deleteTree(Path dir) {
        if (dir == null || !Files.exists(dir)) {
            return;
        }
        try (var walk = Files.walk(dir)) {
            walk.sorted(Comparator.reverseOrder()).forEach(p -> {
                try {
                    Files.deleteIfExists(p);
                } catch (IOException ignored) {
                    // 临时目录删不掉不影响结果
                }
            });
        } catch (IOException ignored) {
            // 同上
        }
    }
}
