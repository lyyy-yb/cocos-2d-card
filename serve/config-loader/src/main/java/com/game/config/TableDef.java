package com.game.config;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 配置表文件的通用外层结构：{@code {"table":"role","rows":[...]}}。
 *
 * <p>刻意保留外层包装而不是直接一个数组：以后要加表级元信息（导出人、更新时间、校验和）
 * 时不用改文件结构，前后端解析代码也不用改。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record TableDef<T>(String table, List<T> rows) {
}