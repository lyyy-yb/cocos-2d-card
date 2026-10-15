package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.SharedConfig;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 登录与会话（S0）。
 *
 * <p>当前只做游客登录 + 手机号登录两条入口，实名走 mock。
 * 手机号登录**不接短信验证码**：验证码发码需要第三方短信通道，
 * S0 阶段用「手机号直接登录」占位并显式标注，等 S4 接入。
 *
 * <p>会话令牌自己生成、自己存表（MVP 阶段不用 Redis）：
 * Redis 是 S1 的优化项，但会话表在项目里必须<b>第一天就存在</b>——
 * 后补时正在登录的玩家全部要掉线。
 */
@Profile("!local")
@Service
public class AuthService {

    private static final org.slf4j.Logger log =
            org.slf4j.LoggerFactory.getLogger(AuthService.class);

    /** 会话有效期（秒），取自 const.json。 */
    private final long sessionTtlSeconds;
    /** 剩余寿命低于一半时滑动续期。 */
    private final int slideRefreshRatio;

    private final JdbcTemplate jdbc;
    private final SecureRandom random = new SecureRandom();
    /** 新角色的配置版本，落进 player.config_version 供排障追溯。 */
    private final String configVersion;
    private final SettleService settle;
    private final SensitiveWordService sensitive;
    private final PlaytimeGuardService playtime;

    public AuthService(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                       SensitiveWordService sensitive, PlaytimeGuardService playtime) {
        this.jdbc = jdbc;
        this.configVersion = config.configVersion();
        this.sessionTtlSeconds = config.requireConst("session.ttl_seconds");
        this.slideRefreshRatio = config.requireConstInt("session.slide_refresh_ratio");
        this.settle = settle;
        this.sensitive = sensitive;
        this.playtime = playtime;
    }

    /** 会话信息。会话校验通过后，接口靠它拿 accountId / playerId / serverId。 */
    public record Session(long accountId, long playerId, long serverId, String token) {
    }

    /**
     * 登录。
     *
     * <p><b>顶号策略：新登录踢旧</b>（2026-10-14 拍板）。同一 player 登录后，
     * 之前所有会话被标记为 kicked，旧设备上的下一次请求会拿到
     * {@link ErrorCode#SESSION_KICKED} 而不是笼统的"会话已失效"——
     * 两者对客户端的引导完全不同：过期该重新登录，被顶号则不该反复弹登录框。
     *
     * @param phone    手机号；游客登录传 null，服务端生成虚拟号
     * @param serverId 目标区服
     * @return 账号 id、令牌、玩家档案
     */
    @Transactional
    public Map<String, Object> login(String phone, long serverId, boolean guest) {
        new ServerService(jdbc).requireEnterable(serverId);

        String loginId = guest ? generateGuestPhone() : normalizePhone(phone);
        if (!guest && loginId == null) {
            throw new BizException(ErrorCode.PARAM_INVALID, "手机号格式不正确");
        }

        Long accountId = findOrCreateAccount(loginId, guest ? "GUEST" : "OFFICIAL");
        playtime.checkLoginAllowed(accountId);

        Long playerId = findOrCreatePlayer(accountId, serverId, loginId);
        playtime.checkSessionQuota(playerId, isMinorAccount(accountId));

        // 顶号：先把该玩家所有旧会话标记掉，再发新令牌。
        // 两步必须在同一个事务里——否则出现「新令牌已发但旧会话还活着」的窗口，
        // 那个窗口里两个设备能同时操作同一个号。
        kickOldSessions(playerId);
        String token = issueToken(accountId, playerId, serverId);
        return Map.of(
                "accountId", accountId,
                "playerId", playerId,
                "serverId", serverId,
                "token", token,
                "expiresIn", sessionTtlSeconds,
                "guest", guest);
    }

