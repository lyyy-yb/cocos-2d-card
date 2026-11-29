package com.game.wave2.mail;

import com.game.ws.WsCommandRouter;
import com.game.ws.WsSessionRegistry;
import com.google.protobuf.Message;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.WebSocketSession;

/**
 * 邮件 / 公告的 WS 推送。
 *
 * <p><b>推不达不算丢</b>：推送失败（玩家不在线、连接刚断、socket 写失败）只记日志，
 * 绝不回抛到发信流程里——邮件已经落库了，客户端重连后靠列表接口拿未读数兜底。
 * 列表接口才是真相，推送只是「快了一步的红点」。
 *
 * <p><b>为什么不直接用 {@code WsFrameHandler.sendPush}</b>：那会让依赖变成环
 * （MailService → MailPushService → WsFrameHandler → WsCommandRouter → MailService），
 * Spring 直接启动失败。这里只依赖 {@link WsSessionRegistry}（无依赖的叶子）与
 * {@link WsCommandRouter#pushFrame}（静态方法，不构成 Bean 依赖）。
 * 代价是发帧的代码与 WsFrameHandler 里那份重复了几行——抽公共工具类的事留给 ws 包的维护者。
 */
@Profile("!local")
@Component
public class MailPushService {

    private static final Logger log = LoggerFactory.getLogger(MailPushService.class);

    private final WsSessionRegistry registry;
    private final JdbcTemplate jdbc;

    public MailPushService(WsSessionRegistry registry, JdbcTemplate jdbc) {
        this.registry = registry;
        this.jdbc = jdbc;
    }

    /**
     * 本服**在线**玩家。
     *
     * <p>先按服取玩家名册，再问登记表谁在线：登记表是按玩家存的，
     * 没法反查「这个服有谁在线」，所以名册只能从 player 表取。
     * 大服上这会扫全服玩家——真到了那个量级，得把「在线玩家集合」放进 Redis，
     * 那属于榜 / 推送的基建，不在本轮范围里。
     */
    public List<Long> onlinePlayersOfServer(long serverId) {
        List<Long> players = jdbc.queryForList(
                "SELECT id FROM player WHERE server_id = ?", Long.class, serverId);
        List<Long> online = new ArrayList<>();
        for (Long pid : players) {
            if (!registry.of(pid).isEmpty()) {
                online.add(pid);
            }
        }
        return online;
    }

    /** 推给一个玩家的全部在线连接。 */
    public void pushTo(long playerId, int pushCmd, Message body) {
        for (WebSocketSession session : registry.of(playerId)) {
            send(session, pushCmd, body);
        }
    }

    /**
     * 推给一批玩家。
     *
     * <p>内容逐人给：广播邮件里每个人的未读数不一样，所以 bodyOf 是「按玩家算内容」的函数，
     * 而不是一份内容发给所有人。
     */
    public void pushToAll(Collection<Long> playerIds, int pushCmd, Function<Long, Message> bodyOf) {
        for (Long pid : playerIds) {
            pushTo(pid, pushCmd, bodyOf.apply(pid));
        }
    }

    private void send(WebSocketSession session, int pushCmd, Message body) {
        try {
            if (!session.isOpen()) {
                return;
            }
            session.sendMessage(new BinaryMessage(
                    WsCommandRouter.pushFrame(pushCmd, body).toByteArray()));
        } catch (Exception e) {
            // 推不达不算丢：邮件在库里，客户端重连后从列表接口兜底
            log.warn("WS 推送失败 cmd={} session={} {}", pushCmd, session.getId(), e.getMessage());
        }
    }
}
