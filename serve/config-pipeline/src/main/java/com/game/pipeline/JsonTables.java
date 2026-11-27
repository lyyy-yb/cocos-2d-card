package com.game.pipeline;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 读仓库里现有的配置表 JSON。
 *
 * <p>要读的不只是数据，还有三件跟「字节」有关的事：
 *
 * <ol>
 *   <li><b>排版风格</b>：行是挤在一行还是展开成多行；</li>
 *   <li><b>行尾符</b>：CRLF 还是 LF；</li>
 *   <li><b>列的类型</b>：这一列在现有数据里是数字还是文本。</li>
 * </ol>
 *
 * <p>前两件决定导出结果能不能跟现有文件逐字节一致；
 * 第三件用来判「策划在这一列里填了中文」这种错——
 * 数值列里出现文本就是填错了，而行号能直接告诉他错在哪一格。
 */
public final class JsonTables {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private JsonTables() {
    }

    /** 现有表的内容与它跟字节有关的三件事。 */
    public record Existing(String table, List<Map<String, Object>> rows,
                           boolean compactRows, String newline,
                           Map<String, String> columnTypes) {
    }

    public static Existing read(Path json) {
        String text;
        try {
            text = new String(Files.readAllBytes(json), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new PipelineException("读取配置表失败：" + json + "：" + e.getMessage());
        }
        Map<String, Object> root;
        try {
            root = MAPPER.readValue(text, new TypeReference<LinkedHashMap<String, Object>>() { });
        } catch (IOException e) {
            throw new PipelineException("配置表不是合法 JSON：" + json + "：" + e.getMessage());
        }
        Object table = root.get("table");
        Object rows = root.get("rows");
        if (!(rows instanceof List<?> list)) {
            throw new PipelineException("配置表缺 rows 数组：" + json);
        }
        List<Map<String, Object>> out = new ArrayList<>(list.size());
        for (Object o : list) {
            if (!(o instanceof Map<?, ?> m)) {
                throw new PipelineException("配置表里有不是对象的行：" + json);
            }
            Map<String, Object> row = new LinkedHashMap<>();
            m.forEach((k, v) -> row.put(String.valueOf(k), v));
            out.add(row);
        }
        String newline = text.contains("\r\n") ? "\r\n" : "\n";
        return new Existing(
                table == null ? json.getFileName().toString().replace(".json", "") : String.valueOf(table),
                out, compactRows(text), newline, columnTypes(out));
    }

    /**
     * 这一表是不是「每行挤在一行」的排版。
     *
     * <p>看 {@code rows} 后面第一个对象是不是当场就闭合了：
     * 闭合说明整行在一行里（compact），不闭合说明展开成了多行。
     */
    private static boolean compactRows(String text) {
        int rowsAt = text.indexOf("\"rows\"");
        if (rowsAt < 0) {
            return false;
        }
        int open = text.indexOf('{', rowsAt);
        if (open < 0) {
            return false;
        }
        // 换行要找**开括号之后**的那一个：rows 后面先来的是换行，
        // 拿它去比会把紧凑排版误判成展开排版。
        int close = text.indexOf('}', open);
        int nl = text.indexOf('\n', open);
        if (close < 0) {
            return false;
        }
        return nl < 0 || close < nl;
    }

    /**
     * 从现有数据反推每一列的类型。
     *
     * <p>反推而不是写死：表会一直加字段，写死一份列类型清单等于给自己埋一个
     * 「新表忘了登记」的坑。现有数据里这一列全是数字，它就是数字列。
     */
    private static Map<String, String> columnTypes(List<Map<String, Object>> rows) {
        Map<String, String> types = new LinkedHashMap<>();
        for (Map<String, Object> row : rows) {
            for (Map.Entry<String, Object> e : row.entrySet()) {
                Object v = e.getValue();
                if (v == null) {
                    continue;
                }
                String type = typeOf(v);
                String prev = types.putIfAbsent(e.getKey(), type);
                if (prev != null && !prev.equals(type)) {
                    types.put(e.getKey(), "any");
                }
            }
        }
        return types;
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
}
