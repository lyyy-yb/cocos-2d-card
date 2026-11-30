package com.game.biz;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.PowerCalculator;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import com.game.sim.UnitDef;
import com.game.wave2.rank.RankService;
import com.game.wave4.card.CardGrowthService;
import com.game.wave4.equip.EquipmentBonusSource;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;

/**
 * 上阵单位的唯一构造处：玩家阵容 / 关卡怪物 → 模拟器的 {@link UnitDef}（含等级与阵营加成）。
 *
 * <p>战斗（{@link BattleService}）和战力（{@link #power}）都从这里取单位。
 * 两边各自拼属性的话，迟早出现"战力按 A 算、战斗按 B 打"，玩家看到的战力就不再能解释输赢。
 */
@Profile("!local")
@Service
public class LineupService {

    /** 本包的日志。 */
    private static final Logger log = LoggerFactory.getLogger(LineupService.class);

    /** 约定 1 = 发起方（平局判负依赖这个约定），2 = 防守方。 */
    public static final int SIDE_PLAYER = 1;
    public static final int SIDE_ENEMY = 2;

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final FormationService formation;
    private final BattleSnapshotService snapshots;
    private final PowerCalculator power;
    private final ObjectMapper json;
    /** 排行榜（战力榜写点）。写榜失败绝不影响战力刷新。 */
    private final RankService ranks;
    /** 装备加成来源（波 4）。单测手工构造时传 {@link EquipmentBonusSource#NONE}。 */
    private final EquipmentBonusSource equipment;

    public LineupService(JdbcTemplate jdbc, SharedConfig config, FormationService formation,
                         BattleSnapshotService snapshots, ObjectMapper json, RankService ranks) {
        this(jdbc, config, formation, snapshots, json, ranks, EquipmentBonusSource.NONE);
    }

    /** 完整构造：带装备加成来源（波 4）。 */
    @Autowired
    public LineupService(JdbcTemplate jdbc, SharedConfig config, FormationService formation,
                         BattleSnapshotService snapshots, ObjectMapper json, RankService ranks,
                         EquipmentBonusSource equipment) {
        this.jdbc = jdbc;
        this.config = config;
        this.formation = formation;
        this.snapshots = snapshots;
        this.power = new PowerCalculator(config);
        this.json = json;
        this.ranks = ranks;
        this.equipment = equipment == null ? EquipmentBonusSource.NONE : equipment;
    }

    /** 一方的全部单位（还没算阵营加成）。阵营人头按"每一方"各自统计，所以按方分组。 */
    public record Side(int side, List<Member> members) {
    }

    /** 一个上阵单位：属性来源 + 技能 + 是否君主（客户端表现用）。 */
    public record Member(BattleSnapshotService.RawUnit raw, int[] skills, boolean lord, String icon) {
    }

    /** 玩家主阵容。 */
    public Side playerSide(long playerId) {
        List<Member> members = new ArrayList<>();
        List<Object> slots = formation.load(playerId, FormationService.TYPE_MAIN);
        for (int slot = 0; slot < slots.size(); slot++) {
            Object cell = slots.get(slot);
            // 空白格当空位：库里存坏过的空字符串不该让整场战斗挂掉（见 FormationService#normalizeSlots）
            if (cell == null || String.valueOf(cell).isBlank()) {
                continue;
            }
            if (FormationService.LORD_MARK.equals(String.valueOf(cell))) {
                members.add(lordMember(playerId, slot));
            } else {
                members.add(cardMember(playerId, slot, cardUidOf(cell, slot)));
            }
        }
        return new Side(SIDE_PLAYER, members);
    }

