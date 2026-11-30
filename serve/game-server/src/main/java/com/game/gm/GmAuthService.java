package com.game.gm;

import com.game.biz.AuthService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.Collections;
import java.util.EnumSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * GM 鉴权：把「一把共享令牌」换成「账号 + 角色 + 权限」（schema-gm.md §2 G1~G3）。
 *
 * <p><b>两种模式，靠一个开关切换</b>（§G11）：
 * <ul>
 *   <li>{@code TOKEN}（默认，过渡期）——沿用 {@code X-Ops-Token}；<b>不查角色表</b>；</li>
 *   <li>{@code ROLE}（波 6 后）——只认 {@code gm_user} + {@code gm_role_perm}；
 *       {@code X-Ops-Token} <b>完全忽略</b>。</li>
 * </ul>
 *
 * <p><b>为什么不是「两条都过」</b>：两条都过等于令牌还在，角色只是装饰。
 * 过渡期的目的恰恰是让令牌退休，所以 {@code ROLE} 模式下哪怕令牌正确也不认——
 * 否则换人时改了角色、忘了换令牌，旧令牌依然是一把万能钥匙（负向用例 G-10）。
 *
 * <p><b>默认安全</b>（§G10）：{@code gm_user} 表为空 = 没有任何人能进后台，
 * 与「未配置令牌 = 接口关闭」是同一个取向：漏配的后果是「进不去」，不是「谁都能进」。
 */
@Profile("!local")
@Service
public class GmAuthService {

    private static final Logger log = LoggerFactory.getLogger(GmAuthService.class);

    /** 鉴权模式。 */
    public enum Mode {
        /** 过渡期：共享令牌，角色表不生效。 */
        TOKEN,
        /** 正式：账号 + 角色 + 权限，令牌退休。 */
        ROLE
    }

    /**
     * 一次 GM 请求的身份。
     *
     * @param accountId 账号 id（审计的 actor_id）
     * @param playerId  当前角色 id（幂等分桶用）
     * @param serverId  区服
     * @param name      玩家名快照（审计里存下来，改名后仍能查）
     * @param roleId    角色 id；TOKEN 模式为 0（没有角色这个概念）
     * @param roleKey   角色 key；TOKEN 模式为 "TOKEN"
     * @param perms     可用操作码
     * @param mode      本次鉴权走的模式
     */
    public record Principal(long accountId, long playerId, long serverId, String name,
                            int roleId, String roleKey, Set<GmPermission> perms, Mode mode) {

        public boolean can(GmPermission perm) {
            return perms.contains(perm);
        }
    }

    private final AuthService auth;
    private final JdbcTemplate jdbc;

    @Value("${game.gm.auth-mode:TOKEN}")
    private String authMode;

    @Value("${game.ops-token:}")
    private String opsToken;

    public GmAuthService(AuthService auth, JdbcTemplate jdbc) {
        this.auth = auth;
        this.jdbc = jdbc;
    }

    /**
     * 解析当前鉴权模式。
     *
     * <p>写错了不静默回退到 TOKEN——拼错 {@code ROLE} 却跑成令牌模式，
     * 等于「以为收紧了、其实没收紧」，这类错误必须在启动/首次调用时就炸出来。
     */
    public Mode mode() {
        if (authMode == null || authMode.isBlank()) {
            return Mode.TOKEN;
        }
        String v = authMode.trim().toUpperCase(java.util.Locale.ROOT);
        for (Mode m : Mode.values()) {
            if (m.name().equals(v)) {
                return m;
            }
        }
        throw new IllegalStateException(
                "game.gm.auth-mode 只能是 TOKEN 或 ROLE，实际：" + authMode);
    }

