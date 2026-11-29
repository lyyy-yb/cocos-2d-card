package com.game.wave1;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.wave1.daily.DailyPeriod;
import java.sql.Timestamp;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 每日任务的「当日累计」计数。
 *
 * <p><b>为什么不能直接用主线任务的进度</b>：主线的 {@code TaskService#progress} 查的是
 * <b>终身累计</b>（例如「累计抽卡 1 次」终身成立），而每日任务表写的是
 * 「{@code goal 为当日累计目标}」——每天 05:00 重置。
 * 拿终身累计当当日进度，玩家第一天做完的任务第二天永远显示已完成。
 *
 * <p><b>为什么不加计数表</b>：当日累计的每一种事件都已经在库里留了带时间戳的流水：
 * <ul>
 *   <li>通关：{@code battle_report}（stage_id + result=WIN + created_at）；</li>
 *   <li>挂机领取 / 扫荡：{@code asset_log}（reason + rid + created_at，按 rid 去重，
 *       一次结算会写多行资产流水，按行数算会把「领一次挂机」算成好几笔）；</li>
 *   <li>抽卡：{@code gacha_log}（一抽一行 + created_at）。</li>
 * </ul>
 * 现查现算，不多存一份可能与真实状态对不上的计数。
 *
 * <p>状态类条件（等级 / 战力 / 上阵人数）不属于「累计」，仍走
 * {@link com.game.biz.TaskService#progress} 取当前值。
 */
@Component
@Profile("!local")
public class Wave1DailyCounter {

    /** 事件类条件 → asset_log 的 reason。null = 不走 asset_log。 */
    private static String assetReasonOf(String cond) {
        if ("IDLE_CLAIM".equals(cond)) {
            return "IDLE";
        }
        if ("SWEEP".equals(cond)) {
            return "SWEEP";
        }
        return null;
    }

    private final JdbcTemplate jdbc;

    public Wave1DailyCounter(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * 某个事件类条件的当日累计次数。
     *
     * @param playerId 玩家
     * @param cond     条件名（{@code CLEAR_STAGE} / {@code IDLE_CLAIM} / {@code SWEEP} / {@code GACHA_DRAWS}）
     * @param target   条件对象（{@code CLEAR_STAGE} 填关卡 id，其它填 0）
     * @param source   报错时的来源描述（哪张表哪行写错了）
     * @return 当日累计次数
     */
    public long countToday(long playerId, String cond, int target, String source) {
        Timestamp from = dayStart();
        String reason = assetReasonOf(cond);
        if (reason != null) {
            Long n = jdbc.queryForObject(
                    "SELECT COUNT(DISTINCT rid) FROM asset_log "
                            + "WHERE player_id = ? AND reason = ? AND created_at >= ?",
                    Long.class, playerId, reason, from);
            return n == null ? 0L : n;
        }
        if ("CLEAR_STAGE".equals(cond)) {
            Long n = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM battle_report "
                            + "WHERE player_id = ? AND stage_id = ? AND result = 'WIN' AND created_at >= ?",
                    Long.class, playerId, target, from);
            return n == null ? 0L : n;
        }
        if ("GACHA_DRAWS".equals(cond)) {
            Long n = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM gacha_log WHERE player_id = ? AND created_at >= ?",
                    Long.class, playerId, from);
            return n == null ? 0L : n;
        }
        throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                source + " 的条件不支持按天计数：" + cond
                        + "（支持 CLEAR_STAGE / IDLE_CLAIM / SWEEP / GACHA_DRAWS）");
    }

    /**
     * 计数窗口起点（运营时区）。
     *
     * <p><b>窗口跟随周期</b>：起点就是当前周期的起点（05:00），由
     * {@link DailyPeriod#eventWindowStart()} 给出——<b>这里不自己再算一份 05:00 规则</b>。
     *
     * <p>为什么不是自然日零点：周期按 05:00 切（内容线权威表口径），窗口按 00:00 切的话
     * 两个口径错开 5 小时：00:00~05:00 做的事会被算两遍（活跃度提前够档），
     * 23:50 做的事过了 00:00 就不在窗口里了（玩家看到进度 0，白做）。
     *
     * <p>数据库连接时区是 {@code Asia/Shanghai}，{@code created_at} 存的就是运营时区的墙上时间，
     * 所以这里也按运营时区切——用机器时区会在服务器换时区那天把「今天」算错。
     *
     * @return 周期起始时刻的时间戳
     */
    private static Timestamp dayStart() {
        return DailyPeriod.eventWindowStart();
    }
}
