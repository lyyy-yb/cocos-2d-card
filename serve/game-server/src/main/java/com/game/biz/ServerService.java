package com.game.biz;

import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 区服列表（总计划 §2.5 逻辑服架构）。
 *
 * <p>「插一行 server 记录就能出现第二个服」是这个接口的全部意义——
 * 所以它直接读表，不做任何缓存，也不在代码里写死服列表。
 */
@Profile("!local")
@Service
public class ServerService {

    private final JdbcTemplate jdbc;

    public ServerService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * 返回全部区服。列表接口<b>不过滤</b>已选中的服——客户端要能展示全部，
     * 由它自己标"当前"。
     *
     * <p>刻意不进统一响应外壳：登录前的第一个请求，客户端还没有 rid 与 traceId 约定。
     */
    public List<Map<String, Object>> list() {
        return jdbc.queryForList(
                "SELECT id, name, status, recommend, open_at, seq FROM server "
                        + "WHERE status <> 2 ORDER BY seq ASC, id ASC");
    }

    /** 校验区服是否存在且可进入；不存在直接抛错，不静默落到 1 号服。 */
    public void requireEnterable(long serverId) {
        Integer cnt = jdbc.queryForObject(
                "SELECT COUNT(*) FROM server WHERE id = ? AND status <> 2", Integer.class, serverId);
        if (cnt == null || cnt == 0) {
            throw new com.game.common.BizException(
                    com.game.common.ErrorCode.PARAM_INVALID,
                    "区服 " + serverId + " 不存在或当前不可进入，请重新拉取服务器列表");
        }
    }
}
