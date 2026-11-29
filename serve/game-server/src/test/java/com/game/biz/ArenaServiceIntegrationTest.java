package com.game.biz;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.config.DropDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.wave2.arena.ArenaConfig;
import com.game.wave2.arena.ArenaDef;
import com.game.wave2.arena.ArenaSeasonService;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 擂台集成测试（连真库、真实配置）。
 *
 * <p>覆盖契约 §1 里三件必须成立的事：
 * <b>能打</b>（挑战机器人成功、战报落库且 battle_mode=41、积分按胜负增减、次数 +1）、
 * <b>不能乱打</b>（每日次数用完被拒）、
 * <b>守规矩</b>（同一 rid 重放只结算一次；对手改阵后已冻结的防守阵不变；
 * 赛季结算按名次发奖且不重复结算）。
 *
 * <p>走真实 HTTP 路径（MockMvc）：幂等在控制器层，不走控制器就测不到它。
 *
 * <p><b>本测试用一个专用服</b>（{@code 擂台集成测试专用服}），不跟其它用例共用 1 号服：
 * 同服的真实玩家会进候选对手列表，别的用例留下的玩家会让「对手列表里有几个真人」
 * 变成不确定的数。专用服里只留本用例建的玩家，断言才是稳定的。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
@AutoConfigureMockMvc
class ArenaServiceIntegrationTest {

    /** 战斗模式 id：擂台 = 41（Wave1Mode.ARENA）。 */
    private static final int MODE_ARENA = 41;

    /** 胜一场的积分（内容线权威表 `arena.json` 的 `winScore`）。 */
    private static final int WIN_SCORE = 10;

    /** 负一场的积分（可以是负；权威表的 `loseScore`）。 */
    private static final int LOSE_SCORE = -2;

    /**
     * 胜者档掉落（内容线权威表 `arena.json` 的 `winDropId`）。
     *
     * <p>9830 = coin30/silver1500，9831 = coin5/silver300：
     * <b>赢的那一档必须大于输的那一档</b>，否则打输比打赢拿得多。
     */
    private static final int WIN_DROP = 9830;

    /** 安慰档掉落（比胜者档小；权威表的 `loseDropId`）。 */
    private static final int LOSE_DROP = 9831;

    /** 赛季名次档：<b>数组第 1 项 = 第 1 名</b>（9832 最大，逐名次递减到 9834）。 */
    private static final int SEASON_DROP_1ST = 9832;

    private static final int SEASON_DROP_2ND = 9833;

    private static final int SEASON_DROP_3RD = 9834;

    /** 每日挑战次数。 */
    private static final int DAILY_COUNT = 5;

    /** 专用服名。 */
    private static final String TEST_SERVER = "擂台集成测试专用服";

    @Autowired
    private MockMvc mvc;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private FormationService formation;

    @Autowired
    private LineupService lineups;

    @Autowired
    private ArenaSeasonService seasons;

    @Autowired
    private ArenaConfig arenaConfig;

    @Autowired
    private SharedConfig sharedConfig;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ObjectMapper json;

    private static final AtomicLong SEQ = new AtomicLong();

    private static final int GRID = 9;
    private static final String MAIN = FormationService.TYPE_MAIN;

    /** 测试玩家的卡练到这个等级：战力落在一档，与另一个同配置的玩家正好在 ±30% 档内。 */
    private static final int TEST_CARD_LEVEL = 40;

    // ------------------------------------------------------------ 候选对手

