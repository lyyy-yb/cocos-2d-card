package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.SharedConfig;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.Period;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 防沉迷（04 S1）。
 *
 * <p>S0 已在建表时留下 {@code birth_ym} 与 {@code realname_status}，这里把它们用起来：
 * 未成年人只在配置的时间窗内可玩，超时拒绝继续。
 *
 * <p><b>当前是本地实现</b>：时段与时长阈值取自 {@code const.json}
 * （{@code minor.playtime_window_start/end}、{@code compliance.daily_minutes_*}），
 * M4 接入国家防沉迷实名系统后换成国家下发的时长，并保留本地时长上限作为兜底。
 *
 * <p>未实名账号按成年人规则放行，但会打 WARN：国内发行的合规要求是
 * 未实名不得进入游戏，真实拦截由 M4 的实名接口负责，这里不越权拦，
 * 否则会挡住大量刚进游戏的正常玩家。
 *
 * <p><b>时长必须真的累计</b>：{@link #beginSession} 在登录成功后落一次会话起点，
 * {@link #endSession} 在登出时把这一段折进 {@code player_playtime.online_seconds}，
 * {@link #checkSessionQuota} 在登录时按「已结算的累计值 + 本次会话到现在的时长」判定。
 * 少了 {@code beginSession} 就等于从来没累计过——配额永远不会触发，
 * 防沉迷只是一段没人调用的代码。
 *
 * <p>时间统一走注入的 {@link Clock}：判年龄、判时段、算时长都要能拨动，
 * 否则测试只能真等一小时，或者改系统时间。
 */
@Profile("!local")
@Service
public class PlaytimeGuardService {

    private static final Logger log = LoggerFactory.getLogger(PlaytimeGuardService.class);

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final int windowStartHour;
    private final int windowEndHour;
    /** 成年人单日在线时长上限（分钟），取自 const。 */
    private final int adultLimitMinutes;
    /** 未成年人单日在线时长上限（分钟），取自 const。 */
    private final int minorLimitMinutes;

    public PlaytimeGuardService(JdbcTemplate jdbc, SharedConfig config, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.windowStartHour = config.requireConstInt("minor.playtime_window_start");
        this.windowEndHour = config.requireConstInt("minor.playtime_window_end");
        this.adultLimitMinutes = config.requireConstInt("compliance.daily_minutes_adult");
        this.minorLimitMinutes = config.requireConstInt("compliance.daily_minutes_minor");
    }

    /**
     * 登录前的未成年人时段检查。
     *
     * @throws BizException 40100/40300 语义：未到时间或已过时间
     */
    public void checkLoginAllowed(long accountId) {
        int status = realnameStatus(accountId);
        if (status != 1) {
            log.warn("账号 {} 未实名，按成年人规则放行；M4 接入实名系统后此处改为拦截", accountId);
            return;
        }
        String birthYm = birthYm(accountId);
        if (birthYm == null || birthYm.length() < 7) {
            return;
        }
        if (!isMinor(birthYm)) {
            return;
        }

        LocalTime now = LocalTime.now(clock);
        if (!withinWindow(now)) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "未成年人仅允许在 " + windowStartHour + ":00 - " + windowEndHour + ":00 玩游戏，"
                            + "当前时间不在允许时段");
        }
    }

    /** 判断某出生年月（YYYY-MM）此刻是否未成年。按 18 岁整点判断。 */
    public boolean isMinor(String birthYm) {
        try {
            LocalDate birth = LocalDate.parse(birthYm + "-01");
            LocalDate today = LocalDate.now(clock);
            Period age = Period.between(birth, today);
            return age.getYears() < 18;
        } catch (RuntimeException e) {
            // 数据脏了不能当成成年人放行——那是把合规风险默默转嫁给玩家
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "出生年月格式异常，无法判定年龄: " + birthYm);
        }
    }

    public boolean withinWindow(LocalTime now) {
        return withinWindow(now, windowStartHour, windowEndHour);
    }

    /**
     * 时段判定，做成静态方法是为了能直接测跨零点那条分支——
     * 那正是最容易写错、又最难靠线上数据发现的一段。
     *
     * <p>跨零点（22:00-06:00）必须包成两段；写成
     * {@code now >= start && now < end} 的话，跨零点窗口会**永远判定为不在时段**，
     * 表现是"未成年人永远登不上"，而且只在那个时段配置下才发作。
     */
    public static boolean withinWindow(LocalTime now, int startHour, int endHour) {
        if (startHour <= endHour) {
            return now.getHour() >= startHour && now.getHour() < endHour;
        }
        return now.getHour() >= startHour || now.getHour() < endHour;
    }

    /**
     * 某账号本次登录是否已超时长。
     *
     * <p>判定口径：<b>已结算的累计在线秒数 + 本次会话到现在的时长</b>。
     * 只看已结算值的话，玩家不登出就永远不涨——
     * 而防沉迷要拦的恰恰是「一直挂着不退出」的那种人。
     */
    public void checkSessionQuota(long playerId, boolean minor) {
        int limit = minor ? minorLimitMinutes : adultLimitMinutes;
        long minutes = onlineSecondsToday(playerId) / 60;
        if (minutes >= limit) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    (minor ? "未成年人" : "玩家") + "当日在线已达 " + minutes + " 分钟，"
                            + "上限 " + limit + " 分钟，请明天再来");
        }
    }

    /**
     * 会话开始：记录起始时间。
     *
     * <p>登录成功后必须调用，否则在线时长永远不会被累计。
     * 重复登录（同一账号再次登录）会先把上一段会话结算掉再起新的，
     * 不会因为重新登录把已经玩过的时间清零。
     */
    public void beginSession(long playerId) {
        LocalDate today = LocalDate.now(clock);
        // 截断到秒：DATETIME 列不带小数，MySQL 存进去时会四舍五入，
        // 会话起点凭空多出/少掉不到一秒，算出来的时长就跟着差一秒。
        LocalDateTime now = LocalDateTime.now(clock).truncatedTo(ChronoUnit.SECONDS);

        closeOpenSession(playerId, today, now);

        int updated = jdbc.update(
                "UPDATE player_playtime SET session_start = ? "
                        + "WHERE player_id = ? AND stat_date = ?",
                Timestamp.valueOf(now), playerId, today);
        if (updated == 0) {
            jdbc.update("INSERT INTO player_playtime (player_id, stat_date, online_seconds, session_start) "
                            + "VALUES (?, ?, 0, ?)",
                    playerId, today, Timestamp.valueOf(now));
        }
    }

    /**
     * 会话结束：把本次在线时长折进当日累计，并清空 session_start。
     *
     * <p>时长由服务端自己按 {@link Clock} 算，不再由调用方传分钟数——
     * 调用方自己算就会出现两套口径，差几分钟没人说得清。
     */
    public void endSession(long playerId) {
        LocalDate today = LocalDate.now(clock);
        closeOpenSession(playerId, today,
                LocalDateTime.now(clock).truncatedTo(ChronoUnit.SECONDS));
    }

    /**
     * 结算当前未结束的会话。
     *
     * <p>跨零点要拆成两段：零点之前算在会话开始那天，零点之后算在今天。
     * 不拆的话，「凌晨玩到两点」会整段落进前一天，今天的配额就漏了一截——
     * 未成年人等于每天能白多玩两小时。
     */
    private void closeOpenSession(long playerId, LocalDate today, LocalDateTime now) {
        LocalDateTime openStart = openSessionStart(playerId);
        if (openStart == null) {
            return;
        }
        // 2026-11-30 修：会话时长超过**当日配额上限** → 这是陈旧会话（服务器重启或异常登出，
        // session_start 没被结算），不是玩家真的在线了这么久。
        // 原样折叠会把「服务器停机的那 10 小时」算成在线时长 → 玩家一登录就被判定超配额、当天玩不了
        // （本地跑第二遍的集成测试就是这么挂的：玩家当日在线已达 643 分钟）。
        long elapsed = Duration.between(openStart, now).getSeconds();
        if (elapsed > adultLimitMinutes * 60L) {
            log.warn("[防沉迷] 丢弃陈旧会话 player={} sessionStart={} elapsed={}s（超过当日上限，判定为异常遗留）",
                    playerId, openStart, elapsed);
            jdbc.update("UPDATE player_playtime SET session_start = NULL "
                    + "WHERE player_id = ? AND session_start IS NOT NULL", playerId);
            return;
        }
        LocalDate ownDay = openStart.toLocalDate();
        LocalDateTime ownEnd = ownDay.plusDays(1).atStartOfDay();
        if (ownEnd.isAfter(now)) {
            ownEnd = now;
        }
        addSeconds(playerId, ownDay,
                Math.max(0, Duration.between(openStart, ownEnd).getSeconds()));

        LocalDateTime midnight = today.atStartOfDay();
        if (openStart.isBefore(midnight)) {
            addSeconds(playerId, today,
                    Math.max(0, Duration.between(midnight, now).getSeconds()));
        }
        jdbc.update("UPDATE player_playtime SET session_start = NULL "
                + "WHERE player_id = ? AND session_start IS NOT NULL", playerId);
    }

    /** 当日在线秒数：已结算的累计值 + 本次会话到现在的时长。 */
    private long onlineSecondsToday(long playerId) {
        LocalDate today = LocalDate.now(clock);
        LocalDateTime now = LocalDateTime.now(clock);
        long seconds = settledSeconds(playerId, today);

        LocalDateTime openStart = openSessionStart(playerId);
        if (openStart != null) {
            LocalDateTime midnight = today.atStartOfDay();
            LocalDateTime from = openStart.isBefore(midnight) ? midnight : openStart;
            if (now.isAfter(from)) {
                seconds += Duration.between(from, now).getSeconds();
            }
        }
        return seconds;
    }

    /** 今天这一行已经结算过的在线秒数。 */
    private long settledSeconds(long playerId, LocalDate date) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT online_seconds FROM player_playtime WHERE player_id = ? AND stat_date = ?",
                playerId, date);
        if (rows.isEmpty()) {
            return 0L;
        }
        Object v = rows.get(0).get("online_seconds");
        return v instanceof Number n ? n.longValue() : 0L;
    }

    /** 当前未结束的会话起点；没有就返回 null。 */
    private LocalDateTime openSessionStart(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT session_start FROM player_playtime "
                        + "WHERE player_id = ? AND session_start IS NOT NULL ORDER BY stat_date DESC LIMIT 1",
                playerId);
        if (rows.isEmpty()) {
            return null;
        }
        return toLocalDateTime(rows.get(0).get("session_start"));
    }

    /** 给某一天的累计时长加秒数；当天那行不存在就建一行。 */
    private void addSeconds(long playerId, LocalDate date, long seconds) {
        if (seconds <= 0) {
            return;
        }
        int updated = jdbc.update(
                "UPDATE player_playtime SET online_seconds = online_seconds + ? "
                        + "WHERE player_id = ? AND stat_date = ?",
                seconds, playerId, date);
        if (updated == 0) {
            jdbc.update("INSERT INTO player_playtime (player_id, stat_date, online_seconds, session_start) "
                            + "VALUES (?, ?, ?, NULL)",
                    playerId, date, seconds);
        }
    }

    private int realnameStatus(long accountId) {
        Integer v = jdbc.queryForObject(
                "SELECT realname_status FROM account WHERE id = ?", Integer.class, accountId);
        return v == null ? 0 : v;
    }

    private String birthYm(long accountId) {
        return jdbc.queryForObject(
                "SELECT birth_ym FROM account WHERE id = ?", String.class, accountId);
    }

    /** 当前时间是否落在允许时段内（供测试与后台查询用）。 */
    public String windowDescription() {
        return windowStartHour + ":00 - " + windowEndHour + ":00";
    }

    /**
     * 数据库时间列的统一取法。
     *
     * <p><b>不要直接强转 Timestamp</b>：MySQL 驱动对 {@code DATETIME} 返回的是
     * {@code java.time.LocalDateTime}，强转会抛 ClassCastException——
     * 而且只在真连库时才炸，单测根本碰不到。
     */
    private static LocalDateTime toLocalDateTime(Object v) {
        if (v == null) {
            return null;
        }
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
}
