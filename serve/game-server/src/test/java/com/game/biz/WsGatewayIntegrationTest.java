package com.game.biz;

import battle.Battle.BattleChallengeRequest;
import battle.Battle.BattleChallengeResponse;
import battle.Battle.BattleReportV1;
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
import net.Auth.ProfileResponse;
import net.Auth.ServerListResponse;
import net.FrameOuterClass.Frame;
import net.Stage.StageListResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * WS 网关的集成测试（连真库 + 真 HTTP + 真 WS）。
 *
 * <p><b>验收链路</b>：登录 → 换票据 → 连 WS → 拉区服 / 档案 / 关卡 → 挑战 →
 * 拿到**可解析的 BattleReport**。
 *
 * <p><b>负向</b>（这几条是这套网关的护栏）：
 * <ol>
 *   <li>没有票据就握手 → 直接拒（连都连不上）；</li>
 *   <li>票据只能用一次 → 第二次握手被拒；</li>
 *   <li>configVersion 对不上 → 50010，不开打；</li>
 *   <li>重复 rid → 回放同一份结果，不重复扣体力；</li>
 *   <li>跨玩家同 rid → 各自生效，不串；</li>
 *   <li>会话被顶号 → 40101 + 推送 PUSH_SESSION_KICKED。</li>
 * </ol>
 */
