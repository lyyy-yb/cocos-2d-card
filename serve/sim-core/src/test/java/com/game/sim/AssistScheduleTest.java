package com.game.sim;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 助战位节奏的配置化与确定性（1f-battle-close W3-1）。
 *
 * <p>助战位（神兵 / 神龙 / 美人）原来把出手周期钉在 BattleEngine 的常量里，
 * 改一次节奏要改代码、重新发版。现在周期进了 {@link BattleMode.Assist}，
 * 同一个引擎能跑不同节奏的玩法。
 *
 * <p><b>这里的断言守三件事</b>：
 * <ol>
 *   <li><b>节奏对不对</b>：神兵每 N 回合、神龙按槽位轮转、美人每 N 回合；</li>
 *   <li><b>配置真的生效</b>：换个 Assist 参数，出手回合要跟着变；</li>
 *   <li><b>确定性</b>：同 seed 跑两遍，事件流逐条相同——助战位是独立轮询，
 *       最容易出现「多消耗了一个随机数」这类隐性漂移。</li>
 * </ol>
 */
class AssistScheduleTest {

    private static final long SEED = 20261128L;

    /** 无浮动、无暴击的调参：伤害确定，便于断言出手回合。 */
    private static final BattleTuning FLAT =
            new BattleTuning(20000L, 0L, 3, 20000, 1L, 0L, true);

    private static final int SKILL_ARTIFACT = 9001;
    private static final int SKILL_DRAGON = 9002;
    private static final int SKILL_BEAUTY = 9003;

    // ============================================================ 造数据