    @Test
    @DisplayName("候选对手：真人不足时用机器人填充（机器人 id 是负数），同服真人在档内也会出现")
    void opponentsFallBackToBots() throws Exception {
        int serverId = testServerId();
        resetArena(serverId);
        long playerId = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        String token = tokenOf(playerId);

        Map<String, Object> resp = getJson(token, "/api/arena/opponents");
        assertEquals(0, num(resp.get("code")), "拉候选对手应当成功，实际响应: " + resp);
        Map<String, Object> data = map(resp.get("data"));

        List<?> opponents = (List<?>) data.get("opponents");
        assertTrue(opponents.size() > 0, "候选对手不许是空榜: " + data);
        int bots = 0;
        for (Object o : opponents) {
            Map<String, Object> row = map(o);
            if (Boolean.TRUE.equals(row.get("bot"))) {
                bots++;
                assertTrue(num(row.get("playerId")) < 0, "机器人 id 必须是负数: " + row);
                assertTrue(num(row.get("power")) > 0, "机器人要有战力: " + row);
            }
        }
        assertTrue(bots > 0, "同服没有档内真人时必须用机器人填充: " + data);

        // 同服再来一个玩家（战力同档）→ 应当出现在真人对手里
        long other = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        Map<String, Object> resp2 = getJson(token, "/api/arena/opponents");
        Map<String, Object> data2 = map(resp2.get("data"));
        boolean found = false;
        for (Object o : (List<?>) data2.get("opponents")) {
            Map<String, Object> row = map(o);
            if (other == ((Number) row.get("playerId")).longValue()) {
                found = true;
                assertEquals(Boolean.FALSE, row.get("bot"), "同服真人不是机器人: " + row);
            }
        }
        assertTrue(found, "同服同档的玩家应当出现在候选对手里: " + data2);
    }

    // ------------------------------------------------------------ 收口：配置来源

    @Test
    @DisplayName("配置读的是内容线的权威表：modeId=41、胜者档 9830，jar 内不再有 provisional 副本")
    void configComesFromContentLineAuthority() {
        ArenaDef def = arenaConfig.def();
        assertEquals(MODE_ARENA, def.modeId(), "擂台的战斗模式 id 来自权威表: " + def);
        assertEquals(WIN_DROP, def.winDropId(), "胜者档应当是权威表的 9830: " + def);
        assertEquals(LOSE_DROP, def.loseDropId(), "安慰档应当是权威表的 9831: " + def);
        assertEquals(List.of(SEASON_DROP_1ST, SEASON_DROP_2ND, SEASON_DROP_3RD), def.seasonRewardDropIds(),
                "赛季名次档：数组第 1 项 = 第 1 名: " + def);
        assertEquals(20, def.botCount(), "机器人档数来自权威表: " + def);
        assertEquals(7, def.seasonDays(), "赛季天数来自权威表: " + def);
        assertEquals(5, def.dailyCount(), "每日次数来自权威表: " + def);
        assertEquals(30, def.matchRangePct(), "匹配档来自权威表: " + def);

        // 方向：赢的那一档必须大于输的那一档（否则打输比打赢拿得多）
        assertTrue(amountOf("coin", WIN_DROP) > amountOf("coin", LOSE_DROP),
                "胜者档必须大于安慰档（coin）");
        assertTrue(amountOf("silver", WIN_DROP) > amountOf("silver", LOSE_DROP),
                "胜者档必须大于安慰档（silver）");
        // 名次档随名次递减：第 1 名（数组第 1 项）最大
        assertTrue(amountOf("diamond", SEASON_DROP_1ST) > amountOf("diamond", SEASON_DROP_2ND)
                        && amountOf("diamond", SEASON_DROP_2ND) > amountOf("diamond", SEASON_DROP_3RD),
                "名次档必须随名次递减：第 1 名最大");
        assertTrue(amountOf("coin", SEASON_DROP_1ST) > amountOf("coin", SEASON_DROP_3RD),
                "名次档的 coin 也必须随名次递减");

        // jar 内不再打包 provisional 副本：擂台配置只有内容线这一份真相
        assertNull(getClass().getClassLoader().getResource("wave2/arena.json"),
                "jar 内不应再有 wave2/arena.json（provisional 已删）");
    }

    // ------------------------------------------------------------ 收口：机器人阶梯

