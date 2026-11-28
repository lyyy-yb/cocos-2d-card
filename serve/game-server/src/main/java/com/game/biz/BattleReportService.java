package com.game.biz;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 战报落库与查询（1a-server-battle M2）。
 *
 * <p><b>为什么单独一个服务</b>：落库、查询、权限、保留策略是<b>同一件事</b>的四个面，
 * 拆开写就会出现「保存时写了 player_id，查询时忘了带 player_id」这类漏洞。
 * 全部收在这里，只有一个地方能看到权限判断。
 *
 * <p><b>权限规则（硬约束）</b>：只能查自己的战报。查别人的 {@code battle_id}
 * 一律拒绝，且**不泄露「这条战报存在」**——存在与否同样属于别人的信息。
 * 实现上直接用 {@code WHERE battle_id = ? AND player_id = ?}，
 * 命中不了就是查不到，不做「先查存在性再判归属」的两次查询。
 */
@Service
public class BattleReportService {

    /** 单个玩家保留的最大战报条数；超出时按时间从旧到新删。 */
    public static final int KEEP_PER_PLAYER = 50;

    private static final ObjectMapper MAPPER = JsonMapper.builder().build();

    private final JdbcTemplate jdbc;

    public BattleReportService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * 落库一场战报。
     *
     * <p><b>幂等</b>：同一 {@code battle_id} 重复落库不报错（{@code ON DUPLICATE KEY UPDATE}
     * 覆盖内容）——战斗结算本身按 {@code (player_id, rid)} 幂等，
     * 同一场战斗被重放时落库也必须是同一份，不能出现两条 battle_id 不同的记录。
     *
     * @param playerId  归属玩家
     * @param stageId   关卡 id；非关卡玩法传 0
     * @param battleMode 战斗模式 id
     * @param report    完整战报（{@code BattleService.toResponse} 产出的 report 子结构）
     */
    @Transactional
    public void save(long playerId, int stageId, int battleMode, Map<String, Object> report) {
        String battleId = String.valueOf(report.get("battleId"));
        String seed = String.valueOf(report.get("seed"));
        String checksum = String.valueOf(report.get("checksum"));
        String configVersion = String.valueOf(report.get("configVersion"));
        String result = String.valueOf(report.get("result"));
        int rounds = intOf(report.get("rounds"));
        long elapsed = longOf(report.get("durationMs"));
        String json;
        try {
            json = MAPPER.writeValueAsString(report);
        } catch (Exception e) {
            throw new IllegalStateException("战报序列化失败: " + battleId, e);
        }
        jdbc.update(
                "INSERT INTO battle_report "
                        + "(battle_id, player_id, server_id, stage_id, battle_mode, config_version, "
                        + " seed, checksum, result, rounds, elapsed_ticks, report) "
                        + "SELECT ?, id, server_id, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE report = VALUES(report), checksum = VALUES(checksum), "
                        + " seed = VALUES(seed), config_version = VALUES(config_version), "
                        + " result = VALUES(result), rounds = VALUES(rounds), "
                        + " elapsed_ticks = VALUES(elapsed_ticks)",
                battleId, stageId, battleMode, configVersion, seed, checksum, result, rounds, elapsed,
                json, playerId);
        purgeOld(playerId);
    }