    private static UnitDef.Builder ub(int side, int slot, long hp, long atk, long spd) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(0).mdef(0).spd(spd).crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL);
    }

    /** 普通单位。 */
    private static UnitDef unit(int side, int slot, long hp, long atk, long spd) {
        return ub(side, slot, hp, atk, spd).skillIds(new int[] {0}).build();
    }

    /** 助战位：unitType / specialPos 决定它是神兵 / 神龙 / 美人。 */
    private static UnitDef assist(int side, int slot, int unitType, int specialPos, int skillId) {
        return ub(side, slot, 100000, 100, 100)
                .unitType(unitType).specialPos(specialPos)
                .skillIds(new int[] {skillId}).build();
    }

    private static Map<Integer, SkillSpec> skills() {
        Map<Integer, SkillSpec> m = new LinkedHashMap<>();
        for (int id : new int[] {SKILL_ARTIFACT, SKILL_DRAGON, SKILL_BEAUTY}) {
            m.put(id, new SkillSpec(id, SkillSpec.ON_TURN_READY, -1, -1, 0, 100,
                    "PHYSICAL", SkillSpec.T_SELF,
                    List.of(new SkillSpec.EffectSpec(
                            SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 1000L, false, 0L, 0,
                            SkillSpec.T_ENEMY_ALL, 0, 0L, 0L, null, 0L))));
        }
        return m;
    }

    private static Map<Integer, BuffSpec> buffs() {
        return Map.of();
    }

    private static BattleMode mode(BattleMode.Assist assist) {
        return new BattleMode(1, 0, 6, 6, false, false, true,
                BattleMode.WIN_ANNIHILATE, true, 0L, 0, 0L, List.of(), List.of(), assist);
    }

    private static BattleResult run(List<UnitDef> units, BattleMode m, int rounds) {
        return BattleEngine.simulate(
                new BattleInput("T", SEED, "test", rounds, units, skills(), buffs(), m), FLAT);
    }

    /** 某条技能被施放的回合列表（按 ROUND_START 计数，从 1 开始）。 */
    private static List<Integer> castRounds(BattleResult r, long skillId) {
        List<Integer> out = new ArrayList<>();
        int round = 0;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.ROUND_START) {
                // 用事件自带的 round 字段，不要自己数：
                // 引擎在最后一回合动作**之后**还会再发一条 ROUND_START(round+1)，
                // 自己数会把回合数多算一个，施放回合全部偏大。
                round = ((Number) e.fields().get("round")).intValue();
            }
            if (e.type() == BattleEventType.SKILL_CAST
                    && ((Number) e.fields().get("skillId")).longValue() == skillId) {
                out.add(round);
            }
        }
        return out;
    }

    // ============================================================ 节奏

    @Test
    @DisplayName("神兵每 artifactCd 回合出手一次（默认 3 → 第 3、6、9 回合）")
    void artifactActsOnItsCycle() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100),
                unit(2, 0, 100000, 100, 100),
                assist(1, 1, 3, 10, SKILL_ARTIFACT)),
                mode(BattleMode.Assist.DEFAULT), 9);

        List<Integer> rounds = castRounds(r, SKILL_ARTIFACT);
        assertEquals(List.of(3, 6, 9), rounds,
                "神兵应在第 3、6、9 回合出手，实际 " + rounds);
    }

    @Test
    @DisplayName("美人每 beautyCd 回合出手一次（默认 4 → 第 4、8 回合）")
    void beautyActsOnItsCycle() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100),
                unit(2, 0, 100000, 100, 100),
                assist(1, 1, 5, 23, SKILL_BEAUTY)),
                mode(BattleMode.Assist.DEFAULT), 8);

        List<Integer> rounds = castRounds(r, SKILL_BEAUTY);
        assertEquals(List.of(4, 8), rounds,
                "美人应在第 4、8 回合出手，实际 " + rounds);
    }

    @Test
    @DisplayName("神龙按 dragonRotation 槽位轮转：同阵营第 n 条在 (round-1)%n == 槽位 的回合出手")
    void dragonRotatesBySlot() {
        // 同阵营 4 条神龙 → 槽位 0..3；槽位 0 在第 1、5、9 回合出手，槽位 1 在第 2、6、10 回合。
        List<UnitDef> units = new ArrayList<>();
        units.add(unit(1, 0, 100000, 100, 100));
        units.add(unit(2, 0, 100000, 100, 100));
        for (int k = 0; k < 4; k++) {
            units.add(assist(1, 1 + k, 4, 22, SKILL_DRAGON));
        }
        BattleResult r = run(units, mode(BattleMode.Assist.DEFAULT), 8);

        // 四条神龙共用一条技能，事件流里只能看到「这条技能在哪些回合被施放」，
        // 逐个槽位分开看要靠施法者（caster）。
        Map<String, List<Integer>> byCaster = new LinkedHashMap<>();
        int round = 0;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.ROUND_START) {
                round++;
            }
            if (e.type() == BattleEventType.SKILL_CAST
                    && ((Number) e.fields().get("skillId")).longValue() == SKILL_DRAGON) {
                byCaster.computeIfAbsent(String.valueOf(e.fields().get("caster")),
                        k -> new ArrayList<>()).add(round);
            }
        }
        assertEquals(4, byCaster.size(),
                "4 条神龙应该各自出手，实际施法者 " + byCaster.keySet());
        //
        // 精确口径：轮转槽位 k 的龙在「(回合-1)%4 == k」的回合出手。
        // 8 回合里助战轮询跑了 7 次（回合上限那一次不跑），所以各龙的出手次数不同：
        // 槽位 0 → 第 5 回合；槽位 1 → 第 2、6；槽位 2 → 第 3、7；槽位 3 → 第 4、8。
        // 断言到「每条龙的回合集合」而不是「次数」，次数是轮转的副产物。
        Map<Integer, List<Integer>> expected = new LinkedHashMap<>();
        expected.put(0, List.of(5));
        expected.put(1, List.of(2, 6));
        expected.put(2, List.of(3, 7));
        expected.put(3, List.of(4, 8));
        for (int slot = 0; slot < 4; slot++) {
            List<Integer> rs = byCaster.get("p" + (slot + 1));
            assertEquals(expected.get(slot), rs,
                    "槽位 " + slot + " 的神龙出手回合应为 " + expected.get(slot) + "，实际 " + rs);
        }
        List<Integer> all = new ArrayList<>();
        for (List<Integer> rs : byCaster.values()) {
            all.addAll(rs);
        }
        assertEquals(7, all.size(), "8 回合里助战轮询应跑 7 次（回合上限那一次不跑）");
        assertEquals(7, all.stream().distinct().count(),
                "同一回合不该有两条神龙一起出手（那是轮转坏了），实际 " + all);
    }

    // ============================================================ 配置生效

    @Test
    @DisplayName("配置生效：artifactCd 从 3 改成 2，出手回合跟着变")
    void assistConfigIsHonoured() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 100, 100),
                unit(2, 0, 100000, 100, 100),
                assist(1, 1, 3, 10, SKILL_ARTIFACT));

        List<Integer> withDefault = castRounds(run(units, mode(BattleMode.Assist.DEFAULT), 8),
                SKILL_ARTIFACT);
        List<Integer> withTwo = castRounds(
                run(units, mode(new BattleMode.Assist(2, 4, 4)), 8), SKILL_ARTIFACT);

        assertEquals(List.of(3, 6), withDefault, "默认节奏：第 3、6 回合");
        assertEquals(List.of(2, 4, 6, 8), withTwo,
                "改成 2 回合周期后应在第 2、4、6、8 回合出手，实际 " + withTwo);
        assertNotEquals(withDefault, withTwo, "配置必须真的改变行为");
    }

    @Test
    @DisplayName("assist 为 null 时取默认值（神兵 3 / 神龙 4 / 美人 4）")
    void nullAssistFallsBackToDefault() {
        BattleMode m = new BattleMode(1, 0, 6, 6, false, false, true,
                BattleMode.WIN_ANNIHILATE, true, 0L, 0, 0L, List.of(), List.of(), null);
        assertEquals(3, m.assist().artifactCd);
        assertEquals(4, m.assist().dragonRotation);
        assertEquals(4, m.assist().beautyCd);
    }

    @Test
    @DisplayName("周期必须为正：0 会让 (round-1)%rotation 除零，必须在构造时拦掉")
    void assistCycleMustBePositive() {
        assertThrows(IllegalArgumentException.class, () -> new BattleMode.Assist(0, 4, 4));
        assertThrows(IllegalArgumentException.class, () -> new BattleMode.Assist(3, 0, 4));
        assertThrows(IllegalArgumentException.class, () -> new BattleMode.Assist(3, 4, -1));
    }

    // ============================================================ 确定性

    @Test
    @DisplayName("确定性：同 seed 跑两遍，助战位出手回合与整体 checksum 完全一致")
    void assistActionsAreDeterministic() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 100, 100),
                unit(2, 0, 100000, 100, 100),
                assist(1, 1, 3, 10, SKILL_ARTIFACT),
                assist(1, 2, 5, 23, SKILL_BEAUTY));

        BattleResult a = run(units, mode(BattleMode.Assist.DEFAULT), 12);
        BattleResult b = run(units, mode(BattleMode.Assist.DEFAULT), 12);

        assertEquals(a.checksum, b.checksum,
                "同 seed 的两次战斗 checksum 必须相同（助战位是独立轮询，最容易漂移）");
        assertEquals(a.events.size(), b.events.size(), "事件条数必须相同");
        assertEquals(castRounds(a, SKILL_ARTIFACT), castRounds(b, SKILL_ARTIFACT),
                "助战位的出手回合必须完全一致");
    }

    @Test
    @DisplayName("兼容模式不吃助战：modeId=0 时助战位按**普通单位**出手，不走助战周期")
    void compatModeIgnoresAssist() {
        BattleResult r = BattleEngine.simulate(
                new BattleInput("T", SEED, "test", 8, List.of(
                        unit(1, 0, 100000, 100, 100),
                        unit(2, 0, 100000, 100, 100),
                        assist(1, 1, 3, 10, SKILL_ARTIFACT)),
                        skills(), buffs(),
                        BattleMode.compat(8, true, 0L)),
                FLAT);
        // 兼容模式的契约是「与 v1 逐位相同」，而 v1 里根本没有特殊单位这个概念——
        // 所以 unitType=3 的单位在兼容模式下就是一个**普通单位**，照常出手。
        // 这里要防的是「它按助战周期出手」，那才是 v2 的规则漏进来了。
        List<Integer> rounds = castRounds(r, SKILL_ARTIFACT);
        assertFalse(rounds.isEmpty(), "兼容模式下该单位应作为普通单位出手");
        assertTrue(rounds.contains(1),
                "兼容模式第 1 回合就应出手（普通单位），实际 " + rounds);
    }

    @Test
    @DisplayName("allowAssist=false 时助战位一次都不出手")
    void assistDisabledByMode() {
        BattleMode m = new BattleMode(1, 0, 6, 6, false, false, false,
                BattleMode.WIN_ANNIHILATE, true, 0L, 0, 0L, List.of(), List.of(),
                BattleMode.Assist.DEFAULT);
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100),
                unit(2, 0, 100000, 100, 100),
                assist(1, 1, 3, 10, SKILL_ARTIFACT)), m, 8);
        assertTrue(castRounds(r, SKILL_ARTIFACT).isEmpty(),
                "allowAssist=false 时助战位不应出手");
    }

    @Test
    @DisplayName("助战位不可被选中、也不参与胜负判定")
    void assistIsNotTargetable() {
        // 敌方只有一个助战位 + 一个真单位；助战位不该吃到伤害。
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 500, 100),
                assist(2, 1, 3, 10, SKILL_ARTIFACT),
                unit(2, 2, 100000, 100, 100)),
                mode(BattleMode.Assist.DEFAULT), 6);

        boolean assistGotDamage = false;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.DAMAGE
                    && "e1".equals(e.fields().get("dst"))) {
                assistGotDamage = true;
            }
        }
        assertFalse(assistGotDamage, "助战位不可被选中，不应吃到伤害");
    }
}
