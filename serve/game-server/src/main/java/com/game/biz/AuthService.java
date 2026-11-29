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
import org.springframework.dao.CannotAcquireLockException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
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
        return login(phone, serverId, guest, null);
    }

    /**
     * 登录（可带安装级设备号）。
     *
     * <p>设备号只对<b>游客</b>有意义：同一设备复用同一个游客账号（见
     * {@link #findOrCreateGuestAccount}）；手机号登录完全忽略它——
     * 否则拿到别人设备号就能顶号。
     *
     * <p><b>为什么用 READ COMMITTED</b>：并发冷启时，同一设备的多个请求会落在
     * 不同的登录事务上，后到的那个必须看到先到的那个**刚提交的账号与角色**。
     * MySQL 默认的 REPEATABLE READ 会把读视图定死在事务的第一次普通读上——
     * 那样后到的请求永远看不见对方的提交：撞唯一键后重查是空的，
     * 连防沉迷读的账号行也会查不到（实测 6 线程必现）。
     * 副作用是好的：READ COMMITTED 下普通 SELECT 不加间隙锁，
     * 上轮那个「并发冷启互等成死锁」的根因也一并消失。
     *
     * @param phone    手机号；游客登录传 null
     * @param serverId 区服
     * @param guest    是否游客登录
     * @param deviceId 安装级设备号（客户端生成的 UUID）；可为 null
     * @return 登录结果（playerId / token / 档案）
     */
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> login(String phone, long serverId, boolean guest, String deviceId) {
        new ServerService(jdbc).requireEnterable(serverId);

        String loginId = guest ? generateGuestPhone() : normalizePhone(phone);
        if (!guest && loginId == null) {
            throw new BizException(ErrorCode.PARAM_INVALID, "手机号格式不正确");
        }

        Long accountId = guest
                ? findOrCreateGuestAccount(deviceId, loginId)
                : findOrCreateAccount(loginId, "OFFICIAL");
        playtime.checkLoginAllowed(accountId);

        Long playerId = findOrCreatePlayer(accountId, serverId, loginId);
        playtime.checkSessionQuota(playerId, isMinorAccount(accountId));

        // 顶号要**按玩家串行**：并发登录同一个号时，多个事务同时 UPDATE session 会互撞——
        // 那条 UPDATE 是范围扫描，会拿间隙锁，而随后 INSERT 新会话要拿插入意向锁，
        // 两个锁互相等 → 死锁（实测 6 线程同设备冷启必现）。
        // 用主键行锁把这一段串起来：行锁不拿间隙锁，不会和 session 的插入互等。
        // 顶号本来就是「一个号同时只有一个有效会话」，串行化正是它要的语义。
        lockPlayerForSessionChanges(playerId);
        // 顶号：先把该玩家所有旧会话标记掉，再发新令牌。
        // 两步必须在同一个事务里——否则出现「新令牌已发但旧会话还活着」的窗口，
        // 那个窗口里两个设备能同时操作同一个号。
        kickOldSessions(playerId);
        String token = issueToken(accountId, playerId, serverId);
        // 会话起点必须在这里落一次：没有它，在线时长永远不会被累计，
        // 防沉迷的每日配额也就永远触发不了（详见 PlaytimeGuardService）。
        playtime.beginSession(playerId);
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
            // 时长由防沉迷服务自己按业务时钟算，调用方不再自己算一遍
            // （两套口径差几分钟没人说得清，最后谁也说不清超时那会儿玩了多久）。
            playtime.endSession(s.playerId());
            jdbc.update("DELETE FROM session WHERE token = ?", token);
        });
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
                        + "p.server_id, p.config_version, p.account_id, w.coin, w.silver, w.stamina, w.diamond "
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
        // accountId 以 DB 为准：调用方传的可能是 0（WS 路由只拿得到 playerId），
        // 用参数会把玩家档案里的账号抹成 0，客户端拿它去对账就对不上了。
        out.put("accountId", asLong(p.get("account_id")));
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

    /**
     * 游客账号按**设备号**去重。
     *
     * <p>为什么：以前游客登录每次都新建账号（随机虚拟手机号），
     * 于是「冷启一次 = 一个新号」——新手福利被反复刷、排行榜被垃圾号刷屏。
     *
     * <p>口径：
     * <ul>
     *   <li>设备号是**安装级**的（客户端生成 UUID 存本地），同一设备再次游客登录 → 复用同一账号；</li>
     *   <li>设备号只作**游客账号的去重键**，不是登录凭据：手机号账号永远不按设备号合并
     *       （否则拿到别人设备号就能顶号）；</li>
     *   <li>换机**不继承**（设备号是安装级）；换机继承属于「账号绑定」，不在本轮；</li>
     *   <li>没有设备号（老客户端）→ 退回旧行为，每次一个新号。</li>
     * </ul>
     *
     * <p>并发冷启（同一设备两个请求同时进来）靠唯一索引
     * {@code uk_account_device} 兜底：先查后插会插出两个号，
     * 第二个请求撞唯一键 → 重查复用同一个账号。
     */
    private Long findOrCreateGuestAccount(String deviceId, String loginId) {
        String dev = normalizeDeviceId(deviceId);
        if (dev == null) {
            // 没有设备号（老客户端）：保持旧行为，不做去重
            return findOrCreateAccount(loginId, "GUEST");
        }
        // 这里**不能**加 FOR UPDATE：查不到时它会拿间隙锁，
        // 同一设备的多个并发冷启会互相等成死锁（实测 6 线程必现 CannotAcquireLock）。
        // 并发正确性交给唯一索引 uk_account_device：撞键的请求重查复用同一个账号。
        List<Long> found = jdbc.query(
                "SELECT id FROM account WHERE provider = 'GUEST' AND device_id = ?",
                (rs, i) -> rs.getLong(1), dev);
        if (!found.isEmpty()) {
            return found.get(0);
        }
        try {
            jdbc.update("INSERT INTO account (phone, provider, device_id) VALUES (?, 'GUEST', ?)", loginId, dev);
        } catch (DuplicateKeyException dup) {
            // 并发冷启：唯一索引把后来的请求拦下来了 → 重查复用同一个账号
            //
            // 为什么这里重查能看见对方那行：login 整个事务用 READ COMMITTED
            //（见 login 的 javadoc），每条语句都读**最新已提交**的数据，
            // 不是第一次普通读定死的快照。撞唯一键的那一刻，对方那笔已经提交了，
            // 所以这里一定能查到。
            //
            // 为什么不用 FOR UPDATE：登录事务后面还要往 player 里插一行，
            // 而 player.account_id 上有指向 account 的外键——插子行要再拿一次父行的锁。
            // 拿着父行的排他锁去插子行，会和另一个同样在等父行锁的事务形成死锁环
            //（实测：6 线程并发冷启必现 Deadlock found when trying to get lock）。
            List<Long> again = jdbc.query(
                    "SELECT id FROM account WHERE provider = 'GUEST' AND device_id = ?",
                    (rs, i) -> rs.getLong(1), dev);
            if (!again.isEmpty()) {
                return again.get(0);
            }
            throw dup;
        } catch (CannotAcquireLockException locked) {
            // 间隙锁互撞（理论上去了 FOR UPDATE 就不会发生，留着是因为不能假设"理论上"）：
            // 锁等待超时不是业务错误，交给上层重试比在这里吞掉更诚实。
            throw locked;
        }
        return jdbc.queryForObject(
                "SELECT id FROM account WHERE provider = 'GUEST' AND device_id = ?", Long.class, dev);
    }

    /**
     * 设备号归一：去空白、长度上限 64（与列宽一致）；空/超长一律当作「没有设备号」。
     *
     * <p>超长当没有而不是报错：设备号是客户端给的辅助字段，
     * 为它把整个登录打失败没有意义（游客照样能进）。
     */
    private static String normalizeDeviceId(String deviceId) {
        if (deviceId == null) {
            return null;
        }
        String trimmed = deviceId.trim();
        if (trimmed.isEmpty() || trimmed.length() > 64) {
            return null;
        }
        return trimmed;
    }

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
                // 两种冲突要分开看：
                //   1) 同一个账号 + 同一区服已经建过号（并发冷启撞 uk_account_server）
                //      → 直接用那个号，别再试名字：换名字解决不了这个冲突；
                //   2) 角色名被别人占了（uk_server_name）→ 换个名字再试。
                List<Long> again = jdbc.query(
                        "SELECT id FROM player WHERE account_id = ? AND server_id = ?",
                        (rs, i) -> rs.getLong(1), accountId, serverId);
                if (!again.isEmpty()) {
                    return again.get(0);
                }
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
    /**
     * 把「会话增删」这一段按玩家串行化（主键行锁）。
     *
     * <p>为什么需要：顶号那条 {@code UPDATE session ... WHERE player_id = ?} 是范围扫描，
     * 会拿间隙锁；而紧接着的 {@code INSERT session} 要拿插入意向锁——
     * 两个并发登录同一玩家的事务会互相等成死锁。
     * 主键行锁只锁这一行，不拿间隙锁，所以不会和 session 的插入互等。
     */
    private void lockPlayerForSessionChanges(long playerId) {
        jdbc.queryForObject("SELECT id FROM player WHERE id = ? FOR UPDATE", Long.class, playerId);
    }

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