    @Test
    @DisplayName("中期玩家（高战力）也能拿到对手：机器人围绕他的战力生成，±30% 内就有档")
    void midGamePlayerGetsBotsAroundHisPower() throws Exception {
        int serverId = testServerId();
        resetArena(serverId);
        long playerId = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        String token = tokenOf(playerId);

        Map<String, Object> data = map(getJson(token, "/api/arena/opponents").get("data"));
        long myPower = num64(data.get("playerPower"));
        assertTrue(myPower > 0, "玩家应当有战力: " + data);

        List<Map<String, Object>> bots = new ArrayList<>();
        for (Object o : (List<?>) data.get("opponents")) {
            Map<String, Object> row = map(o);
            if (Boolean.TRUE.equals(row.get("bot"))) {
                bots.add(row);
            }
        }
        assertTrue(bots.size() > 0, "中期玩家也要有对手可打（不能是空榜）: " + data);

        long closest = Long.MAX_VALUE;
        for (Map<String, Object> bot : bots) {
            long power = num64(bot.get("power"));
            assertTrue(power > 0, "机器人要有战力: " + bot);
            assertTrue(num64(bot.get("playerId")) < 0, "机器人 id 必须是负数（-(档号+1)）: " + bot);
            // 围绕玩家战力：每一档都落在玩家战力的 0.4 ~ 2 倍之间（不是 1 级新号的机器人）
            assertTrue(power >= (long) (myPower * 0.4) && power <= myPower * 2L,
                    "机器人战力应当围绕玩家战力（" + myPower + "），实际: " + bot);
            closest = Math.min(closest, Math.abs(power - myPower));
        }
        assertTrue(closest <= (long) (myPower * 0.3),
                "至少要有一档机器人落在玩家战力 ±30% 内: myPower=" + myPower + " bots=" + bots);
        System.out.println("[arena收口] 中期玩家战力=" + myPower + " 机器人=" + bots);
    }

    @Test
    @DisplayName("机器人档位稳定：同一玩家两次刷新拿到同一批对手（客户端列表不跳动）")
    void botLadderIsStableAcrossRefreshes() throws Exception {
        int serverId = testServerId();
        resetArena(serverId);
        long playerId = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        String token = tokenOf(playerId);

        List<String> first = botSignature(map(getJson(token, "/api/arena/opponents").get("data")));
        List<String> second = botSignature(map(getJson(token, "/api/arena/opponents").get("data")));
        assertTrue(!first.isEmpty(), "应当有机器人可断言: " + first);
        assertEquals(first, second, "同一玩家的两次刷新应当拿到同一批机器人（id 与战力都不变）");
    }

    @Test
    @DisplayName("机器人阵容是真怪物 role（80001~80005 一类），不是君主模板 9000x")
    void botLineupUsesRealMonstersNotLordTemplates() throws Exception {
        int serverId = testServerId();
        resetArena(serverId);
        long playerId = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        String token = tokenOf(playerId);

        String rid = newRid("monster");
        Map<String, Object> resp = challenge(token, rid, -1L);
        assertEquals(0, num(resp.get("code")), "挑战机器人应当成功: " + resp);

        List<Map<String, Object>> enemies = enemyUnitsOf(playerId, rid);
        assertTrue(!enemies.isEmpty(), "机器人应当有上场单位");
        for (Map<String, Object> u : enemies) {
            int cardId = num(u.get("cardId"));
            RoleDef role = sharedConfig.roles().get(cardId);
            assertNotNull(role, "战报里的单位应当能在 role.json 找到: " + u);
            assertTrue(role.isMonster(),
                    "机器人只能用真怪物 role（不是君主模板 9000x）: " + u);
            assertTrue(cardId < 90000, "机器人不能用君主模板（9000x）: " + u);
        }
        System.out.println("[arena收口] 机器人上场单位=" + enemies);
    }

    // ------------------------------------------------------------ 挑战

