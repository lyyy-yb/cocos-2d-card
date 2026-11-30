package com.game.ws;

import battle.Battle.BattleChallengeRequest;
import battle.Battle.BattleChallengeResponse;
import battle.Battle.BattleEventRow;
import battle.Battle.BattleEventValue;
import battle.Battle.BattleRecentRequest;
import battle.Battle.BattleRecentResponse;
import battle.Battle.BattleReplayRequest;
import battle.Battle.BattleReplayResponse;
import battle.Battle.BattleReportMeta;
import battle.Battle.BattleReportV1;
import battle.Battle.BattleSweepRequest;
import battle.Battle.BattleSweepResponse;
import battle.Battle.BattleUnitRow;
import com.game.biz.AuthService;
import com.game.biz.BattleReportService;
import com.game.biz.BattleService;
import com.game.biz.CardService;
import com.game.biz.FormationService;
import com.game.biz.GachaService;
import com.game.biz.GuideService;
import com.game.biz.IdleService;
import com.game.biz.LineupService;
import com.game.biz.PlayerInitService;
import com.game.biz.SettleService;
import com.game.biz.TaskService;
import com.game.biz.TrackService;

import com.game.biz.IdempotentService;
import com.game.biz.ServerService;
import com.game.common.ErrorCode;
import com.game.config.ConfigVersionGuard;
import com.game.config.SharedConfig;
import com.game.wave1.achievement.AchievementService;
import com.game.wave1.activity.ActivityBoxService;
import com.game.wave1.daily.DailyTaskService;
import com.game.wave1.dungeon.DungeonService;
import com.game.wave1.signin.SigninService;
import com.game.wave1.tower.TowerService;
import com.game.wave1.worldboss.WorldBossDef;
import com.game.wave1.worldboss.WorldBossService;
import com.game.wave2.mail.AnnouncementService;
import com.game.wave5.ChatService;
import com.game.wave5.FriendService;
import com.game.wave2.mail.MailDef;
import com.game.wave2.mail.MailService;
import com.google.protobuf.ByteString;
import com.google.protobuf.Message;
import java.lang.reflect.Array;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import net.Auth.ProfileResponse;
import net.Auth.ServerInfo;
import net.Auth.ServerListResponse;
import net.FrameOuterClass.Frame;
import net.Misc.PingResponse;
import net.Player.BalanceItem;
import net.Player.RewardItem;
import net.Player.Wallet;
import net.Stage.StageInfo;
import net.Stage.StageListResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketSession;

/**
 * cmd 路由：把二进制帧里的 cmd 派到现有 service。
 *
 * <p><b>服务端权威</b>：WS 只是另一条通道，业务逻辑一行都不复制，
 * 全部调用现有的 service（战斗、抽卡、阵容、任务……），
 * 所以「客户端永不计算伤害 / 掉落 / 概率」这条铁律在 WS 上同样成立。
 *
 * <p><b>幂等</b>：沿用 {@link IdempotentService} 的 {@code (player_id, rid)} 键。
 * WS 与 REST 用不同的 endpoint 标签（{@code ws.*}），两条通道的幂等缓存互不串味。
 *
 * <p>第一期只迁了验收路径上的几个 cmd；其余 cmd 明确回
 * 「尚未迁移，请走 REST」——比默默返回空数据好，客户端能立刻知道该走哪条路。
 */
@Component
public class WsCommandRouter {

    private static final Logger log = LoggerFactory.getLogger(WsCommandRouter.class);

    /** WS 侧的幂等 endpoint 标签：与 REST 的分开，免得两条通道的缓存互相覆盖。 */
    private static final String EP_CHALLENGE = "ws.battle.challenge";
    private static final String EP_SWEEP = "ws.battle.sweep";

    private final AuthService auth;
    private final ServerService servers;
    private final BattleService battle;
    /** 战报落库与查询（1a-server-battle M2）：replay / recent 接口的数据源。 */
    private final BattleReportService battleReports;
    private final CardService cards;
    private final GachaService gacha;
    private final IdleService idle;
    private final TaskService tasks;
    private final GuideService guide;
    private final FormationService formation;
    private final PlayerInitService players;
    private final LineupService lineups;
    private final SettleService settle;
    private final TrackService trackService;
    private final IdempotentService idem;
    private final ConfigVersionGuard versionGuard;
    /** 波 2 邮件与公告：业务全在 service 层，WS 与 REST 共用同一套逻辑。 */
    private final MailService mail;
    private final AnnouncementService announcements;

    /**
     * 波 1 的七个玩法（副本 / 塔 / Boss / 每日任务 / 成就 / 签到 / 宝箱）。
     *
     * <p>与邮件公告一样：业务一行都不复制，WS 与 REST 共用同一套 service，
     * 免得两条通道的规则分叉（次数、体力、档位、奖励都得只有一个真相来源）。
     */
    private final DungeonService dungeon;
    private final TowerService tower;
    private final WorldBossService worldBoss;
    private final DailyTaskService dailyTasks;
    private final AchievementService achievements;
    private final SigninService signin;
    private final ActivityBoxService activityBoxes;

    /**
     * 波 5 社交（聊天 / 好友）：与邮件公告同一个口径——业务全在 service 层，
     * WS 与 REST 共用同一套逻辑，不复制第二份规则。
     */
    private final ChatService chat;
    private final FriendService friends;

    public WsCommandRouter(AuthService auth, ServerService servers, BattleService battle,
                          BattleReportService battleReports,
                          CardService cards, GachaService gacha, IdleService idle,
                          TaskService tasks, GuideService guide, FormationService formation,
                          PlayerInitService players, LineupService lineups,
                          SettleService settle, TrackService trackService,
                          IdempotentService idem, ConfigVersionGuard versionGuard,
                          MailService mail, AnnouncementService announcements,
                          DungeonService dungeon, TowerService tower,
                          WorldBossService worldBoss, DailyTaskService dailyTasks,
                          AchievementService achievements, SigninService signin,
                          ActivityBoxService activityBoxes,
                          ChatService chat, FriendService friends) {
        this.auth = auth;
        this.servers = servers;
        this.battle = battle;
        this.battleReports = battleReports;
        this.cards = cards;
        this.gacha = gacha;
        this.idle = idle;
        this.tasks = tasks;
        this.guide = guide;
        this.formation = formation;
        this.players = players;
        this.lineups = lineups;
        this.settle = settle;
        this.trackService = trackService;
        this.idem = idem;
        this.versionGuard = versionGuard;
        this.mail = mail;
        this.announcements = announcements;
        this.dungeon = dungeon;
        this.tower = tower;
        this.worldBoss = worldBoss;
        this.dailyTasks = dailyTasks;
        this.achievements = achievements;
        this.signin = signin;
        this.activityBoxes = activityBoxes;
        this.chat = chat;
        this.friends = friends;
    }


    /**
     * 处理一条请求帧。
     *
     * @return 响应帧；返回 null 表示这条 cmd 不需要回帧（目前没有这种）
     */
    public Frame handle(WebSocketSession session, Frame req) {
        long playerId = playerId(session);
        try {
            return switch (req.getCmd()) {
                case WsCmd.SYS_PING -> reply(req, PingResponse.newBuilder()
                        .setEcho("pong")
                        .setServerTimeMs(System.currentTimeMillis())
                        .build());
                case WsCmd.SERVER_LIST -> reply(req, serverList());
                case WsCmd.PLAYER_PROFILE -> reply(req, profile(playerId));
                case WsCmd.STAGE_LIST -> reply(req, stageList(playerId));
                case WsCmd.BATTLE_CHALLENGE -> reply(req, challenge(playerId, req));
                case WsCmd.BATTLE_SWEEP -> reply(req, sweep(playerId, req));
                case WsCmd.BATTLE_REPLAY -> reply(req, replay(playerId, req));
                case WsCmd.BATTLE_RECENT -> reply(req, recent(playerId, req));
                case WsCmd.CARD_LIST -> reply(req, cardList(playerId));
                case WsCmd.CARD_UPGRADE -> reply(req, cardUpgrade(playerId, req));
                case WsCmd.GACHA_POOLS -> reply(req, gachaPools(playerId));
                case WsCmd.GACHA_DRAW -> reply(req, gachaDraw(playerId, req));
                case WsCmd.FORMATION_SAVE -> reply(req, formationSave(playerId, req));
                case WsCmd.FORMATION_GET -> reply(req, formationLoad(playerId, req));
                case WsCmd.IDLE_INFO -> reply(req, idleInfo(playerId));
                case WsCmd.IDLE_CLAIM -> reply(req, idleClaim(playerId, req));
                case WsCmd.IDLE_QUICK -> reply(req, idleQuick(playerId, req));
                case WsCmd.TASK_MAIN -> reply(req, taskMain(playerId));
                case WsCmd.TASK_CLAIM -> reply(req, taskClaim(playerId, req));
                case WsCmd.GUIDE_STATE -> reply(req, guideState(playerId));
                case WsCmd.GUIDE_STEP -> reply(req, guideStep(playerId, req));
                case WsCmd.TRACK -> reply(req, track(playerId, serverId(session), req));
                case WsCmd.BAG_QUERY -> reply(req, bagQuery(playerId));
                case WsCmd.ASSET_LOG -> reply(req, assetLog(playerId, req));
                case WsCmd.PLAYER_INIT -> reply(req, playerInit(playerId, req));
                case WsCmd.PLAYER_CARDS -> reply(req, playerCards(playerId));
                case WsCmd.PLAYER_LORD -> reply(req, playerLord(playerId));

                // ---- 波 2：邮件与公告（1220~1224）。
                //      业务一行都不复制：未读数、附件、幂等全在 service 层，
                //      客户端永远不自己算（铁律 1）。
                case MailDef.MAIL_LIST -> reply(req, mailList(playerId, serverId(session)));
                case MailDef.MAIL_CLAIM -> reply(req, mailClaim(playerId, serverId(session), req));
                case MailDef.MAIL_READ -> reply(req, mailRead(playerId, serverId(session), req));
                case MailDef.ANNOUNCEMENT_LIST ->
                        reply(req, announcementList(serverId(session)));
                case MailDef.MAIL_SEND -> reply(req, mailSend(playerId, serverId(session), req));

                // ---- 波 5：聊天与好友（1270~1286）。
                //      与邮件公告同一个口径：业务全在 service 层，WS 与 REST 共用同一套逻辑。
                case WsCmd.CHAT_SEND -> reply(req, chatSend(playerId, serverId(session), req));
                case WsCmd.CHAT_HISTORY -> reply(req, chatHistory(playerId, serverId(session), req));
                case WsCmd.FRIEND_REQUEST -> reply(req, friendRequest(playerId, serverId(session), req));
                case WsCmd.FRIEND_AGREE -> reply(req, friendAgree(playerId, req));
                case WsCmd.FRIEND_REJECT -> reply(req, friendReject(playerId, req));
                case WsCmd.FRIEND_REMOVE -> reply(req, friendRemove(playerId, req));
                case WsCmd.FRIEND_BLOCK -> reply(req, friendBlock(playerId, req));
                case WsCmd.FRIEND_LIST -> reply(req, friendList(playerId));
                case WsCmd.FRIEND_REQUESTS -> reply(req, friendRequests(playerId));

                // ---- 波 1：副本 / 试炼塔 / 世界 Boss / 每日任务 / 成就 / 签到 / 活跃度宝箱（1110~1171）。
                //      与邮件公告同一个口径：业务全在 service 层，WS 与 REST 共用同一套逻辑，
                //      幂等也共用 IdempotentService 的 (player_id, rid) 键（只是 endpoint 标签不同）。
                case WsCmd.DUNGEON_LIST -> reply(req, dungeonList(playerId));
                case WsCmd.DUNGEON_CHALLENGE -> reply(req, dungeonChallenge(playerId, req));
                case WsCmd.DUNGEON_SWEEP -> reply(req, dungeonSweep(playerId, req));
                case WsCmd.TOWER_INFO -> reply(req, towerInfo(playerId));
                case WsCmd.TOWER_CHALLENGE -> reply(req, towerChallenge(playerId, req));
                case WsCmd.WORLD_BOSS_LIST -> reply(req, worldBossList(playerId, req));
                case WsCmd.WORLD_BOSS_CHALLENGE -> reply(req, worldBossChallenge(playerId, req));
                case WsCmd.DAILY_TASK_LIST -> reply(req, dailyTaskList(playerId));
                case WsCmd.DAILY_TASK_CLAIM -> reply(req, dailyTaskClaim(playerId, req));
                case WsCmd.ACHIEVEMENT_LIST -> reply(req, achievementList(playerId));
                case WsCmd.ACHIEVEMENT_CLAIM -> reply(req, achievementClaim(playerId, req));
                case WsCmd.SIGNIN_STATE -> reply(req, signinState(playerId));
                case WsCmd.SIGNIN_CLAIM -> reply(req, signinClaim(playerId, req));
                case WsCmd.SIGNIN_MAKEUP -> reply(req, signinMakeup(playerId, req));
                case WsCmd.ACTIVITY_BOX_LIST -> reply(req, activityBoxList(playerId));
                case WsCmd.ACTIVITY_BOX_CLAIM -> reply(req, activityBoxClaim(playerId, req));

                default -> error(req, ErrorCode.NOT_MIGRATED,
                        "cmd " + req.getCmd() + " 尚未迁移到 WS，请走 REST");
            };
        } catch (com.game.common.BizException e) {
            return error(req, e.code(), e.getMessage());
        } catch (RuntimeException e) {
            log.error("WS cmd 处理失败 cmd={} rid={}", req.getCmd(), req.getRid(), e);
            return error(req, ErrorCode.INTERNAL_ERROR, "服务端内部错误");
        }
    }

