package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 战报落库与回放集成测试（1a-server-battle M2，连真库）。
 *
 * <p>断言打在「取回来的战报真的能重放」上：
 * 只断言「库里有一行」证明不了什么——真正要保证的是
 * <b>从库里读出来的战报，事件流重算出来的 checksum 与当初存进去的一致</b>。
 * 这一条过了，客户端拿着这份战报重放才敢信。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class BattleReportIntegrationTest {

    @Autowired
    private BattleService battle;
    @Autowired
    private BattleReportService reports;
    @Autowired
    private FormationService formation;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    @Test
    @DisplayName("打完一场，战报落库；按 battle_id 取回，checksum 重算一致（可回放）")
    void reportIsStoredAndReplayable() {
        long playerId = readyPlayer();
        Map<String, Object> r = battle.challenge(playerId, 101, rid());
        @SuppressWarnings("unchecked")
        Map<String, Object> sent = (Map<String, Object>) r.get("report");
        String battleId = String.valueOf(sent.get("battleId"));

        assertTrue(reports.countOf(playerId) > 0, "战斗打完必须落库");

        Map<String, Object> back = reports.find(playerId, battleId);
        assertEquals(battleId, String.valueOf(back.get("battleId")));
        assertEquals(String.valueOf(sent.get("checksum")), String.valueOf(back.get("checksum")));
        assertEquals(String.valueOf(sent.get("seed")), String.valueOf(back.get("seed")));
        assertEquals(String.valueOf(sent.get("result")), String.valueOf(back.get("result")));
        assertEquals(sent.get("rounds"), back.get("rounds"));

        // 关键断言：从库里读回来的事件流，重算 checksum 必须与存进去的一致。
        assertEquals(String.valueOf(sent.get("checksum")), checksumOf(back),
                "取回的战报重算 checksum 与落库时不一致：这份战报不能回放");
    }

    @Test
    @DisplayName("查别人的 battle_id 被拒，且与「查一个不存在的 id」返回同一个错误码")
    void cannotReadOtherPlayersReport() {
        long owner = readyPlayer();
        Map<String, Object> r = battle.challenge(owner, 101, rid());
        @SuppressWarnings("unchecked")
        Map<String, Object> sent = (Map<String, Object>) r.get("report");
        String battleId = String.valueOf(sent.get("battleId"));

        long other = readyPlayer();
        BizException e = assertThrows(BizException.class, () -> reports.find(other, battleId),
                "查别人的战报必须被拒");
        assertEquals(ErrorCode.BATTLE_REPORT_NOT_FOUND.code(), e.code().code());

        // 存在但不属于我 与 根本不存在：同一个错误码。
        // 否则攻击者能用错误码把「某场战报存在」这件事枚举出来。
        BizException e2 = assertThrows(BizException.class,
                () -> reports.find(other, "BR_NOT_EXIST_" + System.nanoTime()));
        assertEquals(e.code().code(), e2.code().code(),
                "存在但不属于我 与 不存在 必须返回同一个错误码，否则战报存在性可被枚举");
    }

    @Test
    @DisplayName("最近战报列表：本玩家的战报都在，条数按 limit 夹取")
    void recentListsOwnBattles() {
        long playerId = readyPlayer();
        battle.challenge(playerId, 101, rid());
        battle.challenge(playerId, 102, rid());

        List<Map<String, Object>> items = reports.recent(playerId, 10);
        assertTrue(items.size() >= 2, "打过两场就至少该有两条记录，实际 " + items.size());
        for (Map<String, Object> it : items) {
            assertNotNull(it.get("battleId"));
            assertNotNull(it.get("checksum"));
            assertNotNull(it.get("result"));
            // 公网联调抓出：LocalDateTime 只按 Date 转换会得到 createdAt=0
            assertTrue(((Number) it.get("createdAt")).longValue() > 0,
                    "createdAt 必须是毫秒时间戳，实际 " + it.get("createdAt"));
        }
        // limit 越界按区间夹取，不报错
        assertTrue(reports.recent(playerId, 0).size() >= 1, "limit=0 按默认处理");
        assertTrue(reports.recent(playerId, 9999).size() <= 50, "limit 超上限按 50 夹取");
    }

    @Test
    @DisplayName("保留策略：只留最近 N 条，超出的旧战报被裁掉")
    void retentionKeepsOnlyRecent() {
        long playerId = readyPlayer();
        // 体力拉满：这场用例要打 53 场，不拉体力会被「体力不足」卡住，
        // 而那条异常跟战报保留策略毫无关系，混在一起会让人查错方向。
        jdbc.update("UPDATE wallet SET stamina = 9999 WHERE player_id = ?", playerId);
        for (int i = 0; i < BattleReportService.KEEP_PER_PLAYER + 3; i++) {
            battle.challenge(playerId, 101, rid());
        }
        int kept = reports.countOf(playerId);
        assertTrue(kept <= BattleReportService.KEEP_PER_PLAYER,
                "保留条数应不超过 " + BattleReportService.KEEP_PER_PLAYER + "，实际 " + kept);
    }

    // ------------------------------------------------------------ 辅助

    /**
     * 从战报的扁平事件流重算 checksum。
     *
     * <p>与 {@code serve/sim-core} 的 {@code Checksum.of} 同一套规则：
     * 每条事件拼 {@code t|TYPE|key=value|...}，逐字符取低 8 位喂 FNV-1a-64，
     * 每条之后追加 0x0A。
     *
     * <p>这里<b>不复用</b>服务端的 Checksum 类——它吃的是 {@code BattleEvent} 对象，
     * 而这里是数据库里读出来的 Map。规则要重新实现一遍，
     * 才能证明「存进去的和读出来的」经过的是同一条路。
     */
    private static String checksumOf(Map<String, Object> report) {
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> events = (List<Map<String, Object>>) report.get("events");
        long h = 0xCBF29CE484222325L;
        for (Map<String, Object> e : events) {
            StringBuilder sb = new StringBuilder(64);
            sb.append(e.get("t")).append('|').append(e.get("type"));
            for (Map.Entry<String, Object> en : e.entrySet()) {
                if ("t".equals(en.getKey()) || "type".equals(en.getKey())) {
                    continue;
                }
                sb.append('|').append(en.getKey()).append('=').append(en.getValue());
            }
            String s = sb.toString();
            for (int i = 0; i < s.length(); i++) {
                h ^= (s.charAt(i) & 0xFF);
                h *= 0x100000001B3L;
            }
            h ^= 0x0A;
            h *= 0x100000001B3L;
        }
        return Long.toHexString(h);
    }

    /** 新号 + 默认阵容：初始卡站前排中路（slot 1），君主站中排中路（slot 4）。 */
    private long readyPlayer() {
        long playerId = newInitializedPlayer();
        long cardUid = jdbc.queryForObject(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid LIMIT 1",
                Long.class, playerId);
        List<Object> slots = empty();
        slots.set(1, cardUid);
        slots.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        return playerId;
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        return slots;
    }

    private static String rid() {
        return "t-report-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
    }

    private long newInitializedPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        Map<String, Object> r = auth.login(phone, one, false);
        long playerId = ((Number) r.get("playerId")).longValue();
        init.init(playerId, "WARRIOR", "SHU");
        return playerId;
    }
}
