package com.game.pipeline;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

/**
 * 写 Excel 表（给「从现有 JSON 生成样例表」用）。
 *
 * <p>列名取所有行出现过的字段，按第一次出现的顺序——
 * 这样生成的表与 JSON 的字段顺序一致，导回去才能逐字节还原。
 *
 * <p>嵌套对象写成 JSON 文本放进单元格，导表时再还原成对象。
 */
public final class ExcelWriter {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private ExcelWriter() {
    }

    public static void write(Path xlsx, String table, List<Map<String, Object>> rows) {
        List<String> columns = columnsOf(rows);
        try (Workbook wb = new XSSFWorkbook()) {
            Sheet sheet = wb.createSheet(table);
            Row header = sheet.createRow(0);
            for (int c = 0; c < columns.size(); c++) {
                header.createCell(c).setCellValue(columns.get(c));
            }
            int r = 1;
            for (Map<String, Object> row : rows) {
                Row x = sheet.createRow(r++);
                for (int c = 0; c < columns.size(); c++) {
                    Object v = row.get(columns.get(c));
                    Cell cell = x.createCell(c);
                    if (v == null) {
                        continue;
                    }
                    if (v instanceof Number n) {
                        cell.setCellValue(n.doubleValue());
                    } else if (v instanceof Boolean b) {
                        cell.setCellValue(b);
                    } else if (v instanceof String s) {
                        cell.setCellValue(s);
                    } else {
                        cell.setCellValue(MAPPER.writeValueAsString(v));
                    }
                }
            }
            autoSize(sheet, columns.size());
            Files.createDirectories(xlsx.getParent());
            try (OutputStream out = Files.newOutputStream(xlsx)) {
                wb.write(out);
            }
        } catch (IOException e) {
            throw new PipelineException("写 Excel 失败：" + xlsx + "：" + e.getMessage());
        }
    }

    /** 所有行出现过的字段，按第一次出现的顺序。 */
    private static List<String> columnsOf(List<Map<String, Object>> rows) {
        Set<String> set = new LinkedHashSet<>();
        for (Map<String, Object> row : rows) {
            set.addAll(row.keySet());
        }
        return new ArrayList<>(set);
    }

    /** 列宽给个大概值：不设置的话 Excel 里全是默认窄列，长文案看不全。 */
    private static void autoSize(Sheet sheet, int columns) {
        for (int c = 0; c < columns; c++) {
            sheet.setColumnWidth(c, 18 * 256);
        }
    }
}