    // ---------------------------------------------------------------- 各个 cmd

    private Message serverList() {
        ServerListResponse.Builder b = ServerListResponse.newBuilder();
        for (Map<String, Object> row : servers.list()) {
            b.addServers(ServerInfo.newBuilder()
                    .setId(longOf(row.get("id")))
                    .setName(str(row.get("name")))
                    .setStatus(intOf(row.get("status")))
                    .setSeq(intOf(row.get("seq")))
                    .build());
        }
        return b.build();
    }

    private Message profile(long playerId) {
        Map<String, Object> p = auth.profile(0L, playerId);
        ProfileResponse.Builder b = ProfileResponse.newBuilder()
                .setPlayerId(longOf(p.get("playerId")))
                .setAccountId(longOf(p.get("accountId")))
                .setName(str(p.get("name")))
                .setLevel(intOf(p.get("level")))
                .setExp(longOf(p.get("exp")))
                .setPower(longOf(p.get("power")))
                .setServerId(longOf(p.get("serverId")))
                .setConfigVersion(str(p.get("configVersion")))
                .setRealnameStatus(intOf(p.get("realnameStatus")))
                .setBirthYm(str(p.get("birthYm")));
        Object wallet = p.get("wallet");
        if (wallet instanceof Map<?, ?> w) {
            b.setWallet(Wallet.newBuilder()
                    .setCoin(longOf(w.get("coin")))
                    .setSilver(longOf(w.get("silver")))
                    .setStamina(longOf(w.get("stamina")))
                    .setDiamond(longOf(w.get("diamond")))
                    .build());
        }
        return b.build();
    }

    private Message stageList(long playerId) {
        StageListResponse.Builder b = StageListResponse.newBuilder();
        for (Map<String, Object> row : battle.stageList(playerId)) {
            b.addStages(StageInfo.newBuilder()
                    .setStageId(intOf(row.get("stageId")))
                    .setChapterId(intOf(row.get("chapterId")))
                    .setNameTerm(intOf(row.get("nameTerm")))
                    .setStamina(intOf(row.get("stamina")))
                    .setRecommendPower(longOf(row.get("recommendPower")))
                    .setClearCount(intOf(row.get("clearCount")))
                    .setCleared(boolOf(row.get("cleared")))
                    .setUnlocked(boolOf(row.get("unlocked")))
                    .build());
        }
        return b.build();
    }

    /**
     * 按 battle_id 取回完整战报（cmd 1071）。
     *
     * <p>回的是**扁平**战报：它是 checksum 的计算源，客户端复算与回放都以它为准。
     * 权限由 {@link BattleReportService#find} 兜底——只能查自己的战报，
     * 查别人的与查不存在的返回同一个错误码。
     */
    private Message replay(long playerId, Frame req) {
        BattleReplayRequest body = parseReplay(req);
        Map<String, Object> report = battleReports.find(playerId, body.getBattleId());
        return BattleReplayResponse.newBuilder()
                .setReport(report(report))
                .setFound(true)
                .build();
    }

    /** 本玩家最近 N 场战斗的元信息列表（cmd 1072）。不含完整战报。 */
    private Message recent(long playerId, Frame req) {
        BattleRecentRequest body = parseRecent(req);
        BattleRecentResponse.Builder b = BattleRecentResponse.newBuilder();
        for (Map<String, Object> row : battleReports.recent(playerId, body.getLimit())) {
            b.addItems(BattleReportMeta.newBuilder()
                    .setBattleId(str(row.get("battleId")))
                    .setStageId(intOf(row.get("stageId")))
                    .setBattleMode(intOf(row.get("battleMode")))
                    .setResult(str(row.get("result")))
                    .setCreatedAt(longOf(row.get("createdAt")))
                    .setChecksum(str(row.get("checksum")))
                    .setSeed(str(row.get("seed")))
                    .setConfigVersion(str(row.get("configVersion")))
                    .setRounds(intOf(row.get("rounds")))
                    .setElapsedTicks(longOf(row.get("elapsedTicks")))
                    .build());
        }
        return b.build();
    }

    private Message challenge(long playerId, Frame req) {
        BattleChallengeRequest body = parseChallenge(req);
        // 铁律 6：数值表版本对不上就不开打
        versionGuard.check(body.getConfigVersion());
        String rid = req.getRid();

        IdempotentService.Claim claim = idem.claim(rid, EP_CHALLENGE, playerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new com.game.common.BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            return cachedChallenge(cached);
        }
        try {
            Map<String, Object> data = battle.challenge(playerId, body.getStageId(), rid);
            BattleChallengeResponse response = challengeResponse(data);
            // 幂等缓存存的是 protobuf 字节（Base64）：WS 的响应体是二进制，不是 JSON
            idem.complete(rid, EP_CHALLENGE, playerId,
                    Base64.getEncoder().encodeToString(response.toByteArray()));
            return response;
        } catch (RuntimeException e) {
            idem.release(rid, EP_CHALLENGE, playerId);
            throw e;
        }
    }

    private Message sweep(long playerId, Frame req) {
        BattleSweepRequest body = parseSweep(req);
        String rid = req.getRid();

        IdempotentService.Claim claim = idem.claim(rid, EP_SWEEP, playerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new com.game.common.BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            return cachedSweep(cached);
        }
        try {
            Map<String, Object> data = battle.sweep(playerId, body.getStageId(), body.getTimes(), rid);
            BattleSweepResponse response = BattleSweepResponse.newBuilder()
                    .setStageId(intOf(data.get("stageId")))
                    .setTimes(intOf(data.get("times")))
                    .addAllRewards(rewards(data.get("rewards")))
                    .addAllBalances(balances(data.get("balances")))
                    .build();
            idem.complete(rid, EP_SWEEP, playerId,
                    Base64.getEncoder().encodeToString(response.toByteArray()));
            return response;
        } catch (RuntimeException e) {
            idem.release(rid, EP_SWEEP, playerId);
            throw e;
        }
    }

    // ---------------------------------------------------------------- 第二批：卡牌 / 招募 / 阵容 / 挂机 / 任务 / 引导

    private Message cardList(long playerId) {
        net.Card.CardListResponse.Builder b = net.Card.CardListResponse.newBuilder();
        for (Map<String, Object> row : players.cardsOf(playerId)) {
            b.addCards(cardInstance(row, cards.upgradeCost(intOf(row.get("level")))));
        }
        return b.build();
    }

    private Message cardUpgrade(long playerId, Frame req) {
        net.Card.CardUpgradeRequest body = parse(req, net.Card.CardUpgradeRequest::parseFrom);
        return idempotent(playerId, "ws.card.upgrade", req.getRid(),
                net.Card.CardUpgradeResponse::parseFrom,
                () -> {
                    Map<String, Object> data = cards.upgrade(playerId, body.getCardUid(), req.getRid());
                    return net.Card.CardUpgradeResponse.newBuilder()
                            .setCardUid(longOf(data.get("cardUid")))
                            .setLevel(intOf(data.get("level")))
                            .setCost(longOf(data.get("cost")))
                            // 满级时 REST 返回 null，proto 用 -1 表示
                            .setNextCost(data.get("nextCost") == null ? -1L : longOf(data.get("nextCost")))
                            .addAllBalances(balances(data.get("balances")))
                            .setPower(longOf(data.get("power")))
                            .build();
                });
    }

    private Message gachaPools(long playerId) {
        net.Gacha.GachaPoolsResponse.Builder b = net.Gacha.GachaPoolsResponse.newBuilder();
        for (Map<String, Object> row : gacha.pools(playerId)) {
            net.Gacha.GachaPool.Builder p = net.Gacha.GachaPool.newBuilder()
                    .setPoolId(intOf(row.get("poolId")))
                    .setNameTerm(intOf(row.get("nameTerm")))
                    .setCostKey(str(row.get("costKey")))
                    .setCostSingle(longOf(row.get("costSingle")))
                    .setCostTen(longOf(row.get("costTen")))
                    .setPityRarity(intOf(row.get("pityRarity")))
                    .setPityCount(intOf(row.get("pityCount")))
                    .setTenRarity(intOf(row.get("tenRarity")))
                    .setPityRemaining(intOf(row.get("pityRemaining")));
            Object items = row.get("items");
            if (items instanceof List<?> list) {
                for (Object o : list) {
                    if (!(o instanceof Map<?, ?> m)) {
                        continue;
                    }
                    p.addItems(net.Gacha.GachaPoolItem.newBuilder()
                            .setRoleId(intOf(m.get("roleId")))
                            .setRarity(intOf(m.get("rarity")))
                            .setWeight(intOf(m.get("weight")))
                            .setPercent(str(m.get("percent")))
                            .build());
                }
            }
            b.addPools(p.build());
        }
        return b.build();
    }

    private Message gachaDraw(long playerId, Frame req) {
        net.Gacha.GachaDrawRequest body = parse(req, net.Gacha.GachaDrawRequest::parseFrom);
        return idempotent(playerId, "ws.gacha.draw", req.getRid(),
                net.Gacha.GachaDrawResponse::parseFrom,
                () -> {
                    Map<String, Object> data = gacha.draw(playerId, body.getPoolId(),
                            body.getCount(), req.getRid());
                    net.Gacha.GachaDrawResponse.Builder r = net.Gacha.GachaDrawResponse.newBuilder()
                            .setPoolId(intOf(data.get("poolId")))
                            .addAllBalances(balances(data.get("balances")))
                            .setPityCounter(intOf(data.get("pityCounter")))
                            .setPityRemaining(intOf(data.get("pityRemaining")));
                    Object results = data.get("results");
                    if (results instanceof List<?> list) {
                        for (Object o : list) {
                            if (!(o instanceof Map<?, ?> m)) {
                                continue;
                            }
                            r.addResults(net.Gacha.GachaResult.newBuilder()
                                    .setRoleId(intOf(m.get("roleId")))
                                    .setRarity(intOf(m.get("rarity")))
                                    .setCardUid(longOf(m.get("cardUid")))
                                    // guarantee 是字符串："HARD" / "TEN" / 空串（没触发）
                                    .setGuarantee(str(m.get("guarantee")))
                                    .build());
                        }
                    }
                    return r.build();
                });
    }

