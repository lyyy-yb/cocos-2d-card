package com.game.pipeline;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * 把表数据写成 shared-config 的 JSON。
 *
 * <p><b>为什么要自己写而不用 Jackson 的 PrettyPrinter</b>：
 * 仓库里的 JSON 是两种排版——
 * {@code term.json} 每行一条挤在一行里，{@code person.json} 每条展开成多行。
 * 而 Jackson 的 DefaultPrettyPrinter 写出的是 {@code "key" : value}
 *（冒号前面多一个空格），跟仓库里的 {@code "key": value} 不是一回事。
 * 验收要求是「逐字节等价」，所以这里按仓库现有排版自己拼字符串：
 * 字节是验收标准的一部分，不是「差不多就行」。
 *
 * <p>行尾也跟现有文件走：现有文件是 CRLF 就写 CRLF，是 LF 就写 LF。
 * 换行符不一致的话，逐字节等价这一条立刻不成立。
 */
public final class JsonTableWriter {

    private JsonTableWriter() {
    }

    /**
     * @param table       表名（写进 "table" 字段）
     * @param rows        行数据，字段顺序即输出顺序
     * @param compactRows true = 每行挤在一行；false = 每行展开成多行
     * @param newline     行尾符（CRLF 或 LF）
     */
    public static String write(String table, List<Map<String, Object>> rows,
                               boolean compactRows, String newline) {
        return write(table, rows, compactRows, newline, null);
    }

    /**
     * 带逐行排版信息的写出。
     *
     * @param rowCompact 每行是否挤在一行；为 null 时整表沿用 compactRows
     */
    public static String write(String table, List<Map<String, Object>> rows,
                               boolean compactRows, String newline,
                               List<Boolean> rowCompact) {
        StringBuilder sb = new StringBuilder();
        sb.append('{').append(newline);
        sb.append("  \"table\": ").append(quote(table)).append(',').append(newline);
        sb.append("  \"rows\": [").append(newline);
        for (int i = 0; i < rows.size(); i++) {
            sb.append("    ");
            boolean inline = rowCompact != null && i < rowCompact.size()
                    ? rowCompact.get(i) : compactRows;
            appendObject(sb, rows.get(i), 6, newline, inline);
            if (i < rows.size() - 1) {
                sb.append(',');
            }
            sb.append(newline);
        }
        sb.append("  ]").append(newline);
        sb.append('}').append(newline);
        return sb.toString();
    }

    /**
     * 写一个对象。
     *
     * @param fieldIndent 字段的缩进（空格数）
     * @param inline      true = 挤在一行；false = 展开
     */
    private static void appendObject(StringBuilder sb, Map<String, Object> obj,
                                     int fieldIndent, String newline, boolean inline) {
        if (inline) {
            sb.append("{ ");
            boolean first = true;
            for (Map.Entry<String, Object> e : obj.entrySet()) {
                if (!first) {
                    sb.append(", ");
                }
                first = false;
                sb.append(quote(e.getKey())).append(": ");
                appendValue(sb, e.getValue(), fieldIndent, newline, true);
            }
            sb.append(" }");
            return;
        }
        sb.append('{').append(newline);
        int i = 0;
        for (Map.Entry<String, Object> e : obj.entrySet()) {
            if (i++ > 0) {
                sb.append(',').append(newline);
            }
            sb.append(" ".repeat(fieldIndent)).append(quote(e.getKey())).append(": ");
            appendValue(sb, e.getValue(), fieldIndent, newline, false);
        }
        sb.append(newline).append(" ".repeat(Math.max(0, fieldIndent - 2))).append('}');
    }

    @SuppressWarnings("unchecked")
    private static void appendValue(StringBuilder sb, Object value, int fieldIndent,
                                     String newline, boolean inline) {
        if (value == null) {
            sb.append("null");
        } else if (value instanceof Boolean b) {
            sb.append(b ? "true" : "false");
        } else if (value instanceof Number n) {
            sb.append(number(n));
        } else if (value instanceof String s) {
            sb.append(quote(s));
        } else if (value instanceof Map<?, ?> m) {
            appendObject(sb, (Map<String, Object>) m, fieldIndent + 2, newline, inline);
        } else if (value instanceof List<?> list) {
            appendArray(sb, list, fieldIndent, newline, inline);
        } else {
            sb.append(quote(String.valueOf(value)));
        }
    }

    private static void appendArray(StringBuilder sb, List<?> list, int fieldIndent,
                                     String newline, boolean inline) {
        if (list.isEmpty()) {
            sb.append("[]");
            return;
        }
        if (inline) {
            sb.append('[');
            for (int i = 0; i < list.size(); i++) {
                if (i > 0) {
                    sb.append(", ");
                }
                appendValue(sb, list.get(i), fieldIndent, newline, true);
            }
            sb.append(']');
            return;
        }
        sb.append('[').append(newline);
        for (int i = 0; i < list.size(); i++) {
            if (i > 0) {
                sb.append(',').append(newline);
            }
            sb.append(" ".repeat(fieldIndent + 2));
            appendValue(sb, list.get(i), fieldIndent + 2, newline, false);
        }
        sb.append(newline).append(" ".repeat(fieldIndent)).append(']');
    }

    /**
     * 数字的写法：整数值不带小数点。
     *
     * <p>Excel 的数值单元格读出来是 double，{@code 501.0} 直接写出去就是
     * {@code 501.0}，和仓库里的 {@code 501} 不是同一个字节。
     */
    private static String number(Number n) {
        if (n instanceof Long || n instanceof Integer || n instanceof Short
                || n instanceof Byte) {
            return n.toString();
        }
        BigDecimal bd = new BigDecimal(n.toString()).stripTrailingZeros();
        return bd.toPlainString();
    }

    /** JSON 字符串转义。非 ASCII 字符原样保留（仓库里的中文就是原样存的）。 */
    private static String quote(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 2);
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> sb.append("\\\"");
                case '\\' -> sb.append("\\\\");
                case '\n' -> sb.append("\\n");
                case '\r' -> sb.append("\\r");
                case '\t' -> sb.append("\\t");
                case '\b' -> sb.append("\\b");
                case '\f' -> sb.append("\\f");
                default -> {
                    if (c < 0x20) {
                        sb.append(String.format("\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                }
            }
        }
        return sb.append('"').toString();
    }
}
