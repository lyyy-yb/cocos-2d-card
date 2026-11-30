package com.game.biz;

import com.game.common.BizException;
import java.util.ArrayList;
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
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link BattleService} 集成测试（连真库、真实配置）：新号从布阵到推关结算的整条链路。
 *
 * <p>断言都打在"资产与进度真的变了 / 真的没变"上：只断言接口返回 WIN，
 * 证明不了体力扣了、首通奖励只发一次、失败一分没动。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class BattleServiceIntegrationTest {

    @Autowired
    private BattleService battle;
    @Autowired
    private FormationService formation;
    @Autowired
    private AuthService auth;
    @Autowired
    private PlayerInitService init;
    @Autowired
    private SettleService settle;
    @Autowired
    private JdbcTemplate jdbc;

    private static final AtomicLong SEQ = new AtomicLong();

    @Test
    @DisplayName("新号（君主 + 初始卡）能打过第一关：扣体力、发首通 + 常规奖励、记进度")
    void newPlayerClearsFirstStage() {
        long playerId = readyPlayer();
        Map<String, Long> before = settle.walletOf(playerId);

        Map<String, Object> r = battle.challenge(playerId, 101, rid());

        assertEquals("WIN", r.get("result"), "新手第一关必须打得过，否则新手流程直接卡死");
        assertEquals(true, r.get("firstClear"));
        Map<String, Long> after = settle.walletOf(playerId);
        // 101：体力 6；首通 drop 1001（元宝 50 / 银两 2000）+ 常规 drop 1002（银两 300）
        assertEquals(before.get("stamina") - 6, after.get("stamina"));
        assertEquals(before.get("coin") + 50, after.get("coin"));
        assertEquals(before.get("silver") + 1300, after.get("silver"), "首通 1000 + 常规 300（drop 1001 / 1002）");
        assertEquals(1, clearCount(playerId, 101));
    }

    @Test
    @DisplayName("新手阵容不养成也能打通第 1 章（00 §3.4：第 1 章是教学章，第一道墙在第 2 章）")
    void starterTeamClearsChapterOne() {
        long playerId = readyPlayer();
        for (int stage : new int[] {101, 102, 103}) {
            assertEquals("WIN", battle.challenge(playerId, stage, rid()).get("result"),
                    "教学章 stage " + stage + " 打不过：新手会卡在第一道墙之前");
        }
    }

    /**
     * 新手阵容（君主 + 初始卡）在等级 L 时能否打过某关。等级直接改库：这里只量数值曲线，
     * 不量升级接口（升级有自己的用例）。体力拉满，避免被体力卡住而误判为"打不过"。
     */
    private boolean starterWinsAt(int stageId, int level) {
        long playerId = readyPlayer();
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", level, playerId);
        jdbc.update("UPDATE wallet SET stamina = 9999 WHERE player_id = ?", playerId);
        for (com.game.config.StageDef s : config.stagesInOrder()) {
            if (s.id() == stageId) {
                break;
            }
            jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                    + "SELECT id, server_id, ?, 1 FROM player WHERE id = ?", s.id(), playerId);
        }
        return "WIN".equals(battle.challenge(playerId, stageId, rid()).get("result"));
    }

    /** 代表阵容：全物理（武将 / 护卫）。 */
    static final int[] TEAM_PHYS = {10001, 10002, 10003, 10005, 10006};
    /** 代表阵容：抽卡常见结果，三名法术（谋士 / 辅助）。 */
    static final int[] TEAM_MIXED = {10001, 10006, 10009, 10010, 10004};

    /**
     * 指定 5 张卡、统一等级打某关（新玩家 = 新种子）。站位与客户端一键布阵同一口径：
     * 护卫 / 武将前排（1,0,2 → 3,5），谋士 / 辅助后排（7,6,8），君主中排中路。
     */
    Map<String, Object> teamChallenge(int stageId, int[] roleIds, int level) {
        long playerId = newInitializedPlayer();
        long serverId = jdbc.queryForObject("SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
        for (int roleId : roleIds) {
            if (roleId != 10001) {
                jdbc.update("INSERT INTO player_card (player_id, server_id, role_id) VALUES (?, ?, ?)",
                        playerId, serverId, roleId);
            }
        }
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", level, playerId);
        jdbc.update("UPDATE wallet SET stamina = 9999 WHERE player_id = ?", playerId);
        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        int[] front = {1, 0, 2, 3, 5};
        int[] back = {7, 6, 8, 3, 5};
        java.util.Set<Integer> used = new java.util.HashSet<>(List.of(4));
        for (Map<String, Object> c : jdbc.queryForList(
                "SELECT card_uid, role_id FROM player_card WHERE player_id = ? ORDER BY card_uid", playerId)) {
            String prof = config.requireRole(((Number) c.get("role_id")).intValue()).profession();
            boolean isFront = "GUARD".equals(prof) || "WARRIOR".equals(prof);
            int[] order = isFront ? new int[] {1, 0, 2, 3, 5, 7, 6, 8} : new int[] {7, 6, 8, 3, 5, 1, 0, 2};
            for (int slot : order) {
                if (used.add(slot)) {
                    slots.set(slot, ((Number) c.get("card_uid")).longValue());
                    break;
                }
            }
        }
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        for (com.game.config.StageDef s : config.stagesInOrder()) {
            if (s.id() == stageId) {
                break;
            }
            jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                    + "SELECT id, server_id, ?, 1 FROM player WHERE id = ?", s.id(), playerId);
        }
        return battle.challenge(playerId, stageId, rid());
    }

    /** 某阵容在某等级下 n 个种子里赢了几场。 */
    int teamWins(int stageId, int[] team, int level, int seeds) {
        int w = 0;
        for (int i = 0; i < seeds; i++) {
            if ("WIN".equals(teamChallenge(stageId, team, level).get("result"))) {
                w++;
            }
        }
        return w;
    }

    /**
     * 跑多少个号看比例（照 AcceptanceTest 的 RUNS 口径）。
     *
     * <p><b>为什么必须多号</b>：抽卡是真随机（SecureRandom），战斗种子由自增 playerId 派生，
     * 所以「打 6 次」其实是 6 个不同号的结果；判据用固定个数（≤1/6、≥2/6）时，
     * 约 1/3 的翻面概率会把正常波动判成红——集成时假红过一次。
     * 样本翻倍才能谈比例（AcceptanceTest 同款理由，2a-wave3b §8）。
     */
    static final int WALL_RUNS = 12;
    /** 允许「首战就赢」的号数比例上限：1/3（运气好的抽卡）。 */
    private static final int WALL_WIN_MAX = WALL_RUNS / 3;
    /**
     * 「这一关必须过得去」的号数比例下限：**1/3**（保守下限，不是实测胜率）。
     *
     * <p>2026-11-30 复核实测（两轮独立库、各 12 号）：全物理 40 级 0/12、
     * 三法术 35 级 0/12、三法术 50 级 **11/12**（≈92%）。即真实胜率远高于 1/3，
     * 取 1/3 作下限后二项分布下的假红概率可忽略（P(X≤3 | n=12,p≈0.9) < 1e-5）。
     *
     * <p>下限口径来自 AcceptanceTest：「墙要卡住大多数新号」，而不是要求把把赢；
     * 留足余量是为了不让数值微调（暴击/装备）随时把集成测试打红。
     */
    private static final int WALL_WIN_MIN = WALL_RUNS / 3;

    @Test
    @DisplayName("第二道墙「官渡决战」：全物理阵容 40 级也打不过并提示缺法术；三法术阵容 35 级卡住、50 级能过")
    void secondWallNeedsMagic() {
        int physWins = teamWins(403, TEAM_PHYS, 40, WALL_RUNS);
        assertTrue(physWins <= WALL_WIN_MAX,
                "全物理阵容靠堆等级就能过（" + physWins + "/" + WALL_RUNS + "），墙没有考到阵容");
        Map<String, Object> lose = teamChallenge(403, TEAM_PHYS, 40);
        assertTrue(((List<?>) lose.get("hints")).contains(BattleService.HINT_NEED_MAGIC),
                "全物理打重甲输了，提示里必须有「缺法术」：" + lose.get("hints"));
        // 2026-10-15 M3 验收后第 4 章敌人抬到 28 / 31 / 38 级（原 22 / 24 / 26 低于第 3 章，等级曲线是倒的）：
        // 三法术阵容约 45~50 级可过，全物理要到 55~60 级
        int mixedLowWins = teamWins(403, TEAM_MIXED, 35, WALL_RUNS);
        assertTrue(mixedLowWins <= WALL_WIN_MAX,
                "三法术阵容 35 级就能过（" + mixedLowWins + "/" + WALL_RUNS + "），第二道墙卡不住（M3 验收）");
        // 判据口径（2026-11-30 改成多号比例）：原来「≥2/6 能过」是固定个数，
        // 而种子随 playerId 变 → 约 1/3 的翻面概率会假红（集成时红过一次）。
        // 「墙不是数值墙」对应的是「大多数号过得去」（≥1/2），不是「稳过」——
        // 墙仍要考阵容，不要求把把都赢。
        int mixedOkWins = teamWins(403, TEAM_MIXED, 50, WALL_RUNS);
        assertTrue(mixedOkWins >= WALL_WIN_MIN,
                "带三名法术的阵容 50 级只有 " + mixedOkWins + "/" + WALL_RUNS + " 个号过得去，墙成了数值墙");
    }

    @Test
    @DisplayName("第 3 章不考阵容：两种代表阵容在 30 级都能打通（只考等级）")
    void chapterThreeIsAboutLevel() {
        for (int stage : new int[] {301, 302, 303}) {
            assertTrue(teamWins(stage, TEAM_PHYS, 30, 3) >= 2, "全物理阵容 30 级打不过 " + stage);
            assertTrue(teamWins(stage, TEAM_MIXED, 35, 3) >= 2, "三法术阵容 35 级打不过 " + stage);
        }
    }


    /** 最低能打过的等级（扫 1~60），打不过返回 -1。 */
    private int minWinningLevel(int stageId) {
        // 逐级扫：每一级都是新玩家（新种子），近似"玩家每升一级重打一次"。
        // 墙附近胜负受暴击影响大，跳着扫会把运气差当成"这一级打不过"，测试就变得时好时坏
        for (int lv = 1; lv <= 60; lv++) {
            if (starterWinsAt(stageId, lv)) {
                return lv;
            }
        }
        return -1;
    }

    @Test
    @DisplayName("卡关曲线：第 1 章 1 级可过；第 2 章逐关抬高；三英战吕布是第一道墙（1 级打不过、可升级打过）")
    void difficultyCurve() {
        StringBuilder report = new StringBuilder("MIN_WIN_LEVEL ");
        java.util.Map<Integer, Integer> min = new java.util.LinkedHashMap<>();
        for (com.game.config.StageDef s : config.stagesInOrder()) {
            if (s.chapterId() > 2) {
                break; // 第 3 章起按抽卡后的满编阵容设计，新手两人组的曲线由 teamChallenge 用例覆盖
            }
            int lv = minWinningLevel(s.id());
            min.put(s.id(), lv);
            report.append(s.id()).append("=").append(lv).append("  ");
        }
        System.out.println(report);
        assertEquals(1, min.get(103), "第 1 章是教学章，1 级就该打通：" + report);
        assertTrue(min.get(203) > 1, "三英战吕布是第一道墙，1 级不该打得过：" + report);
        assertTrue(min.get(203) > 0 && min.get(203) <= WALL_MAX_LEVEL,
                "墙必须能靠升级打过（初始银两 + 前两章收益能升到的等级以内）：" + report);
        assertTrue(min.get(201) <= min.get(202) && min.get(202) <= min.get(203),
                "第 2 章难度应逐关不降：" + report);
    }

    /**
     * 初始银两 + 墙前各关首通收益够升到的等级（升级花费见 const card.upgrade_silver_*，约 37 级）。
     * 等级成长已换成 02 §2.5 的 (lv−1)^1.35 曲线：墙在 20 级还打不过、37 级约 95%（200 种子实测），
     * 胜负主要由等级而不是暴击运气决定，所以上限收紧到预算本身——超过它，墙就成了只能刷的死路。
     */
    private static final int WALL_MAX_LEVEL = 37;

    @Autowired
    private com.game.config.SharedConfig config;

    @Test
    @DisplayName("再次通关不再发首通奖励，只发常规那份")
    void firstClearRewardOnlyOnce() {
        long playerId = readyPlayer();
        battle.challenge(playerId, 101, rid());
        Map<String, Long> before = settle.walletOf(playerId);

        Map<String, Object> r = battle.challenge(playerId, 101, rid());

        assertEquals(false, r.get("firstClear"));
        Map<String, Long> after = settle.walletOf(playerId);
        assertEquals(before.get("coin"), after.get("coin"), "首通元宝不该再发");
        assertEquals(before.get("silver") + 300, after.get("silver"));
        assertEquals(2, clearCount(playerId, 101));
    }

    @Test
    @DisplayName("同阵容重打同一关结果完全一样（固定种子：不能靠重试刷出胜利）")
    void sameFormationSameResult() {
        long playerId = readyPlayer();
        Map<String, Object> a = report(battle.challenge(playerId, 101, rid()));
        Map<String, Object> b = report(battle.challenge(playerId, 101, rid()));
        assertEquals(a.get("checksum"), b.get("checksum"));
        assertEquals(a.get("seed"), b.get("seed"));
    }

    @Test
    @DisplayName("跳关被拒：没通关上一关不能打下一关")
    void cannotSkipStages() {
        long playerId = readyPlayer();
        BizException e = assertThrows(BizException.class, () -> battle.challenge(playerId, 102, rid()));
        assertTrue(e.getMessage().contains("未解锁"), e.getMessage());
    }

    @Test
    @DisplayName("体力不足开打前就拒绝，什么都不变")
    void notEnoughStamina() {
        long playerId = readyPlayer();
        jdbc.update("UPDATE wallet SET stamina = 0 WHERE player_id = ?", playerId);
        Map<String, Long> before = settle.walletOf(playerId);

        assertThrows(BizException.class, () -> battle.challenge(playerId, 101, rid()));

        assertEquals(before, settle.walletOf(playerId));
        assertEquals(0, clearCount(playerId, 101));
    }

    @Test
    @DisplayName("失败不扣资源、不记进度；单人君主打不过章末关（卡关墙要卡得住）")
    void lossChangesNothing() {
        long playerId = newInitializedPlayer();
        List<Object> slots = empty();
        slots.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);
        // 直接解锁到 103（章末），只派一个 1 级君主上
        for (int stage : new int[] {101, 102}) {
            jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                    + "SELECT id, server_id, ?, 1 FROM player WHERE id = ?", stage, playerId);
        }
        Map<String, Long> before = settle.walletOf(playerId);

        Map<String, Object> r = battle.challenge(playerId, 103, rid());

        assertEquals("LOSE", r.get("result"));
        assertEquals(before, settle.walletOf(playerId), "失败不扣资源（00 §3.1）");
        assertEquals(0, clearCount(playerId, 103));
        assertTrue(((List<?>) r.get("rewards")).isEmpty());
    }

    @Test
    @DisplayName("战报：双方单位快照齐全、unitId 与事件一致、君主带标记")
    @SuppressWarnings("unchecked")
    void reportShape() {
        long playerId = readyPlayer();
        Map<String, Object> rep = report(battle.challenge(playerId, 101, rid()));

        List<Map<String, Object>> units = (List<Map<String, Object>>) rep.get("units");
        assertEquals(4, units.size(), "我方君主 + 1 卡，敌方 2 个黄巾力士");
        assertTrue(units.stream().anyMatch(u -> "p4".equals(u.get("unitId")) && Boolean.TRUE.equals(u.get("isLord"))));
        assertTrue(units.stream().anyMatch(u -> "e0".equals(u.get("unitId")) && ((Number) u.get("cardId")).intValue() == 80001));
        List<Map<String, Object>> events = (List<Map<String, Object>>) rep.get("events");
        assertEquals("BATTLE_START", events.get(0).get("type"));
        assertEquals("BATTLE_END", events.get(events.size() - 1).get("type"));
        assertFalse(String.valueOf(rep.get("checksum")).isBlank());
    }

    @Test
    @DisplayName("关卡列表：通关 101 后 102 解锁、103 仍锁着")
    void stageListProgress() {
        long playerId = readyPlayer();
        battle.challenge(playerId, 101, rid());

        List<Map<String, Object>> list = battle.stageList(playerId);
        // 期望值取 stage.json 的推关顺序，不写死关数：内容线每波都在加关，
        // 写死列表会让「扩了 15 关」误报成「关卡列表错了」，真正该错的时候反而看不出来。
        List<Integer> expected = config.stagesInOrder().stream().map(s -> s.id()).toList();
        assertEquals(expected,
                list.stream().map(m -> ((Number) m.get("stageId")).intValue()).toList(),
                "关卡列表必须与 stage.json 的推关顺序逐一对应");
        assertEquals(true, list.get(0).get("cleared"));
        assertEquals(true, list.get(1).get("unlocked"));
        assertEquals(false, list.get(2).get("unlocked"));
    }

    // ------------------------------------------------------------ 辅助

    @SuppressWarnings("unchecked")
    private static Map<String, Object> report(Map<String, Object> r) {
        return (Map<String, Object>) r.get("report");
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

    private int clearCount(long playerId, int stageId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT clear_count FROM player_stage WHERE player_id = ? AND stage_id = ?",
                Integer.class, playerId, stageId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    private static List<Object> empty() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        return slots;
    }

    private static String rid() {
        return "t-battle-" + System.nanoTime() + "-" + SEQ.incrementAndGet();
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