    @Test
    @DisplayName("挑战机器人：战报 battle_mode=41 / stage_id=0，积分按胜负增减，次数 +1，奖励按胜负档发")
    void challengingBotStoresReportAndUpdatesScore() throws Exception {
        int serverId = testServerId();
        resetArena(serverId);
        long playerId = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        String token = tokenOf(playerId);
        long silverBefore = silverOf(playerId);

        String rid = newRid("bot");
        Map<String, Object> resp = challenge(token, rid, -1L);
        assertEquals(0, num(resp.get("code")), "挑战机器人应当成功，实际响应: " + resp);
        Map<String, Object> data = map(resp.get("data"));

        String outcome = String.valueOf(data.get("result"));
        assertTrue("WIN".equals(outcome) || "LOSE".equals(outcome), "结果应当是胜负之一: " + data);
        int expectDelta = "WIN".equals(outcome) ? WIN_SCORE : LOSE_SCORE;
        assertEquals(expectDelta, num(data.get("scoreDelta")), "积分变化应当跟胜负挂钩: " + data);
        assertEquals(expectDelta, num(data.get("score")), "赛季积分应当等于本次变化（新号从 0 起）: " + data);
        assertEquals(1, num(data.get("dailyUses")), "打一次用一次次数: " + data);
        assertEquals(DAILY_COUNT - 1, num(data.get("remainingUses")), "剩余次数应当减一: " + data);
        assertEquals(0, num(data.get("stageId")), "非关卡玩法没有主线关卡号: " + data);
        assertEquals(MODE_ARENA, num(data.get("battleMode")), "擂台的战斗模式 id 是 41: " + data);

        // 战报：battle_mode=41（ARENA）、stage_id=0、battle_id = BR_<rid>
        List<Map<String, Object>> reports = jdbc.queryForList(
                "SELECT battle_id, stage_id, battle_mode, result FROM battle_report WHERE player_id = ?",
                playerId);
        assertEquals(1, reports.size(), "应当只落一条战报");
        assertEquals(MODE_ARENA, num(reports.get(0).get("battle_mode")), "battle_report.battle_mode 应为 41");
        assertEquals(0, num(reports.get(0).get("stage_id")), "battle_report.stage_id 应为 0");
        assertEquals("BR_" + rid, String.valueOf(reports.get(0).get("battle_id")));
        assertEquals(outcome, String.valueOf(reports.get(0).get("result")));

        // 擂台自己的挑战记录：id = ARENA_<rid>，机器人对手记 0
        Map<String, Object> ab = arenaBattle(rid);
        assertNotNull(ab, "arena_battle 应当有一行");
        assertEquals("ARENA_" + rid, String.valueOf(ab.get("battle_id")));
        assertEquals(0, num(ab.get("defender_id")), "机器人对手在 arena_battle 里记 0");
        assertEquals(expectDelta, num(ab.get("score_delta")));

        // 奖励：胜者档或安慰档
        int dropId = "WIN".equals(outcome) ? WIN_DROP : LOSE_DROP;
        long expectSilver = amountOf("silver", dropId);
        assertEquals(silverBefore + expectSilver, silverOf(playerId),
                "奖励应当按 " + ("WIN".equals(outcome) ? "胜者档" : "安慰档") + " 到账");
        assertRewardRows(sharedConfig.dropItems(dropId), data.get("rewards"), "奖励按 dropId 解");

        // 积分榜与信息接口读的是同一份档案
        Map<String, Object> info = map(getJson(token, "/api/arena/info").get("data"));
        assertEquals(expectDelta, num(info.get("score")), "擂台信息里的积分应当与挑战后一致: " + info);
        assertEquals(1, num(info.get("dailyUses")), "擂台信息里的次数应当与挑战后一致: " + info);
        Map<String, Object> rank = map(getJson(token, "/api/arena/rank").get("data"));
        assertEquals(expectDelta, num(rank.get("myScore")), "积分榜里的我的积分应当一致: " + rank);
    }

    @Test
    @DisplayName("同一 rid 重放只结算一次：不多扣次数、不多发奖励、不多落战报")
    void sameRidIsSettledOnlyOnce() throws Exception {
        int serverId = testServerId();
        resetArena(serverId);
        long playerId = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        String token = tokenOf(playerId);
        long silverBefore = silverOf(playerId);

        String rid = newRid("replay");
        Map<String, Object> first = challenge(token, rid, -1L);
        assertEquals(0, num(first.get("code")), "第一次应当成功: " + first);
        long silverAfterFirst = silverOf(playerId);
        int usesAfterFirst = num(map(first.get("data")).get("dailyUses"));
        long scoreAfterFirst = num(map(first.get("data")).get("score"));

        Map<String, Object> second = challenge(token, rid, -1L);
        assertEquals(0, num(second.get("code")), "重放应当回放同一份结果，而不是报错");
        assertEquals(scoreAfterFirst, num(map(second.get("data")).get("score")), "重放不得再改积分");

        assertEquals(silverAfterFirst, silverOf(playerId), "重放不得再发一次奖励");
        assertEquals(usesAfterFirst, num(map(second.get("data")).get("dailyUses")), "重放不得再扣一次次数");
        Integer reports = jdbc.queryForObject(
                "SELECT COUNT(*) FROM battle_report WHERE player_id = ? AND battle_id = ?",
                Integer.class, playerId, "BR_" + rid);
        assertEquals(1, reports, "同一 rid 只应落一条战报");
        Integer battles = jdbc.queryForObject(
                "SELECT COUNT(*) FROM arena_battle WHERE battle_id = ?", Integer.class, "ARENA_" + rid);
        assertEquals(1, battles, "同一 rid 只应落一条擂台挑战记录");
    }