    private Message formationSave(long playerId, Frame req) {
        net.Formation.FormationSaveRequest body = parse(req, net.Formation.FormationSaveRequest::parseFrom);
        return idempotent(playerId, "ws.formation.save", req.getRid(),
                net.Formation.FormationSaveResponse::parseFrom,
                () -> {
                    // proto 里空位是 ""（repeated string 没有 null），
                    // 但业务层与 DB 认的是 null：存成 "" 会在读阵容时多出一格空位。
                    List<Object> slots = new ArrayList<>();
                    for (String cell : body.getSlotsList()) {
                        slots.add(cell == null || cell.isEmpty() ? null : cell);
                    }
                    List<Object> saved = formation.save(playerId, body.getType(), slots);
                    return net.Formation.FormationSaveResponse.newBuilder()
                            .setType(body.getType())
                            .addAllSlots(strings(saved))
                            .setPower(lineups.refreshPlayerPower(playerId))
                            .build();
                });
    }

    private Message formationLoad(long playerId, Frame req) {
        net.Formation.FormationLoadRequest body = parse(req, net.Formation.FormationLoadRequest::parseFrom);
        String type = body.getType().isBlank() ? com.game.biz.FormationService.TYPE_MAIN : body.getType();
        return net.Formation.FormationLoadResponse.newBuilder()
                .setType(type)
                .addAllSlots(strings(formation.load(playerId, type)))
                .build();
    }

    private Message idleInfo(long playerId) {
        Map<String, Object> data = idle.info(playerId);
        return net.Idle.IdleInfoResponse.newBuilder()
                .setStamina(longOf(data.get("stamina")))
                .setMaxStamina(longOf(data.get("maxStamina")))
                .setNextInSeconds(longOf(data.get("nextInSeconds")))
                // 还没开启挂机时 REST 返回 null，proto 用 -1 表示
                .setRateStageId(data.get("rateStageId") == null ? -1 : intOf(data.get("rateStageId")))
                .addAllPerHour(idleRows(data.get("perHour")))
                .setElapsedSeconds(longOf(data.get("elapsedSeconds")))
                .setCapSeconds(longOf(data.get("capSeconds")))
                .addAllPending(idleRows(data.get("pending")))
                .setQuickHours(longOf(data.get("quickHours")))
                .setQuickFreeLeft(intOf(data.get("quickFreeLeft")))
                .setQuickPaidLeft(intOf(data.get("quickPaidLeft")))
                .setQuickCoinCost(longOf(data.get("quickCoinCost")))
                .build();
    }

    private Message idleClaim(long playerId, Frame req) {
        return idempotent(playerId, "ws.idle.claim", req.getRid(),
                net.Idle.IdleClaimResponse::parseFrom,
                () -> {
                    Map<String, Object> data = idle.claim(playerId, req.getRid());
                    return net.Idle.IdleClaimResponse.newBuilder()
                            .setFree(boolOf(data.get("free")))
                            .setSeconds(longOf(data.get("seconds")))
                            .addAllRewards(rewards(data.get("rewards")))
                            .addAllBalances(balances(data.get("balances")))
                            .build();
                });
    }

    private Message idleQuick(long playerId, Frame req) {
        return idempotent(playerId, "ws.idle.quick", req.getRid(),
                net.Idle.IdleQuickResponse::parseFrom,
                () -> {
                    Map<String, Object> data = idle.quick(playerId, req.getRid());
                    return net.Idle.IdleQuickResponse.newBuilder()
                            .setFree(boolOf(data.get("free")))
                            .setSeconds(longOf(data.get("seconds")))
                            .addAllRewards(rewards(data.get("rewards")))
                            .addAllBalances(balances(data.get("balances")))
                            .build();
                });
    }

    private Message taskMain(long playerId) {
        Map<String, Object> data = tasks.main(playerId);
        return net.Task.TaskMainResponse.newBuilder()
                .setAllDone(boolOf(data.get("allDone")))
                .setTaskId(data.get("taskId") == null ? -1 : intOf(data.get("taskId")))
                .setOrder(intOf(data.get("order")))
                .setTotal(intOf(data.get("total")))
                .setDescTerm(intOf(data.get("descTerm")))
                .setCond(str(data.get("cond")))
                .setTarget(longOf(data.get("target")))
                .setProgress(longOf(data.get("progress")))
                .setGoal(longOf(data.get("goal")))
                .setCompleted(boolOf(data.get("completed")))
                .addAllRewards(rewards(data.get("rewards")))
                .build();
    }

    private Message taskClaim(long playerId, Frame req) {
        return idempotent(playerId, "ws.task.claim", req.getRid(),
                net.Task.TaskClaimResponse::parseFrom,
                () -> {
                    Map<String, Object> data = tasks.claimMain(playerId, req.getRid());
                    net.Task.TaskClaimResponse.Builder r = net.Task.TaskClaimResponse.newBuilder()
                            .setTaskId(intOf(data.get("taskId")))
                            .addAllRewards(rewards(data.get("rewards")))
                            .addAllBalances(balances(data.get("balances")));
                    Object next = data.get("next");
                    if (next instanceof Map<?, ?> m) {
                        r.setNext(net.Task.TaskMainResponse.newBuilder()
                                .setAllDone(boolOf(m.get("allDone")))
                                .setTaskId(m.get("taskId") == null ? -1 : intOf(m.get("taskId")))
                                .setOrder(intOf(m.get("order")))
                                .setTotal(intOf(m.get("total")))
                                .setDescTerm(intOf(m.get("descTerm")))
                                .setCond(str(m.get("cond")))
                                .setTarget(longOf(m.get("target")))
                                .setProgress(longOf(m.get("progress")))
                                .setGoal(longOf(m.get("goal")))
                                .setCompleted(boolOf(m.get("completed")))
                                .addAllRewards(rewards(m.get("rewards")))
                                .build());
                    }
                    return r.build();
                });
    }

    private Message guideState(long playerId) {
        Map<String, Object> data = guide.state(playerId);
        List<net.Guide.GuideFeature> features = guides(data.get("features"));
        return net.Guide.GuideStateResponse.newBuilder()
                .addAllFeatures(features)
                .addAllPending(pendingGuides(features, data.get("pending")))
                .build();
    }

    private Message guideStep(long playerId, Frame req) {
        net.Guide.GuideStepRequest body = parse(req, net.Guide.GuideStepRequest::parseFrom);
        Map<String, Object> data = guide.ack(playerId, body.getGuideId());
        List<net.Guide.GuideFeature> features = guides(data.get("features"));
        return net.Guide.GuideStepResponse.newBuilder()
                .addAllFeatures(features)
                .addAllPending(pendingGuides(features, data.get("pending")))
                .build();
    }

    /**
     * 「下一个该弹的引导」。
     *
     * <p>服务层返回的是**一个 guideId**（REST 就直接给这个数），
     * 而 proto 里 pending 是引导数组——所以要在 features 里按 guideId 找出那一条，
     * 放进 pending 数组。按数组直接解析会永远得到空数组（0b 的对照抓到过）。
     */
    private List<net.Guide.GuideFeature> pendingGuides(List<net.Guide.GuideFeature> features, Object pendingId) {
        if (!(pendingId instanceof Number n)) {
            return List.of();
        }
        for (net.Guide.GuideFeature f : features) {
            if (f.getGuideId() == n.intValue()) {
                return List.of(f);
            }
        }
        return List.of();
    }

    private List<net.Guide.GuideFeature> guides(Object raw) {
        List<net.Guide.GuideFeature> out = new ArrayList<>();
        if (!(raw instanceof List<?> list)) {
            return out;
        }
        for (Object o : list) {
            if (!(o instanceof Map<?, ?> m)) {
                continue;
            }
            out.add(net.Guide.GuideFeature.newBuilder()
                    .setGuideId(intOf(m.get("guideId")))
                    .setFeature(str(m.get("feature")))
                    .setOpen(boolOf(m.get("open")))
                    .setStageId(intOf(m.get("stageId")))
                    .setNameTerm(intOf(m.get("nameTerm")))
                    .setDescTerm(intOf(m.get("descTerm")))
                    .setTab(str(m.get("tab")))
                    .setAcked(boolOf(m.get("acked")))
                    .build());
        }
        return out;
    }

    // ---------------------------------------------------------------- 第三批：玩家侧（埋点 / 背包 / 流水 / 建号 / 卡包 / 君主）

    private Message track(long playerId, long serverId, Frame req) {
        net.Player.TrackRequest body = parse(req, net.Player.TrackRequest::parseFrom);
        List<com.game.biz.TrackService.Event> events = new ArrayList<>();
        for (net.Player.TrackEvent e : body.getEventsList()) {
            events.add(new com.game.biz.TrackService.Event(e.getName(), e.getPayload()));
        }
        long accepted = trackService.track(playerId, serverId, body.getClientVersion(), events);
        return net.Player.TrackResponse.newBuilder().setAccepted(accepted).build();
    }

    private Message bagQuery(long playerId) {
        Map<String, Long> wallet = settle.walletOf(playerId);
        net.Player.BagQueryResponse.Builder b = net.Player.BagQueryResponse.newBuilder()
                .setWallet(net.Player.Wallet.newBuilder()
                        .setCoin(longOf(wallet.get("coin")))
                        .setSilver(longOf(wallet.get("silver")))
                        .setStamina(longOf(wallet.get("stamina")))
                        .setDiamond(longOf(wallet.get("diamond")))
                        .build());
        for (Map<String, Object> row : settle.itemsOf(playerId)) {
            b.addItems(net.Player.ItemEntry.newBuilder()
                    .setItemKey(str(row.get("item_key")))
                    .setCount(longOf(row.get("count")))
                    .build());
        }
        return b.build();
    }

    private Message assetLog(long playerId, Frame req) {
        net.Player.AssetLogRequest body = parse(req, net.Player.AssetLogRequest::parseFrom);
        net.Player.AssetLogResponse.Builder b = net.Player.AssetLogResponse.newBuilder();
        for (Map<String, Object> row : settle.logsOf(playerId, body.getItemKey(), body.getLimit())) {
            b.addRows(net.Player.AssetLogRow.newBuilder()
                    .setItemKey(str(row.get("item_key")))
                    .setDelta(longOf(row.get("delta")))
                    .setBalanceBefore(longOf(row.get("balance_before")))
                    .setBalance(longOf(row.get("balance")))
                    .setReason(str(row.get("reason")))
                    .setRid(str(row.get("rid")))
                    .setCreatedAt(millis(row.get("created_at")))
                    .build());
        }
        return b.build();
    }

    private Message playerInit(long playerId, Frame req) {
        net.Player.PlayerInitRequest body = parse(req, net.Player.PlayerInitRequest::parseFrom);
        return idempotent(playerId, "ws.player.init", req.getRid(),
                net.Player.PlayerInitResponse::parseFrom,
                () -> {
                    Map<String, Object> data = players.init(playerId, body.getProfession(), body.getCamp());
                    return net.Player.PlayerInitResponse.newBuilder()
                            .setLordRoleId(intOf(data.get("lordRoleId")))
                            .setLordProfession(str(data.get("lordProfession")))
                            .setCamp(str(data.get("camp")))
                            .setLinkedCardUid(longOf(data.get("linkedCardUid")))
                            .setInitialCardRoleId(intOf(data.get("initialCardRoleId")))
                            .build();
                });
    }

