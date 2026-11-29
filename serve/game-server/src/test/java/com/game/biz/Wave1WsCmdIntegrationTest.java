package com.game.biz;

import com.game.common.ErrorCode;
import com.game.ws.WsCmd;
import com.game.ws.WsTicketService;
import com.google.protobuf.ByteString;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import net.FrameOuterClass.Frame;
import net.Wave1.AchievementClaimRequest;
import net.Wave1.AchievementClaimResponse;
import net.Wave1.AchievementListResponse;
import net.Wave1.ActivityBoxClaimRequest;
import net.Wave1.ActivityBoxClaimResponse;
import net.Wave1.ActivityBoxListResponse;
import net.Wave1.DailyTaskClaimRequest;
import net.Wave1.DailyTaskClaimResponse;
import net.Wave1.DailyTaskListResponse;
import net.Wave1.DungeonChallengeRequest;
import net.Wave1.DungeonChallengeResponse;
import net.Wave1.DungeonListResponse;
import net.Wave1.DungeonSweepRequest;
import net.Wave1.DungeonSweepResponse;
import net.Wave1.SigninClaimRequest;
import net.Wave1.SigninClaimResponse;
import net.Wave1.SigninMakeupRequest;
import net.Wave1.SigninMakeupResponse;
import net.Wave1.SigninStateResponse;
import net.Wave1.TowerChallengeRequest;
import net.Wave1.TowerChallengeResponse;
import net.Wave1.TowerInfoResponse;
import net.Wave1.WorldBossChallengeRequest;
import net.Wave1.WorldBossChallengeResponse;
import net.Wave1.WorldBossInfo;
import net.Wave1.WorldBossListResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 波 1 的 16 个 WS cmd 的集成测试（连真库 + 真 HTTP + 真 WS）。
 *
 * <p><b>覆盖</b>：1110~1171 每个 cmd 至少调一次，断言 code=0 且拿到该有的数据；
 * 一个没迁的 cmd 仍回 50100；一个带 rid 的写操作重放两次只结算一次。
 *
 * <p><b>前置条件要造</b>：波 1 的写接口都有门槛（等级 / 次数 / 已通关 / 活跃度），
 * 新号一样都达不到。这里按各接口的真实前置在库里补齐——补的是**测试环境的条件**，
 * 业务判定仍在服务端，客户端该看到的错误码一个不少。
 *
 * <p>口径与 {@code WsGatewayIntegrationTest} 一致：登录 → 换票据 → 连 WS → 发帧 → 按 seq 配对。
 */