    @Test
    @DisplayName("每日次数用完被拒（第 6 次打不进去），且被拒不扣次数")
    void dailyCountIsEnforced() throws Exception {
        int serverId = testServerId();
        resetArena(serverId);
        long playerId = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        String token = tokenOf(playerId);

        for (int i = 0; i < DAILY_COUNT; i++) {
            Map<String, Object> resp = challenge(token, newRid("limit-" + i), -1L);
            assertEquals(0, num(resp.get("code")), "前 " + DAILY_COUNT + " 次应当打得进去: " + resp);
        }
        assertEquals(DAILY_COUNT, num(arenaRecord(playerId).get("daily_uses")),
                DAILY_COUNT + " 次挑战应消耗 " + DAILY_COUNT + " 次次数");

        Map<String, Object> over = challenge(token, newRid("limit-over"), -1L);
        assertEquals(50000, num(over.get("code")), "超次数应被拒，实际响应: " + over);
        assertTrue(String.valueOf(over.get("msg")).contains("次数"), "报错要说清是次数用完: " + over.get("msg"));
        assertEquals(DAILY_COUNT, num(arenaRecord(playerId).get("daily_uses")), "被拒时次数不该继续涨");
    }

    @Test
    @DisplayName("对手改阵后已冻结的防守阵不变：第二次挑战用的还是冻结时那套阵容")
    void frozenDefenseSurvivesOpponentReform() throws Exception {
        int serverId = testServerId();
        resetArena(serverId);
        long attacker = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        long defender = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        String token = tokenOf(attacker);

        // 第一次挑战：此刻冻结对手的防守阵
        String rid1 = newRid("freeze-1");
        Map<String, Object> first = challenge(token, rid1, defender);
        assertEquals(0, num(first.get("code")), "第一次挑战应当成功: " + first);

        // 对手改阵：卡升到 80 级，并从 0 号槽挪到 8 号槽
        jdbc.update("UPDATE player_card SET level = 80 WHERE player_id = ?", defender);
        List<Object> moved = emptySlots();
        moved.set(4, FormationService.LORD_MARK);
        moved.set(8, cardUidOf(defender));
        formation.save(defender, MAIN, moved);

        // 第二次挑战：应当仍然用冻结时（第 40 级、0 号槽）的防守阵
        String rid2 = newRid("freeze-2");
        Map<String, Object> second = challenge(token, rid2, defender);
        assertEquals(0, num(second.get("code")), "第二次挑战应当成功: " + second);

        List<Map<String, Object>> before = enemyUnitsOf(attacker, rid1);
        List<Map<String, Object>> after = enemyUnitsOf(attacker, rid2);
        assertEquals(before.size(), after.size(), "两次的防守方单位数应当一致");
        assertTrue(before.size() > 0, "防守方应当有单位");
        for (int i = 0; i < before.size(); i++) {
            assertEquals(before.get(i).get("slot"), after.get(i).get("slot"), "站位不应变");
            assertEquals(before.get(i).get("cardId"), after.get(i).get("cardId"), "卡不应变");
            assertEquals(before.get(i).get("hp"), after.get(i).get("hp"), "血量应当还是冻结时的");
            assertEquals(before.get(i).get("atk"), after.get(i).get("atk"), "攻击应当还是冻结时的");
        }

        // 快照本身记的还是冻结时的等级与站位
        Integer seasonId = num(arenaRecord(attacker).get("season_id"));
        String snap = jdbc.queryForObject(
                "SELECT formation_json FROM arena_defense WHERE player_id = ? AND season_id = ?",
                String.class, defender, seasonId);
        assertNotNull(snap, "应当有防守阵快照");
        assertTrue(snap.contains("\"level\":" + TEST_CARD_LEVEL),
                "快照里记的应当是冻结时的等级 " + TEST_CARD_LEVEL + "，实际: " + snap);
        assertTrue(!snap.contains("\"level\":80"), "快照不该被后来的改阵覆盖: " + snap);
    }