    /**
     * 校验令牌并滑动续期。
     *
     * @return 会话信息；令牌无效或**过期**返回 empty，**不抛异常**——
     *         每个接口都判断一遍会话，把 401 语义搅乱不如统一在这里返回
     * @throws BizException 令牌是**被新登录顶掉**的（{@link ErrorCode#SESSION_KICKED}）。
     *         这条刻意不返回 empty：被顶号与过期对客户端是完全不同的处境，
     *         混成同一个"登录已失效"会导致旧设备反复弹登录框。
     */
    public Optional<Session> authenticate(String token) {
        if (token == null || token.isBlank()) {
            return Optional.empty();
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT token, account_id, player_id, server_id, expires_at, kicked_at FROM session "
                        + "WHERE token = ?", token);
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        Map<String, Object> row = rows.get(0);

        if (row.get("kicked_at") != null) {
            // 顶号优先于过期判断：一个被踢的会话即使还没到过期时间也必须失效
            throw new BizException(ErrorCode.SESSION_KICKED,
                    "账号已在其它设备登录，当前设备已被顶下线");
        }

        LocalDateTime expiresAt = asLocalDateTime(row.get("expires_at"));
        LocalDateTime now = LocalDateTime.now();
        LocalDateTime threshold = now.plusSeconds(sessionTtlSeconds / slideRefreshRatio);
        if (expiresAt.isBefore(now)) {
            jdbc.update("DELETE FROM session WHERE token = ?", token);
            return Optional.empty();
        }
        // 滑动过期：剩余不足一半就续满整个周期
        if (expiresAt.isBefore(threshold)) {
            jdbc.update("UPDATE session SET expires_at = ? WHERE token = ?",
                    Timestamp.valueOf(now.plusSeconds(sessionTtlSeconds)), token);
        }

        return Optional.of(new Session(
                ((Number) row.get("account_id")).longValue(),
                ((Number) row.get("player_id")).longValue(),
                ((Number) row.get("server_id")).longValue(),
                token));
    }

    /** 退出登录，删会话。会话表记着起始时间，这里顺带把本次时长累加进 playtime。 */
    public void logout(String token) {
        // 被顶号的会话也要能正常登出：登出是幂等清理，不该因为会话状态异常就报 401，
        // 否则旧设备点了"退出"反而弹出一个看不懂的错误。
        Optional<Session> session;
        try {
            session = authenticate(token);
        } catch (BizException e) {
            if (e.code() != ErrorCode.SESSION_KICKED) {
                throw e;
            }
            jdbc.update("DELETE FROM session WHERE token = ?", token);
            return;
        }
        session.ifPresent(s -> {
            long minutes = minutesSinceSessionStart(s.playerId());
            playtime.endSession(s.playerId(), minutes);
            jdbc.update("DELETE FROM session WHERE token = ?", token);
        });
    }

    private long minutesSinceSessionStart(long playerId) {
        // 同上：0 行时 queryForObject 会抛异常，"没开过会话"是正常情况
        java.sql.Timestamp start = jdbc.query(
                "SELECT session_start FROM player_playtime WHERE player_id = ? AND stat_date = CURDATE()",
                rs -> rs.next() ? rs.getTimestamp(1) : null, playerId);
        if (start == null) {
            return 0;
        }
        return Math.max(0, java.time.Duration.between(
                start.toLocalDateTime(), LocalDateTime.now()).toMinutes());
    }

    /**
     * 实名认证（S0 mock）。
     *
     * <p>只写状态与出生年月，**不接第三方核验**。S4 才替换成国家实名系统。
     * 但出生年月现在就落库：防沉迷与未成年人充值限额要用，
     * 后补这一列时线上玩家要全体重新填一次。
     */
    public void submitRealname(long accountId, String realnameId, String birthYm) {
        String normalized = normalizeBirthYm(birthYm);
        int updated = jdbc.update(
                "UPDATE account SET realname_status = 1, realname_id = ?, birth_ym = ? WHERE id = ?",
                realnameId, normalized, accountId);
        if (updated != 1) {
            throw new BizException(ErrorCode.NOT_FOUND, "账号不存在: " + accountId);
        }
    }

