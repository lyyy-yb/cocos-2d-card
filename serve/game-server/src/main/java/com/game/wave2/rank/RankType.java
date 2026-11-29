package com.game.wave2.rank;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 排行榜类型：**MySQL 真值口径**与 Redis key 段都定在这里。
 *
 * <p>每种榜的分数取自哪一列、在哪张表上过滤、怎么排序，都写在这一处。排行榜最怕的是
 * 「查的时候一套口径、写的时候另一套」——表现出来是「榜上第一名 0 分」或者
 * 「我明明 9999 战力却排第 500 名」，而这种错很难靠日志定位。
 *
 * <p><b>名次三条口径</b>（契约 §2.4）：
 * <ul>
 *   <li>排序 = 分数降序、playerId 升序：同分时按 id 升序，顺序稳定可复现
 *       （否则每次刷新名次都在跳，玩家会以为榜坏了）；</li>
 *   <li><b>同分共享名次</b>（1、1、3）：名次是「比我高的人 + 1」，不是行号；</li>
 *   <li>榜只回前 {@link RankStore#topN()} 名 + 我的名次（我不在前 N 时也回我的名次与分数）。</li>
 * </ul>
 *
 * <p><b>MySQL 是真相，Redis 是热榜</b>：本枚举里写的是真值 SQL，Redis 只缓存它的排序结果。
 * Redis 挂了读榜自动降级跑这些 SQL（慢但正确），见 {@link RankService}。
 */
public enum RankType {

    /**
     * 战力榜：{@code player.power}。
     *
     * <p>power 由 {@code LineupService.refreshPlayerPower} 现算落库，排行榜只读它。
     */
    POWER("power") {
        @Override
        public String topSql() {
            return "SELECT id AS player_id, power AS score FROM player WHERE server_id = ? "
                    + "ORDER BY power DESC, id ASC";
        }

        @Override
        public String scoreSql() {
            return "SELECT power FROM player WHERE id = ? AND server_id = ?";
        }

        @Override
        public String rankSql() {
            return "SELECT COUNT(*) FROM player WHERE server_id = ? AND power > ?";
        }
    },

    /**
     * 等级榜：{@code player.level}。
     *
     * <p><b>注意</b>：全仓目前没有一处推进 {@code player.level}（只有 {@code player_card.level}
     * 在动），它恒为 1。等级榜的读口径先按契约定成 {@code player.level}，
     * 内容线补上等级曲线并开始维护它之后，这张榜会自己活过来。
     */
    LEVEL("level") {
        @Override
        public String topSql() {
            return "SELECT id AS player_id, level AS score FROM player WHERE server_id = ? "
                    + "ORDER BY level DESC, id ASC";
        }

        @Override
        public String scoreSql() {
            return "SELECT level FROM player WHERE id = ? AND server_id = ?";
        }

        @Override
        public String rankSql() {
            return "SELECT COUNT(*) FROM player WHERE server_id = ? AND level > ?";
        }
    },

    /**
     * 爬塔榜：{@code tower_record.max_floor}（历史最高层）。
     *
     * <p><b>没有行 = 0 分</b>：没打过塔的玩家也在榜上（分数 0），不是不在榜。
     * 用 LEFT JOIN 而不是 INNER JOIN：INNER JOIN 会把没打过塔的玩家整批藏掉，
     * 于是「我的名次」对新手是 -1，看起来像功能坏了。
     */
    TOWER("tower") {
        @Override
        public String topSql() {
            return "SELECT p.id AS player_id, COALESCE(t.max_floor, 0) AS score "
                    + "FROM player p LEFT JOIN tower_record t ON t.player_id = p.id "
                    + "WHERE p.server_id = ? ORDER BY score DESC, p.id ASC";
        }

        @Override
        public String scoreSql() {
            return "SELECT COALESCE(t.max_floor, 0) FROM player p "
                    + "LEFT JOIN tower_record t ON t.player_id = p.id "
                    + "WHERE p.id = ? AND p.server_id = ?";
        }

        @Override
        public String rankSql() {
            return "SELECT COUNT(*) FROM player p LEFT JOIN tower_record t ON t.player_id = p.id "
                    + "WHERE p.server_id = ? AND COALESCE(t.max_floor, 0) > ?";
        }
    },

    /**
     * 世界 Boss 伤害榜：{@code world_boss_record.damage}（该 Boss 该周期的累计伤害）。
     *
     * <p><b>按 boss_id + period 切榜</b>：key 多带两段（{@code rank:bossdamage:{serverId}:{bossId}:{period}}），
     * 所以这张榜的额外维度由 {@link #extraParams} 解析。
     *
     * <p>用 {@code world_boss_record.damage}（周期累计）而不是 {@code SUM(world_boss_battle.damage)}：
     * 前者是挑战结算时落库的累计值，与结算发奖用的是同一份数，不会两处对不上。
     */
    BOSS_DAMAGE("bossdamage") {
        @Override
        public String topSql() {
            return "SELECT player_id, damage AS score FROM world_boss_record "
                    + "WHERE server_id = ? AND boss_id = ? AND period = ? "
                    + "ORDER BY damage DESC, player_id ASC";
        }

        @Override
        public String scoreSql() {
            return "SELECT damage FROM world_boss_record "
                    + "WHERE player_id = ? AND server_id = ? AND boss_id = ? AND period = ?";
        }

        @Override
        public String rankSql() {
            return "SELECT COUNT(*) FROM world_boss_record "
                    + "WHERE server_id = ? AND boss_id = ? AND period = ? AND damage > ?";
        }

        @Override
        public boolean needsExtra() {
            return true;
        }

        @Override
        public List<Object> extraParams(String extra) {
            return bossExtraParams(extra);
        }
    };

    /** Redis key 里的类型段（小写）。契约里的 key 是 {@code rank:power:{serverId}} 这种形态。 */
    private final String key;

    RankType(String key) {
        this.key = key;
    }

    /**
     * Redis key 的类型段。
     *
     * @return 小写类型名（power / level / tower / bossdamage）
     */
    public String key() {
        return key;
    }

    /**
     * 这张榜是否需要额外维度（Boss 伤害榜要 bossId + 周期）。
     *
     * @return true = 需要 extra
     */
    public boolean needsExtra() {
        return false;
    }

    /**
     * 前 N 名的真值 SQL（{@code LIMIT} 由调用方拼，因为重建要全量）。
     *
     * @return SQL；参数顺序：serverId, [extra...], limit
     */
    public abstract String topSql();

    /**
     * 我的分数的真值 SQL。
     *
     * @return SQL；参数顺序：playerId, serverId, [extra...]
     */
    public abstract String scoreSql();

    /**
     * 「比我分高的人有几个」的真值 SQL（名次 = 这个数 + 1）。
     *
     * @return SQL；参数顺序：serverId, [extra...], score
     */
    public abstract String rankSql();

    /**
     * 解析并校验 extra，产出 SQL 需要的额外参数。
     *
     * @param extra 附加维度（Boss 伤害榜：{@code "{bossId}:{period}"}）
     * @return 额外参数；不需要额外维度时是空列表
     */
    public List<Object> extraParams(String extra) {
        if (extra != null && !extra.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "排行榜 " + name() + " 没有额外维度，extra 只能是空的（收到：" + extra + "）");
        }
        return List.of();
    }

    /**
     * 解析客户端传来的榜类型。
     *
     * @param raw 类型名（POWER / LEVEL / TOWER / BOSS_DAMAGE，大小写不敏感）
     * @return 榜类型
     */
    public static RankType of(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 type（可用：POWER / LEVEL / TOWER / BOSS_DAMAGE）");
        }
        String s = raw.trim().toUpperCase(Locale.ROOT);
        for (RankType t : values()) {
            if (t.name().equals(s)) {
                return t;
            }
        }
        throw new BizException(ErrorCode.PARAM_INVALID,
                "未知的排行榜类型：" + raw + "（可用：POWER / LEVEL / TOWER / BOSS_DAMAGE）");
    }

    /**
     * Boss 伤害榜的 extra 段：{@code "{bossId}:{period}"}。
     *
     * @param bossId Boss id
     * @param period 周期（ISO 周 yyyy-Www）
     * @return extra 段
     */
    public static String bossExtra(int bossId, String period) {
        if (period == null || period.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "Boss 伤害榜需要周期（period）");
        }
        return bossId + ":" + period;
    }

    /**
     * Boss 伤害榜解析 extra 段（{@code "{bossId}:{period}"}）。
     *
     * @param extra extra 段
     * @return [bossId, period]
     */
    static List<Object> bossExtraParams(String extra) {
        if (extra == null || extra.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "Boss 伤害榜需要 bossId 与周期（extra 形如 7:2026-W48）");
        }
        String[] parts = extra.split(":");
        if (parts.length != 2 || parts[0].isBlank() || parts[1].isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "Boss 伤害榜的 extra 形如 7:2026-W48（bossId:周期），收到：" + extra);
        }
        int bossId;
        try {
            bossId = Integer.parseInt(parts[0].trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, "Boss 伤害榜的 bossId 必须是整数，收到：" + parts[0]);
        }
        List<Object> out = new ArrayList<>(2);
        out.add(bossId);
        out.add(parts[1].trim());
        return out;
    }
}