    // ------------------------------------------------------------ 赛季结算

    @Test
    @DisplayName("赛季结算：按名次发奖，且重复结算不再发（同一赛季只发一次）")
    void seasonSettlementPaysByRankAndOnlyOnce() throws Exception {
        int serverId = testServerId();
        resetArena(serverId);
        long first = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        long second = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        long third = newInitializedPlayer(serverId, TEST_CARD_LEVEL);
        int seasonId = seasons.currentSeason(serverId).seasonId();

        // 手工摆三个人的积分：30 / 20 / 10
        setScore(serverId, seasonId, first, 30);
        setScore(serverId, seasonId, second, 20);
        setScore(serverId, seasonId, third, 10);

        long diamondBefore = diamondOf(first) + diamondOf(second) + diamondOf(third);
        long diamondBeforeFirst = diamondOf(first);
        long diamondBeforeSecond = diamondOf(second);
        long diamondBeforeThird = diamondOf(third);

        Map<String, Object> settle = seasons.settleSeason(serverId, seasonId);
        assertEquals(Boolean.TRUE, settle.get("settled"), "第一次结算应当成功: " + settle);
        assertEquals(Boolean.FALSE, settle.get("alreadySettled"));
        assertEquals(3, num(settle.get("rankedPlayers")), "三个人参与排名: " + settle);
        assertEquals(3, num(settle.get("rewardedPlayers")), "三档都该发出去: " + settle);

        // 名次档：数组第 1 项 = 第 1 名，且 drop 值随名次递减
        // （9832 最大 → 第 1 名拿 9832，第 3 名拿 9834）
        assertEquals(amountOf("diamond", SEASON_DROP_1ST) + amountOf("diamond", SEASON_DROP_2ND)
                        + amountOf("diamond", SEASON_DROP_3RD),
                diamondOf(first) + diamondOf(second) + diamondOf(third) - diamondBefore,
                "三个人应当各拿到自己名次档的奖励");
        assertEquals(amountOf("diamond", SEASON_DROP_1ST), diamondOf(first) - diamondBefore,
                "第 1 名应当拿数组第 1 项（9832，最大的一档）");
        assertEquals(amountOf("diamond", SEASON_DROP_2ND), diamondOf(second) - diamondBefore,
                "第 2 名应当拿数组第 2 项（9833）");
        assertEquals(amountOf("diamond", SEASON_DROP_3RD), diamondOf(third) - diamondBefore,
                "第 3 名应当拿数组第 3 项（9834）");

        // 重复结算：不再发
        long diamondAfterFirst = diamondOf(first) + diamondOf(second) + diamondOf(third);
        Map<String, Object> again = seasons.settleSeason(serverId, seasonId);
        assertEquals(Boolean.FALSE, again.get("settled"), "重复结算应当被识别为已结算: " + again);
        assertEquals(Boolean.TRUE, again.get("alreadySettled"));
        assertEquals(0, num(again.get("rewardedPlayers")), "重复结算不得再发奖: " + again);
        assertEquals(diamondAfterFirst, diamondOf(first) + diamondOf(second) + diamondOf(third),
                "重复结算后余额不得变化");
    }

    // ------------------------------------------------------------ 辅助

    /** 专用服：没有就建一个。 */
    private int testServerId() {
        List<Integer> ids = jdbc.queryForList("SELECT id FROM server WHERE name = ?", Integer.class, TEST_SERVER);
        if (!ids.isEmpty()) {
            return ids.get(0);
        }
        jdbc.update("INSERT INTO server (name, status, recommend, open_at, seq) VALUES (?, 0, 0, NOW(), 9999)",
                TEST_SERVER);
        return jdbc.queryForObject("SELECT id FROM server WHERE name = ? ORDER BY id DESC LIMIT 1",
                Integer.class, TEST_SERVER);
    }