    /**
     * 出生年月归一化，只留 {@code YYYY-MM}（列是 CHAR(7)）。
     *
     * <p>收 {@code YYYY-MM-DD} 是因为客户端与身份证上的日期通常带日，
     * 直接报"格式错误"会把人挡在门外，而这里多存一个日对防沉迷毫无影响。
     *
     * <p>用 {@code matcher} 不用 {@code String.matches}：后者要求<b>整串</b>匹配，
     * {@code "\d{4}-\d{2}"} 匹配不上 {@code "1995-06-01"}——这个坑踩过一次。
     */
    private static String normalizeBirthYm(String raw) {
        if (raw == null) {
            throw new BizException(ErrorCode.PARAM_INVALID, "出生年月不能为空");
        }
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("^(\\d{4})-(\\d{2})(-\\d{2})?$")
                .matcher(raw.trim());
        if (!m.matches()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "出生年月格式应为 YYYY-MM 或 YYYY-MM-DD，实际收到 \"" + raw + "\"");
        }
        return m.group(1) + "-" + m.group(2);
    }

    public Map<String, Object> profile(long accountId, long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT a.realname_status, a.birth_ym, p.name, p.level, p.exp, p.power, "
                        + "p.server_id, p.config_version, w.coin, w.silver, w.stamina, w.diamond "
                        + "FROM player p JOIN account a ON a.id = p.account_id "
                        + "LEFT JOIN wallet w ON w.player_id = p.id WHERE p.id = ?", playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        Map<String, Object> p = rows.get(0);

        // 用 LinkedHashMap 而不是 Map.of：条目超过 10 对 Map.of 不接受，
        // 而且这里还要放 null（未实名时 birth_ym 为空），Map.of 会直接 NPE。
        Map<String, Object> wallet = new LinkedHashMap<>();
        wallet.put("coin", asLong(p.get("coin")));
        wallet.put("silver", asLong(p.get("silver")));
        wallet.put("stamina", asLong(p.get("stamina")));
        wallet.put("diamond", asLong(p.get("diamond")));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("playerId", playerId);
        out.put("accountId", accountId);
        out.put("name", p.get("name"));
        out.put("level", p.get("level"));
        out.put("exp", p.get("exp"));
        out.put("power", p.get("power"));
        out.put("serverId", p.get("server_id"));
        out.put("configVersion", p.get("config_version"));
        out.put("realnameStatus", p.get("realname_status"));
        // 未实名时 birth_ym 为 null，直接放进响应会被 Jackson 序列化成 null，
        // 客户端拿到 null 拼字符串容易炸，这里统一给空串。
        out.put("birthYm", p.get("birth_ym") == null ? "" : p.get("birth_ym"));
        out.put("wallet", wallet);
        return out;
    }

    private static long asLong(Object v) {
        return v instanceof Number n ? n.longValue() : 0L;
    }

    /**
     * 时间列的统一取法。
     *
     * <p><b>不要直接强转 Timestamp</b>：MySQL 驱动对 {@code DATETIME} 返回的是
     * {@code java.time.LocalDateTime}，强转会抛 ClassCastException——
     * 而且只在真连库时才炸，单测根本碰不到。
     */
    private static LocalDateTime asLocalDateTime(Object v) {
        if (v instanceof LocalDateTime dt) {
            return dt;
        }
        if (v instanceof Timestamp ts) {
            return ts.toLocalDateTime();
        }
        if (v instanceof java.util.Date d) {
            return new Timestamp(d.getTime()).toLocalDateTime();
        }
        throw new IllegalArgumentException("无法识别的数据库时间类型: " + v.getClass().getName());
    }

    // ---------------------------------------------------------------- 内部

    private Long findOrCreateAccount(String loginId, String provider) {
        List<Long> found = jdbc.query(
                "SELECT id FROM account WHERE phone = ? AND provider = ? FOR UPDATE",
                (rs, i) -> rs.getLong(1), loginId, provider);
        if (!found.isEmpty()) {
            return found.get(0);
        }
        jdbc.update("INSERT INTO account (phone, provider) VALUES (?, ?)", loginId, provider);
        return jdbc.queryForObject(
                "SELECT id FROM account WHERE phone = ? AND provider = ?",
                Long.class, loginId, provider);
    }

    private Long findOrCreatePlayer(long accountId, long serverId, String loginId) {
        List<Long> found = jdbc.query(
                "SELECT id FROM player WHERE account_id = ? AND server_id = ?",
                (rs, i) -> rs.getLong(1), accountId, serverId);
        if (!found.isEmpty()) {
            return found.get(0);
        }

        // 角色名默认取登录号后 6 位；重名时加序号兜底（唯一键冲突会重试）
        String base = loginId.length() > 6 ? loginId.substring(loginId.length() - 6) : loginId;
        for (int attempt = 0; attempt < 10; attempt++) {
            String candidate = attempt == 0 ? base : base + "_" + attempt;
            // 名字过敏感词。系统生成的名字也可能撞上（如含"admin"片段），
            // 所以生成后必须查一次，而不是只在玩家自填名时查。
            try {
                sensitive.requireCleanName(candidate);
            } catch (BizException blocked) {
                candidate = "玩家" + (attempt + 1);
            }
            try {
                // config_version 必填：排障时要能看出「这个玩家的战力是用哪张表算的」。
                // 故意不给这一列设数据库默认值——默认值会让漏传变成静默的空版本，
                // 到排障那天没人记得它该是什么。
                jdbc.update("INSERT INTO player (account_id, server_id, name, config_version) "
                                + "VALUES (?, ?, ?, ?)",
                        accountId, serverId, candidate, configVersion);
                Long playerId = jdbc.queryForObject(
                        "SELECT id FROM player WHERE account_id = ? AND server_id = ?",
                        Long.class, accountId, serverId);
                createWallet(playerId);
                // 初始资源必须走 settle：它会记流水，将来玩家问"我的第一笔银两哪来的"
                // 时能查得到。直接 UPDATE wallet 会让新角色的起点变成一笔糊涂账。
                settle.grantInitial(playerId, null);
                return playerId;
            } catch (org.springframework.dao.DuplicateKeyException dup) {
                // 名字被占用或并发插入，换个名字再试
            }
        }
        throw new IllegalStateException("角色创建失败：名字候选全部被占用，account=" + accountId);
    }

    private void createWallet(long playerId) {
        jdbc.update("INSERT IGNORE INTO wallet (player_id, coin, silver, stamina) VALUES (?, 0, 0, 0)",
                playerId);
    }

    /** 账号是否未成年（未实名按成年人处理，见 PlaytimeGuardService 的说明）。 */
    private boolean isMinorAccount(Long accountId) {
        String birthYm = jdbc.queryForObject(
                "SELECT birth_ym FROM account WHERE id = ?", String.class, accountId);
        Integer status = jdbc.queryForObject(
                "SELECT realname_status FROM account WHERE id = ?", Integer.class, accountId);
        if (status == null || status != 1 || birthYm == null || birthYm.length() < 7) {
            return false;
        }
        try {
            return playtime.isMinor(birthYm);
        } catch (BizException dirty) {
            log.warn("账号 {} 出生年月异常，按成年人处理: {}", accountId, dirty.getMessage());
            return false;
        }
    }

    /**
     * 顶掉该玩家的所有旧会话。
     *
     * <p>标记而非删除：留着 {@code kicked_at} 才能让旧设备收到"被顶号"而不是
     * "会话失效"，也留着客诉排查的线索（"我什么时候被踢的"）。
     * 过期会话不写这里——它已经有 {@code expires_at} 这套语义。
     */
    private void kickOldSessions(long playerId) {
        jdbc.update("UPDATE session SET kicked_at = NOW() "
                + "WHERE player_id = ? AND kicked_at IS NULL", playerId);
    }

    private String issueToken(long accountId, long playerId, long serverId) {
        byte[] buf = new byte[24];
        random.nextBytes(buf);
        StringBuilder sb = new StringBuilder(48);
        for (byte b : buf) {
            sb.append(String.format("%02x", b));
        }
        String token = sb.toString();
        jdbc.update("INSERT INTO session (token, account_id, player_id, server_id, expires_at) "
                        + "VALUES (?, ?, ?, ?, ?)",
                token, accountId, playerId, serverId,
                Timestamp.valueOf(LocalDateTime.now().plusSeconds(sessionTtlSeconds)));
        return token;
    }

    /** 游客虚拟手机号：与真实号码段区分，便于后台识别与风控。 */
    private String generateGuestPhone() {
        // nextLong(bound) 而不是 nextInt：11 位数字早就超出 int 范围了，
        // 用 nextInt 再拼字符串会得到 10 位以内，账号重名率异常高。
        return "guest" + String.format("%011d", random.nextLong(100_000_000_000L));
    }

    private static String normalizePhone(String phone) {
        if (phone == null) {
            return null;
        }
        String trimmed = phone.trim();
        return trimmed.matches("1\\d{10}") ? trimmed : null;
    }
}
