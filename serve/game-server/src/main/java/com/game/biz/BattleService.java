package com.game.biz;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.BattleSpecAssembler;
import com.game.config.DropDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import com.game.sim.BattleEngine;
import com.game.sim.BattleEvent;
import com.game.sim.BattleInput;
import com.game.sim.BattleResult;
import com.game.sim.Checksum;
import com.game.sim.DeterministicRandom;
import com.game.sim.SkillExecutor;
import com.game.sim.UnitDef;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 主线推关：阵容 → 单位快照 → 模拟 → 结算（S3 战斗闭环）。
 *
 * <p>链路上每一段都只有一个实现，这里只负责把它们串起来，<b>不自己算任何数</b>：
 * <ul>
 *   <li>阵容合法性：{@link FormationService#requireBattleReady}；</li>
 *   <li>阵营加成：{@link BattleSnapshotService}（双方各自统计人头）；</li>
 *   <li>技能 / buff / 调参：{@link BattleSpecAssembler}（全部来自配置，调参取 const 表）；</li>
 *   <li>战斗：{@link BattleEngine}；资产：{@link SettleService}（铁律 5）。</li>
 * </ul>
 *
 * <p><b>种子固定为 (玩家, 关卡, 配置版本)</b>：同一阵容重打同一关，结果完全一样。
 * 这是刻意的——失败不扣资源，若种子随请求变，玩家可以无限重试直到"刷出"一次胜利，
 * 卡关墙就失效了；固定种子下"打不过"只能靠换阵容、养成解决，挫败点立刻可归因（00 §3.1）。
 */
@Service
public class BattleService {

    /** 战斗发起方 / 防守方在模拟器里的 side。约定 1 = 发起方（平局判负也依赖这个约定）。 */
    static final int SIDE_PLAYER = 1;
    static final int SIDE_ENEMY = 2;

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final FormationService formation;
    private final BattleSnapshotService snapshots;
    private final SkillAssembler assembler;
    private final SettleService settle;
    private final ObjectMapper json;

    public BattleService(JdbcTemplate jdbc, SharedConfig config, FormationService formation,
                         BattleSnapshotService snapshots, SkillAssembler assembler,
                         SettleService settle, ObjectMapper json) {
        this.jdbc = jdbc;
        this.config = config;
        this.formation = formation;
        this.snapshots = snapshots;
        this.assembler = assembler;
        this.settle = settle;
        this.json = json;
    }

    /**
     * 挑战一关。胜利扣体力、发掉落、记进度；失败什么都不动（失败不扣资源）。
     *
     * @return 完整战报 + 结算结果，见 {@link #toResponse}
     */
    @Transactional
    public Map<String, Object> challenge(long playerId, int stageId, String rid) {
        StageDef stage = requireStage(stageId);
        requireUnlocked(playerId, stage);
        formation.requireBattleReady(playerId, FormationService.TYPE_MAIN);
        // 体力在开打前就查：打赢了才发现扣不动，玩家会看到"胜利了却没结算"
        if (stage.stamina() > 0
                && settle.walletOf(playerId).getOrDefault(SettleService.STAMINA, 0L) < stage.stamina()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "体力不足：本关需要 " + stage.stamina());
        }

        List<Side> sides = new ArrayList<>();
        sides.add(playerSide(playerId));
        sides.add(enemySide(stage));

        List<UnitDef> units = new ArrayList<>();
        for (Side side : sides) {
            units.addAll(side.toUnits(snapshots, config));
        }
        long seed = DeterministicRandom.deriveSeed(playerId, stageId, config.configVersion().hashCode());
        BattleInput input = new BattleInput("BR_" + rid, seed, config.configVersion(),
                stage.maxRounds(), units, assembler.assemble(), assembler.assembleBuffs());
        BattleResult result = BattleEngine.simulate(input, assembler.battleTuning());

        boolean firstClear = false;
        List<DropDef.Item> rewards = List.of();
        Map<String, Long> balances = Map.of();
        if (result.outcome == BattleResult.Outcome.WIN) {
            firstClear = clearCount(playerId, stageId) == 0;
            rewards = rewardsOf(stage, firstClear);
            List<SettleService.Change> changes = new ArrayList<>();
            if (stage.stamina() > 0) {
                changes.add(new SettleService.Change(SettleService.STAMINA, -stage.stamina()));
            }
            for (DropDef.Item it : rewards) {
                changes.add(new SettleService.Change(it.key(), it.count()));
            }
            if (!changes.isEmpty()) {
                balances = settle.settle(playerId, changes, SettleService.REASON_BATTLE_REWARD, rid);
            }
            recordClear(playerId, stageId);
        }
        return toResponse(stage, input, result, sides, firstClear, rewards, balances);
    }

    /** 关卡列表与进度：按推关顺序，带"已通关 / 可挑战"。 */
    public List<Map<String, Object>> stageList(long playerId) {
        Map<Integer, Integer> cleared = new LinkedHashMap<>();
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT stage_id, clear_count FROM player_stage WHERE player_id = ?", playerId)) {
            cleared.put(((Number) row.get("stage_id")).intValue(),
                    ((Number) row.get("clear_count")).intValue());
        }
        List<Map<String, Object>> out = new ArrayList<>();
        boolean prevCleared = true;
        for (StageDef s : config.stagesInOrder()) {
            int count = cleared.getOrDefault(s.id(), 0);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("stageId", s.id());
            m.put("chapterId", s.chapterId());
            m.put("nameTerm", s.nameTerm());
            m.put("stamina", s.stamina());
            m.put("recommendPower", s.recommendPower());
            m.put("clearCount", count);
            m.put("cleared", count > 0);
            m.put("unlocked", prevCleared);
            out.add(m);
            prevCleared = count > 0;
        }
        return out;
    }

    // ---------------------------------------------------------------- 双方阵容

    /** 一方的全部单位（还没算阵营加成）。阵营人头按"每一方"各自统计，所以按方分组。 */
    record Side(int side, List<Member> members) {

        List<UnitDef> toUnits(BattleSnapshotService snapshots, SharedConfig config) {
            List<BattleSnapshotService.RawUnit> raws = new ArrayList<>();
            for (Member m : members) {
                raws.add(m.raw());
            }
            List<BattleSnapshotService.UnitSnapshot> snaps = snapshots.build(raws);
            long crit = config.requireConst("battle.base_crit");
            long critDmg = config.requireConst("battle.base_crit_dmg");
            long scale = config.requireConst("battle.scale");
            List<UnitDef> out = new ArrayList<>();
            for (int i = 0; i < snaps.size(); i++) {
                BattleSnapshotService.UnitSnapshot s = snaps.get(i);
                out.add(UnitDef.builder()
                        .side(side).slot(s.slot()).cardId(s.cardId())
                        .maxHp(s.maxHp()).atk(s.atk()).pdef(s.pdef()).mdef(s.mdef()).spd(s.spd())
                        .crit(crit).critDmg(critDmg).atkCoef(scale)
                        .damageType(s.damageType())
                        .skillIds(members.get(i).skills())
                        .build());
            }
            return out;
        }
    }

    /** 一个上阵单位：属性来源 + 技能 + 是否君主（客户端表现用）。 */
    record Member(BattleSnapshotService.RawUnit raw, int[] skills, boolean lord, String icon) {
    }

    private Side playerSide(long playerId) {
        List<Member> members = new ArrayList<>();
        List<Object> slots = formation.load(playerId, FormationService.TYPE_MAIN);
        for (int slot = 0; slot < slots.size(); slot++) {
            Object cell = slots.get(slot);
            if (cell == null) {
                continue;
            }
            if (FormationService.LORD_MARK.equals(String.valueOf(cell))) {
                members.add(lordMember(playerId, slot));
            } else {
                members.add(cardMember(playerId, slot, Long.parseLong(String.valueOf(cell))));
            }
        }
        return new Side(SIDE_PLAYER, members);
    }

    private Member cardMember(long playerId, int slot, long cardUid) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT role_id, level, chosen_camp FROM player_card WHERE card_uid = ? AND player_id = ?",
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
        return member(slot, role, role.id(), level, camp, toArray(role.skills()), false);
    }

    /**
     * 君主卡：等级与职业取自链接卡，属性取该职业的君主模板（00 §2.3），技能取 4 槽装配结果。
     *
     * <p>潜能点（{@code points_json}）与突破尚未接入：加点接口还没做，库里恒为空。
     * 接入时只改这里，模拟器与快照不用动。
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

    private Side enemySide(StageDef stage) {
        List<Member> members = new ArrayList<>();
        for (StageDef.Monster m : stage.monsters()) {
            RoleDef role = config.requireRole(m.roleId());
            members.add(member(m.slot(), role, role.id(), m.level(), role.camp(),
                    toArray(role.skills()), false));
        }
        return new Side(SIDE_ENEMY, members);
    }

    private Member member(int slot, RoleDef role, int cardId, int level, String camp,
                          int[] skills, boolean lord) {
        RoleDef.Stats st = role.statsAt(level);
        BattleSnapshotService.RawUnit raw = new BattleSnapshotService.RawUnit(slot, cardId,
                st.hp(), st.atk(), st.pdef(), st.mdef(), st.spd(),
                config.requireConst("battle.base_crit"), config.requireConst("battle.base_crit_dmg"),
                role.defaultDamageType(), camp);
        return new Member(raw, skills, lord, role.art().icon());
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

    // ---------------------------------------------------------------- 进度与奖励

    private StageDef requireStage(int stageId) {
        StageDef s = config.stages().get(stageId);
        if (s == null) {
            throw new BizException(ErrorCode.PARAM_INVALID, "关卡不存在: " + stageId);
        }
        return s;
    }

    private void requireUnlocked(long playerId, StageDef stage) {
        StageDef prev = config.previousStage(stage.id());
        if (prev != null && clearCount(playerId, prev.id()) == 0) {
            throw new BizException(ErrorCode.BIZ_ERROR, "关卡未解锁：需要先通关上一关（stage " + prev.id() + "）");
        }
    }

    private int clearCount(long playerId, int stageId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT clear_count FROM player_stage WHERE player_id = ? AND stage_id = ?",
                Integer.class, playerId, stageId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    /** 首通 = 首通奖励 + 常规奖励（首通奖励是额外的，不顶替常规那份）。 */
    private List<DropDef.Item> rewardsOf(StageDef stage, boolean firstClear) {
        List<DropDef.Item> out = new ArrayList<>();
        if (firstClear) {
            out.addAll(config.dropItems(stage.firstDropId()));
        }
        out.addAll(config.dropItems(stage.dropId()));
        return out;
    }

    private void recordClear(long playerId, int stageId) {
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                        + "SELECT id, server_id, ?, 1 FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE clear_count = clear_count + 1",
                stageId, playerId);
    }

    // ---------------------------------------------------------------- 战报

    /**
     * 战报外形与 01 §4.1 一致。{@code seed} 与 {@code checksum} 用字符串：
     * Java long 超出 JS 安全整数范围，当 number 下发会被截断。
     */
    private Map<String, Object> toResponse(StageDef stage, BattleInput input, BattleResult r,
                                           List<Side> sides, boolean firstClear,
                                           List<DropDef.Item> rewards, Map<String, Long> balances) {
        Map<String, Object> report = new LinkedHashMap<>();
        report.put("battleId", r.battleId);
        report.put("seed", String.valueOf(r.seed));
        report.put("configVersion", r.configVersion);
        report.put("result", r.outcome.name());
        report.put("rounds", r.rounds);
        report.put("durationMs", r.durationMs);
        report.put("units", unitSnapshots(input, sides));
        List<Map<String, Object>> events = new ArrayList<>(r.events.size());
        for (BattleEvent e : r.events) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("t", e.t());
            row.put("type", e.type().name());
            row.putAll(e.fields());
            events.add(row);
        }
        report.put("events", events);
        report.put("checksum", Checksum.hex(r.checksum));

        List<Map<String, Object>> rewardRows = new ArrayList<>();
        for (DropDef.Item it : rewards) {
            rewardRows.add(Map.of("key", it.key(), "count", it.count()));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("stageId", stage.id());
        out.put("result", r.outcome.name());
        out.put("firstClear", firstClear);
        out.put("rewards", rewardRows);
        out.put("balances", balances);
        out.put("report", report);
        return out;
    }

    /** 开战瞬间的单位快照：客户端只靠它初始化画面（属性已含阵营加成）。 */
    private static List<Map<String, Object>> unitSnapshots(BattleInput input, List<Side> sides) {
        Map<String, Member> bySideSlot = new LinkedHashMap<>();
        for (Side side : sides) {
            for (Member m : side.members()) {
                bySideSlot.put(side.side() + ":" + m.raw().slot(), m);
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (UnitDef u : input.units) {
            Member m = bySideSlot.get(u.side + ":" + u.slot);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("unitId", SkillExecutor.unitIdOf(u));
            row.put("cardId", u.cardId);
            row.put("side", u.side);
            row.put("slot", u.slot);
            row.put("isLord", m.lord());
            row.put("hp", u.maxHp);
            row.put("maxHp", u.maxHp);
            row.put("atk", u.atk);
            row.put("pdef", u.pdef);
            row.put("mdef", u.mdef);
            row.put("spd", u.spd);
            row.put("camp", m.raw().camp());
            row.put("skills", u.skillIds);
            row.put("icon", m.icon());
            out.add(row);
        }
        return out;
    }
}