    /**
     * 按 battle_id 取回完整战报。
     *
     * <p>查不到时抛 {@link ErrorCode#BATTLE_REPORT_NOT_FOUND}——
     * 查别人的战报与查一个不存在的战报**返回同一个错误码**，
     * 不让攻击者用错误码区分「这条存在但不属于我」和「这条根本不存在」。
     */
    public Map<String, Object> find(long playerId, String battleId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT report FROM battle_report WHERE battle_id = ? AND player_id = ?",
                battleId, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.BATTLE_REPORT_NOT_FOUND, "战报不存在或不属于当前玩家");
        }
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> report = MAPPER.readValue(String.valueOf(rows.get(0).get("report")),
                    Map.class);
            return report;
        } catch (Exception e) {
            throw new IllegalStateException("战报反序列化失败: " + battleId, e);
        }
    }

    /**
     * 本玩家最近 N 场战报（列表页用，<b>不含</b>完整 report）。
     *
     * <p>只查元信息列：完整战报动辄几百 KB，列表页带上它就是一次全表扫描，
     * 主库会被拖垮。列表要的是「最近打过什么」，不是「重新打一遍」。
     */
    public List<Map<String, Object>> recent(long playerId, int limit) {
        int n = Math.max(1, Math.min(limit, 50));
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT battle_id, stage_id, battle_mode, result, created_at, checksum, seed, "
                        + " config_version, rounds, elapsed_ticks FROM battle_report "
                        + "WHERE player_id = ? ORDER BY created_at DESC, battle_id DESC LIMIT " + n,
                playerId);
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        for (Map<String, Object> row : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("battleId", String.valueOf(row.get("battle_id")));
            m.put("stageId", intOf(row.get("stage_id")));
            m.put("battleMode", intOf(row.get("battle_mode")));
            m.put("result", String.valueOf(row.get("result")));
            m.put("createdAt", millisOf(row.get("created_at")));
            m.put("checksum", String.valueOf(row.get("checksum")));
            m.put("seed", String.valueOf(row.get("seed")));
            m.put("configVersion", String.valueOf(row.get("config_version")));
            m.put("rounds", intOf(row.get("rounds")));
            m.put("elapsedTicks", longOf(row.get("elapsed_ticks")));
            out.add(m);
        }
        return out;
    }

    /**
     * 保留策略：每个玩家只留最近 {@link #KEEP_PER_PLAYER} 条。
     *
     * <p>不设「按天清理」的定时任务：战报表只有玩家自己会查，量级是
     * 「玩家数 × 保留条数」，按条数裁剪就够；再加一个定时任务只会多一个
     * 半夜跑批的运维负担。裁剪在每次落库后顺手做，不单独起线程。
     */
    private void purgeOld(long playerId) {
        jdbc.update(
                "DELETE FROM battle_report WHERE player_id = ? AND battle_id NOT IN ("
                        + "SELECT battle_id FROM (SELECT battle_id FROM battle_report "
                        + "WHERE player_id = ? ORDER BY created_at DESC, battle_id DESC LIMIT ?) AS keep_rows)",
                playerId, playerId, KEEP_PER_PLAYER);
    }

    /** 战报条数（测试与运维用）。 */
    public int countOf(long playerId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM battle_report WHERE player_id = ?", Integer.class, playerId);
        return n == null ? 0 : n;
    }

    private static int intOf(Object v) {
        if (v == null) {
            return 0;
        }
        if (v instanceof Number num) {
            return num.intValue();
        }
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /**
     * DB 里的 TIMESTAMP 经 JDBC 常见为 LocalDateTime；REST/WS 契约统一给毫秒。
     * 只处理 Date 是不够的：MySQL 9 + Spring JDBC 实测拿到 LocalDateTime，结果 createdAt=0。
     */
    private static long millisOf(Object v) {
        if (v == null) {
            return 0L;
        }
        if (v instanceof Number n) {
            return n.longValue();
        }
        if (v instanceof java.util.Date date) {
            return date.getTime();
        }
        if (v instanceof LocalDateTime localDateTime) {
            return localDateTime.atZone(ZoneId.systemDefault()).toInstant().toEpochMilli();
        }
        if (v instanceof Instant instant) {
            return instant.toEpochMilli();
        }
        try {
            return Long.parseLong(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    private static long longOf(Object v) {
        if (v == null) {
            return 0L;
        }
        if (v instanceof Number num) {
            return num.longValue();
        }
        if (v instanceof java.util.Date date) {
            return date.getTime();
        }
        try {
            return Long.parseLong(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }
}
