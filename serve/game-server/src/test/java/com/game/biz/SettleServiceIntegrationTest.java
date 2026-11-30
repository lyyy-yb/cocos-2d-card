package com.game.biz;

import com.game.common.BizException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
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
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link SettleService} 集成测试（连真库）。
 *
 * <p>这是铁律第 5 条的执行点，所以测得比别的细：扣减失败必须**一条流水都不留**，
 * 这一点单测测不出来——只有真事务回滚才能证明。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class SettleServiceIntegrationTest {

    @Autowired
    private SettleService settle;

    @Autowired
    private com.game.config.SharedConfig config;

    private long initialCoin() {
        return config.requireConst("player.initial_coin");
    }

    private long initialSilver() {
        return config.requireConst("player.initial_silver");
    }

    @Autowired
    private AuthService auth;

    @Autowired
    private SensitiveWordService sensitive;

    @Autowired
    private PlaytimeGuardService playtime;

    @Autowired
    private JdbcTemplate jdbc;

    // ------------------------------------------------------------ 结算

    @Test
    @DisplayName("新角色初始资源走 settle，且留下 INIT 流水")
    void initialGrantGoesThroughSettle() {
        long playerId = newPlayer();
        Map<String, Long> wallet = settle.walletOf(playerId);

        assertEquals(initialCoin(), wallet.get(SettleService.COIN), "元宝初始值应取自 const.player.initial_coin");
        assertEquals(initialSilver(), wallet.get(SettleService.SILVER));
        assertEquals(120L, wallet.get(SettleService.STAMINA));

        List<Map<String, Object>> logs = settle.logsOf(playerId, SettleService.SILVER, 10);
        assertFalse(logs.isEmpty(), "初始资源必须有流水，否则玩家问「第一笔银两哪来的」查不到");
        Map<String, Object> init = logs.get(0);
        assertEquals(SettleService.REASON_INIT, init.get("reason"));
        assertEquals(0L, ((Number) init.get("balance_before")).longValue(), "首笔流水变动前应为 0");
        assertEquals(initialSilver(), ((Number) init.get("balance")).longValue());
    }

    @Test
    @DisplayName("扣减走条件更新，余额不足直接失败")
    void deductRejectsInsufficientBalance() {
        long playerId = newPlayer();

        BizException e = assertThrows(BizException.class, () -> settle.settle(playerId,
                List.of(new SettleService.Change(SettleService.SILVER, -1_000_000L)),
                SettleService.REASON_GM_GRANT, null));

        assertTrue(e.getMessage().contains("余额不足"), "报错要说清是余额不足，实际: " + e.getMessage());
        assertEquals(initialSilver(), balance(playerId, SettleService.SILVER), "失败的结算不能改变余额");
    }

    @Test
    @DisplayName("结算失败时一条流水都不能留下（事务回滚）")
    void failedSettleLeavesNoLog() {
        long playerId = newPlayer();
        long logsBefore = countLogs(playerId);

        assertThrows(BizException.class, () -> settle.settle(playerId, List.of(
                new SettleService.Change(SettleService.COIN, -100L),
                new SettleService.Change(SettleService.SILVER, -999_999_999L)),
                SettleService.REASON_GM_GRANT, null));

        assertEquals(logsBefore, countLogs(playerId),
                "整笔结算要么全成要么全不成：一条流水都不该留下");
        assertEquals(initialCoin(), balance(playerId, SettleService.COIN));
    }

    @Test
    @DisplayName("同一 itemKey 多条变动先合并再原子结算")
    void sameItemMerges() {
        long playerId = newPlayer();
        long before = balance(playerId, SettleService.SILVER);

        Map<String, Long> result = settle.settle(playerId, List.of(
                new SettleService.Change(SettleService.SILVER, 1000L),
                new SettleService.Change(SettleService.SILVER, 500L)),
                SettleService.REASON_BATTLE_REWARD, "rid_merge_" + System.nanoTime());

        assertEquals(before + 1500L, result.get(SettleService.SILVER));
        assertEquals(before + 1500L, balance(playerId, SettleService.SILVER));
        // 合并后只应有一条流水，不是两条 1000/500
        assertEquals(1500L, ((Number) settle.logsOf(playerId, SettleService.SILVER, 1).get(0)
                .get("delta")).longValue());
    }

    @Test
    @DisplayName("道具增删走 player_item，扣到 0 保留行")
    void itemSettleWorks() {
        long playerId = newPlayer();

        settle.settle(playerId, List.of(new SettleService.Change("item_1001", 3L)),
                SettleService.REASON_BATTLE_REWARD, null);
        assertEquals(3L, itemCount(playerId, "item_1001"));

        settle.settle(playerId, List.of(new SettleService.Change("item_1001", -3L)),
                SettleService.REASON_SHOP_BUY, null);
        assertEquals(0L, itemCount(playerId, "item_1001"), "扣到 0 应保留 0 行，历史流水才查得到它曾存在");

        assertThrows(BizException.class, () -> settle.settle(playerId,
                List.of(new SettleService.Change("item_1001", -1L)),
                SettleService.REASON_SHOP_BUY, null));
    }

    @Test
    @DisplayName("delta 为 0 与空 reason 都要被拒")
    void badSettleArgumentsRejected() {
        long playerId = newPlayer();

        assertThrows(BizException.class, () -> settle.settle(playerId,
                List.of(new SettleService.Change(SettleService.COIN, 0L)), "X", null));
        assertThrows(BizException.class, () -> settle.settle(playerId,
                List.of(new SettleService.Change(SettleService.COIN, 1L)), "", null));
        assertThrows(BizException.class, () -> settle.settle(playerId, List.of(), "X", null));
    }

    @Test
    @DisplayName("流水可按 rid 追溯（客诉排查入口）")
    void logCarriesRid() {
        long playerId = newPlayer();
        String rid = "rid_trace_" + System.nanoTime();

        settle.settle(playerId, List.of(new SettleService.Change(SettleService.DIAMOND, 100L)),
                SettleService.REASON_GM_GRANT, rid);

        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log WHERE player_id = ? AND rid = ?",
                Integer.class, playerId, rid);
        assertEquals(1, count);
    }

    // ------------------------------------------------------------ 敏感词

    @Test
    @DisplayName("敏感词能命中，且插入空格绕过也会命中")
    void sensitiveWordDetects() throws Exception {
        // 规矩（计划 v2.1）：测试不写死「真实词」——读词库首行取真实在册词验证。
        // 波 5b 词库已换成 225 条六类真词（WorkBuddy 2c-wave5b），占位词不再在册。
        // surefire 工作目录是 serve/game-server，向上回退两级到仓库根。
        Path dict = null;
        for (Path candidate : new Path[]{
                Path.of("..", "..", "shared-config", "dict", "sensitive-words.txt"),
                Path.of("..", "shared-config", "dict", "sensitive-words.txt"),
                Path.of("shared-config", "dict", "sensitive-words.txt")}) {
            if (Files.exists(candidate)) {
                dict = candidate;
                break;
            }
        }
        if (dict == null) {
            throw new IllegalStateException("找不到敏感词库 shared-config/dict/sensitive-words.txt");
        }
        String firstWord = Files.readAllLines(dict, StandardCharsets.UTF_8).stream()
                .map(String::trim)
                .filter((w) -> !w.isEmpty() && !w.startsWith("#"))
                .findFirst().orElseThrow(() -> new IllegalStateException("词库无真词"));
        assertTrue(sensitive.contains(firstWord), "基础命中（词库首行真实词）");
        String spaced = firstWord.substring(0, 1) + " " + firstWord.substring(1);
        assertTrue(sensitive.contains(spaced), "插空格绕过必须被拦");
        // 词库含 ASCII 词（如 ISIS / VX / 3P 类），从词库取一个英文词验证中英文一视同仁
        String asciiWord = Files.readAllLines(dict, StandardCharsets.UTF_8).stream()
                .map(String::trim)
                .filter((w) -> !w.isEmpty() && !w.startsWith("#") && w.chars().allMatch((c) -> c < 128))
                .findFirst().orElse(null);
        if (asciiWord != null) {
            assertTrue(sensitive.contains(asciiWord), "英文词也要拦");
        }
        assertFalse(sensitive.contains("赵云"), "正常名字不该被拦");
        assertNotNull(sensitive.wordCount());
        assertTrue(sensitive.wordCount() >= 200, "词库为空等于没有屏蔽功能");
    }

    // ------------------------------------------------------------ 防沉迷

    @Test
    @DisplayName("未成年人判定与时段判定")
    void playtimeRules() {
        String nowYm = java.time.LocalDate.now().minusYears(10).toString().substring(0, 7);
        String adultYm = java.time.LocalDate.now().minusYears(30).toString().substring(0, 7);

        assertTrue(playtime.isMinor(nowYm), "10 岁应判定为未成年");
        assertFalse(playtime.isMinor(adultYm), "30 岁应判定为成年");
        assertThrows(BizException.class, () -> playtime.isMinor("乱写的"),
                "出生年月脏数据不能当成成年人放行");

        // 普通窗口：20:00-21:00
        assertTrue(PlaytimeGuardService.withinWindow(java.time.LocalTime.of(20, 30), 20, 21));
        assertFalse(PlaytimeGuardService.withinWindow(java.time.LocalTime.of(22, 0), 20, 21));
        assertFalse(PlaytimeGuardService.withinWindow(java.time.LocalTime.of(21, 0), 20, 21),
                "结束小时是开区间，21:00 起就不能玩了");

        // 跨零点窗口：22:00-06:00。写成 start<=end 的单段判断会永远判 false，
        // 表现是"未成年人永远登不上"，且只在改了时段配置后才发作。
        assertTrue(PlaytimeGuardService.withinWindow(java.time.LocalTime.of(23, 0), 22, 6));
        assertTrue(PlaytimeGuardService.withinWindow(java.time.LocalTime.of(2, 0), 22, 6));
        assertFalse(PlaytimeGuardService.withinWindow(java.time.LocalTime.of(12, 0), 22, 6));
    }

    // ------------------------------------------------------------ 辅助

    private long newPlayer() {
        String phone = "13" + String.format("%09d", Math.floorMod(System.nanoTime() + 7_000_000L, 1_000_000_000L));
        Map<String, Object> r = auth.login(phone, seedServer(), false);
        return ((Number) r.get("playerId")).longValue();
    }

    private long seedServer() {
        Integer one = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        assertNotNull(one, "V1__init.sql 应已插入首个区服");
        return one;
    }

    private long balance(long playerId, String key) {
        return jdbc.queryForObject(
                "SELECT `" + key + "` FROM wallet WHERE player_id = ?", Long.class, playerId);
    }

    private long itemCount(long playerId, String key) {
        return jdbc.queryForObject(
                "SELECT `count` FROM player_item WHERE player_id = ? AND item_key = ?",
                Long.class, playerId, key);
    }

    private int countLogs(long playerId) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM asset_log WHERE player_id = ?", Integer.class, playerId);
    }
}