    private Message playerCards(long playerId) {
        net.Player.PlayerCardsResponse.Builder b = net.Player.PlayerCardsResponse.newBuilder();
        for (Map<String, Object> row : players.cardsOf(playerId)) {
            b.addCards(cardInstance(row, 0L));
        }
        return b.build();
    }

    private Message playerLord(long playerId) {
        Map<String, Object> row = players.lordOf(playerId);
        return net.Player.PlayerLordResponse.newBuilder()
                .setLookId(intOf(row.get("look_id")))
                .setLinkedCardUid(longOf(row.get("linked_card_uid")))
                .setCamp(str(row.get("camp")))
                .setBreakthrough(intOf(row.get("breakthrough")))
                .setResetCount(intOf(row.get("reset_count")))
                .setLinkedProfession(str(row.get("linkedProfession")))
                .setLinkedLevel(row.get("linkedLevel") == null ? -1 : intOf(row.get("linkedLevel")))
                .build();
    }

    /** 卡牌实例：卡牌列表给「升下一级的花费」，卡包接口不给（0 = 未知）。 */
    private net.Player.CardInstance cardInstance(Map<String, Object> row, long upgradeCost) {
        return net.Player.CardInstance.newBuilder()
                .setCardUid(longOf(row.get("card_uid")))
                .setRoleId(intOf(row.get("role_id")))
                .setLevel(intOf(row.get("level")))
                .setStar(intOf(row.get("star")))
                .setBreakthrough(intOf(row.get("breakthrough")))
                .setChosenCamp(str(row.get("chosen_camp")))
                .setLocked(boolOf(row.get("locked")))
                .setUpgradeCost(upgradeCost)
                .build();
    }

    // ---------------------------------------------------------------- 波 2：邮件与公告

