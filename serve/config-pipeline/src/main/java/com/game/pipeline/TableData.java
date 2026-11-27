package com.game.pipeline;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 导表管线的数据模型。
 *
 * <p>刻意用 {@code Map<String,Object>} 而不是各表的 POJO：
 * 导表工具面对的是「还没进代码的表」，字段随时会加。
 * 用 POJO 的话，每加一个字段就要改代码重新编译，
 * 而导表工具的意义恰恰是「策划加字段不用等程序」。
 *
 * <p>行的字段顺序用 {@link LinkedHashMap} 保着：
 * 导出的 JSON 要和仓库里的现有文件逐字节一致，字段顺序就是字节的一部分。
 */
public final class TableData {

    /** 一行数据。{@code excelRow} 是它在 Excel 里的行号（1 基，首行表头是第 1 行）。 */
    public record Row(int excelRow, Map<String, Object> values) {
    }

    private final String table;
    private final List<String> columns;
    private final List<Row> rows;

    public TableData(String table, List<String> columns, List<Row> rows) {
        this.table = table;
        this.columns = List.copyOf(columns);
        this.rows = List.copyOf(rows);
    }

    public String table() {
        return table;
    }

    public List<String> columns() {
        return columns;
    }

    public List<Row> rows() {
        return rows;
    }

    /** 只要值（不带 Excel 行号），给 JSON 序列化用。 */
    public List<Map<String, Object>> values() {
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        for (Row r : rows) {
            out.add(r.values());
        }
        return out;
    }

    /** 新建一行（值按列顺序排好）。 */
    public static Map<String, Object> newRow(List<String> columns) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (String c : columns) {
            map.put(c, null);
        }
        return map;
    }
}
