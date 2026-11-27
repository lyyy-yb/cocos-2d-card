package com.game.biz;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 幂等的<b>负向</b>测试：缺陷①「幂等跨玩家回放」。
 *
 * <p>老实现的唯一键是 {@code (rid, endpoint)}，rid 没有和玩家绑定。
 * 于是玩家 B 拿玩家 A 的 rid 打同一个接口时：唯一键冲突 -> 走进回放分支
 * -> <b>把 A 的响应原样回放给 B</b>。表现是 B 白拿一份 A 的奖励，
 * 响应里还带着 A 的资产数据。
 *
 * <p>这组用例就是那道护栏：修完之后 B 必须拿到 fresh=true，
 * 而且拿不到 A 的缓存响应。同时保留一组「同一玩家仍然幂等」的正向对照，
 * 防止把跨玩家隔离做过头、把正常重试也一起堵死。
 *
 * <p>负向测试是交付物的一部分：没有它们，这次修复只是「看起来对」。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class IdempotentNegativeTest {

    @Autowired
    private IdempotentService idem;

    @Autowired
    private AuthService auth;

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    @DisplayName("玩家 B 拿玩家 A 的 rid：必须 fresh=true，且拿不到 A 的响应")
    void crossPlayerSameRidMustNotReplay() {
        long a = newPlayer();
        long b = newPlayer();
        String rid = newRid("cross");
        String endpoint = "/api/test/echo";

        assertTrue(idem.claim(rid, endpoint, a).fresh(), "A 应当拿到执行权");
        idem.complete(rid, endpoint, a, "{\"owner\":\"A\"}");

        IdempotentService.Claim forB = idem.claim(rid, endpoint, b);
        assertTrue(forB.fresh(),
                "B 的请求必须拿到执行权：否则 B 会拿到 A 的结果（跨玩家回放）");
        assertNull(forB.cachedResponse(), "B 不该看到 A 的缓存响应");

        // 两行才对：A 一行、B 一行。挤成一行就说明键里没有玩家维度。
        assertEquals(2, countRows(rid),
                "同一个 rid 在两个玩家下应是两行记录，实际 " + countRows(rid) + " 行");
    }

    @Test
    @DisplayName("A 已完成后，B 用同一个 rid 仍然必须 fresh=true")
    void crossPlayerAfterCompleteMustNotReplay() {
        long a = newPlayer();
        long b = newPlayer();
        String rid = newRid("cross_done");
        String endpoint = "/api/test/echo";

        assertTrue(idem.claim(rid, endpoint, a).fresh());
        idem.complete(rid, endpoint, a, "{\"owner\":\"A\"}");

        IdempotentService.Claim forB = idem.claim(rid, endpoint, b);
        assertTrue(forB.fresh(), "A 做完不代表 B 也做过，B 必须自己执行");
        assertNull(forB.cachedResponse(), "B 不该拿到 A 的响应体");
    }

    @Test
    @DisplayName("同一玩家同一 rid 仍然只能执行一次（正向对照）")
    void samePlayerStillIdempotent() {
        long a = newPlayer();
        String rid = newRid("same");
        String endpoint = "/api/test/echo";

        assertTrue(idem.claim(rid, endpoint, a).fresh());
        idem.complete(rid, endpoint, a, "{\"ok\":1}");

        IdempotentService.Claim second = idem.claim(rid, endpoint, a);
        assertFalse(second.fresh(), "同一玩家的同一 rid 不能重复执行");
        assertEquals("{\"ok\":1}", second.cachedResponse(), "应回放自己的响应");
    }

    @Test
    @DisplayName("卡在处理中超过 10 分钟的记录允许被新请求接管")
    void staleProcessingRecordCanBeTakenOver() {
        long a = newPlayer();
        String rid = newRid("stale");
        String endpoint = "/api/test/echo";

        assertTrue(idem.claim(rid, endpoint, a).fresh());
        // 模拟「业务已提交但 complete 前进程崩了」：记录永远停在 status=0
        jdbc.update("UPDATE idem_record SET created_at = NOW() - INTERVAL 11 MINUTE "
                + "WHERE player_id = ? AND rid = ?", a, rid);

        IdempotentService.Claim again = idem.claim(rid, endpoint, a);
        assertTrue(again.fresh(),
                "处理中超时的记录必须允许接管，否则这个 rid 永远卡在处理中");
        idem.release(rid, endpoint, a);
    }

    @Test
    @DisplayName("idem_record 主键必须是 (player_id, rid)（结构层回归护栏）")
    void primaryKeyIsPlayerScoped() {
        List<String> cols = jdbc.queryForList(
                "SELECT COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'idem_record' "
                        + "AND CONSTRAINT_NAME = 'PRIMARY' ORDER BY ORDINAL_POSITION",
                String.class);
        assertEquals(List.of("player_id", "rid"), cols,
                "主键必须按玩家分桶；改回 (rid, endpoint) 就会重新出现跨玩家回放");
    }

    // ------------------------------------------------------------ 辅助

    private long newPlayer() {
        Map<String, Object> r = auth.login(null, seedServer(), true);
        return ((Number) r.get("playerId")).longValue();
    }

    private int countRows(String rid) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM idem_record WHERE rid = ?", Integer.class, rid);
        return n == null ? 0 : n;
    }

    private long seedServer() {
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        assertNotNull(one, "V1__init.sql 应已插入首个区服");
        return one;
    }

    private static String newRid(String prefix) {
        return "neg_" + prefix + "_" + System.nanoTime();
    }
}
