package com.game.config;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * version.json：版本清单。
 *
 * <p>三个版本号各管一件事，谁跟谁对不齐都会让线上出现「两边拿着不同数值表打同一场仗」
 * 这类极难复现的事故，所以必须一起管（04 §2.2）：
 *
 * <table>
 *   <caption>版本号职责</caption>
 *   <tr><th>版本号</th><th>含义</th><th>谁比对</th></tr>
 *   <tr><td>{@code configVersion}</td><td>数值表版本</td><td>客户端上报进请求，服务端不一致 → 50010 拒绝开打</td></tr>
 *   <tr><td>{@code sqlVersion}</td><td>数据库结构版本</td><td>服务端启动时与 Flyway 校验和比对，不一致拒绝启动</td></tr>
 *   <tr><td>{@code clientVersion}</td><td>客户端资源包版本</td><td>客户端启动上报，低于 {@code minClientVersion} → 强制热更</td></tr>
 * </table>
 *
 * <p>{@link VersionAlignmentChecker} 负责构建期那道「configVersion 变了，另外两个
 * 至少要跟着变一个」的校验——没有它，这次收口就正好会踩中它要防的事故。
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record ConfigVersion(
        int version,
        String configVersion,
        int sqlVersion,
        String clientVersion,
        String minClientVersion,
        String generatedAt,
        String note,
        Map<String, TableEntry> tables) {

    public record TableEntry(String file, int rows) {
    }

    /** 表名 → 行数，用于「导表结果是否完整」的核对。 */
    public Map<String, Integer> tableRows() {
        if (tables == null) {
            return Map.of();
        }
        Map<String, Integer> out = new TreeMap<>();
        tables.forEach((k, v) -> out.put(k, v.rows()));
        return out;
    }

    /** 表名集合，用于「新增/删除配置表必须伴随 clientVersion 变更」的校验。 */
    public Set<String> tableNames() {
        return tables == null ? Set.of() : tables.keySet();
    }
}
