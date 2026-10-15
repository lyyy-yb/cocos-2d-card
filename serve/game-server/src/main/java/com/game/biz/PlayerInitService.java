package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 玩家初始化：建君主卡 + 赠初始人物卡。
 *
 * <p><b>为什么单独一个服务而不是塞进 AuthService</b>：登录是"你有账号了吗"，
 * 初始化是"你这个号长什么样"。两者触发时机不同（登录后 / 首次进入引导），
 * 失败后果也不同（登录失败 vs 引导重来一次），混在一起后其中一个出问题会连累另一个。
 *
 * <p>三条硬规则：
 * <ol>
 *   <li><b>只能执行一次</b>：靠 {@code player_lord} 的主键（player_id）挡住重复调用，
 *       而不是靠"先查有没有再插"——那两步之间会并发插出两条君主卡。</li>
 *   <li><b>整体一个事务</b>：君主卡和初始人物卡必须同时存在。
 *       只建成君主卡没卡链接，君主就是空壳；只发卡没有君主，玩家没法上阵。</li>
 *   <li><b>模板只从配置取</b>：职业 → 君主模板的映射走 role.json 的 roleType=LORD 行，
 *       代码里不硬编码任何 roleId。</li>
 * </ol>
 *
 * <p>幂等由调用方用 {@link IdempotentService#claim} 在外层包住；失败必须 release。
 */
@Profile("!local")
@Service
public class PlayerInitService {

    private final JdbcTemplate jdbc;
    private final SharedConfig config;

    public PlayerInitService(JdbcTemplate jdbc, SharedConfig config) {
        this.jdbc = jdbc;
        this.config = config;
    }

    /**
     * 初始化一个玩家的君主卡与初始人物卡。
     *
     * @param profession 玩家所选职业：WARRIOR / STRATEGIST / SUPPORT / GUARD
     * @param camp       玩家自选阵营：WEI / SHU / WU / GOD / DEMON（不接受 ANY，
     *                   君主必须落在真实阵营里，否则阵营加成档位算不出来）
     * @return 君主卡与初始卡的关键字段
     */
    @Transactional
    public Map<String, Object> init(long playerId, String profession, String camp) {
        long serverId = requireServerId(playerId);

        RoleDef lordTpl = lordTemplateOf(profession);
        requireRealCamp(camp);

        // 重复初始化直接判失败而不是静默返回：
        // 调用方要么是重试（应由 rid 幂等挡下），要么是真的重复点击，
        // 两种情况下"悄悄返回旧的"都会让玩家以为换了新君主。
        Integer exists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM player_lord WHERE player_id = ?", Integer.class, playerId);
        if (exists != null && exists > 0) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "该玩家已完成初始化，不能重复创建君主卡");
        }

        // 初始人物卡：id 来自常量表，代码里不写死任何 roleId
        int roleId = Math.toIntExact(config.requireConst("player.initial_card_role_id"));
        RoleDef hero = config.roles().get(roleId);
        if (hero == null || !hero.isHero()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "const.player.initial_card_role_id=" + roleId + " 在 role.json 里不是一张 HERO 卡"
                            + "（不存在，或它是君主模板行）");
        }

        long cardUid = insertCard(playerId, serverId, roleId);

        jdbc.update("INSERT INTO player_lord (player_id, server_id, look_id, linked_card_uid, camp) "
                + "VALUES (?, ?, ?, ?, ?)",
                playerId, serverId, lordTpl.id(), cardUid, camp);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("lordRoleId", lordTpl.id());
        out.put("lordProfession", profession);
        out.put("camp", camp);
        out.put("linkedCardUid", cardUid);
        out.put("initialCardRoleId", roleId);
        return out;
    }

    /** 玩家卡牌列表。 */
    public List<Map<String, Object>> cardsOf(long playerId) {
        return jdbc.queryForList("SELECT card_uid, role_id, level, star, breakthrough, "
                + "chosen_camp, locked FROM player_card WHERE player_id = ? ORDER BY card_uid",
                playerId);
    }

    /** 君主卡。等级与职业不在这里——它们实时取自链接的卡。 */
    public Map<String, Object> lordOf(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT look_id, linked_card_uid, camp, breakthrough, reset_count "
                        + "FROM player_lord WHERE player_id = ?", playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "尚未初始化君主卡");
        }
        Map<String, Object> lord = new LinkedHashMap<>(rows.get(0));
        Object uid = lord.get("linked_card_uid");
        if (uid == null) {
            lord.put("linkedProfession", null);
            lord.put("linkedLevel", null);
        } else {
            // 等级从库里取，职业从配置取——player_card 里**没有** profession 列，
            // 职业是 role.json 的属性。之前这里写成 JOIN 一张不存在的表，是我的错。
            Long cardUid = ((Number) uid).longValue();
            List<Map<String, Object>> link = jdbc.queryForList(
                    "SELECT role_id, level FROM player_card WHERE card_uid = ?", cardUid);
            if (!link.isEmpty()) {
                Integer roleId = ((Number) link.get(0).get("role_id")).intValue();
                RoleDef hero = config.roles().get(roleId);
                lord.put("linkedRoleId", roleId);
                lord.put("linkedLevel", link.get(0).get("level"));
                lord.put("linkedProfession", hero == null ? null : hero.profession());
            }
        }
        return lord;
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 取玩家的 serverId。
     *
     * <p>注意用 {@code queryForList} 而不是 {@code queryForObject}：后者在 0 行时抛
     * {@code EmptyResultDataAccessException} 而不是返回 null，下面那行 null 判断就成了死代码，
     * 「玩家不存在」会变成一个看不懂的 99999。这个坑在本项目里已经踩过两次。
     */
private long requireServerId(long playerId) {
        List<Long> rows = jdbc.queryForList(
                "SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    /** 按职业取君主模板行。查不到就是配置坏了，不兜底。 */
    private RoleDef lordTemplateOf(String profession) {
        if (profession == null || !RoleDef.PROFESSIONS.contains(profession)) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "profession 必须是 " + RoleDef.PROFESSIONS + "，实际 " + profession);
        }
        List<RoleDef> hits = new ArrayList<>();
        for (RoleDef r : config.roles().values()) {
            if (r.isLord() && profession.equals(r.profession())) {
                hits.add(r);
            }
        }
        if (hits.isEmpty()) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "role.json 里缺少 " + profession + " 的君主模板行（roleType=LORD）");
        }
        if (hits.size() > 1) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    "role.json 里 " + profession + " 的君主模板有 " + hits.size() + " 行，应为 1 行");
        }
        return hits.get(0);
    }

    /** 君主必须落在真实阵营里。 */
    private void requireRealCamp(String camp) {
        if (camp == null || !RoleDef.CAMPS.contains(camp) || "ANY".equals(camp)) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "camp 必须是 " + RoleDef.CAMPS + " 中除 ANY 之外的值，"
                            + "实际 " + camp + "（ANY 表示由玩家选择，不能作为已选阵营存进去）");
        }
    }

    private long insertCard(long playerId, long serverId, int roleId) {
        jdbc.update("INSERT INTO player_card (player_id, server_id, role_id) VALUES (?, ?, ?)",
                playerId, serverId, roleId);
        Long uid = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        if (uid == null || uid <= 0) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "创建卡牌实例失败：拿不到 card_uid");
        }
        return uid;
    }
}