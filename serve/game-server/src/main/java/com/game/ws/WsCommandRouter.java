package com.game.ws;

import battle.Battle.BattleChallengeRequest;
import battle.Battle.BattleChallengeResponse;
import battle.Battle.BattleEventRow;
import battle.Battle.BattleEventValue;
import battle.Battle.BattleReportV1;
import battle.Battle.BattleSweepRequest;
import battle.Battle.BattleSweepResponse;
import battle.Battle.BattleUnitRow;
import com.game.biz.AuthService;
import com.game.biz.BattleService;
import com.game.biz.IdempotentService;
import com.game.biz.ServerService;
import com.game.common.ErrorCode;
import com.game.config.ConfigVersionGuard;
import com.game.config.SharedConfig;
import com.google.protobuf.ByteString;
import com.google.protobuf.Message;
import java.util.ArrayList;
import java.util.Base64;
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
    private final IdempotentService idem;
    private final ConfigVersionGuard versionGuard;
    private final SharedConfig config;

    public WsCommandRouter(AuthService auth, ServerService servers, BattleService battle,
                          IdempotentService idem, ConfigVersionGuard versionGuard,
                          SharedConfig config) {
        this.auth = auth;
        this.servers = servers;
        this.battle = battle;
        this.idem = idem;
        this.versionGuard = versionGuard;
        this.config = config;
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
        // 战斗引擎在 service Map 里可能放 int[]/long[]/Number[]，不是 List；
        // Jackson 会把数组序列化成数组，但 proto 直连时必须自己识别原始数组。
        if (value.getClass().isArray() || value instanceof java.util.Collection<?>) {
            BattleEventValue.Builder arr = b.setKind(4);
            for (Number num : numbers(value)) {
                arr.addNums(num.longValue());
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
        for (Number n : numbers(raw)) {
            out.add(n.intValue());
        }
        return out;
    }

    /** Map 里可能是 Collection、int[]、long[]、Number[]；统一转 Number，避免 int[] 被当成空。 */
    private static java.util.List<Number> numbers(Object raw) {
        java.util.List<Number> out = new ArrayList<>();
        if (raw instanceof java.util.Collection<?> collection) {
            for (Object o : collection) {
                if (o instanceof Number n) {
                    out.add(n);
                }
            }
            return out;
        }
        if (raw instanceof int[] values) {
            for (int value : values) {
                out.add(value);
            }
            return out;
        }
        if (raw instanceof long[] values) {
            for (long value : values) {
                out.add(value);
            }
            return out;
        }
        if (raw instanceof Number[] values) {
            out.addAll(java.util.Arrays.asList(values));
        }
        return out;
    }

    // ---------------------------------------------------------------- 帧工具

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