@SpringBootTest(
        properties = {"game.config-dir=../../shared-config", "game.ws.enabled=true"},
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("db")
class WsGatewayIntegrationTest {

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

    // ---------------------------------------------------------------- 验收链路

    @Test
    @DisplayName("登录 → 票据 → WS：区服 / 档案 / 关卡 / 挑战，拿到可解析的战报")
    void fullWalkthroughOverWebSocket() throws Exception {
        Session s = newSession();
        String ticket = ticket(s.token);

        try (TestWs ws = connect(ticket)) {
            // 区服列表
            Frame servers = ws.request(WsCmd.SERVER_LIST, ByteString.EMPTY, rid());
            assertEquals(0, servers.getCode(), "区服列表应当成功");
            ServerListResponse list = ServerListResponse.parseFrom(servers.getBody());
            assertFalse(list.getServersList().isEmpty(), "至少要有一个区服");

            // 玩家档案
            Frame profileFrame = ws.request(WsCmd.PLAYER_PROFILE, ByteString.EMPTY, rid());
            assertEquals(0, profileFrame.getCode());
            ProfileResponse profile = ProfileResponse.parseFrom(profileFrame.getBody());
            assertEquals(s.playerId, profile.getPlayerId(), "档案必须是自己的");

            // 关卡列表
            Frame stages = ws.request(WsCmd.STAGE_LIST, ByteString.EMPTY, rid());
            assertEquals(0, stages.getCode());
            StageListResponse stageList = StageListResponse.parseFrom(stages.getBody());
            assertFalse(stageList.getStagesList().isEmpty(), "至少要有一关");
            int firstStage = stageList.getStages(0).getStageId();

            // 挑战：战报必须能解析出来
            BattleChallengeRequest request = BattleChallengeRequest.newBuilder()
                    .setStageId(firstStage)
                    .setConfigVersion(configVersion())
                    .build();
            Frame challenge = ws.request(WsCmd.BATTLE_CHALLENGE, request.toByteString(), rid());
            assertEquals(0, challenge.getCode(), "挑战应当成功");
            BattleChallengeResponse response = BattleChallengeResponse.parseFrom(challenge.getBody());
            assertEquals(firstStage, response.getStageId());
            assertNotNull(response.getReport(), "挑战必须带战报");
            BattleReportV1 report = response.getReport();
            assertFalse(report.getBattleId().isEmpty(), "战报要有 battleId");
            assertFalse(report.getChecksum().isEmpty(), "战报要有 checksum");
            assertFalse(report.getEventsList().isEmpty(), "战报要有事件流");
            assertFalse(report.getUnitsList().isEmpty(), "战报要有单位快照");
            // 阵营是字符串（WEI/SHU/WU/GOD/DEMON）：曾被按 int 映射成 0，
            // 客户端拿到的阵营色会全错——这条断言就是为它留的。
            for (battle.Battle.BattleUnitRow unit : report.getUnitsList()) {
                assertFalse(unit.getCamp().isEmpty(),
                        "战报单位的阵营不能为空（曾被 int 映射成 0）");
            }
        }
    }

    // ---------------------------------------------------------------- 负向

    @Test
    @DisplayName("没有票据就握手：直接被拒（连都连不上）")
    void handshakeWithoutTicketIsRejected() {
        assertThrows(Exception.class, () -> connectWithoutTicket(),
                "没有票据的握手必须失败");
    }

    @Test
    @DisplayName("票据只能用一次：第二次握手被拒")
    void ticketIsSingleUse() throws Exception {
        Session s = newSession();
        String ticket = ticket(s.token);
        try (TestWs ws = connect(ticket)) {
            ws.request(WsCmd.SERVER_LIST, ByteString.EMPTY, rid());
        }
        assertThrows(Exception.class, () -> connect(ticket),
                "同一张票据第二次用必须被拒");
    }

    @Test
    @DisplayName("configVersion 对不上：50010，不开打")
    void wrongConfigVersionIsRejected() throws Exception {
        Session s = newSession();
        try (TestWs ws = connect(ticket(s.token))) {
            BattleChallengeRequest request = BattleChallengeRequest.newBuilder()
                    .setStageId(101)
                    .setConfigVersion("0.0.1")
                    .build();
            Frame frame = ws.request(WsCmd.BATTLE_CHALLENGE, request.toByteString(), rid());
            assertEquals(ErrorCode.CONFIG_VERSION_MISMATCH.code(), frame.getCode(),
                    "数值表版本不一致必须被挡下来");
        }
    }

    @Test
    @DisplayName("重复 rid：回放同一份结果，体力只扣一次")
    void duplicateRidReplaysAndDoesNotDoubleCharge() throws Exception {
        Session s = newSession();
        String rid = "ws_dup_" + System.nanoTime();
        BattleChallengeRequest request = BattleChallengeRequest.newBuilder()
                .setStageId(101)
                .setConfigVersion(configVersion())
                .build();
        try (TestWs ws = connect(ticket(s.token))) {
            Frame first = ws.request(WsCmd.BATTLE_CHALLENGE, request.toByteString(), rid);
            assertEquals(0, first.getCode());
            BattleChallengeResponse a = BattleChallengeResponse.parseFrom(first.getBody());

            Frame second = ws.request(WsCmd.BATTLE_CHALLENGE, request.toByteString(), rid);
            assertEquals(0, second.getCode());
            BattleChallengeResponse b = BattleChallengeResponse.parseFrom(second.getBody());
            assertEquals(a.getReport().getChecksum(), b.getReport().getChecksum(),
                    "同一个 rid 必须回放同一份战报");
            assertEquals(a.getBalancesList(), b.getBalancesList(),
                    "重放不能重复结算：余额必须与第一次一样");
        }
    }

    @Test
    @DisplayName("跨玩家同 rid：各自生效，不串")
    void sameRidAcrossPlayersDoesNotReplay() throws Exception {
        Session a = newSession();
        Session b = newSession();
        String rid = "ws_cross_" + System.nanoTime();
        BattleChallengeRequest request = BattleChallengeRequest.newBuilder()
                .setStageId(101)
                .setConfigVersion(configVersion())
                .build();
        try (TestWs wsA = connect(ticket(a.token));
             TestWs wsB = connect(ticket(b.token))) {
            Frame frameA = wsA.request(WsCmd.BATTLE_CHALLENGE, request.toByteString(), rid);
            assertEquals(0, frameA.getCode());
            BattleChallengeResponse ra = BattleChallengeResponse.parseFrom(frameA.getBody());

            Frame frameB = wsB.request(WsCmd.BATTLE_CHALLENGE, request.toByteString(), rid);
            assertEquals(0, frameB.getCode());
            BattleChallengeResponse rb = BattleChallengeResponse.parseFrom(frameB.getBody());

            // 比 checksum 而不是比余额：两个新号钱包本来就一样，余额相同说明不了问题；
            // 但战斗种子跟 playerId 绑定，回放的话 checksum 会一模一样。
            assertNotEquals(ra.getReport().getChecksum(), rb.getReport().getChecksum(),
                    "B 不该拿到 A 的战斗结果（跨玩家回放）");
            // 键层面也要对：同一个 rid 在两个玩家下是两行
            Integer rows = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM idem_record WHERE rid = ?", Integer.class, rid);
            assertEquals(2, rows, "同一个 rid 应在两个玩家下各留一行");
        }
    }

    @Test
    @DisplayName("会话被顶号：40101 + 推送 PUSH_SESSION_KICKED")
    void kickedSessionIsRejectedAndPushed() throws Exception {
        Session s = newSession();
        try (TestWs ws = connect(ticket(s.token))) {
            // 同一账号在别处再登录一次 → 旧会话被顶号
            auth.login(s.phone, s.serverId, false);

            Frame frame = ws.request(WsCmd.SERVER_LIST, ByteString.EMPTY, rid());
            assertEquals(ErrorCode.SESSION_KICKED.code(), frame.getCode(),
                    "被顶号的会话必须被拒");

            Frame push = ws.nextPush(3);
            assertNotNull(push, "顶号必须推一条 PUSH_SESSION_KICKED");
            assertEquals(WsCmd.PUSH_SESSION_KICKED, push.getCmd());
        }
    }

    @Test
    @DisplayName("第二批迁移的 cmd：卡牌 / 招募 / 阵容 / 挂机 / 任务 / 引导都走得通")
    void migratedBusinessCmdsWorkOverWebSocket() throws Exception {
        Session s = newSession();
        try (TestWs ws = connect(ticket(s.token))) {
            // 卡牌列表
            Frame cards = ws.request(WsCmd.CARD_LIST, ByteString.EMPTY, rid());
            assertEquals(0, cards.getCode(), "卡牌列表应当成功");
            net.Card.CardListResponse cardList = net.Card.CardListResponse.parseFrom(cards.getBody());
            assertFalse(cardList.getCardsList().isEmpty(), "新号至少有一张初始卡");
            assertTrue(cardList.getCards(0).getRoleId() > 0, "卡牌要有 roleId");

            // 阵容（九宫格）
            Frame formation = ws.request(WsCmd.FORMATION_GET,
                    net.Formation.FormationLoadRequest.newBuilder().setType("MAIN").build().toByteString(),
                    rid());
            assertEquals(0, formation.getCode(), "阵容读取应当成功");
            net.Formation.FormationLoadResponse load = net.Formation.FormationLoadResponse.parseFrom(formation.getBody());
            assertEquals(9, load.getSlotsList().size(), "阵容是九宫格");

            // 引导状态
            Frame guide = ws.request(WsCmd.GUIDE_STATE, ByteString.EMPTY, rid());
            assertEquals(0, guide.getCode(), "引导状态应当成功");
            net.Guide.GuideStateResponse guideState = net.Guide.GuideStateResponse.parseFrom(guide.getBody());
            assertFalse(guideState.getFeaturesList().isEmpty(), "引导功能项不该是空的");

            // 主线任务
            Frame task = ws.request(WsCmd.TASK_MAIN, ByteString.EMPTY, rid());
            assertEquals(0, task.getCode(), "主线任务应当成功");
            net.Task.TaskMainResponse taskMain = net.Task.TaskMainResponse.parseFrom(task.getBody());
            assertFalse(taskMain.getAllDone(), "新号的主线不可能全领完");
            assertTrue(taskMain.getTaskId() > 0, "新号应有一条主线任务");
            assertTrue(taskMain.getGoal() > 0, "任务要有目标值");

            // 招募卡池
            Frame pools = ws.request(WsCmd.GACHA_POOLS, ByteString.EMPTY, rid());
            assertEquals(0, pools.getCode(), "卡池应当成功");
            net.Gacha.GachaPoolsResponse poolResp = net.Gacha.GachaPoolsResponse.parseFrom(pools.getBody());
            assertFalse(poolResp.getPoolsList().isEmpty(), "应当有卡池");

            // 挂机信息：新号还没通关第一关，挂机未开启（rate_stage_id = -1）
            Frame idle = ws.request(WsCmd.IDLE_INFO, ByteString.EMPTY, rid());
            assertEquals(0, idle.getCode(), "挂机信息应当成功");
            net.Idle.IdleInfoResponse idleInfo = net.Idle.IdleInfoResponse.parseFrom(idle.getBody());
            assertEquals(-1, idleInfo.getRateStageId(), "没通关第一关时挂机未开启");
            assertTrue(idleInfo.getMaxStamina() > 0, "体力上限不该是 0");
        }
    }

    @Test
    @DisplayName("档案的 accountId 必须来自 DB（曾被网关传 0 抹成 0）")
    void profileAccountIdComesFromDb() throws Exception {
        Session s = newSession();
        try (TestWs ws = connect(ticket(s.token))) {
            Frame frame = ws.request(WsCmd.PLAYER_PROFILE, ByteString.EMPTY, rid());
            assertEquals(0, frame.getCode());
            ProfileResponse profile = ProfileResponse.parseFrom(frame.getBody());
            assertTrue(profile.getAccountId() > 0, "accountId 不能是 0");
            assertEquals(s.playerId, profile.getPlayerId(), "档案必须是自己的");
        }
    }

    @Test
    @DisplayName("战报单位的技能数组不能丢（service 给的是 int[]，曾被丢成空数组）")
    void battleUnitsKeepSkillArray() throws Exception {
        Session s = newSession();
        try (TestWs ws = connect(ticket(s.token))) {
            BattleChallengeRequest request = BattleChallengeRequest.newBuilder()
                    .setStageId(101)
                    .setConfigVersion(configVersion())
                    .build();
            Frame frame = ws.request(WsCmd.BATTLE_CHALLENGE, request.toByteString(), rid());
            assertEquals(0, frame.getCode());
            BattleReportV1 report = BattleChallengeResponse.parseFrom(frame.getBody()).getReport();
            assertFalse(report.getUnitsList().isEmpty());
            boolean anySkill = false;
            for (battle.Battle.BattleUnitRow unit : report.getUnitsList()) {
                anySkill |= !unit.getSkillsList().isEmpty();
            }
            assertTrue(anySkill, "战报单位的技能数组不能是空的");
        }
    }

    @Test
    @DisplayName("第三批：埋点 / 背包 / 流水 / 卡包 / 君主都走得通")
    void playerSideCmdsWorkOverWebSocket() throws Exception {
        Session s = newSession();
        try (TestWs ws = connect(ticket(s.token))) {
            // 埋点
            net.Player.TrackRequest track = net.Player.TrackRequest.newBuilder()
                    .setClientVersion("0.15.0")
                    .addEvents(net.Player.TrackEvent.newBuilder()
                            .setName("ws_probe")
                            .setPayload("{}")
                            .build())
                    .build();
            Frame t = ws.request(WsCmd.TRACK, track.toByteString(), rid());
            assertEquals(0, t.getCode(), "埋点应当成功");

            // 背包
            Frame bag = ws.request(WsCmd.BAG_QUERY, ByteString.EMPTY, rid());
            assertEquals(0, bag.getCode(), "背包应当成功");
            net.Player.BagQueryResponse bagResp = net.Player.BagQueryResponse.parseFrom(bag.getBody());
            assertTrue(bagResp.getWallet().getSilver() > 0, "新号有初始银两");

            // 资产流水（建号时的初始发放会留一条）
            net.Player.AssetLogRequest logReq = net.Player.AssetLogRequest.newBuilder()
                    .setItemKey("silver")
                    .setLimit(10)
                    .build();
            Frame log = ws.request(WsCmd.ASSET_LOG, logReq.toByteString(), rid());
            assertEquals(0, log.getCode(), "资产流水应当成功");
            net.Player.AssetLogResponse logResp = net.Player.AssetLogResponse.parseFrom(log.getBody());
            assertFalse(logResp.getRowsList().isEmpty(), "初始发放应当留有流水");

            // 卡包
            Frame cards = ws.request(WsCmd.PLAYER_CARDS, ByteString.EMPTY, rid());
            assertEquals(0, cards.getCode(), "卡包应当成功");
            assertFalse(net.Player.PlayerCardsResponse.parseFrom(cards.getBody()).getCardsList().isEmpty(),
                    "新号至少有初始卡");

            // 君主
            Frame lord = ws.request(WsCmd.PLAYER_LORD, ByteString.EMPTY, rid());
            assertEquals(0, lord.getCode(), "君主应当成功");
            net.Player.PlayerLordResponse lordResp = net.Player.PlayerLordResponse.parseFrom(lord.getBody());
            assertTrue(lordResp.getLinkedCardUid() > 0, "新号已有君主");
            assertTrue(lordResp.getLinkedLevel() > 0, "君主等级应当带出来");
        }
    }

    @Test
    @DisplayName("引导的 pending 要还原成那一条引导（服务层给的是 guideId，proto 里是数组）")
    void guidePendingIsRestoredAsFeature() throws Exception {
        Session s = newSession();
        try (TestWs ws = connect(ticket(s.token))) {
            Frame frame = ws.request(WsCmd.GUIDE_STATE, ByteString.EMPTY, rid());
            assertEquals(0, frame.getCode());
            net.Guide.GuideStateResponse state = net.Guide.GuideStateResponse.parseFrom(frame.getBody());
            assertFalse(state.getFeaturesList().isEmpty(), "引导功能项不该是空的");
            assertEquals(1, state.getPendingList().size(), "新号应当有一条待弹的引导");
            assertEquals(state.getFeatures(0).getGuideId(), state.getPending(0).getGuideId(),
                    "pending 必须是 features 里的那一条");
        }
    }

    @Test
    @DisplayName("存阵容：proto 的空位要还原成 null（存成空串会在读阵容时多出空位）")
    void formationEmptySlotsStayNull() throws Exception {
        Session s = newSession();
        Long cardUid = jdbc.queryForObject(
                "SELECT card_uid FROM player_card WHERE player_id = ? ORDER BY card_uid LIMIT 1",
                Long.class, s.playerId);
        assertNotNull(cardUid, "新号至少有一张卡");
        try (TestWs ws = connect(ticket(s.token))) {
            List<String> slots = new ArrayList<>();
            for (int i = 0; i < 9; i++) {
                slots.add("");
            }
            slots.set(1, String.valueOf(cardUid));
            slots.set(4, "LORD");
            net.Formation.FormationSaveRequest req = net.Formation.FormationSaveRequest.newBuilder()
                    .setType("MAIN")
                    .addAllSlots(slots)
                    .setRid(rid())
                    .build();
            Frame frame = ws.request(WsCmd.FORMATION_SAVE, req.toByteString(), rid());
            assertEquals(0, frame.getCode(), "保存阵容应当成功");

            String json = jdbc.queryForObject(
                    "SELECT slots_json FROM formation WHERE player_id = ? AND type = 'MAIN'",
                    String.class, s.playerId);
            assertNotNull(json, "阵容应当落库");
            assertTrue(json.contains("null"), "空位必须存成 null 而不是空串：" + json);
        }
    }

    // ---------------------------------------------------------------- 辅助

    /** 一个测试会话（登录 + 建号 + 布阵）。 */
    private static final class Session {
        final String phone;
        final long serverId;
        final String token;
        final long playerId;

        Session(String phone, long serverId, String token, long playerId) {
            this.phone = phone;
            this.serverId = serverId;
            this.token = token;
            this.playerId = playerId;
        }
    }

    private Session newSession() {
        String phone = "18" + String.format("%09d",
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

        return new Session(phone, server, token, playerId);
    }

    /** 走 HTTPS 接口换票据（顺带验证 REST 侧那条路是通的）。 */
    @SuppressWarnings("unchecked")
    private String ticket(String token) {
        // 注意：postForObject 的变参是 **URI 模板变量**，不是请求头——
        // 头要用 exchange + HttpEntity 带过去，否则服务端根本收不到 token。
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Auth-Token", token);
        HttpEntity<Void> entity = new HttpEntity<>(headers);
        java.util.Map<String, Object> resp = rest.exchange(
                "/api/ws/ticket", HttpMethod.POST, entity, java.util.Map.class).getBody();
        assertNotNull(resp, "票据接口要有响应");
        assertEquals(0, ((Number) resp.get("code")).intValue(), "换票据应当成功");
        Map<String, Object> data = (Map<String, Object>) resp.get("data");
        assertNotNull(data);
        String ticket = (String) data.get("ticket");
        assertNotNull(ticket, "响应里要有票据");
        assertTrue(((Number) data.get("expiresIn")).longValue() > 0, "票据要有有效期");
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

    private TestWs connectWithoutTicket() throws Exception {
        TestWs ws = new TestWs();
        HttpClient client = HttpClient.newHttpClient();
        client.newWebSocketBuilder()
                .subprotocols("sanguo-v1")
                .connectTimeout(Duration.ofSeconds(5))
                .buildAsync(URI.create("ws://localhost:" + port + "/ws"), ws)
                .get(10, TimeUnit.SECONDS);
        return ws;
    }

    private String configVersion() {
        return config.configVersion();
    }

    private static String rid() {
        return "ws_test_" + System.nanoTime() + "_" + RID_SEQ.incrementAndGet();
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

        Frame nextPush(long timeoutSeconds) throws Exception {
            return pushes.poll(timeoutSeconds, TimeUnit.SECONDS);
        }

        @Override
        public void close() {
            if (socket != null) {
                socket.sendClose(WebSocket.NORMAL_CLOSURE, "bye");
            }
        }
    }
}