    /**
     * 清空专用服里的擂台数据，并把该服所有玩家的缓存战力归零。
     *
     * <p>战力归零是必要的：{@code player.power} 是匹配用的缓存列，
     * 上一轮用例留下的玩家战力落在我的档内就会挤进候选对手列表，
     * 让「真人有几个」变成不确定的数。归零后只有本轮建的人会进列表。
     */
    private void resetArena(int serverId) {
        jdbc.update("DELETE FROM arena_battle WHERE server_id = ?", serverId);
        jdbc.update("DELETE FROM arena_defense WHERE server_id = ?", serverId);
        jdbc.update("DELETE FROM arena_record WHERE server_id = ?", serverId);
        jdbc.update("DELETE FROM arena_season WHERE server_id = ?", serverId);
        jdbc.update("UPDATE player SET power = 0 WHERE server_id = ?", serverId);
    }

    /** 手工摆一个赛季积分（结算测试要控制名次）。 */
    private void setScore(int serverId, int seasonId, long playerId, int score) {
        jdbc.update("INSERT INTO arena_record "
                        + "(player_id, server_id, season_id, score, wins, losses, daily_uses, period) "
                        + "VALUES (?, ?, ?, ?, 0, 0, 0, ?) "
                        + "ON DUPLICATE KEY UPDATE score = VALUES(score)",
                playerId, serverId, seasonId, score, com.game.wave1.Wave1Time.todayPeriod());
    }

    /** 走完登录 + 初始化 + 上阵 + 练级的玩家。 */
    private long newInitializedPlayer(int serverId, int cardLevel) {
        long playerId = newPlayer(serverId);
        init.init(playerId, "WARRIOR", "SHU");
        List<Object> slots = emptySlots();
        slots.set(4, FormationService.LORD_MARK);
        slots.set(0, cardUidOf(playerId));
        formation.save(playerId, MAIN, slots);
        // 练级：君主的等级取自链接卡，所以改一次两边都生效
        jdbc.update("UPDATE player_card SET level = ? WHERE player_id = ?", cardLevel, playerId);
        // 把战力刷进缓存列（匹配用 player.power）
        lineups.refreshPlayerPower(playerId);
        return playerId;
    }

    private long newPlayer(int serverId) {
        String phone = "13" + String.format("%09d", Math.floorMod(
                SEQ.incrementAndGet() * 1_000_003L + System.nanoTime(), 1_000_000_000L));
        Map<String, Object> r = auth.login(phone, serverId, false);
        return ((Number) r.get("playerId")).longValue();
    }

    private String tokenOf(long playerId) {
        String token = jdbc.queryForObject(
                "SELECT token FROM session WHERE player_id = ? ORDER BY created_at DESC, token DESC LIMIT 1",
                String.class, playerId);
        assertNotNull(token, "玩家应有有效会话");
        return token;
    }

    private long cardUidOf(long playerId) {
        List<Long> uids = jdbc.queryForList(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid",
                Long.class, playerId);
        assertEquals(1, uids.size(), "初始化后应只有 1 张卡");
        return uids.get(0);
    }

    /** 候选对手里的机器人签名（id + 战力），用来比「两次刷新是不是同一批」。 */
    private List<String> botSignature(Map<String, Object> data) {
        List<String> out = new ArrayList<>();
        for (Object o : (List<?>) data.get("opponents")) {
            Map<String, Object> row = map(o);
            if (Boolean.TRUE.equals(row.get("bot"))) {
                out.add(row.get("playerId") + "@" + row.get("power") + "#" + row.get("level"));
            }
        }
        return out;
    }

    private long silverOf(long playerId) {
        Long v = jdbc.queryForObject("SELECT silver FROM wallet WHERE player_id = ?", Long.class, playerId);
        return v == null ? 0L : v;
    }