    /**
     * 阵容格里的 card_uid。存坏了的格子要报业务错误，不能让 {@code Long.parseLong} 抛成 500。
     */
    private static long cardUidOf(Object cell, int slot) {
        try {
            return Long.parseLong(String.valueOf(cell));
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "第 " + slot + " 格的卡不可用（阵容数据异常：" + cell + "），请重新布阵");
        }
    }

    /**
     * 敌方单位落到 {@code camp=ANY} 行上时按哪个阵营计。
     *
     * <p>波 1 的权威表（tower 91~100 层、dungeon 装备三档、world-boss 全部 Boss）把
     * role.json 的君主模板行 90001~90003 当"神魔卡"配成了敌人，这些行 {@code camp=ANY}
     * （ANY 的本义是"由玩家选阵营"）。敌方没有玩家来选，而阵营加成要求每个单位都有具体阵营，
     * 所以定一条口径：敌方的 ANY 一律按 {@code DEMON} 计——主线怪物全部是 DEMON，
     * 敌方"没写阵营"与"默认魔阵营"是同一件事。主线 stage.json 没用到 ANY 行，此规则对主线无影响。
     * 已提给内容线确认（见 doc/reports/2a-wave1-config-alignment.md）。
     */
    private static final String ENEMY_ANY_CAMP = "DEMON";

    /** 关卡怪物：引用 role.json 的卡，按关卡给的等级取属性、带原卡技能。 */
    public Side enemySide(StageDef stage) {
        List<Member> members = new ArrayList<>();
        for (StageDef.Monster m : stage.monsters()) {
            RoleDef role = config.requireRole(m.roleId());
            String camp = "ANY".equals(role.camp()) ? ENEMY_ANY_CAMP : role.camp();
            members.add(member(m.slot(), role, role.id(), m.level(), camp,
                    toArray(role.skills()), false));
        }
        return new Side(SIDE_ENEMY, members);
    }

    /** 开战用的单位：阵营加成在这里折算（{@link BattleSnapshotService}），模拟器内不再判断阵营。 */
    public List<UnitDef> toUnits(Side side) {
        List<BattleSnapshotService.RawUnit> raws = new ArrayList<>();
        for (Member m : side.members()) {
            raws.add(m.raw());
        }
        List<BattleSnapshotService.UnitSnapshot> snaps = snapshots.build(raws);
        long scale = config.requireConst("battle.scale");
        List<UnitDef> out = new ArrayList<>();
        for (int i = 0; i < snaps.size(); i++) {
            BattleSnapshotService.UnitSnapshot s = snaps.get(i);
            out.add(UnitDef.builder()
                    .side(side.side()).slot(s.slot()).cardId(s.cardId())
                    .maxHp(s.maxHp()).atk(s.atk()).pdef(s.pdef()).mdef(s.mdef()).spd(s.spd())
                    .crit(s.crit()).critDmg(s.critDmg()).atkCoef(scale)
                    .damageType(s.damageType())
                    .skillIds(side.members().get(i).skills())
                    .build());
        }
        return out;
    }

    /** 一方的战力：与战斗同一份单位（含阵营加成），所以"凑阵营 → 战力上涨"可见（02 §2.5）。 */
    public long power(Side side) {
        return side.members().isEmpty() ? 0L : power.teamPower(toUnits(side));
    }

    /**
     * 重算并落库玩家主阵容战力（{@code player.power}，排行榜与档案读它）。
     *
     * <p>在会改变战力的操作（升级、保存阵容）之后调用。存一份是为了排行榜能按索引排序，
     * 真相仍是现算：任何时候以 {@link #power} 为准，这里只是它的缓存。
     */
    public long refreshPlayerPower(long playerId) {
        long p = power(playerSide(playerId));
        jdbc.update("UPDATE player SET power = ? WHERE id = ?", p, playerId);
        // 写战力榜：写榜失败**绝不能**影响战力刷新。
        // 战力榜是热榜（真相在 player.power），Redis 挂了不能把战斗流程一起拖下水，
        // 所以这里连异常都自己吞掉，只打一条 WARN。
        try {
            ranks.putPower(playerId, p);
        } catch (RuntimeException e) {
            log.warn("[战力榜] 写榜失败，不影响战力刷新：player={} err={}", playerId, e.toString());
        }
        return p;
    }

    // ---------------------------------------------------------------- 内部

    private Member cardMember(long playerId, int slot, long cardUid) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT role_id, level, star, breakthrough, chosen_camp FROM player_card "
                        + "WHERE card_uid = ? AND player_id = ?",
                cardUid, playerId);
        if (rows.isEmpty()) {
            // 保存阵容时校验过归属；走到这里说明卡在保存后被分解/转移了
            throw new BizException(ErrorCode.BIZ_ERROR, "阵容第 " + slot + " 格的卡已不存在，请重新布阵");
        }
        Map<String, Object> row = rows.get(0);
        RoleDef role = config.requireRole(((Number) row.get("role_id")).intValue());
        int level = ((Number) row.get("level")).intValue();
        String camp = role.camp();
        if ("ANY".equals(camp)) {
            camp = (String) row.get("chosen_camp");
            if (camp == null) {
                throw new BizException(ErrorCode.BIZ_ERROR, "阵容第 " + slot + " 格的魂卡还没选阵营");
            }
        }
        int star = intOf(row.get("star"));
        int breakthrough = intOf(row.get("breakthrough"));
        // 装备与套装加成：加法，不进等级成长乘区（见 RoleDef.Stats#plus 的说明）
        RoleDef.Stats bonus = equipment.bonusOf(playerId, cardUid);
        return member(slot, role, role.id(), level, camp, toArray(role.skills()), false,
                star, breakthrough, bonus);
    }

    /**
     * 君主卡：等级与职业取自链接卡，属性取该职业的君主模板（00 §2.3），技能取 4 槽装配结果。
     *
     * <p>潜能点（{@code points_json}）与突破尚未接入：加点接口还没做，库里恒为空。
     * 接入时只改这里，模拟器、快照与战力都不用动。
     */
    private Member lordMember(long playerId, int slot) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT l.camp, l.equipped_json, c.role_id, c.level FROM player_lord l "
                        + "JOIN player_card c ON c.card_uid = l.linked_card_uid "
                        + "WHERE l.player_id = ?", playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "君主卡未创建或没有链接人物卡，无法开战");
        }
        Map<String, Object> row = rows.get(0);
        RoleDef linked = config.requireRole(((Number) row.get("role_id")).intValue());
        RoleDef template = config.lordTemplate(linked.profession());
        int level = ((Number) row.get("level")).intValue();
        int[] skills = equippedSkills((String) row.get("equipped_json"));
        return member(slot, template, template.id(), level, (String) row.get("camp"), skills, true);
    }

    /** 无养成加成的成员（敌人、君主）。 */
    private Member member(int slot, RoleDef role, int cardId, int level, String camp,
                          int[] skills, boolean lord) {
        return member(slot, role, cardId, level, camp, skills, lord, 0, 0, null);
    }

    /**
     * 卡牌成员：等级成长 ×（星级加成）×（突破加成）+ 装备与套装加成。
     *
     * <p>加成分两段是有理由的：
     * 星级/突破与等级同性质（养得更强），进乘区；
     * 装备与套装是额外奖励，走加法——放进乘区会被等级稀释。
     */
    private Member member(int slot, RoleDef role, int cardId, int level, String camp,
                          int[] skills, boolean lord, int star, int breakthrough,
                          RoleDef.Stats bonus) {
        RoleDef.Stats st = config.cardBonus().apply(config.statsAt(role, level), star, breakthrough);
        st = st.plus(bonus);
        BattleSnapshotService.RawUnit raw = new BattleSnapshotService.RawUnit(slot, cardId,
                st.hp(), st.atk(), st.pdef(), st.mdef(), st.spd(),
                config.requireConst("battle.base_crit"), config.requireConst("battle.base_crit_dmg"),
                role.defaultDamageType(), camp);
        return new Member(raw, skills, lord, role.art().icon());
    }

    /**
     * 取 int 值。TINYINT(1) 会被驱动映射成 Boolean，所以要先认 Boolean。
     *
     * <p><b>为什么还要认 Boolean</b>：{@code player_card.locked} 是 {@code TINYINT(1)}，
     * MySQL 驱动把它映射成 Boolean（不是 Integer）——
     * 直接当 Number 强转会抛 ClassCastException，
     * 而这类错只在真的锁过一次卡之后才出现，测不出来。
     */
    private static int intOf(Object v) {
        if (v == null) {
            return 0;
        }
        if (v instanceof Boolean b) {
            return b ? 1 : 0;
        }
        if (v instanceof Number n) {
            return n.intValue();
        }
        return 0;
    }

    /** 0 表示空槽，引擎里空槽就是没有这个技能。 */
    private static int[] toArray(List<Integer> ids) {
        return ids.stream().filter(id -> id != 0).mapToInt(Integer::intValue).toArray();
    }

    /**
     * 君主 4 槽装配：JSON 数组 {@code [skillId, skillId, 0, 0]}，0 = 空槽；从未装配为 null。
     *
     * <p>装配合法性（当前职业 + 对应槽位）由装配接口保证；这里只拦"配置里已经没有这个技能"——
     * 热更删了技能而玩家还装着，宁可报错让人看见，也不静默丢槽。
     */
    private int[] equippedSkills(String raw) {
        if (raw == null || raw.isBlank()) {
            return new int[0];
        }
        try {
            List<Integer> ids = json.readValue(raw,
                    json.getTypeFactory().constructCollectionType(List.class, Integer.class));
            for (int id : ids) {
                if (id != 0 && !config.skills().containsKey(id)) {
                    throw new BizException(ErrorCode.BIZ_ERROR, "君主装配的技能 " + id + " 已不存在，请重新装配");
                }
            }
            return toArray(ids);
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "君主装配数据损坏，无法读取");
        }
    }
}
