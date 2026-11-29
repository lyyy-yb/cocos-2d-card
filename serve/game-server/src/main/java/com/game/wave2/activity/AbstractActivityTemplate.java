package com.game.wave2.activity;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.wave2.activity.ActivityRegistry.ActivityInstance;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 三个活动模板（签到 / 累充 / 兑换）的公共底座。
 *
 * <p><b>为什么抽一个底座</b>：三套模板的「解奖励、发奖、判重、算位」这几件事完全一样，
 * 差别只在「进度怎么算、哪一档能领」。抄三遍的后果不是风格问题——
 * 是一处改了另外两处忘了改，然后三种活动的账对不上却查不出原因。
 *
 * <p><b>参数从哪来</b>：优先用活动实例上的 {@code params_json}
 * （那是运营这一期真正开出来的参数），实例上没写就回落到模板表的参数。
 */
abstract class AbstractActivityTemplate {

    protected final JdbcTemplate jdbc;
    protected final SharedConfig config;
    protected final SettleService settle;
    protected final ActivityTemplateConfig templates;
    private final ObjectMapper json;

    /**
     * 位图可用槽位上限。
     *
     * <p>{@code activity_record.claimed} 是 {@code TINYINT UNSIGNED}（0~255），
     * 也就是<b>最多 8 个位</b>。当前三个模板最多用 4 位（累充），够用；
     * 哪天真配出第 9 档，报错要报在这里，而不是让 MySQL 抛一句看不懂的越界。
     */
    protected static final int MAX_SLOT = 7;

    private static final TypeReference<Map<String, Object>> MAP_TYPE = new TypeReference<>() {
    };

    protected AbstractActivityTemplate(JdbcTemplate jdbc, SharedConfig config, SettleService settle,
                                       ActivityTemplateConfig templates, ObjectMapper json) {
        this.jdbc = jdbc;
        this.config = config;
        this.settle = settle;
        this.templates = templates;
        this.json = json;
    }

    // ---------------------------------------------------------------- 参数