    /**
     * 认证 + 授权一次做完。
     *
     * <p>顺序是刻意的：<b>先 401 再 403</b>（§4）。没登录是「你是谁我不知道」，
     * 登录了但没权限是「我知道你是谁，但这件事你不能做」——两者给客户端的引导完全不同。
     *
     * @param token          玩家登录态（X-Auth-Token）
     * @param opsHeader      运营令牌（X-Ops-Token）；ROLE 模式下忽略
     * @param perm           本次要用的操作码
     */
    public Principal authorize(String token, String opsHeader, GmPermission perm) {
        AuthService.Session s = auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));

        Mode m = mode();
        return m == Mode.TOKEN ? authorizeByToken(s, opsHeader, perm) : authorizeByRole(s, perm);
    }

    /** TOKEN 模式：令牌正确即放行，权限集合 = 全部（现状语义，不缩减）。 */
    private Principal authorizeByToken(AuthService.Session s, String opsHeader, GmPermission perm) {
        if (opsToken == null || opsToken.isBlank()) {
            throw new BizException(ErrorCode.FORBIDDEN,
                    "GM 接口未开放（服务器未配置运营令牌，且 game.gm.auth-mode=TOKEN）");
        }
        if (opsHeader == null || !constantTimeEquals(opsHeader, opsToken)) {
            throw new BizException(ErrorCode.FORBIDDEN, "运营令牌无效");
        }
        String name = playerName(s.playerId());
        return new Principal(s.accountId(), s.playerId(), s.serverId(), name,
                0, "TOKEN", EnumSet.allOf(GmPermission.class), Mode.TOKEN);
    }

    /** ROLE 模式：gm_user → enabled → expire_at → 权限，四道门依次过。 */
    private Principal authorizeByRole(AuthService.Session s, GmPermission perm) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT u.role_id, u.enabled, u.expire_at, r.role_key "
                        + "FROM gm_user u LEFT JOIN gm_role r ON r.role_id = u.role_id "
                        + "WHERE u.account_id = ?",
                s.accountId());
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.FORBIDDEN, "该账号没有 GM 权限");
        }
        Map<String, Object> row = rows.get(0);
        if (!boolOf(row.get("enabled"))) {
            throw new BizException(ErrorCode.FORBIDDEN, "GM 授权已停用");
        }
        LocalDateTime expireAt = timeOf(row.get("expire_at"));
        if (expireAt != null && !expireAt.isAfter(LocalDateTime.now())) {
            throw new BizException(ErrorCode.FORBIDDEN, "GM 授权已过期");
        }
        int roleId = intOf(row.get("role_id"));
        String roleKey = row.get("role_key") == null ? "?" : String.valueOf(row.get("role_key"));

        Set<GmPermission> perms = new LinkedHashSet<>();
        List<String> keys = jdbc.queryForList(
                "SELECT perm_key FROM gm_role_perm WHERE role_id = ?", String.class, roleId);
        for (String k : keys) {
            GmPermission.of(k).ifPresent(perms::add);
        }
        if (!perms.contains(perm)) {
            throw new BizException(ErrorCode.FORBIDDEN,
                    "角色 " + roleKey + " 没有 " + perm.name() + " 权限");
        }
        String name = playerName(s.playerId());
        return new Principal(s.accountId(), s.playerId(), s.serverId(), name,
                roleId, roleKey, Collections.unmodifiableSet(perms), Mode.ROLE);
    }

    /**
     * 只解析登录态，<b>不校验任何权限</b>，失败返回空。
     *
     * <p>专给失败路径的审计用：鉴权抛了 403，但「是谁想干这件事」仍要记下来。
     * 不能拿它当放行依据——它连 gm_user 都不查。
     */
    public Optional<Principal> peek(String token) {
        return auth.authenticate(token).map(s -> new Principal(
                s.accountId(), s.playerId(), s.serverId(), playerName(s.playerId()),
                0, "?", Collections.emptySet(), mode()));
    }

    /** 玩家名快照：查不到就退回 accountId 文本，审计里不能出现 null。 */
    private String playerName(long playerId) {
        try {
            List<String> names = jdbc.queryForList(
                    "SELECT name FROM player WHERE id = ?", String.class, playerId);
            if (!names.isEmpty() && names.get(0) != null && !names.get(0).isBlank()) {
                return names.get(0);
            }
        } catch (RuntimeException e) {
            log.warn("GM 鉴权: 取玩家名失败 playerId={} err={}", playerId, e.toString());
        }
        return "player:" + playerId;
    }

    /** 常量时间比较，避免按字节短路泄漏令牌长度/前缀。 */
    private static boolean constantTimeEquals(String a, String b) {
        if (a.length() != b.length()) {
            return false;
        }
        int diff = 0;
        for (int i = 0; i < a.length(); i++) {
            diff |= a.charAt(i) ^ b.charAt(i);
        }
        return diff == 0;
    }

    private static boolean boolOf(Object v) {
        if (v instanceof Boolean b) {
            return b;
        }
        if (v instanceof Number n) {
            return n.intValue() != 0;
        }
        return false;
    }

    private static int intOf(Object v) {
        return v instanceof Number n ? n.intValue() : 0;
    }

    private static LocalDateTime timeOf(Object v) {
        if (v instanceof Timestamp ts) {
            return ts.toLocalDateTime();
        }
        if (v instanceof LocalDateTime dt) {
            return dt;
        }
        return null;
    }

    /** 仅在测试里注入配置用。 */
    void overrideForTest(String mode, String token) {
        this.authMode = mode;
        this.opsToken = token;
    }

    /** 当前令牌是否已配置（测试与健康检查用）。 */
    public boolean tokenConfigured() {
        return opsToken != null && !opsToken.isBlank();
    }

    /** 空权限集合（401 场景审计用）。 */
    static Set<GmPermission> none() {
        return Optional.<Set<GmPermission>>of(EnumSet.noneOf(GmPermission.class)).get();
    }
}
