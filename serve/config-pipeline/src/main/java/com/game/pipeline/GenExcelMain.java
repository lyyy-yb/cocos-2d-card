package com.game.pipeline;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

/**
 * 从现有配置表生成 Excel 样例表。
 *
 * <p>用法：
 * <pre>
 *   java -cp &lt;classpath&gt; com.game.pipeline.GenExcelMain &lt;shared-config目录&gt; &lt;xlsx目录&gt; [表名...]
 * </pre>
 *
 * <p>用 POI 写而不是手工建表：手工建的表和 JSON 对不上（少一列、
 * 字段顺序不同），导回去就不可能逐字节还原了。
 *
 * <p>这是「生成样例表」这一步的工具，不是策划改表的入口——
 * 策划改的是 Excel，Excel 才是唯一的输入。
 */
public final class GenExcelMain {

    static final List<String> DEFAULT_TABLES = List.of("person", "term");

    private GenExcelMain() {
    }

    public static void main(String[] args) {
        if (args.length < 2) {
            System.err.println("用法: GenExcelMain <shared-config目录> <xlsx目录> [表名...]");
            System.exit(2);
        }
        Path configDir = Path.of(args[0]);
        Path xlsxDir = Path.of(args[1]);
        List<String> tables = args.length > 2
                ? List.of(args).subList(2, args.length)
                : DEFAULT_TABLES;

        List<String> written = new ArrayList<>();
        for (String table : tables) {
            Path json = configDir.resolve(table + ".json");
            if (!java.nio.file.Files.exists(json)) {
                System.err.println("[生成表][FAIL] 找不到配置表：" + json);
                System.exit(1);
            }
            JsonTables.Existing existing = JsonTables.read(json);
            Path xlsx = xlsxDir.resolve(table + ".xlsx");
            ExcelWriter.write(xlsx, table, existing.rows());
            written.add(xlsx.getFileName().toString());
        }
        System.out.println("[生成表][OK] 已生成：" + String.join(", ", written));
    }
}