    /** 邮件列表 + 未读数（cmd 1220）。 */
    private Message mailList(long playerId, long serverId) {
        Map<String, Object> data = mail.list(playerId, serverId);
        net.Mail.MailListResponse.Builder b = net.Mail.MailListResponse.newBuilder()
                .setUnread(intOf(data.get("unread")))
                .setTotal(intOf(data.get("total")));
        Object items = data.get("items");
        if (items instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) {
                    b.addItems(mailItem(m));
                }
            }
        }
        return b.build();
    }

    /** 一行邮件（proto）。expire_at=0 表示永久。 */
    private net.Mail.MailItem mailItem(Map<?, ?> m) {
        return net.Mail.MailItem.newBuilder()
                .setMailId(str(m.get("mailId")))
                .setTitleTerm(intOf(m.get("titleTerm")))
                .setBodyTerm(intOf(m.get("bodyTerm")))
                .setDropId(intOf(m.get("dropId")))
                .setExpireAt(longOf(m.get("expireAt")))
                .setIsRead(boolOf(m.get("isRead")))
                .setClaimed(boolOf(m.get("claimed")))
                .setCreatedAt(longOf(m.get("createdAt")))
                .addAllRewards(rewards(m.get("rewards")))
                .build();
    }

    /** 领附件（cmd 1221）。幂等在服务层：rid 必填，同 rid 重放同一份结果。 */
    private Message mailClaim(long playerId, long serverId, Frame req) {
        net.Mail.MailClaimRequest body = parse(req, net.Mail.MailClaimRequest::parseFrom);
        // rid 优先取请求体里的（与 task/gacha 一致），没带就退到帧上的 rid；
        // 两个都没有就由服务层拒掉（40001），不猜、不自动生成。
        String rid = body.getRid().isBlank() ? req.getRid() : body.getRid().trim();
        Map<String, Object> data = mail.claim(playerId, serverId, body.getMailId(), rid);
        return net.Mail.MailClaimResponse.newBuilder()
                .setMailId(str(data.get("mailId")))
                .addAllRewards(rewards(data.get("rewards")))
                .addAllBalances(balances(data.get("balances")))
                .setClaimed(boolOf(data.get("claimed")))
                .setReplayed(boolOf(data.get("replayed")))
                .build();
    }

    /** 标记已读（cmd 1222）。 */
    private Message mailRead(long playerId, long serverId, Frame req) {
        net.Mail.MailReadRequest body = parse(req, net.Mail.MailReadRequest::parseFrom);
        Map<String, Object> data = mail.markRead(playerId, serverId, body.getMailId());
        return net.Mail.MailReadResponse.newBuilder()
                .setMailId(str(data.get("mailId")))
                .setIsRead(boolOf(data.get("isRead")))
                .setUnread(intOf(data.get("unread")))
                .build();
    }

    /** 有效公告列表（cmd 1223）。 */
    private Message announcementList(long serverId) {
        net.Mail.AnnouncementListResponse.Builder b = net.Mail.AnnouncementListResponse.newBuilder();
        for (Map<String, Object> row : announcements.active(serverId)) {
            b.addItems(net.Mail.AnnouncementItem.newBuilder()
                    .setAnnounceId(str(row.get("announceId")))
                    .setTitleTerm(intOf(row.get("titleTerm")))
                    .setBodyTerm(intOf(row.get("bodyTerm")))
                    .setPriority(intOf(row.get("priority")))
                    .setStartAt(longOf(row.get("startAt")))
                    .setEndAt(longOf(row.get("endAt")))
                    .build());
        }
        return b.build();
    }

    /**
     * 发信（cmd 1224，管理 / 运营）。
     *
     * <p>{@code player_id = 0} 是全服广播；{@code server_id = 0} 用当前连接的区服。
     * mailId 留空则服务端生成——它同时是幂等键（主键 (mail_id, player_id)），
     * 所以同一个 mailId 重复发不会多出一行邮件。
     */
    private Message mailSend(long playerId, long serverId, Frame req) {
        net.Mail.MailSendRequest body = parse(req, net.Mail.MailSendRequest::parseFrom);
        long targetServer = body.getServerId() == 0 ? serverId : body.getServerId();
        String mailId = body.getMailId().isBlank()
                ? "M" + java.util.UUID.randomUUID().toString().replace("-", "")
                : body.getMailId().trim();
        LocalDateTime expireAt = body.getExpireAt() == 0 ? null
                : LocalDateTime.ofInstant(Instant.ofEpochMilli(body.getExpireAt()), MailDef.ZONE);
        Map<String, Object> data = mail.send(body.getPlayerId(), targetServer,
                body.getTitleTerm(), body.getBodyTerm(), body.getDropId(), expireAt, mailId);
        return net.Mail.MailSendResponse.newBuilder()
                .setMailId(str(data.get("mailId")))
                .setPlayerId(longOf(data.get("playerId")))
                .setBroadcast(boolOf(data.get("broadcast")))
                .setDuplicated(boolOf(data.get("duplicated")))
                .build();
    }

    /** 时间列：DB 给的是 Timestamp，proto 用毫秒。 */
    private static long millis(Object v) {
        if (v instanceof java.util.Date d) {
            return d.getTime();
        }
        if (v instanceof java.time.LocalDateTime dt) {
            return dt.atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli();
        }
        return longOf(v);
    }

    // ---------------------------------------------------------------- 波 1：副本 / 塔 / Boss / 任务 / 成就 / 签到 / 宝箱

    /**
     * 副本面板（cmd 1110）。
     *
     * <p>次数 / 首通 / 解锁 / 体力全在 service 层真读库，这里只做 proto 映射——
     * 面板是玩家决定「今天还打不打」的唯一依据，不能有一处是客户端自己算的。
     */
    private Message dungeonList(long playerId) {
        Map<String, Object> data = dungeon.list(playerId);
        net.Wave1.DungeonListResponse.Builder b = net.Wave1.DungeonListResponse.newBuilder()
                .setPeriod(str(data.get("period")))
                .setPlayerLevel(intOf(data.get("playerLevel")))
                .setStamina(longOf(data.get("stamina")));
        for (Map<?, ?> row : rows(data.get("modes"))) {
            net.Wave1.DungeonMode.Builder m = net.Wave1.DungeonMode.newBuilder()
                    .setModeId(intOf(row.get("modeId")))
                    .setType(str(row.get("type")))
                    .setDailyLimit(intOf(row.get("dailyLimit")))
                    .setAttempts(intOf(row.get("attempts")))
                    .setClears(intOf(row.get("clears")))
                    .setRemaining(intOf(row.get("remaining")));
            for (Map<?, ?> lv : rows(row.get("levels"))) {
                net.Wave1.DungeonLevel.Builder l = net.Wave1.DungeonLevel.newBuilder()
                        .setLevel(intOf(lv.get("level")))
                        .setId(intOf(lv.get("id")))
                        .setNameTerm(intOf(lv.get("nameTerm")))
                        .setDescTerm(intOf(lv.get("descTerm")))
                        .setUnlockLevel(intOf(lv.get("unlockLevel")))
                        .setUnlocked(boolOf(lv.get("unlocked")))
                        .setLevelGap(intOf(lv.get("levelGap")))
                        .setStaminaCost(intOf(lv.get("staminaCost")))
                        .setMaxRounds(intOf(lv.get("maxRounds")))
                        .setEnemyPower(longOf(lv.get("enemyPower")))
                        .setEnemyPowerCalc(longOf(lv.get("enemyPowerCalc")))
                        .setFirstClear(boolOf(lv.get("firstClear")))
                        .setDropId(intOf(lv.get("dropId")))
                        .setFirstDropId(intOf(lv.get("firstDropId")))
                        .addAllRewards(rewards(lv.get("rewards")))
                        .addAllFirstRewards(rewards(lv.get("firstRewards")))
                        .setExp(longOf(lv.get("exp")))
                        .setExpConfigured(boolOf(lv.get("expConfigured")))
                        .setExpNote(str(lv.get("expNote")));
                for (Map<?, ?> mon : rows(lv.get("monsters"))) {
                    l.addMonsters(net.Wave1.DungeonMonster.newBuilder()
                            .setSlot(intOf(mon.get("slot")))
                            .setRoleId(intOf(mon.get("roleId")))
                            .setLevel(intOf(mon.get("level")))
                            .build());
                }
                m.addLevels(l.build());
            }
            b.addModes(m.build());
        }
        return b.build();
    }

    /**
     * 挑战副本（cmd 1111）。
     *
     * <p>幂等走 {@link IdempotentService}（键是 (player_id, rid)，标签 {@code ws.dungeon.challenge}）：
     * 弱网重发拿到的是**同一份结算**，不会重复扣体力、重复发首通奖。
     * 业务失败必须 release，否则这个 rid 会被永久占住、客户端再也重试不了。
     */
    private Message dungeonChallenge(long playerId, Frame req) {
        net.Wave1.DungeonChallengeRequest body =
                parse(req, net.Wave1.DungeonChallengeRequest::parseFrom);
        String rid = ridOf(body.getRid(), req);
        return idempotent(playerId, "ws.dungeon.challenge", rid,
                net.Wave1.DungeonChallengeResponse::parseFrom,
                () -> {
                    Map<String, Object> data = dungeon.challenge(playerId,
                            body.getModeId(), body.getLevel(), rid);
                    net.Wave1.DungeonChallengeResponse.Builder b =
                            net.Wave1.DungeonChallengeResponse.newBuilder()
                                    .setModeId(intOf(data.get("modeId")))
                                    .setType(str(data.get("type")))
                                    .setLevel(intOf(data.get("level")))
                                    .setDungeonId(intOf(data.get("dungeonId")))
                                    .setResult(str(data.get("result")))
                                    .setFirstClear(boolOf(data.get("firstClear")))
                                    .setExpGained(longOf(data.get("expGained")))
                                    .setPlayerLevel(intOf(data.get("playerLevel")))
                                    .setAttempts(intOf(data.get("attempts")))
                                    .setClears(intOf(data.get("clears")))
                                    .setRemaining(intOf(data.get("remaining")))
                                    .addAllRewards(rewards(data.get("rewards")))
                                    .addAllBalances(balances(data.get("balances")))
                                    .setStageId(intOf(data.get("stageId")))
                                    .setBattleMode(intOf(data.get("battleMode")))
                                    .setRounds(intOf(data.get("rounds")));
                    Object report = data.get("report");
                    if (report instanceof Map<?, ?> m) {
                        b.setReport(report(m));
                    }
                    return b.build();
                });
    }

    /** 扫荡副本（cmd 1112）。幂等口径与挑战一致：同一 rid 重放同一份结算。 */
    private Message dungeonSweep(long playerId, Frame req) {
        net.Wave1.DungeonSweepRequest body =
                parse(req, net.Wave1.DungeonSweepRequest::parseFrom);
        String rid = ridOf(body.getRid(), req);
        return idempotent(playerId, "ws.dungeon.sweep", rid,
                net.Wave1.DungeonSweepResponse::parseFrom,
                () -> {
                    Map<String, Object> data = dungeon.sweep(playerId,
                            body.getDungeonId(), body.getTimes(), rid);
                    return net.Wave1.DungeonSweepResponse.newBuilder()
                            .setDungeonId(intOf(data.get("dungeonId")))
                            .setModeId(intOf(data.get("modeId")))
                            .setType(str(data.get("type")))
                            .setLevel(intOf(data.get("level")))
                            .setTimes(intOf(data.get("times")))
                            .setStaminaCost(longOf(data.get("staminaCost")))
                            .addAllRewards(rewards(data.get("rewards")))
                            .setExpGained(longOf(data.get("expGained")))
                            .addAllBalances(balances(data.get("balances")))
                            .setPlayerLevel(intOf(data.get("playerLevel")))
                            .setAttempts(intOf(data.get("attempts")))
                            .setClears(intOf(data.get("clears")))
                            .setRemaining(intOf(data.get("remaining")))
                            .build();
                });
    }

    /** 试炼塔信息（cmd 1120）。 */
    private Message towerInfo(long playerId) {
        Map<String, Object> data = tower.info(playerId);
        net.Wave1.TowerInfoResponse.Builder b = net.Wave1.TowerInfoResponse.newBuilder()
                .setModeId(intOf(data.get("modeId")))
                .setMaxFloor(intOf(data.get("maxFloor")))
                .setCurrentFloor(intOf(data.get("currentFloor")))
                .setBestFloor(intOf(data.get("bestFloor")))
                .setClearedFloors(intOf(data.get("clearedFloors")))
                .setDailyAttemptLimit(intOf(data.get("dailyAttemptLimit")))
                .setTodayAttempts(intOf(data.get("todayAttempts")))
                .setTodayCleared(intOf(data.get("todayCleared")))
                .setAllCleared(boolOf(data.get("allCleared")))
                .setMaxRounds(intOf(data.get("maxRounds")))
                .setEnemyCount(intOf(data.get("enemyCount")))
                .setEnemyTruncated(boolOf(data.get("enemyTruncated")))
                .setEnemyPower(longOf(data.get("enemyPower")))
                .setEnemyPowerInTable(longOf(data.get("enemyPowerInTable")))
                .setPlayerPower(longOf(data.get("playerPower")));
        for (Map<?, ?> e : rows(data.get("enemies"))) {
            b.addEnemies(net.Wave1.TowerEnemy.newBuilder()
                    .setSlot(intOf(e.get("slot")))
                    .setRoleId(intOf(e.get("roleId")))
                    .setLevel(intOf(e.get("level")))
                    .build());
        }
        for (Map<?, ?> f : rows(data.get("floors"))) {
            net.Wave1.TowerFloor.Builder t = net.Wave1.TowerFloor.newBuilder()
                    .setFloor(intOf(f.get("floor")))
                    .setNameTerm(intOf(f.get("nameTerm")))
                    .setEnemyCount(intOf(f.get("enemyCount")))
                    .setEnemyTruncated(boolOf(f.get("enemyTruncated")));
            for (Object id : objects(f.get("droppedRoleIds"))) {
                if (id instanceof Number n) {
                    t.addDroppedRoleIds(n.intValue());
                }
            }
            b.addFloors(t.build());
        }
        return b.build();
    }

    /** 挑战塔层（cmd 1121）。 */
    private Message towerChallenge(long playerId, Frame req) {
        net.Wave1.TowerChallengeRequest body =
                parse(req, net.Wave1.TowerChallengeRequest::parseFrom);
        String rid = ridOf(body.getRid(), req);
        return idempotent(playerId, "ws.tower.challenge", rid,
                net.Wave1.TowerChallengeResponse::parseFrom,
                () -> {
                    Map<String, Object> data = tower.challenge(playerId, body.getFloor(), rid);
                    net.Wave1.TowerChallengeResponse.Builder b =
                            net.Wave1.TowerChallengeResponse.newBuilder()
                                    .setFloor(intOf(data.get("floor")))
                                    .setResult(str(data.get("result")))
                                    .setWon(boolOf(data.get("won")))
                                    .setFirstClear(boolOf(data.get("firstClear")))
                                    .addAllRewards(rewards(data.get("rewards")))
                                    .addAllBalances(balances(data.get("balances")))
                                    .setCurrentFloor(intOf(data.get("currentFloor")))
                                    .setBestFloor(intOf(data.get("bestFloor")))
                                    .setTodayAttempts(intOf(data.get("todayAttempts")))
                                    .setTodayCleared(intOf(data.get("todayCleared")))
                                    .setDailyAttemptLimit(intOf(data.get("dailyAttemptLimit")))
                                    .setMaxFloor(intOf(data.get("maxFloor")))
                                    .setEnemyCount(intOf(data.get("enemyCount")))
                                    .setEnemyTruncated(boolOf(data.get("enemyTruncated")))
                                    .setStageId(intOf(data.get("stageId")))
                                    .setBattleMode(intOf(data.get("battleMode")))
                                    .setRounds(intOf(data.get("rounds")));
                    Object report = data.get("report");
                    if (report instanceof Map<?, ?> m) {
                        b.setReport(report(m));
                    }
                    return b.build();
                });
    }

    /** 世界 Boss 列表（cmd 1130）。 */
    private Message worldBossList(long playerId, Frame req) {
        net.Wave1.WorldBossListRequest body =
                parse(req, net.Wave1.WorldBossListRequest::parseFrom);
        // bossId 选填：0 = 全部 Boss（排行按全部 Boss 合计）。
        Integer bossId = body.getBossId() == 0 ? null : body.getBossId();
        Map<String, Object> data = worldBoss.list(playerId, bossId);
        net.Wave1.WorldBossListResponse.Builder b = net.Wave1.WorldBossListResponse.newBuilder()
                .setPeriod(str(data.get("period")))
                .setToday(str(data.get("today")));
        Object settle = data.get("rankSettle");
        if (settle instanceof Map<?, ?> m) {
            b.setRankSettle(net.Wave1.WorldBossRankSettle.newBuilder()
                    .setPeriods(intOf(m.get("periods")))
                    .setGrantedPlayers(intOf(m.get("grantedPlayers")))
                    .build());
        }
        for (Map<?, ?> row : rows(data.get("bosses"))) {
            b.addBosses(worldBossInfo(row));
        }
        for (Map<?, ?> row : rows(data.get("ranking"))) {
            b.addRanking(net.Wave1.WorldBossRankRow.newBuilder()
                    .setRank(intOf(row.get("rank")))
                    .setPlayerId(longOf(row.get("playerId")))
                    .setName(str(row.get("name")))
                    .setDamage(longOf(row.get("damage")))
                    .build());
        }
        return b.build();
    }

    /**
     * 一个世界 Boss 的面板（proto）。
     *
     * <p>{@code bossPhases} 在服务层是 {@link WorldBossDef.Phase} 记录，
     * 走 JSON 幂等回放后会变成 Map——两种形态都要收，否则回放出来的字段会整个丢掉。
     */
    private net.Wave1.WorldBossInfo worldBossInfo(Map<?, ?> row) {
        net.Wave1.WorldBossInfo.Builder b = net.Wave1.WorldBossInfo.newBuilder()
                .setBossId(intOf(row.get("bossId")))
                .setNameTerm(intOf(row.get("nameTerm")))
                .setDescTerm(intOf(row.get("descTerm")))
                .setRoleId(intOf(row.get("roleId")))
                .setLevel(intOf(row.get("level")))
                .setHp(longOf(row.get("hp")))
                .setAtk(longOf(row.get("atk")))
                .setDef(longOf(row.get("def")))
                .setOpenDaysText(str(row.get("openDaysText")))
                .setOpen(boolOf(row.get("open")))
                .setModeId(intOf(row.get("modeId")))
                .setMaxRounds(intOf(row.get("maxRounds")))
                .setWeeklyAttempts(intOf(row.get("weeklyAttempts")))
                .setAttempts(intOf(row.get("attempts")))
                .setRemainingAttempts(intOf(row.get("remainingAttempts")))
                .setHpTotal(longOf(row.get("hpTotal")))
                .setHpLeft(longOf(row.get("hpLeft")))
                .setBossKilled(boolOf(row.get("bossKilled")))
                .setMaxDamagePerChallenge(longOf(row.get("maxDamagePerChallenge")))
                .setDamage(longOf(row.get("damage")))
                .setBestDamage(longOf(row.get("bestDamage")))
                .setParticipateDropId(intOf(row.get("participateDropId")))
                .addAllRewards(rewards(row.get("rewards")));
        for (Object d : objects(row.get("openDays"))) {
            if (d instanceof Number n) {
                b.addOpenDays(n.intValue());
            }
        }
        for (Object phase : objects(row.get("bossPhases"))) {
            if (phase instanceof WorldBossDef.Phase p) {
                b.addBossPhases(net.Wave1.WorldBossPhase.newBuilder()
                        .setHpPctBelow(p.hpPctBelow())
                        .setBuffId(p.buffId())
                        .build());
            } else if (phase instanceof Map<?, ?> m) {
                b.addBossPhases(net.Wave1.WorldBossPhase.newBuilder()
                        .setHpPctBelow(longOf(m.get("hpPctBelow")))
                        .setBuffId(intOf(m.get("buffId")))
                        .build());
            }
        }
        for (Map<?, ?> r : rows(row.get("rankRewards"))) {
            b.addRankRewards(net.Wave1.WorldBossRankReward.newBuilder()
                    .setRank(intOf(r.get("rank")))
                    .setDropId(intOf(r.get("dropId")))
                    .addAllRewards(rewards(r.get("rewards")))
                    .build());
        }
        return b.build();
    }

    /**
     * 挑战世界 Boss（cmd 1131）。
     *
     * <p><b>幂等在服务层</b>（{@code WorldBossService#challenge}）：它要给**所有**调用方挡，
     * 只挡 REST 那一路等于没挡。这里不能再套一层 {@link #idempotent}——
     * 幂等键是 (player_id, rid)，套两层会让内层认到「处理中」直接把请求拒掉。
     */
    private Message worldBossChallenge(long playerId, Frame req) {
        net.Wave1.WorldBossChallengeRequest body =
                parse(req, net.Wave1.WorldBossChallengeRequest::parseFrom);
        // 铁律 6：数值表版本对不上就不开打（与 REST 的 WorldBossController 同一道门）。
        versionGuard.check(body.getConfigVersion().isBlank() ? null : body.getConfigVersion());
        String rid = ridOf(body.getRid(), req);
        Map<String, Object> data = worldBoss.challenge(playerId, rid, body.getBossId());
        net.Wave1.WorldBossChallengeResponse.Builder b =
                net.Wave1.WorldBossChallengeResponse.newBuilder()
                        .setBossId(intOf(data.get("bossId")))
                        .setNameTerm(intOf(data.get("nameTerm")))
                        .setPeriod(str(data.get("period")))
                        .setDamage(longOf(data.get("damage")))
                        .setRawDamage(longOf(data.get("rawDamage")))
                        .setTotalDamage(longOf(data.get("totalDamage")))
                        .setAttempts(intOf(data.get("attempts")))
                        .setRemainingAttempts(intOf(data.get("remainingAttempts")))
                        .setBestDamage(longOf(data.get("bestDamage")))
                        .setOpenDaysText(str(data.get("openDaysText")))
                        .setHpTotal(longOf(data.get("hpTotal")))
                        .setHpLeft(longOf(data.get("hpLeft")))
                        .setHpDeducted(longOf(data.get("hpDeducted")))
                        .setBossKilled(boolOf(data.get("bossKilled")))
                        .setMaxDamagePerChallenge(longOf(data.get("maxDamagePerChallenge")))
                        .addAllRewards(rewards(data.get("rewards")))
                        .addAllBalances(balances(data.get("balances")))
                        .setResult(str(data.get("result")))
                        .setStageId(intOf(data.get("stageId")))
                        .setBattleMode(intOf(data.get("battleMode")))
                        .setRounds(intOf(data.get("rounds")));
        for (Object d : objects(data.get("openDays"))) {
            if (d instanceof Number n) {
                b.addOpenDays(n.intValue());
            }
        }
        Object report = data.get("report");
        if (report instanceof Map<?, ?> m) {
            b.setReport(report(m));
        }
        return b.build();
    }

    /** 每日任务列表（cmd 1140）。 */
    private Message dailyTaskList(long playerId) {
        Map<String, Object> data = dailyTasks.list(playerId);
        net.Wave1.DailyTaskListResponse.Builder b = net.Wave1.DailyTaskListResponse.newBuilder()
                .setPeriod(str(data.get("period")))
                .setActivity(longOf(data.get("activity")));
        for (Map<?, ?> row : rows(data.get("tasks"))) {
            b.addTasks(net.Wave1.DailyTaskItem.newBuilder()
                    .setId(intOf(row.get("id")))
                    .setDescTerm(intOf(row.get("descTerm")))
                    .setCond(str(row.get("cond")))
                    .setTarget(intOf(row.get("target")))
                    .setGoal(longOf(row.get("goal")))
                    .setActivity(intOf(row.get("activity")))
                    .setProgress(longOf(row.get("progress")))
                    .setCompleted(boolOf(row.get("completed")))
                    .setClaimed(boolOf(row.get("claimed")))
                    .setClaimable(boolOf(row.get("claimable")))
                    .setDropId(intOf(row.get("dropId")))
                    .addAllRewards(rewards(row.get("rewards")))
                    .build());
        }
        return b.build();
    }

    /** 领取每日任务奖励（cmd 1141）。 */
    private Message dailyTaskClaim(long playerId, Frame req) {
        net.Wave1.DailyTaskClaimRequest body =
                parse(req, net.Wave1.DailyTaskClaimRequest::parseFrom);
        String rid = ridOf(body.getRid(), req);
        return idempotent(playerId, "ws.daily-task.claim", rid,
                net.Wave1.DailyTaskClaimResponse::parseFrom,
                () -> {
                    Map<String, Object> data = dailyTasks.claim(playerId, rid, body.getTaskId());
                    return net.Wave1.DailyTaskClaimResponse.newBuilder()
                            .setTaskId(intOf(data.get("taskId")))
                            .setPeriod(str(data.get("period")))
                            .setActivity(intOf(data.get("activity")))
                            .addAllRewards(rewards(data.get("rewards")))
                            .addAllBalances(balances(data.get("balances")))
                            .build();
                });
    }

    /** 成就列表（cmd 1150）。 */
    private Message achievementList(long playerId) {
        Map<String, Object> data = achievements.list(playerId);
        net.Wave1.AchievementListResponse.Builder b = net.Wave1.AchievementListResponse.newBuilder();
        for (Map<?, ?> row : rows(data.get("achievements"))) {
            b.addAchievements(net.Wave1.AchievementItem.newBuilder()
                    .setId(intOf(row.get("id")))
                    .setNameTerm(intOf(row.get("nameTerm")))
                    .setDescTerm(intOf(row.get("descTerm")))
                    .setCategory(str(row.get("category")))
                    .setCond(str(row.get("cond")))
                    .setTarget(intOf(row.get("target")))
                    .setGoal(longOf(row.get("goal")))
                    .setProgress(longOf(row.get("progress")))
                    .setCompleted(boolOf(row.get("completed")))
                    .setClaimed(boolOf(row.get("claimed")))
                    .setClaimable(boolOf(row.get("claimable")))
                    .setDropId(intOf(row.get("dropId")))
                    .addAllRewards(rewards(row.get("rewards")))
                    .build());
        }
        return b.build();
    }

    /** 领取成就奖励（cmd 1151）。 */
    private Message achievementClaim(long playerId, Frame req) {
        net.Wave1.AchievementClaimRequest body =
                parse(req, net.Wave1.AchievementClaimRequest::parseFrom);
        String rid = ridOf(body.getRid(), req);
        return idempotent(playerId, "ws.achievement.claim", rid,
                net.Wave1.AchievementClaimResponse::parseFrom,
                () -> {
                    Map<String, Object> data = achievements.claim(playerId, rid,
                            body.getAchievementId());
                    return net.Wave1.AchievementClaimResponse.newBuilder()
                            .setAchievementId(intOf(data.get("achievementId")))
                            .setProgress(longOf(data.get("progress")))
                            .addAllRewards(rewards(data.get("rewards")))
                            .addAllBalances(balances(data.get("balances")))
                            .build();
                });
    }

    /** 签到状态（cmd 1160）。 */
    private Message signinState(long playerId) {
        Map<String, Object> data = signin.state(playerId);
        return net.Wave1.SigninStateResponse.newBuilder()
                .setPeriod(str(data.get("period")))
                .setSignDays(intOf(data.get("signDays")))
                .setStreak(intOf(data.get("streak")))
                .setSignedToday(boolOf(data.get("signedToday")))
                .setCanSign(boolOf(data.get("canSign")))
                .setCycleDays(intOf(data.get("cycleDays")))
                .setCycleDay(intOf(data.get("cycleDay")))
                .setCycleProgress(intOf(data.get("cycleProgress")))
                .setCycleRound(intOf(data.get("cycleRound")))
                .setNameTerm(intOf(data.get("nameTerm")))
                .setMakeupCost(longOf(data.get("makeupCost")))
                .setMakeupAvailable(boolOf(data.get("makeupAvailable")))
                .setMakeupDate(str(data.get("makeupDate")))
                .addAllTodayRewards(rewards(data.get("todayRewards")))
                .setLastDay(str(data.get("lastDay")))
                .build();
    }

    /** 签到（cmd 1161）。 */
    private Message signinClaim(long playerId, Frame req) {
        net.Wave1.SigninClaimRequest body = parse(req, net.Wave1.SigninClaimRequest::parseFrom);
        String rid = ridOf(body.getRid(), req);
        return idempotent(playerId, "ws.signin.claim", rid,
                net.Wave1.SigninClaimResponse::parseFrom,
                () -> {
                    Map<String, Object> data = signin.claim(playerId, rid);
                    return net.Wave1.SigninClaimResponse.newBuilder()
                            .setPeriod(str(data.get("period")))
                            .setSignDays(intOf(data.get("signDays")))
                            .setStreak(intOf(data.get("streak")))
                            .setDay(intOf(data.get("day")))
                            .setNameTerm(intOf(data.get("nameTerm")))
                            .setLastDay(str(data.get("lastDay")))
                            .addAllRewards(rewards(data.get("rewards")))
                            .addAllBalances(balances(data.get("balances")))
                            .build();
                });
    }

    /** 补签（cmd 1162）。只能补昨天，服务端口径与 REST 一致。 */
    private Message signinMakeup(long playerId, Frame req) {
        net.Wave1.SigninMakeupRequest body = parse(req, net.Wave1.SigninMakeupRequest::parseFrom);
        String rid = ridOf(body.getRid(), req);
        return idempotent(playerId, "ws.signin.makeup", rid,
                net.Wave1.SigninMakeupResponse::parseFrom,
                () -> {
                    Map<String, Object> data = signin.makeup(playerId, rid);
                    return net.Wave1.SigninMakeupResponse.newBuilder()
                            .setPeriod(str(data.get("period")))
                            .setSignDate(str(data.get("signDate")))
                            .setMakeup(boolOf(data.get("makeup")))
                            .setMakeupCost(longOf(data.get("makeupCost")))
                            .setDay(intOf(data.get("day")))
                            .setNameTerm(intOf(data.get("nameTerm")))
                            .setSignDays(intOf(data.get("signDays")))
                            .setStreak(intOf(data.get("streak")))
                            .addAllRewards(rewards(data.get("rewards")))
                            .addAllBalances(balances(data.get("balances")))
                            .build();
                });
    }

    /** 活跃度宝箱列表（cmd 1170）。 */
    private Message activityBoxList(long playerId) {
        Map<String, Object> data = activityBoxes.list(playerId);
        net.Wave1.ActivityBoxListResponse.Builder b = net.Wave1.ActivityBoxListResponse.newBuilder()
                .setPeriod(str(data.get("period")))
                .setActivity(longOf(data.get("activity")));
        for (Map<?, ?> row : rows(data.get("boxes"))) {
            b.addBoxes(net.Wave1.ActivityBoxItem.newBuilder()
                    .setId(intOf(row.get("id")))
                    .setNameTerm(intOf(row.get("nameTerm")))
                    .setActivity(intOf(row.get("activity")))
                    .setDropId(intOf(row.get("dropId")))
                    .setReached(boolOf(row.get("reached")))
                    .setClaimed(boolOf(row.get("claimed")))
                    .setClaimable(boolOf(row.get("claimable")))
                    .addAllRewards(rewards(row.get("rewards")))
                    .build());
        }
        return b.build();
    }

    /** 领取活跃度宝箱（cmd 1171）。 */
    private Message activityBoxClaim(long playerId, Frame req) {
        net.Wave1.ActivityBoxClaimRequest body =
                parse(req, net.Wave1.ActivityBoxClaimRequest::parseFrom);
        String rid = ridOf(body.getRid(), req);
        return idempotent(playerId, "ws.activity-box.claim", rid,
                net.Wave1.ActivityBoxClaimResponse::parseFrom,
                () -> {
                    Map<String, Object> data = activityBoxes.claim(playerId, rid, body.getBoxId());
                    return net.Wave1.ActivityBoxClaimResponse.newBuilder()
                            .setBoxId(intOf(data.get("boxId")))
                            .setPeriod(str(data.get("period")))
                            .setActivity(longOf(data.get("activity")))
                            .addAllRewards(rewards(data.get("rewards")))
                            .addAllBalances(balances(data.get("balances")))
                            .setClaimed(boolOf(data.get("claimed")))
                            .setReplayed(boolOf(data.get("replayed")))
                            .build();
                });
    }

    // ---------------------------------------------------------------- 小工具

    /** 挂机收益行（REST 是 {key, count}）。 */
    private List<net.Idle.IdleRewardRow> idleRows(Object raw) {
        List<net.Idle.IdleRewardRow> out = new ArrayList<>();
        if (!(raw instanceof List<?> list)) {
            return out;
        }
        for (Object o : list) {
            if (!(o instanceof Map<?, ?> m)) {
                continue;
            }
            out.add(net.Idle.IdleRewardRow.newBuilder()
                    .setItemKey(str(m.get("key")))
                    .setAmount(longOf(m.get("count")))
                    .build());
        }
        return out;
    }

    /** 阵容格子统一成字符串（空位=""、君主="LORD"、其余 card_uid 文本）。 */
    private List<String> strings(List<?> cells) {
        List<String> out = new ArrayList<>();
        for (Object cell : cells) {
            out.add(cell == null ? "" : String.valueOf(cell));
        }
        return out;
    }

    /** 解析请求体。 */
    private interface Parser<T extends Message> {
        T parse(ByteString data) throws Exception;
    }

    private static <T extends Message> T parse(Frame req, Parser<T> parser) {
        try {
            return parser.parse(req.getBody());
        } catch (Exception e) {
            throw new com.game.common.BizException(ErrorCode.PARAM_INVALID,
                    "请求体解码失败：" + e.getMessage());
        }
    }

    /**
     * 带幂等地执行一个会改资产的请求。
     *
     * <p>幂等键沿用 {@code (player_id, rid)}；WS 与 REST 的 endpoint 标签不同，
     * 两条通道的缓存互不串味。缓存里存的是 **protobuf 字节（Base64）**。
     */
    private <T extends Message> T idempotent(long playerId, String endpoint, String rid,
                                             Parser<T> parser,
                                             java.util.function.Supplier<T> work) {
        IdempotentService.Claim claim = idem.claim(rid, endpoint, playerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new com.game.common.BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            try {
                return parser.parse(ByteString.copyFrom(Base64.getDecoder().decode(cached)));
            } catch (Exception e) {
                throw new com.game.common.BizException(ErrorCode.INTERNAL_ERROR, "幂等缓存解码失败");
            }
        }
        try {
            T body = work.get();
            idem.complete(rid, endpoint, playerId,
                    Base64.getEncoder().encodeToString(body.toByteArray()));
            return body;
        } catch (RuntimeException e) {
            idem.release(rid, endpoint, playerId);
            throw e;
        }
    }

    // ---------------------------------------------------------------- 组装

    private BattleChallengeResponse challengeResponse(Map<String, Object> data) {
        BattleChallengeResponse.Builder b = BattleChallengeResponse.newBuilder()
                .setStageId(intOf(data.get("stageId")))
                .setResult(str(data.get("result")))
                .setFirstClear(boolOf(data.get("firstClear")))
                .addAllRewards(rewards(data.get("rewards")))
                .addAllBalances(balances(data.get("balances")))
                .setPlayerPower(longOf(data.get("playerPower")))
                .setEnemyPower(longOf(data.get("enemyPower")));
        Object hints = data.get("hints");
        if (hints instanceof List<?> list) {
            for (Object h : list) {
                b.addHints(String.valueOf(h));
            }
        }
        Object report = data.get("report");
        if (report instanceof Map<?, ?> m) {
            b.setReport(report(m));
        }
        return b.build();
    }

    /** 引擎 v1 的战报（扁平行）映射到 proto。字段类型必须无损：checksum 靠它复算。 */
    private BattleReportV1 report(Map<?, ?> m) {
        BattleReportV1.Builder b = BattleReportV1.newBuilder()
                .setBattleId(str(m.get("battleId")))
                .setSeed(str(m.get("seed")))
                .setConfigVersion(str(m.get("configVersion")))
                .setResult(str(m.get("result")))
                .setRounds(intOf(m.get("rounds")))
                .setElapsedTicks(longOf(m.get("durationMs")))
                .setChecksum(str(m.get("checksum")));
        Object units = m.get("units");
        if (units instanceof List<?> list) {
            for (Object o : list) {
                if (!(o instanceof Map<?, ?> u)) {
                    continue;
                }
                b.addUnits(BattleUnitRow.newBuilder()
                        .setUnitId(str(u.get("unitId")))
                        .setCardId(intOf(u.get("cardId")))
                        .setSide(intOf(u.get("side")))
                        .setSlot(intOf(u.get("slot")))
                        .setIsLord(boolOf(u.get("isLord")))
                        .setHp(longOf(u.get("hp")))
                        .setMaxHp(longOf(u.get("maxHp")))
                        .setAtk(longOf(u.get("atk")))
                        .setPdef(longOf(u.get("pdef")))
                        .setMdef(longOf(u.get("mdef")))
                        .setSpd(intOf(u.get("spd")))
                        // camp 是字符串阵营（WEI/SHU/WU/GOD/DEMON），按 int 映射会全变成 0
                        .setCamp(str(u.get("camp")))
                        .addAllSkills(ints(u.get("skills")))
                        .setIcon(str(u.get("icon")))
                        .build());
            }
        }
        Object events = m.get("events");
        if (events instanceof List<?> list) {
            for (Object o : list) {
                if (!(o instanceof Map<?, ?> e)) {
                    continue;
                }
                BattleEventRow.Builder row = BattleEventRow.newBuilder()
                        .setT(longOf(e.get("t")))
                        .setType(str(e.get("type")));
                for (Map.Entry<?, ?> f : e.entrySet()) {
                    if ("t".equals(f.getKey()) || "type".equals(f.getKey())) {
                        continue;
                    }
                    row.addFields(eventValue(String.valueOf(f.getKey()), f.getValue()));
                }
                b.addEvents(row.build());
            }
        }
        return b.build();
    }

    /** 事件字段的值：类型不能丢，否则两端算出的 canonical 串不一样。 */
    private BattleEventValue eventValue(String key, Object value) {
        BattleEventValue.Builder b = BattleEventValue.newBuilder().setKey(key);
        if (value instanceof Boolean bo) {
            return b.setKind(3).setValue(String.valueOf(bo)).build();
        }
        if (value instanceof Number n) {
            return b.setKind(1).setNum(n.longValue()).build();
        }
        if (value instanceof Collection<?> || (value != null && value.getClass().isArray())) {
            BattleEventValue.Builder arr = b.setKind(4);
            for (Object item : objects(value)) {
                if (item instanceof Number num) {
                    arr.addNums(num.longValue());
                }
            }
            return arr.build();
        }
        return b.setKind(2).setValue(String.valueOf(value)).build();
    }

    private List<RewardItem> rewards(Object raw) {
        List<RewardItem> out = new ArrayList<>();
        if (!(raw instanceof List<?> list)) {
            return out;
        }
        for (Object o : list) {
            if (!(o instanceof Map<?, ?> m)) {
                continue;
            }
            out.add(RewardItem.newBuilder()
                    .setItemKey(str(m.get("key")))
                    .setAmount(longOf(m.get("count")))
                    .build());
        }
        return out;
    }

    private List<BalanceItem> balances(Object raw) {
        List<BalanceItem> out = new ArrayList<>();
        if (!(raw instanceof Map<?, ?> map)) {
            return out;
        }
        map.forEach((k, v) -> out.add(BalanceItem.newBuilder()
                .setKey(String.valueOf(k))
                .setValue(longOf(v))
                .build()));
        return out;
    }

    private List<Integer> ints(Object raw) {
        List<Integer> out = new ArrayList<>();
        for (Object o : objects(raw)) {
            if (o instanceof Number n) {
                out.add(n.intValue());
            }
        }
        return out;
    }

    /**
     * 摊平一个「数组-ish」的值。
     *
     * <p>服务层的 Map 里同一件事可能是 {@code List}、也可能是 {@code int[]} / {@r
     * {@code long[]}（战报的单位技能就是 int[]）。只认 List 的话，技能数组会整个变成空——
     * 0b 的 REST/WS 对照就是在这儿抓到的。
     */
    private static List<Object> objects(Object raw) {
        List<Object> out = new ArrayList<>();
        if (raw instanceof Collection<?> c) {
            out.addAll(c);
            return out;
        }
        if (raw != null && raw.getClass().isArray()) {
            int len = Array.getLength(raw);
            for (int i = 0; i < len; i++) {
                out.add(Array.get(raw, i));
            }
        }
        return out;
    }

    /**
     * 服务层给的「一列数据」（List&lt;Map&gt;）统一摊平。
     *
     * <p>不是 Map 的元素直接跳过：服务层里偶尔混着记录对象（世界 Boss 的 bossPhases
     * 就是 {@code WorldBossDef.Phase}），这类字段单独按类型收，不能指望它都是 Map。
     */
    private static List<Map<?, ?>> rows(Object raw) {
        List<Map<?, ?>> out = new ArrayList<>();
        if (raw instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) {
                    out.add(m);
                }
            }
        }
        return out;
    }

    /**
     * 幂等键：请求体里的 rid 优先（与邮件接口一致），没带就退到帧上的 rid。
     *
     * <p>两个都没有就由 {@link IdempotentService} 拒掉（40001）——不猜、不自动生成。
     */
    private static String ridOf(String bodyRid, Frame req) {
        return bodyRid == null || bodyRid.isBlank() ? req.getRid() : bodyRid.trim();
    }

    // ---------------------------------------------------------------- 波 5：聊天与好友

    /** 发消息（cmd 1270）。不带 rid：发言不是资产变动，防重发靠冷却 + 每分钟上限。 */
    private Message chatSend(long playerId, long serverId, Frame req) {
        net.Social.ChatSendRequest body = parse(req, net.Social.ChatSendRequest::parseFrom);
        ChatService.SendResult r = chat.send(playerId, serverId,
                body.getChannel().isBlank() ? "WORLD" : body.getChannel(),
                body.getContent(),
                body.getTargetPlayerId() > 0 ? body.getTargetPlayerId() : null);
        return net.Social.ChatSendResponse.newBuilder()
                .setSeq(longOf(r.message().get("seq")))
                .setPlayerId(longOf(r.message().get("playerId")))
                .setPlayerName(str(r.message().get("playerName")))
                .setChannel(str(r.message().get("channel")))
                .setContent(str(r.message().get("content")))
                .setCreatedAt(str(r.message().get("createdAt")))
                .setDelivered(r.receivers().size())
                .build();
    }

    /** 聊天历史（cmd 1271）。 */
    private Message chatHistory(long playerId, long serverId, Frame req) {
        net.Social.ChatHistoryRequest body = parse(req, net.Social.ChatHistoryRequest::parseFrom);
        int limit = Math.min(Math.max(body.getLimit(), 1), 50);
        Map<String, Object> data = chat.history(playerId, serverId,
                body.getChannel().isBlank() ? "WORLD" : body.getChannel(), limit,
                body.getTargetPlayerId() > 0 ? body.getTargetPlayerId() : null);
        net.Social.ChatHistoryResponse.Builder b = net.Social.ChatHistoryResponse.newBuilder()
                .setSource(str(data.get("source")));
        Object items = data.get("items");
        if (items instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) {
                    b.addItems(chatItem(m));
                }
            }
        }
        return b.build();
    }

    private net.Social.ChatItem chatItem(Map<?, ?> m) {
        return net.Social.ChatItem.newBuilder()
                .setSeq(longOf(m.get("seq")))
                .setPlayerId(longOf(m.get("playerId")))
                .setPlayerName(str(m.get("playerName")))
                .setChannel(str(m.get("channel")))
                .setContent(str(m.get("content")))
                .setCreatedAt(str(m.get("createdAt")))
                .build();
    }

    /** 好友列表（cmd 1285）。 */
    private Message friendList(long playerId) {
        Map<String, Object> data = friends.list(playerId);
        net.Social.FriendListResponse.Builder b = net.Social.FriendListResponse.newBuilder()
                .setMaxCount(intOf(data.get("maxCount")));
        Object list = data.get("friends");
        if (list instanceof List<?> items) {
            for (Object o : items) {
                if (o instanceof Map<?, ?> m) {
                    b.addFriends(friendItem(m));
                }
            }
        }
        return b.build();
    }

    /** 收到的申请（cmd 1286，契约补位）。 */
    private Message friendRequests(long playerId) {
        Map<String, Object> data = friends.requests(playerId);
        net.Social.FriendRequestsResponse.Builder b = net.Social.FriendRequestsResponse.newBuilder();
        Object list = data.get("items");
        if (list instanceof List<?> items) {
            for (Object o : items) {
                if (o instanceof Map<?, ?> m) {
                    b.addItems(friendItem(m));
                }
            }
        }
        return b.build();
    }

    private net.Social.FriendItem friendItem(Map<?, ?> m) {
        return net.Social.FriendItem.newBuilder()
                .setPlayerId(longOf(m.get("playerId")))
                .setName(str(m.get("name")))
                .build();
    }

    /** 申请加好友（cmd 1280）。rid 必填：同 rid 重放不产生第二条申请。 */
    private Message friendRequest(long playerId, long serverId, Frame req) {
        net.Social.FriendRequestRequest body = parse(req, net.Social.FriendRequestRequest::parseFrom);
        String rid = body.getRid().isBlank() ? req.getRid() : body.getRid().trim();
        return withIdempotency(rid, "friend.request", playerId,
                () -> {
                    Map<String, Object> data = friends.request(playerId, serverId, body.getTargetPlayerId());
                    return net.Social.FriendRequestResponse.newBuilder()
                            .setTargetId(longOf(data.get("targetId")))
                            .setName(str(data.get("name")))
                            .build();
                },
                bytes -> net.Social.FriendRequestResponse.parseFrom(bytes));
    }

    /** 同意申请（cmd 1281）。 */
    private Message friendAgree(long playerId, Frame req) {
        net.Social.FriendAgreeRequest body = parse(req, net.Social.FriendAgreeRequest::parseFrom);
        String rid = body.getRid().isBlank() ? req.getRid() : body.getRid().trim();
        return withIdempotency(rid, "friend.agree", playerId,
                () -> {
                    Map<String, Object> data = friends.agree(playerId, body.getPlayerId());
                    return net.Social.FriendAgreeResponse.newBuilder()
                            .setPlayerId(longOf(data.get("playerId")))
                            .setName(str(data.get("name")))
                            .build();
                },
                bytes -> net.Social.FriendAgreeResponse.parseFrom(bytes));
    }

    /** 拒绝申请（cmd 1282）。 */
    private Message friendReject(long playerId, Frame req) {
        net.Social.FriendRejectRequest body = parse(req, net.Social.FriendRejectRequest::parseFrom);
        String rid = body.getRid().isBlank() ? req.getRid() : body.getRid().trim();
        return withIdempotency(rid, "friend.reject", playerId,
                () -> {
                    friends.reject(playerId, body.getPlayerId());
                    return net.Social.FriendRejectResponse.newBuilder()
                            .setPlayerId(body.getPlayerId())
                            .build();
                },
                bytes -> net.Social.FriendRejectResponse.parseFrom(bytes));
    }

    /** 删除好友（cmd 1283）。rid 必填：同 rid 重放不会重复删（N15 双向删除）。 */
    private Message friendRemove(long playerId, Frame req) {
        net.Social.FriendRemoveRequest body = parse(req, net.Social.FriendRemoveRequest::parseFrom);
        String rid = body.getRid().isBlank() ? req.getRid() : body.getRid().trim();
        return withIdempotency(rid, "friend.remove", playerId,
                () -> {
                    friends.remove(playerId, body.getPlayerId());
                    return net.Social.FriendRemoveResponse.newBuilder()
                            .setPlayerId(body.getPlayerId())
                            .build();
                },
                bytes -> net.Social.FriendRemoveResponse.parseFrom(bytes));
    }

    /** 拉黑（cmd 1284）。rid 必填：拉黑同时删除双向好友（契约 F3），重放不产生第二条 BLOCKED。 */
    private Message friendBlock(long playerId, Frame req) {
        net.Social.FriendBlockRequest body = parse(req, net.Social.FriendBlockRequest::parseFrom);
        String rid = body.getRid().isBlank() ? req.getRid() : body.getRid().trim();
        return withIdempotency(rid, "friend.block", playerId,
                () -> {
                    friends.block(playerId, body.getPlayerId());
                    return net.Social.FriendBlockResponse.newBuilder()
                            .setPlayerId(body.getPlayerId())
                            .build();
                },
                bytes -> net.Social.FriendBlockResponse.parseFrom(bytes));
    }

    /**
     * WS 幂等包装：同 rid 重放同一份响应。
     *
     * <p>缓存存的是 protobuf 字节（Base64）——WS 的响应体是二进制，不是 JSON。
     * <p>失败要 release：否则那个 rid 被永久占住，客户端再也重试不了。
     */
    private Message withIdempotency(String rid, String endpoint, long playerId,
                                    java.util.function.Supplier<Message> action,
                                    ProtoParser parseBack) {
        IdempotentService.Claim claim = idem.claim(rid, endpoint, playerId);
        if (!claim.fresh()) {
            String cached = claim.cachedResponse();
            if (cached == null) {
                throw new com.game.common.BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
            }
            try {
                return parseBack.parse(Base64.getDecoder().decode(cached));
            } catch (Exception e) {
                throw new com.game.common.BizException(ErrorCode.BIZ_ERROR, "幂等缓存解码失败");
            }
        }
        try {
            Message response = action.get();
            idem.complete(rid, endpoint, playerId,
                    Base64.getEncoder().encodeToString(response.toByteArray()));
            return response;
        } catch (RuntimeException e) {
            idem.release(rid, endpoint, playerId);
            throw e;
        }
    }

    /**
     * 幂等缓存里的 protobuf 字节 → 消息。
     *
     * <p>单独一个接口而不是 {@code Function<byte[], Message>}：
     * {@code parseFrom} 抛的是受检异常，{@code Function.apply} 不允许抛——
     * 用 lambda 直接包会在编译期就红。
     */
    private interface ProtoParser {
        Message parse(byte[] bytes) throws Exception;
    }

    // ---------------------------------------------------------------- 帧工具

    /**
     * 推送帧：cmd &gt;= 10000 的服务端主动消息（没有 seq 配对）。
     *
     * <p>波 2 的两个推送：10020 新邮件、10021 全服公告。
     * 「cmd → 帧」是 ws 包的职责，所以放在这里；{@code MailPushService} 静态调用本方法，
     * 不构成 Bean 依赖（否则 MailService → MailPushService → WsCommandRouter → MailService 成环，
     * Spring 直接起不来）。
     */
    public static Frame pushFrame(int pushCmd, Message body) {
        return switch (pushCmd) {
            case MailDef.PUSH_MAIL_NEW, MailDef.PUSH_ANNOUNCEMENT,
                 WsCmd.PUSH_CHAT_MESSAGE, WsCmd.PUSH_CHAT_PRIVATE,
                 WsCmd.PUSH_FRIEND_REQUEST, WsCmd.PUSH_FRIEND_RESULT -> Frame.newBuilder()
                    .setSeq(0)
                    .setCmd(pushCmd)
                    .setCode(0)
                    .setBody(ByteString.copyFrom(body.toByteArray()))
                    .build();
            default -> throw new IllegalArgumentException("未知的推送 cmd: " + pushCmd);
        };
    }

    private static Frame reply(Frame req, Message body) {
        return Frame.newBuilder()
                .setSeq(req.getSeq())
                .setCmd(req.getCmd())
                .setCode(0)
                .setTraceId(req.getTraceId())
                .setRid(req.getRid())
                .setBody(ByteString.copyFrom(body.toByteArray()))
                .build();
    }

    private static Frame error(Frame req, ErrorCode code, String msg) {
        return Frame.newBuilder()
                .setSeq(req.getSeq())
                .setCmd(req.getCmd())
                .setCode(code.code())
                .setTraceId(req.getTraceId())
                .setRid(req.getRid())
                .setBody(ByteString.copyFromUtf8(msg == null ? "" : msg))
                .build();
    }

    private static BattleChallengeRequest parseChallenge(Frame req) {
        try {
            return BattleChallengeRequest.parseFrom(req.getBody());
        } catch (com.google.protobuf.InvalidProtocolBufferException e) {
            throw new com.game.common.BizException(ErrorCode.PARAM_INVALID,
                    "请求体解码失败：" + e.getMessage());
        }
    }

    private static BattleReplayRequest parseReplay(Frame req) {
        try {
            return BattleReplayRequest.parseFrom(req.getBody());
        } catch (com.google.protobuf.InvalidProtocolBufferException e) {
            throw new com.game.common.BizException(ErrorCode.PARAM_INVALID,
                    "请求体解码失败：" + e.getMessage());
        }
    }

    private static BattleRecentRequest parseRecent(Frame req) {
        try {
            return BattleRecentRequest.parseFrom(req.getBody());
        } catch (com.google.protobuf.InvalidProtocolBufferException e) {
            throw new com.game.common.BizException(ErrorCode.PARAM_INVALID,
                    "请求体解码失败：" + e.getMessage());
        }
    }

    private static BattleSweepRequest parseSweep(Frame req) {
        try {
            return BattleSweepRequest.parseFrom(req.getBody());
        } catch (com.google.protobuf.InvalidProtocolBufferException e) {
            throw new com.game.common.BizException(ErrorCode.PARAM_INVALID,
                    "请求体解码失败：" + e.getMessage());
        }
    }

    /**
     * 幂等缓存里存的是**具体消息**的字节（Base64），重放时按类型还原。
     *
     * <p>类型从 endpoint 标签就知道（ws.battle.challenge / ws.battle.sweep），
     * 所以不用把类型名一起塞进缓存——那样反而多一份可能对不上的真相。
     */
    private static BattleChallengeResponse cachedChallenge(String base64) {
        try {
            return BattleChallengeResponse.parseFrom(Base64.getDecoder().decode(base64));
        } catch (Exception e) {
            // 幂等重放必须拿到与第一次**同样**的内容，解析不了就报错，不能随便编一个
            throw new com.game.common.BizException(ErrorCode.INTERNAL_ERROR, "幂等缓存解码失败");
        }
    }

    private static BattleSweepResponse cachedSweep(String base64) {
        try {
            return BattleSweepResponse.parseFrom(Base64.getDecoder().decode(base64));
        } catch (Exception e) {
            throw new com.game.common.BizException(ErrorCode.INTERNAL_ERROR, "幂等缓存解码失败");
        }
    }

    /** 当前连接所属区服（握手时记下的）。 */
    private static long serverId(WebSocketSession session) {
        Object v = session.getAttributes().get(WsHandshakeInterceptor.ATTR_SERVER_ID);
        return v instanceof Long l ? l : 0L;
    }
    private static long playerId(WebSocketSession session) {
        Object v = session.getAttributes().get(WsHandshakeInterceptor.ATTR_PLAYER_ID);
        return v instanceof Long l ? l : 0L;
    }

    private static long longOf(Object v) {
        return v instanceof Number n ? n.longValue() : 0L;
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static boolean boolOf(Object v) {
        return v instanceof Boolean b && b;
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }
}
