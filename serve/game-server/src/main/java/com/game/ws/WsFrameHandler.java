package com.game.ws;

import com.game.biz.AuthService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.google.protobuf.ByteString;
import com.google.protobuf.InvalidProtocolBufferException;
import java.util.List;
import net.FrameOuterClass.Frame;
import net.Push.PushBalanceChanged;
import net.Push.PushSessionExpired;
import net.Push.PushSessionKicked;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.SubProtocolCapable;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.BinaryWebSocketHandler;

/**
 * WS 帧处理：二进制 Frame 进出。
 *
 * <p><b>每帧都校验会话</b>：会话可能被顶号（玩家在另一台设备登录）
 * 或过期。WS 连接建好之后不会自动失效，所以每条帧都用 token 复查一次——
 * 顶号时立刻回一条 PUSH_SESSION_KICKED 并拒掉后续帧。
 *
 * <p>每帧一次会话查询是有成本的（一次 DB 往返）。本期可接受；
 * 量大之后可以改成「登录时把会话状态推进缓存，踢号时推事件失效缓存」。
 */
@Component
public class WsFrameHandler extends BinaryWebSocketHandler implements SubProtocolCapable {

    private static final Logger log = LoggerFactory.getLogger(WsFrameHandler.class);

    private final AuthService auth;
    private final WsCommandRouter router;
    private final WsSessionRegistry registry;
    private final WsProperties props;

    public WsFrameHandler(AuthService auth, WsCommandRouter router,
                          WsSessionRegistry registry, WsProperties props) {
        this.auth = auth;
        this.router = router;
        this.registry = registry;
        this.props = props;
    }

    /** 协商的子协议：客户端必须带上它，服务端原样回显。 */
    @Override
    public List<String> getSubProtocols() {
        return List.of(props.getSubprotocol());
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        Object playerId = session.getAttributes().get(WsHandshakeInterceptor.ATTR_PLAYER_ID);
        if (playerId instanceof Long id) {
            registry.register(id, session);
        }
        log.info("WS 连接建立 session={} player={}", session.getId(), playerId);
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        Object playerId = session.getAttributes().get(WsHandshakeInterceptor.ATTR_PLAYER_ID);
        if (playerId instanceof Long id) {
            registry.unregister(id, session);
        }
        log.info("WS 连接关闭 session={} status={}", session.getId(), status.getCode());
    }

    @Override
    protected void handleBinaryMessage(WebSocketSession session, BinaryMessage message) {
        Frame req;
        try {
            req = Frame.parseFrom(message.getPayload().array());
        } catch (InvalidProtocolBufferException e) {
            send(session, Frame.newBuilder()
                    .setCmd(0)
                    .setCode(ErrorCode.PARAM_INVALID.code())
                    .setBody(ByteString.copyFromUtf8("帧解码失败：" + e.getMessage()))
                    .build());
            return;
        }

        // 会话复查：顶号 / 过期都要立刻告诉客户端
        String token = (String) session.getAttributes().get(WsHandshakeInterceptor.ATTR_TOKEN);
        try {
            if (auth.authenticate(token).isEmpty()) {
                sendPush(session, WsCmd.PUSH_SESSION_EXPIRED, PushSessionExpired.newBuilder()
                        .setReason("登录已失效，请重新登录").build());
                send(session, error(req, ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
                return;
            }
        } catch (BizException kicked) {
            boolean isKick = kicked.code() == ErrorCode.SESSION_KICKED;
            sendPush(session,
                    isKick ? WsCmd.PUSH_SESSION_KICKED : WsCmd.PUSH_SESSION_EXPIRED,
                    isKick
                            ? PushSessionKicked.newBuilder().setReason(kicked.getMessage()).build()
                            : PushSessionExpired.newBuilder().setReason(kicked.getMessage()).build());
            send(session, error(req, kicked.code(), kicked.getMessage()));
            return;
        }

        Frame resp = router.handle(session, req);
        if (resp != null) {
            send(session, resp);
            pushBalancesIfChanged(session, req, resp);
        }
    }

    /**
     * 战斗 / 扫荡结算后余额变了：推给该玩家的**其它**连接。
     *
     * <p>发起这次请求的连接已经拿到响应体了，不必再推一遍；
     * 但同一玩家在另一台设备上的连接还在，那些连接该知道余额变了。
     */
    private void pushBalancesIfChanged(WebSocketSession session, Frame req, Frame resp) {
        if (resp.getCode() != 0) {
            return;
        }
        if (req.getCmd() != WsCmd.BATTLE_CHALLENGE && req.getCmd() != WsCmd.BATTLE_SWEEP) {
            return;
        }
        java.util.List<net.Player.BalanceItem> balances;
        try {
            balances = req.getCmd() == WsCmd.BATTLE_CHALLENGE
                    ? battle.Battle.BattleChallengeResponse.parseFrom(resp.getBody()).getBalancesList()
                    : battle.Battle.BattleSweepResponse.parseFrom(resp.getBody()).getBalancesList();
        } catch (InvalidProtocolBufferException e) {
            return;
        }
        if (balances.isEmpty()) {
            return;
        }
        Object playerId = session.getAttributes().get(WsHandshakeInterceptor.ATTR_PLAYER_ID);
        if (!(playerId instanceof Long id)) {
            return;
        }
        net.Push.PushBalanceChanged body = net.Push.PushBalanceChanged.newBuilder()
                .addAllBalances(balances)
                .build();
        for (WebSocketSession other : registry.of(id)) {
            if (!other.getId().equals(session.getId())) {
                sendPush(other, WsCmd.PUSH_BALANCE_CHANGED, body);
            }
        }
    }

    /** 推一条服务端主动消息（cmd >= 10000，没有 seq 配对）。 */
    public void sendPush(WebSocketSession session, int cmd, com.google.protobuf.Message body) {
        Frame frame = Frame.newBuilder()
                .setSeq(0)
                .setCmd(cmd)
                .setCode(0)
                .setBody(ByteString.copyFrom(body.toByteArray()))
                .build();
        send(session, frame);
    }

    private void send(WebSocketSession session, Frame frame) {
        try {
            if (session.isOpen()) {
                session.sendMessage(new BinaryMessage(frame.toByteArray()));
            }
        } catch (Exception e) {
            log.warn("WS 回帧失败 session={}", session.getId(), e);
        }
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
}
