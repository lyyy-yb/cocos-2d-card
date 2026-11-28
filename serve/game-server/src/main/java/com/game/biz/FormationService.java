package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.config.TermDef;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 阵容：九宫格上阵（02 §4.2）。
 *
 * <p>三条硬约束，全部在这里服务端校验，<b>一条都不靠客户端自觉</b>：
 * <ol>
 *   <li>将卡数 ≤ {@code formation.max_warriors}（君主另占 1 格）；</li>
 *   <li>{@code formation.lord_must_present=1} 时君主必须上阵；</li>
 *   <li>同一 {@code personId} 不能两个版本同时上阵（蜀赵云 + 神赵云 不能一起上）。</li>
 * </ol>
 *
 * <p>格数、卡数上限、君主是否必上都取自 const 表，代码里不写死数字——
 * 这样调整玩法只需要改配置，不用重新发版。
 *
 * <p><b>为什么整段替换而不是单格更新</b>：客户端每次保存都是提交完整的 9 格，
 * 逐格算差集再去改数据库，会引入"删到一半失败"的中间态。整段覆盖天然原子。
 */
@Profile("!local")
@Service
public class FormationService {

    /** 阵容类型。存 VARCHAR 而不是数值枚举，将来加类型不用改表。 */
    public static final String TYPE_MAIN = "MAIN";
    public static final String TYPE_LADDER = "LADDER";
    public static final String TYPE_GUILD_WAR = "GUILD_WAR";

    /** 九宫格里代表君主的那个标记。用字符串而不是 -1 之类的数字哨兵，避免和 card_uid 混淆。 */
    public static final String LORD_MARK = "LORD";

    private static final Set<String> FORMATION_TYPES =
            Set.of(TYPE_MAIN, TYPE_LADDER, TYPE_GUILD_WAR);

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final ObjectMapper json;

    public FormationService(JdbcTemplate jdbc, SharedConfig config, ObjectMapper json) {
        this.jdbc = jdbc;
        this.config = config;
        this.json = json;
    }