    /** 活动实例上的参数（没有就回落到模板表）。 */
    protected Map<String, Object> rawParams(ActivityInstance instance) {
        String raw = instance.paramsJson();
        if (raw != null && !raw.isBlank()) {
            try {
                return json.readValue(raw, MAP_TYPE);
            } catch (Exception e) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        "活动 " + instance.activityId() + " 的参数不是合法 JSON：" + e.getMessage());
            }
        }
        return templates.paramsOf(instance.type());
    }

    protected static String textOf(Map<String, Object> m, String key, String fallback) {
        Object v = m == null ? null : m.get(key);
        if (v == null) {
            return fallback;
        }
        String s = String.valueOf(v);
        return s.isBlank() ? fallback : s;
    }

    protected static int intOf(Map<String, Object> m, String key, int fallback) {
        Object v = m == null ? null : m.get(key);
        if (v instanceof Number n) {
            return n.intValue();
        }
        if (v == null) {
            return fallback;
        }
        try {
            return Integer.parseInt(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    protected static long longOf(Map<String, Object> m, String key, long fallback) {
        Object v = m == null ? null : m.get(key);
        if (v instanceof Number n) {
            return n.longValue();
        }
        if (v == null) {
            return fallback;
        }
        try {
            return Long.parseLong(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    protected static List<Integer> intListOf(Map<String, Object> m, String key) {
        Object v = m == null ? null : m.get(key);
        List<Integer> out = new ArrayList<>();
        if (v instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Number n) {
                    out.add(n.intValue());
                }
            }
        }
        return out;
    }

    protected static List<Map<String, Object>> mapListOf(Map<String, Object> m, String key) {
        Object v = m == null ? null : m.get(key);
        List<Map<String, Object>> out = new ArrayList<>();
        if (v instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> mm) {
                    Map<String, Object> row = new LinkedHashMap<>();
                    mm.forEach((k, val) -> row.put(String.valueOf(k), val));
                    out.add(row);
                }
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- 位图

    /**
     * 第 n 档（1 起）对应的位。
     *
     * <p><b>位号取自 params.claimedBits</b>：{@code claimedBits[i]} 是第 i+1 档的槽位号。
     * 表里现在是 {@code [0,1,2,3]}，也就是第 1 档用第 0 位——与七日模板的
     * {@code 1 << (day-1)} 同一套约定，位图从头到尾只有一个解释。
     *
     * @param tierIndex 档位序号（1 起）
     */
    protected static int bitOf(List<Integer> claimedBits, int tierIndex) {
        int slot = (claimedBits != null && tierIndex - 1 < claimedBits.size())
                ? claimedBits.get(tierIndex - 1) : tierIndex - 1;
        if (slot < 0 || slot > MAX_SLOT) {
            // activity_record.claimed 是 TINYINT UNSIGNED，只有 8 个可用位（0~7）。
            // 越界的槽位如果放过去，MySQL 会报 "Out of range value"，
            // 那句话没人知道说的是哪个活动——在这里报清楚更省事。
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "claimedBits 里的槽位越界：" + slot + "（0~" + MAX_SLOT
                            + "，activity_record.claimed 是 TINYINT UNSIGNED，只有 8 个位）");
        }
        return 1 << slot;
    }

    /** 玩家在这个活动里已领的档位位图。 */
    protected int claimedMask(long playerId, String activityId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT claimed FROM activity_record WHERE player_id = ? AND activity_id = ?",
                Integer.class, playerId, activityId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    /** 保证 activity_record 有这一行（位图才有地方写）。 */
    protected void ensureRecord(long playerId, String activityId, long serverId) {
        jdbc.update("INSERT IGNORE INTO activity_record "
                + "(player_id, activity_id, server_id, progress, claimed) VALUES (?, ?, ?, 0, 0)",
                playerId, activityId, serverId);
    }

    /** 库里存的进度。 */
    protected long storedProgress(long playerId, String activityId) {
        List<Long> rows = jdbc.queryForList(
                "SELECT progress FROM activity_record WHERE player_id = ? AND activity_id = ?",
                Long.class, playerId, activityId);
        return rows.isEmpty() ? 0L : rows.get(0);
    }

    // ---------------------------------------------------------------- 奖励

    /** 解奖励：解不出来就是配置坏了，必须报错，不能发一个没有奖励的档位。 */
    protected List<DropDef.Item> rewardsOf(int dropId, String where) {
        List<DropDef.Item> items;
        try {
            items = config.dropItems(dropId);
        } catch (RuntimeException e) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    where + " 的奖励配置有问题（dropId=" + dropId + "）：" + e.getMessage());
        }
        if (items.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    where + " 没有配奖励（dropId=" + dropId + "）");
        }
        return items;
    }

    /** 奖励项 → 结算变动。count 非正数是配置错误，必须炸出来。 */
    protected static List<SettleService.Change> changesOf(List<DropDef.Item> items, String where) {
        List<SettleService.Change> out = new ArrayList<>();
        for (DropDef.Item it : items) {
            if (it == null || it.key() == null || it.key().isBlank() || it.count() <= 0) {
                throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                        where + " 的奖励项非法：key=" + (it == null ? null : it.key())
                                + " count=" + (it == null ? 0 : it.count()) + "（count 必须为正）");
            }
            out.add(new SettleService.Change(it.key(), it.count()));
        }
        return out;
    }

    /** 奖励项 → 回包里的展示行。 */
    protected static List<Map<String, Object>> rewardRows(List<DropDef.Item> items) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (items == null) {
            return out;
        }
        for (DropDef.Item it : items) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", it.key());
            m.put("count", it.count());
            out.add(m);
        }
        return out;
    }

    // ---------------------------------------------------------------- 金额

    /**
     * 分 → 元的展示文本（{@code 600} → {@code "6"}，{@code 19999} → {@code "199.99"}）。
     *
     * <p>金额一律用<b>分</b>存，展示时才转元：分是整数，能精确比较；
     * 元是浮点，早晚会出现「少了一分」这种对不上账的事。
     */
    protected static String yuan(long fen) {
        if (fen % 100 == 0) {
            return Long.toString(fen / 100);
        }
        return BigDecimal.valueOf(fen).movePointLeft(2).stripTrailingZeros().toPlainString();
    }
}