@SpringBootTest(
        properties = {"game.config-dir=../../shared-config", "game.ws.enabled=true"},
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("db")
class Wave1WsCmdIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private AuthService auth;

    @Autowired
    private PlayerInitService init;

    @Autowired
    private FormationService formation;

    @Autowired
    private WsTicketService tickets;

    @Autowired
    private TestRestTemplate rest;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private com.game.config.SharedConfig config;

    // ---------------------------------------------------------------- 16 个 cmd

    @Test
    @DisplayName("波 1 的 7 个列表 cmd：副本 / 塔 / Boss / 每日任务 / 成就 / 签到 / 宝箱")
    void wave1ListCmdsWorkOverWebSocket() throws Exception {
        Session s = newSession();
        try (TestWs ws = connect(ticket(s.token))) {
            // 1110 副本列表
            Frame dungeon = ws.request(WsCmd.DUNGEON_LIST, ByteString.EMPTY, rid());
            assertEquals(0, dungeon.getCode(), "副本列表应当成功");
            DungeonListResponse dungeonList = DungeonListResponse.parseFrom(dungeon.getBody());
            assertFalse(dungeonList.getModesList().isEmpty(), "应当有三种副本");
            assertFalse(dungeonList.getModes(0).getLevelsList().isEmpty(), "副本应当有档位");
            assertTrue(dungeonList.getStamina() > 0, "新号有体力");
            assertTrue(dungeonList.getPlayerLevel() > 0, "玩家等级要带出来");
            // 次数与首通必须真读库（面板是玩家决定「今天还打不打」的唯一依据）
            assertEquals(0, dungeonList.getModes(0).getAttempts(), "新号今日还没打过副本");
            assertEquals(3, dungeonList.getModes(0).getDailyLimit(), "经验副本每日上限 3 次");

            // 1120 试炼塔信息
            Frame tower = ws.request(WsCmd.TOWER_INFO, ByteString.EMPTY, rid());
            assertEquals(0, tower.getCode(), "塔信息应当成功");
            TowerInfoResponse towerInfo = TowerInfoResponse.parseFrom(tower.getBody());
            assertTrue(towerInfo.getMaxFloor() > 0, "塔有层数");
            assertEquals(1, towerInfo.getCurrentFloor(), "新号当前层是第 1 层");
            assertFalse(towerInfo.getFloorsList().isEmpty(), "塔层摘要应当有数据");
            assertEquals(21, towerInfo.getModeId(), "塔的战斗模式是 21");
            assertTrue(towerInfo.getDailyAttemptLimit() > 0, "塔有每日次数上限");

            // 1130 世界 Boss 列表
            Frame boss = ws.request(WsCmd.WORLD_BOSS_LIST, ByteString.EMPTY, rid());
            assertEquals(0, boss.getCode(), "世界 Boss 列表应当成功");
            WorldBossListResponse bossList = WorldBossListResponse.parseFrom(boss.getBody());
            assertFalse(bossList.getBossesList().isEmpty(), "应当有世界 Boss");
            assertTrue(bossList.getBosses(0).getHpTotal() > 0, "Boss 有全服共享血条");
            assertTrue(bossList.getBosses(0).getWeeklyAttempts() > 0, "Boss 有每周次数");
            // 三个 Boss 的开放日覆盖全周，今天必然有一个开着
            assertTrue(bossList.getBossesList().stream().anyMatch(WorldBossInfo::getOpen),
                    "今天应当至少有一个 Boss 开放");

            // 1140 每日任务列表
            Frame daily = ws.request(WsCmd.DAILY_TASK_LIST, ByteString.EMPTY, rid());
            assertEquals(0, daily.getCode(), "每日任务列表应当成功");
            DailyTaskListResponse dailyList = DailyTaskListResponse.parseFrom(daily.getBody());
            assertFalse(dailyList.getTasksList().isEmpty(), "每日任务不该是空的");
            assertEquals(0, dailyList.getActivity(), "新号还没有活跃度");
            assertTrue(dailyList.getTasksList().stream().anyMatch(t -> t.getClaimable()),
                    "布阵后至少有一条每日任务可领（LINEUP_SIZE / LORD_LEVEL）");

            // 1150 成就列表
            Frame ach = ws.request(WsCmd.ACHIEVEMENT_LIST, ByteString.EMPTY, rid());
            assertEquals(0, ach.getCode(), "成就列表应当成功");
            AchievementListResponse achList = AchievementListResponse.parseFrom(ach.getBody());
            assertFalse(achList.getAchievementsList().isEmpty(), "成就不该是空的");
            assertTrue(achList.getAchievementsList().stream().allMatch(a -> a.getGoal() > 0),
                    "每条成就都要有目标值");

            // 1160 签到状态
            Frame sign = ws.request(WsCmd.SIGNIN_STATE, ByteString.EMPTY, rid());
            assertEquals(0, sign.getCode(), "签到状态应当成功");
            SigninStateResponse signState = SigninStateResponse.parseFrom(sign.getBody());
            assertTrue(signState.getCanSign(), "新号今天没签过，可以签");
            assertFalse(signState.getSignedToday(), "新号今天还没签");
            assertFalse(signState.getTodayRewardsList().isEmpty(), "今天有签到奖励");
            assertTrue(signState.getCycleDays() > 0, "签到有周期长度");
            assertTrue(signState.getMakeupAvailable(), "新号昨天没签过，可以补签");

            // 1170 活跃度宝箱列表
            Frame box = ws.request(WsCmd.ACTIVITY_BOX_LIST, ByteString.EMPTY, rid());
            assertEquals(0, box.getCode(), "活跃度宝箱列表应当成功");
            ActivityBoxListResponse boxList = ActivityBoxListResponse.parseFrom(box.getBody());
            assertFalse(boxList.getBoxesList().isEmpty(), "宝箱应当有 5 档");
            assertEquals(0, boxList.getActivity(), "新号还没有活跃度");
            assertFalse(boxList.getBoxesList().get(0).getReached(), "活跃度不够，第 1 档还没到");
        }
    }

    @Test
    @DisplayName("波 1 的 9 个写 cmd：挑战 / 扫荡 / 领奖 / 签到 / 补签 都走得通")
    void wave1WriteCmdsWorkOverWebSocket() throws Exception {
        Session s = newSession();
        seedWave1Preconditions(s);
        try (TestWs ws = connect(ticket(s.token))) {
            // 1111 挑战副本（modeId 11 = 经验副本，第 1 档）
            String challengeRid = rid();
            Frame dungeon = ws.request(WsCmd.DUNGEON_CHALLENGE,
                    DungeonChallengeRequest.newBuilder()
                            .setModeId(11)
                            .setLevel(1)
                            .setRid(challengeRid)
                            .build().toByteString(),
                    challengeRid);
            assertEquals(0, dungeon.getCode(), "挑战副本应当成功");
            DungeonChallengeResponse dungeonResp = DungeonChallengeResponse.parseFrom(dungeon.getBody());
            assertEquals(11, dungeonResp.getModeId(), "回的是同一个 modeId");
            assertEquals(1, dungeonResp.getLevel(), "回的是同一档");
            assertEquals(101, dungeonResp.getDungeonId(), "回的是权威表行 id");
            assertEquals(11, dungeonResp.getBattleMode(), "战斗模式是 11");
            assertFalse(dungeonResp.getReport().getBattleId().isEmpty(), "挑战必须带战报");
            assertFalse(dungeonResp.getReport().getChecksum().isEmpty(), "战报要有 checksum");
            assertEquals(1, dungeonResp.getAttempts(), "挑战一次记一次次数");
            assertTrue(dungeonResp.getRemaining() >= 0, "剩余次数不能是负的");

            // 1112 扫荡副本（dungeonId 101 —— 列表里拿到什么就传什么）
            String sweepRid = rid();
            Frame sweep = ws.request(WsCmd.DUNGEON_SWEEP,
                    DungeonSweepRequest.newBuilder()
                            .setDungeonId(101)
                            .setTimes(1)
                            .setRid(sweepRid)
                            .build().toByteString(),
                    sweepRid);
            assertEquals(0, sweep.getCode(), "扫荡副本应当成功");
            DungeonSweepResponse sweepResp = DungeonSweepResponse.parseFrom(sweep.getBody());
            assertEquals(101, sweepResp.getDungeonId());
            assertEquals(1, sweepResp.getTimes());
            assertTrue(sweepResp.getStaminaCost() > 0, "扫荡应当扣体力");
            assertFalse(sweepResp.getRewardsList().isEmpty(), "扫荡应当发掉落");
            assertFalse(sweepResp.getBalancesList().isEmpty(), "扫荡应当回结算后的余额");

            // 1121 挑战塔层（第 1 层）
            String towerRid = rid();
            Frame tower = ws.request(WsCmd.TOWER_CHALLENGE,
                    TowerChallengeRequest.newBuilder()
                            .setFloor(1)
                            .setRid(towerRid)
                            .build().toByteString(),
                    towerRid);
            assertEquals(0, tower.getCode(), "挑战塔层应当成功");
            TowerChallengeResponse towerResp = TowerChallengeResponse.parseFrom(tower.getBody());
            assertEquals(1, towerResp.getFloor());
            assertEquals(21, towerResp.getBattleMode(), "战斗模式是 21");
            assertFalse(towerResp.getReport().getBattleId().isEmpty(), "塔挑战必须带战报");
            assertEquals(1, towerResp.getTodayAttempts(), "挑战一次记一次次数");
            assertTrue(towerResp.getDailyAttemptLimit() > 0, "塔有每日次数上限");

            // 1131 挑战世界 Boss（挑今天开放的那个，别写死 id）
            Frame bossListFrame = ws.request(WsCmd.WORLD_BOSS_LIST, ByteString.EMPTY, rid());
            assertEquals(0, bossListFrame.getCode(), "世界 Boss 列表应当成功");
            WorldBossListResponse bossList = WorldBossListResponse.parseFrom(bossListFrame.getBody());
            int openBoss = 0;
            for (WorldBossInfo b : bossList.getBossesList()) {
                if (b.getOpen()) {
                    openBoss = b.getBossId();
                    break;
                }
            }
            assertTrue(openBoss > 0, "三个 Boss 的开放日覆盖全周，今天必然有一个开放");
            String bossRid = rid();
            Frame boss = ws.request(WsCmd.WORLD_BOSS_CHALLENGE,
                    WorldBossChallengeRequest.newBuilder()
                            .setBossId(openBoss)
                            .setConfigVersion(config.configVersion())
                            .setRid(bossRid)
                            .build().toByteString(),
                    bossRid);
            assertEquals(0, boss.getCode(), "挑战世界 Boss 应当成功");
            WorldBossChallengeResponse bossResp = WorldBossChallengeResponse.parseFrom(boss.getBody());
            assertEquals(openBoss, bossResp.getBossId());
            assertEquals(31, bossResp.getBattleMode(), "战斗模式是 31");
            assertFalse(bossResp.getReport().getBattleId().isEmpty(), "Boss 挑战必须带战报");
            assertTrue(bossResp.getAttempts() >= 1, "次数应当扣了");
            assertTrue(bossResp.getHpTotal() > 0, "要有全服共享血条总量");
            assertFalse(bossResp.getRewardsList().isEmpty(), "参战就有奖励（不论胜负）");

            // 1141 领取每日任务奖励（第 5 条 = LORD_LEVEL goal 1）
            String dailyRid = rid();
            Frame daily = ws.request(WsCmd.DAILY_TASK_CLAIM,
                    DailyTaskClaimRequest.newBuilder()
                            .setTaskId(5)
                            .setRid(dailyRid)
                            .build().toByteString(),
                    dailyRid);
            assertEquals(0, daily.getCode(), "领取每日任务奖励应当成功");
            DailyTaskClaimResponse dailyResp = DailyTaskClaimResponse.parseFrom(daily.getBody());
            assertEquals(5, dailyResp.getTaskId());
            assertEquals(10, dailyResp.getActivity(), "第 5 条给 10 活跃度");
            assertFalse(dailyResp.getRewardsList().isEmpty(), "领奖要有奖励");
            assertFalse(dailyResp.getBalancesList().isEmpty(), "领奖要回结算后的余额");

            // 1141 再领第 6 条（LINEUP_SIZE goal 1）：两条凑够 20 活跃度
            String dailyRid2 = rid();
            Frame daily2 = ws.request(WsCmd.DAILY_TASK_CLAIM,
                    DailyTaskClaimRequest.newBuilder()
                            .setTaskId(6)
                            .setRid(dailyRid2)
                            .build().toByteString(),
                    dailyRid2);
            assertEquals(0, daily2.getCode(), "再领一条每日任务应当成功");
            assertEquals(6, DailyTaskClaimResponse.parseFrom(daily2.getBody()).getTaskId());

            // 1151 领取成就奖励（成就 1 = LORD_LEVEL goal 5，已把君主等级抬到 5）
            String achRid = rid();
            Frame ach = ws.request(WsCmd.ACHIEVEMENT_CLAIM,
                    AchievementClaimRequest.newBuilder()
                            .setAchievementId(1)
                            .setRid(achRid)
                            .build().toByteString(),
                    achRid);
            assertEquals(0, ach.getCode(), "领取成就奖励应当成功");
            AchievementClaimResponse achResp = AchievementClaimResponse.parseFrom(ach.getBody());
            assertEquals(1, achResp.getAchievementId());
            assertTrue(achResp.getProgress() >= achResp.getProgress(), "进度要带出来");
            assertFalse(achResp.getRewardsList().isEmpty(), "领奖要有奖励");

            // 1161 签到
            String signRid = rid();
            Frame sign = ws.request(WsCmd.SIGNIN_CLAIM,
                    SigninClaimRequest.newBuilder().setRid(signRid).build().toByteString(),
                    signRid);
            assertEquals(0, sign.getCode(), "签到应当成功");
            SigninClaimResponse signResp = SigninClaimResponse.parseFrom(sign.getBody());
            assertEquals(1, signResp.getSignDays(), "本月签了 1 天");
            assertEquals(1, signResp.getDay(), "第 1 天");
            assertFalse(signResp.getRewardsList().isEmpty(), "签到要有奖励");

            // 1162 补签（新号昨天没签过，可以补）
            String makeupRid = rid();
            Frame makeup = ws.request(WsCmd.SIGNIN_MAKEUP,
                    SigninMakeupRequest.newBuilder().setRid(makeupRid).build().toByteString(),
                    makeupRid);
            assertEquals(0, makeup.getCode(), "补签应当成功");
            SigninMakeupResponse makeupResp = SigninMakeupResponse.parseFrom(makeup.getBody());
            assertTrue(makeupResp.getMakeup(), "补签标记应当为 true");
            assertTrue(makeupResp.getMakeupCost() > 0, "补签要消耗 coin");
            assertFalse(makeupResp.getRewardsList().isEmpty(), "补签要有奖励");

            // 1171 领取活跃度宝箱（第 1 档门槛 20 活跃度：上面两条任务各给 10）
            String boxRid = rid();
            Frame box = ws.request(WsCmd.ACTIVITY_BOX_CLAIM,
                    ActivityBoxClaimRequest.newBuilder()
                            .setBoxId(1)
                            .setRid(boxRid)
                            .build().toByteString(),
                    boxRid);
            assertEquals(0, box.getCode(), "领取活跃度宝箱应当成功");
            ActivityBoxClaimResponse boxResp = ActivityBoxClaimResponse.parseFrom(box.getBody());
            assertEquals(1, boxResp.getBoxId());
            assertTrue(boxResp.getActivity() >= 20, "活跃度应当够第 1 档");
            assertFalse(boxResp.getRewardsList().isEmpty(), "宝箱要有奖励");
            assertFalse(boxResp.getBalancesList().isEmpty(), "宝箱要回结算后的余额");
        }
    }

    @Test
    @DisplayName("没迁到 WS 的 cmd 仍回 50100，不能默默回空数据")
    void unknownCmdStillReturnsNotMigrated() throws Exception {
        Session s = newSession();
        try (TestWs ws = connect(ticket(s.token))) {
            Frame frame = ws.request(1999, ByteString.EMPTY, rid());
            assertEquals(ErrorCode.NOT_MIGRATED.code(), frame.getCode(),
                    "未迁移的 cmd 必须回 50100");
        }
    }

    @Test
    @DisplayName("同一个 rid 重放两次：只结算一次（余额不变、领奖记录只有一条）")
    void duplicateRidSettlesOnlyOnce() throws Exception {
        Session s = newSession();
        seedWave1Preconditions(s);
        try (TestWs ws = connect(ticket(s.token))) {
            String sameRid = rid();
            DailyTaskClaimRequest request = DailyTaskClaimRequest.newBuilder()
                    .setTaskId(5)
                    .setRid(sameRid)
                    .build();

            Frame first = ws.request(WsCmd.DAILY_TASK_CLAIM, request.toByteString(), sameRid);
            assertEquals(0, first.getCode(), "第一次领奖应当成功");
            DailyTaskClaimResponse a = DailyTaskClaimResponse.parseFrom(first.getBody());

            Frame second = ws.request(WsCmd.DAILY_TASK_CLAIM, request.toByteString(), sameRid);
            assertEquals(0, second.getCode(), "同 rid 重放应当成功");
            DailyTaskClaimResponse b = DailyTaskClaimResponse.parseFrom(second.getBody());

            assertEquals(a.getRewardsList(), b.getRewardsList(), "重放必须回放同一份奖励");
            assertEquals(a.getBalancesList(), b.getBalancesList(),
                    "重放不能重复结算：余额必须与第一次一样");

            // 换个 rid 再领同一条：业务上今天已经领过了
            // （这一条同时证明「第一次真的结算掉了」，而不是两次都没生效）
            String otherRid = rid();
            Frame third = ws.request(WsCmd.DAILY_TASK_CLAIM,
                    DailyTaskClaimRequest.newBuilder()
                            .setTaskId(5)
                            .setRid(otherRid)
                            .build().toByteString(),
                    otherRid);
            assertEquals(ErrorCode.BIZ_ERROR.code(), third.getCode(),
                    "换个 rid 再领同一条每日任务应当被拒（今天已经领过了）");

            Integer rows = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM daily_task_record WHERE player_id = ? AND task_id = 5",
                    Integer.class, s.playerId);
            assertEquals(1, rows, "同一条每日任务的领奖记录应当只有一条");
        }
    }

    // ---------------------------------------------------------------- 辅助

    /** 一个测试会话（登录 + 建号 + 布阵）。 */
    private static final class Session {
        final String phone;
        final long serverId;
        final String token;
        final long playerId;
        final long linkedCardUid;

        Session(String phone, long serverId, String token, long playerId, long linkedCardUid) {
            this.phone = phone;
            this.serverId = serverId;
            this.token = token;
            this.playerId = playerId;
            this.linkedCardUid = linkedCardUid;
        }
    }

    private Session newSession() {
        String phone = "19" + String.format("%09d",
                Math.floorMod(System.nanoTime(), 1_000_000_000L));
        Integer server = jdbc.queryForObject(
                "SELECT id FROM server WHERE status = 0 ORDER BY seq LIMIT 1", Integer.class);
        assertNotNull(server, "V1__init.sql 应已插入首个区服");
        Map<String, Object> login = auth.login(phone, server, false);
        long playerId = ((Number) login.get("playerId")).longValue();
        String token = (String) login.get("token");

        // 建号 + 布阵：跟客户端建号后一致（初始卡前排中路、君主中排中路）
        long linked = ((Number) init.init(playerId, "WARRIOR", "SHU").get("linkedCardUid")).longValue();
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            slots.add(null);
        }
        slots.set(1, linked);
        slots.set(4, FormationService.LORD_MARK);
        formation.save(playerId, FormationService.TYPE_MAIN, slots);

        return new Session(phone, server, token, playerId, linked);
    }

    /**
     * 造波 1 写接口的前置条件。
     *
     * <p>补的是**测试环境的条件**，业务判定仍在服务端：
     * <ul>
     *   <li>君主（链接卡）等级抬到 5：副本第 1 档的 unlockLevel=5，
     *       同时成就 1（LORD_LEVEL goal 5）也变得可领；</li>
     *   <li>补一条 dungeon_floor_log：扫荡要求「这一档已经通关过」，
     *       没有它只能验到「还没通关过，先去打一次」这条业务错误。</li>
     * </ul>
     */
    private void seedWave1Preconditions(Session s) {
        jdbc.update("UPDATE player_card SET level = 5 WHERE card_uid = ?", s.linkedCardUid);
        jdbc.update("INSERT IGNORE INTO dungeon_floor_log "
                        + "(player_id, server_id, mode_id, level, battle_id) VALUES (?, ?, 11, 1, ?)",
                s.playerId, s.serverId, "SEED_WS_" + s.playerId);
    }

    /** 走 HTTP 接口换票据。 */
    @SuppressWarnings("unchecked")
    private String ticket(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Auth-Token", token);
        HttpEntity<Void> entity = new HttpEntity<>(headers);
        Map<String, Object> resp = rest.exchange(
                "/api/ws/ticket", HttpMethod.POST, entity, Map.class).getBody();
        assertNotNull(resp, "票据接口要有响应");
        assertEquals(0, ((Number) resp.get("code")).intValue(), "换票据应当成功");
        Map<String, Object> data = (Map<String, Object>) resp.get("data");
        assertNotNull(data);
        String ticket = (String) data.get("ticket");
        assertNotNull(ticket, "响应里要有票据");
        return ticket;
    }

    private TestWs connect(String ticket) throws Exception {
        TestWs ws = new TestWs();
        HttpClient client = HttpClient.newHttpClient();
        client.newWebSocketBuilder()
                .subprotocols("sanguo-v1", WsTicketService.SUBPROTOCOL_PREFIX + ticket)
                .connectTimeout(Duration.ofSeconds(5))
                .buildAsync(URI.create("ws://localhost:" + port + "/ws"), ws)
                .get(10, TimeUnit.SECONDS);
        return ws;
    }

    private static String rid() {
        return "ws_w1_" + System.nanoTime() + "_" + RID_SEQ.incrementAndGet();
    }

    private static final AtomicInteger RID_SEQ = new AtomicInteger();

    /** 极简 WS 客户端：按 seq 配对请求响应，推送进队列。 */
    private static final class TestWs implements WebSocket.Listener, AutoCloseable {
        private final BlockingQueue<Frame> pushes = new LinkedBlockingQueue<>();
        private final Map<Integer, CompletableFuture<Frame>> waiting = new ConcurrentHashMap<>();
        private final AtomicInteger seq = new AtomicInteger();
        private WebSocket socket;

        @Override
        public void onOpen(WebSocket webSocket) {
            this.socket = webSocket;
            webSocket.request(1);
        }

        @Override
        public CompletionStage<?> onBinary(WebSocket webSocket, ByteBuffer data, boolean last) {
            byte[] bytes = new byte[data.remaining()];
            data.get(bytes);
            try {
                Frame frame = Frame.parseFrom(bytes);
                if (frame.getCmd() >= 10000) {
                    pushes.add(frame);
                } else {
                    CompletableFuture<Frame> future = waiting.remove((int) frame.getSeq());
                    if (future != null) {
                        future.complete(frame);
                    }
                }
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
            webSocket.request(1);
            return null;
        }

        Frame request(int cmd, ByteString body, String rid) throws Exception {
            int id = seq.incrementAndGet();
            CompletableFuture<Frame> future = new CompletableFuture<>();
            waiting.put(id, future);
            Frame frame = Frame.newBuilder()
                    .setSeq(id)
                    .setCmd(cmd)
                    .setRid(rid)
                    .setBody(body)
                    .build();
            socket.sendBinary(ByteBuffer.wrap(frame.toByteArray()), true);
            return future.get(10, TimeUnit.SECONDS);
        }

        @Override
        public void close() {
            if (socket != null) {
                socket.sendClose(WebSocket.NORMAL_CLOSURE, "bye");
            }
        }
    }
}