    /**
     * 保存阵容（整段覆盖）。
     *
     * @param slots 恰好 {@code grid_size} 个元素：{@code null} / {@code cardUid} / {@code "LORD"}
     */
    @Transactional
    public List<Object> save(long playerId, String type, List<Object> slots) {
        requireType(type);

        int gridSize = Math.toIntExact(config.requireConst("formation.grid_size"));
        int maxWarriors = Math.toIntExact(config.requireConst("formation.max_warriors"));
        boolean lordMustPresent = config.requireConst("formation.lord_must_present") == 1L;

        if (slots == null || slots.size() != gridSize) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "阵容必须正好 " + gridSize + " 格，实际 " + (slots == null ? "null" : slots.size()));
        }

        // ---- 逐格解析，顺便把"这个卡_uid 是不是这个玩家的"查出来
        Map<Long, Integer> cardToRole = new LinkedHashMap<>();
        int warriors = 0;
        int lords = 0;
        for (int i = 0; i < slots.size(); i++) {
            Object cell = slots.get(i);
            if (cell == null || String.valueOf(cell).isBlank()) {
                continue;
            }
            if (LORD_MARK.equals(String.valueOf(cell))) {
                lords++;
                if (lords > 1) {
                    throw new BizException(ErrorCode.PARAM_INVALID,
                            "君主只能上阵一个，但第 " + i + " 格又放了一个");
                }
                continue;
            }

            long cardUid;
            try {
                cardUid = Long.parseLong(String.valueOf(cell));
            } catch (NumberFormatException e) {
                throw new BizException(ErrorCode.PARAM_INVALID,
                        "第 " + i + " 格既不是空位也不是 " + LORD_MARK + "，也不是 card_uid：" + cell);
            }
            warriors++;
            if (warriors > maxWarriors) {
                throw new BizException(ErrorCode.PARAM_INVALID,
                        "上阵将卡超过上限 " + maxWarriors + " 张（君主另占 1 格）");
            }
            cardToRole.put(cardUid, requireOwnedCard(playerId, cardUid, i));
        }

        if (lordMustPresent && lords == 0) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "君主必须上阵（const.formation.lord_must_present=1）");
        }

        // ---- 同一人物只能上一个版本
        Integer dupPerson = findDuplicatePerson(cardToRole, linkedCardUidOf(playerId), config);
        if (dupPerson != null) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "同一个角色的两个版本不能同时上阵：" + personName(config, dupPerson)
                            + "（card_uid 见上面同一个人物的那几格）");
        }

        // 落库前把空白格归一成 null：客户端把空位传成空字符串时，校验那关是按"空位"放过的，
        // 可它一旦存进库，读出来再解析就成了"不是数字的字符串"——线上真出过这个（WS cmd 1060 开战崩）。
        List<Object> normalized = normalizeSlots(slots);
        jdbc.update("INSERT INTO formation (player_id, type, slots_json) VALUES (?, ?, ?) "
                        + "ON DUPLICATE KEY UPDATE slots_json = VALUES(slots_json)",
                playerId, type, writeJson(normalized));
        return normalized;
    }

    /** 读阵容；没存过返回全空九宫格（而不是报错——新玩家就该是空的）。 */
    public List<Object> load(long playerId, String type) {
        requireType(type);
        List<Object> empty = emptySlots();

        List<String> rows = jdbc.queryForList(
                "SELECT slots_json FROM formation WHERE player_id = ? AND type = ?",
                String.class, playerId, type);
        if (rows.isEmpty()) {
            return empty;
        }
        // 存量库里可能已经躺着空字符串格（老客户端或老脚本写的），读的时候一并归一。
        return normalizeSlots(readJson(rows.get(0), empty.size()));
    }

    /** 阵容里的将卡 card_uid 列表（排除空位与君主）。 */
    public List<Long> cardUidsOf(long playerId, String type) {
        List<Long> out = new ArrayList<>();
        for (Object cell : load(playerId, type)) {
            if (cell == null || LORD_MARK.equals(String.valueOf(cell))) {
                continue;
            }
            out.add(Long.parseLong(String.valueOf(cell)));
        }
        return out;
    }

    /** 开战前的阵容自检：保存时就该拦住的，这里再兜一次（数据可能被运营脚本改坏）。 */
    public void requireBattleReady(long playerId, String type) {
        List<Object> slots = load(playerId, type);
        int filled = 0;
        boolean hasLord = false;
        for (Object cell : slots) {
            if (cell == null) {
                continue;
            }
            filled++;
            if (LORD_MARK.equals(String.valueOf(cell))) {
                hasLord = true;
            }
        }
        if (filled == 0) {
            throw new BizException(ErrorCode.BIZ_ERROR, "尚未设置阵容，无法开战");
        }
        if (config.requireConst("formation.lord_must_present") == 1L && !hasLord) {
            throw new BizException(ErrorCode.BIZ_ERROR, "阵容里没有君主，无法开战");
        }
    }

    // ---------------------------------------------------------------- 内部

    private List<Object> emptySlots() {
        List<Object> slots = new ArrayList<>();
        for (int i = 0; i < config.requireConst("formation.grid_size"); i++) {
            slots.add(null);
        }
        return slots;
    }

    private void requireType(String type) {
        if (type == null || !FORMATION_TYPES.contains(type)) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "阵容类型必须是 " + FORMATION_TYPES + " 之一，实际 " + type);
        }
    }

    /** 卡必须存在、且属于该玩家。返回它的 roleId。 */
    private int requireOwnedCard(long playerId, long cardUid, int slotIndex) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT role_id FROM player_card WHERE card_uid = ? AND player_id = ?",
                cardUid, playerId);
        if (rows.isEmpty()) {
            // 别人的卡 / 不存在的卡，这里不区分——对外统一说"这张卡不可用"，
            // 否则就变成一个可以拿来探测别人有哪些卡的接口了。
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "第 " + slotIndex + " 格的卡不可用（card_uid=" + cardUid
                            + " 不存在，或不属于当前玩家）");
        }
        return ((Number) rows.get(0).get("role_id")).intValue();
    }

    /**
     * 找出阵容里第一个"同一人物出现两次"的 personId；没有就返回 null。
     *
     * <p>判定按 <b>personId</b> 而不是 roleId（2026-10-15 拆 person 表时定的）：
     * 拆表前一个 roleId 恰好对应一个人物，按 roleId 判是<b>碰巧对</b>；
     * 一旦同人物出第二个版本（蜀赵云 / 神赵云 / 魂赵云），
     * 按 roleId 判就完全失效——玩家能同时上阵同一人物的三个版本。
     *
     * <p>君主链接的卡不受这条约束：它已经通过"链接"把等级和职业借给君主了，
     * 但它作为**独立单位**仍是另一份战力。这条口径来自 doc/02 原文。
     *
     * <p>抽成静态纯函数是为了能被单测直接打：仓库里的 role.json 目前
     * 一个人物只有一张卡，用真实配置只能测出「两张同 roleId 的卡被拒」，
     * 而那在两种实现下都会通过，证明不了任何东西。
     */
    static Integer findDuplicatePerson(Map<Long, Integer> cardToRole,
                                       long linkedCardUid,
                                       SharedConfig config) {
        Set<Integer> seenPersons = new LinkedHashSet<>();
        for (Map.Entry<Long, Integer> e : cardToRole.entrySet()) {
            if (e.getKey() == linkedCardUid) {
                continue;
            }
            int personId = config.requireRole(e.getValue()).personId();
            if (!seenPersons.add(personId)) {
                return personId;
            }
        }
        return null;
    }

    /**
     * roleId → personId。
     *
     * <p>这里<b>不做兜底</b>：兜底成"查不到就拿 roleId 当人物"会让这条约束
     * 悄悄变回拆表前那个碰巧对的样子，而且没有任何报错。
     * {@code requireRole} 找不到就抛，这是配置层已经保证过的不变量。
     */
    static int personIdOfRole(SharedConfig config, int roleId) {
        return config.requireRole(roleId).personId();
    }

    /** 人物名，出错信息里要让人一眼看出是谁的两个版本撞了。 */
    static String personName(SharedConfig config, int personId) {
        TermDef t = config.person(personId)
                .map(p -> config.terms().get(p.nameTerm()))
                .orElse(null);
        return t == null ? "person " + personId : t.text();
    }

    private long linkedCardUidOf(long playerId) {
        List<Long> rows = jdbc.queryForList(
                "SELECT linked_card_uid FROM player_lord WHERE player_id = ?", Long.class, playerId);
        return rows.isEmpty() || rows.get(0) == null ? -1L : rows.get(0);
    }

    /**
     * 把空白格（空字符串 / 全空格）归一成 {@code null}。
     *
     * <p>为什么需要这层：空位在协议层有三种写法（null、""、干脆不带），客户端各写各的。
     * 校验那关把空串当空位放过，可它存进库、读出来再解析时，就变成了"不是数字的字符串"，
     * 于是 {@code Long.parseLong("")} 抛异常——战斗直接 500。
     *
     * <p>归一放在读写两个边界：写进去的不再留脏数据，存量脏数据读出来也当空位。
     */
    private static List<Object> normalizeSlots(List<Object> slots) {
        List<Object> out = new ArrayList<>(slots.size());
        for (Object cell : slots) {
            out.add(cell == null || String.valueOf(cell).isBlank() ? null : cell);
        }
        return out;
    }

    private String writeJson(List<Object> slots) {
        try {
            return json.writeValueAsString(slots);
        } catch (Exception e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "阵容序列化失败");
        }
    }

    private List<Object> readJson(String raw, int expectedSize) {
        try {
            List<Object> parsed = json.readValue(raw,
                    json.getTypeFactory().constructCollectionType(List.class, Object.class));
            // 防御：库里存的是 9 格，但配置以后可能改了。宁可补齐也不要让战斗侧按旧长度算。
            while (parsed.size() < expectedSize) {
                parsed.add(null);
            }
            return parsed.size() > expectedSize ? parsed.subList(0, expectedSize) : parsed;
        } catch (Exception e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "阵容数据损坏，无法读取");
        }
    }
}