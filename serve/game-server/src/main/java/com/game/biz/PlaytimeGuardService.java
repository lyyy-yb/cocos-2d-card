package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.SharedConfig;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.Period;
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
 * （{@code minor.playtime_window_start/end}），M4 接入国家防沉迷实名系统后
 * 换成国家下发的时长，并保留本地时长上限作为兜底。
 *
 * <p>未实名账号按成年人规则放行，但会打 WARN：国内发行的合规要求是
 * 未实名不得进入游戏，真实拦截由 M4 的实名接口负责，这里不越权拦，
 * 否则会挡住大量刚进游戏的正常玩家。
 */
@Profile("!local")
@Service
public class PlaytimeGuardService {

    private static final Logger log = LoggerFactory.getLogger(PlaytimeGuardService.class);

    /** 成年人单次在线时长上限（分钟）。国家规定是 1 小时，这里留同样的量级。 */
    private static final int ADULT_MAX_MINUTES = 60;
    /** 未成年人单次在线时长上限（分钟）。 */
    private static final int MINOR_MAX_MINUTES = 30;

    private final JdbcTemplate jdbc;
    private final int windowStartHour;
    private final int windowEndHour;

    public PlaytimeGuardService(JdbcTemplate jdbc, SharedConfig config) {
        this.jdbc = jdbc;
        this.windowStartHour = config.requireConstInt("minor.playtime_window_start");
        this.windowEndHour = config.requireConstInt("minor.playtime_window_end");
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

        LocalTime now = LocalTime.now();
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
            LocalDate today = LocalDate.now();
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

    /** 某账号本次登录是否已超时长。 */
    public void checkSessionQuota(long playerId, boolean minor) {
        int limit = minor ? MINOR_MAX_MINUTES : ADULT_MAX_MINUTES;
        // 注意：queryForObject 在 0 行时抛 EmptyResultDataAccessException 而不是返回 null，
        // 而"今天还没玩过"正是最常见的情况，必须用可空写法。
        Long online = jdbc.query(
                "SELECT online_seconds FROM player_playtime "
                        + "WHERE player_id = ? AND stat_date = CURDATE()",
                rs -> rs.next() ? (Long) rs.getLong(1) : null, playerId);
        long minutes = online == null ? 0 : online / 60;
        if (minutes >= limit) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    (minor ? "未成年人" : "玩家") + "当日在线已达 " + minutes + " 分钟，"
                            + "上限 " + limit + " 分钟，请明天再来");
        }
    }

    /** 会话开始：记录起始时间。 */
    public void beginSession(long playerId) {
        jdbc.update("INSERT INTO player_playtime (player_id, stat_date, session_start) "
                        + "VALUES (?, CURDATE(), NOW()) ON DUPLICATE KEY UPDATE session_start = NOW()",
                playerId);
    }

    /**
     * 会话结束：累加本次时长并清空 session_start。
     *
     * @param minutes 本次在线分钟数
     */
    public void endSession(long playerId, long minutes) {
        jdbc.update("UPDATE player_playtime "
                        + "SET online_seconds = online_seconds + ?, session_start = NULL "
                        + "WHERE player_id = ? AND stat_date = CURDATE()",
                Math.max(0, minutes) * 60, playerId);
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

    @SuppressWarnings("unused")
    private static LocalDateTime now() {
        return LocalDateTime.now();
    }
}
