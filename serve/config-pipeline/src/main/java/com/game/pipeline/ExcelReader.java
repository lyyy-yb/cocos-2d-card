package com.game.pipeline;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;

/**
 * 读 Excel 表。
 *
 * <p>表的约定（定死，别改）：
 *
 * <ul>
 *   <li>首个 sheet 的名字就是表名；</li>
 *   <li>首行是表头，表头就是字段名；</li>
 *   <li>数据从第 2 行开始，行号按 Excel 的 1 基行号报（报错要能直接定位到格）。</li>
 * </ul>
 *
 * <p>单元格里放 JSON 对象文本（以 {@code {} 开头）时，这个格子会被还原成嵌套对象：
 * person 表的 {@code art} 就是这么装的。没有这一条，嵌套字段就只能拍平成一列字符串，
 * 导出回去就不是原来的结构了。
 */
public final class ExcelReader {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private ExcelReader() {
    }

    public static TableData read(Path xlsx, String expectedTable) {
        try (InputStream in = Files.newInputStream(xlsx);
             Workbook wb = WorkbookFactory.create(in)) {
            Sheet sheet = wb.getSheetAt(0);
            String sheetName = sheet.getSheetName();
            if (!sheetName.equals(expectedTable)) {
                throw new PipelineException(xlsx.getFileName() + " 的首个 sheet 叫「" + sheetName
                        + "」，应该是表名「" + expectedTable + "」");
            }
            Row header = sheet.getRow(0);
            if (header == null) {
                throw new PipelineException(xlsx.getFileName() + " 没有表头行");
            }
            List<String> columns = new ArrayList<>();
            for (int c = 0; c < header.getLastCellNum(); c++) {
                Cell cell = header.getCell(c);
                String name = text(cell).trim();
                if (name.isEmpty()) {
                    throw new PipelineException(xlsx.getFileName() + " 的表头第 " + (c + 1)
                            + " 列没有列名");
                }
                if (columns.contains(name)) {
                    throw new PipelineException(xlsx.getFileName() + " 的表头有重复列名：" + name);
                }
                columns.add(name);
            }
            List<TableData.Row> rows = new ArrayList<>();
            for (int r = 1; r <= sheet.getLastRowNum(); r++) {
                Row row = sheet.getRow(r);
                if (row == null) {
                    continue;
                }
                Map<String, Object> values = TableData.newRow(columns);
                for (int c = 0; c < columns.size(); c++) {
                    String column = columns.get(c);
                    values.put(column, cellValue(row.getCell(c), r + 1, column));
                }
                rows.add(new TableData.Row(r + 1, values));
            }
            return new TableData(expectedTable, columns, rows);
        } catch (IOException e) {
            throw new PipelineException("读取 Excel 失败：" + xlsx + "：" + e.getMessage());
        }
    }

    /** 单元格取值。空单元格是 null（不是空串）。 */
    private static Object cellValue(Cell cell, int excelRow, String column) {
        if (cell == null) {
            return null;
        }
        CellType type = cell.getCellType();
        if (type == CellType.BLANK) {
            return null;
        }
        if (type == CellType.NUMERIC) {
            double d = cell.getNumericCellValue();
            // 整数值不要写成 501.0：导出后跟仓库里的 501 不是同一个字节
            if (d == Math.rint(d) && !Double.isInfinite(d) && Math.abs(d) < 9.007199254740992E15) {
                return (long) d;
            }
            return d;
        }
        if (type == CellType.BOOLEAN) {
            return cell.getBooleanCellValue();
        }
        if (type == CellType.STRING) {
            String s = cell.getStringCellValue();
            String trimmed = s.trim();
            if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
                try {
                    return MAPPER.readValue(trimmed,
                            new TypeReference<LinkedHashMap<String, Object>>() { });
                } catch (IOException e) {
                    throw new PipelineException("第 " + excelRow + " 行：列「" + column
                            + "」里的嵌套对象不是合法 JSON");
                }
            }
            // role.skills / skill.effects 这类数组字段在 Excel 里同样是 JSON 文本。
            // 少还原数组会让整行变成字符串，ConfigLoader 到启动才炸——在这里当场拦下。
            if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
                try {
                    return MAPPER.readValue(trimmed, new TypeReference<ArrayList<Object>>() { });
                } catch (IOException e) {
                    throw new PipelineException("第 " + excelRow + " 行：列「" + column
                            + "」里的嵌套数组不是合法 JSON");
                }
            }
            return s;
        }
        if (type == CellType.FORMULA) {
            throw new PipelineException("第 " + excelRow + " 行：列「" + column
                    + "」是公式单元格，导表不支持（请粘成数值）");
        }
        throw new PipelineException("第 " + excelRow + " 行：列「" + column
                + "」的单元格类型不支持：" + type);
    }

    private static String text(Cell cell) {
        if (cell == null) {
            return "";
        }
        if (cell.getCellType() == CellType.STRING) {
            return cell.getStringCellValue();
        }
        return cell.toString();
    }
}