    /** 钻石余额（赛季名次档发的是 diamond + coin）。 */
    private long diamondOf(long playerId) {
        Long v = jdbc.queryForObject("SELECT diamond FROM wallet WHERE player_id = ?", Long.class, playerId);
        return v == null ? 0L : v;
    }

    /** 某个 drop 里某 key 的总量（期望值从表里取，不写死在测试里）。 */
    private long amountOf(String key, int dropId) {
        long sum = 0;
        for (DropDef.Item it : sharedConfig.dropItems(dropId)) {
            if (key.equals(it.key())) {
                sum += it.count();
            }
        }
        return sum;
    }

    /** 擂台挑战记录行。 */
    private Map<String, Object> arenaBattle(String rid) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT battle_id, attacker_id, defender_id, server_id, season_id, result, score_delta "
                        + "FROM arena_battle WHERE battle_id = ?", "ARENA_" + rid);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /** 赛季档案行。 */
    private Map<String, Object> arenaRecord(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT player_id, server_id, season_id, score, wins, losses, daily_uses, period "
                        + "FROM arena_record WHERE player_id = ? ORDER BY season_id DESC LIMIT 1",
                playerId);
        assertTrue(!rows.isEmpty(), "应当有赛季档案行");
        return rows.get(0);
    }

    /**
     * 某场战斗的敌方单位快照（从落库的战报里读）。
     *
     * <p>读库而不是读响应：战报是客户端回放与复盘的事实来源。
     */
    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> enemyUnitsOf(long playerId, String rid) throws Exception {
        String text = jdbc.queryForObject(
                "SELECT report FROM battle_report WHERE battle_id = ? AND player_id = ?",
                String.class, "BR_" + rid, playerId);
        assertNotNull(text, "应当有战报落库");
        Map<String, Object> report = map(json.readValue(text, Map.class));
        List<Map<String, Object>> units = (List<Map<String, Object>>) report.get("units");
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> u : units) {
            if (num(u.get("side")) == 2) {
                out.add(u);
            }
        }
        return out;
    }

    private List<Object> emptySlots() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < GRID; i++) {
            slots.add(null);
        }
        return slots;
    }

    /** 造一个本次运行内唯一的 rid。 */
    private static String newRid(String prefix) {
        return prefix + "-" + java.util.UUID.randomUUID();
    }

    /** 打一次，返回解析后的响应体。 */
    private Map<String, Object> challenge(String token, String rid, long defenderId) throws Exception {
        String body = "{\"rid\":\"" + rid + "\",\"defenderId\":" + defenderId + "}";
        String text = mvc.perform(post("/api/arena/challenge")
                        .header("X-Auth-Token", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return map(json.readValue(text, Map.class));
    }

    /** GET 一个接口，返回解析后的响应体。 */
    private Map<String, Object> getJson(String token, String path) throws Exception {
        String text = mvc.perform(get(path).header("X-Auth-Token", token))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return map(json.readValue(text, Map.class));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object v) {
        return (Map<String, Object>) v;
    }

    /** 数值（long）。响应里的战力是 long，Integer 装不下时用这个。 */
    private static long num64(Object v) {
        if (v instanceof Number n) {
            return n.longValue();
        }
        if (v == null) {
            return 0L;
        }
        try {
            return Long.parseLong(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    private static int num(Object v) {
        if (v instanceof Number n) {
            return n.intValue();
        }
        if (v == null) {
            return 0;
        }
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    /**
     * 响应里的 rewards 行与 drop 项逐项比对。
     *
     * <p>不走 HTTP 时 count 是 Long、走了 HTTP 反序列化后是 Integer，按 key + longValue 比才是"发的对不对"。
     */
    private static void assertRewardRows(List<DropDef.Item> expected, Object actual, String message) {
        List<?> rows = (List<?>) actual;
        assertEquals(expected.size(), rows.size(), message + ": " + rows);
        for (int i = 0; i < expected.size(); i++) {
            Map<?, ?> r = (Map<?, ?>) rows.get(i);
            assertEquals(expected.get(i).key(), r.get("key"), message);
            assertEquals(expected.get(i).count(), ((Number) r.get("count")).longValue(), message);
        }
    }
}
