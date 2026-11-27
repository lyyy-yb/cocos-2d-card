package com.game.sim;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link BattleMode} 接入主循环的验收。
 *
 * <p>覆盖：三种胜负规则、能量条开关、天平模式、Boss 阶段、开场环境 buff。
 *
 * <p>这些全是 v2 模式（{@code modeId != 0}）的能力；兼容模式的行为由
 * {@link EngineCompatTest} 单独守着。
 */
class BattleModeTest {

    private static final int BUFF_MARK = 900;
    private static final long SEED = 20261128L;

    /** 无浮动、无暴击的调参：伤害是确定的，便于断言天平加成。 */
    private static final BattleTuning FLAT = new BattleTuning(20000L, 0L, 3, 20000, 1L, 0L, true);

    private static BattleMode mode(String winRule, boolean allowEnergy, int balanceStartRound,
                                   long balancePct, List<Integer> entryBuffs,
                                   List<BattleMode.BossPhase> phases) {
        return new BattleMode(1, 0, 6, 6, false, allowEnergy, false,
                winRule, true, 0L, balanceStartRound, balancePct, entryBuffs, phases);
    }

    private static UnitDef.Builder ub(int side, int slot, long hp, long atk, long spd) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(0).mdef(0).spd(spd).crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL);
    }

    private static UnitDef unit(int side, int slot, long hp, long atk, long spd, int... skills) {
        return ub(side, slot, hp, atk, spd).skillIds(skills).build();
    }

    private static Map<Integer, BuffSpec> buffs() {
        Map<Integer, BuffSpec> m = new LinkedHashMap<>();
        m.put(BUFF_MARK, new BuffSpec(BUFF_MARK, BuffSpec.T_BUFF, BuffSpec.A_ATK, 1000, 2, false, true));
        return m;
    }

    private static BattleResult run(List<UnitDef> units, Map<Integer, SkillSpec> skills,
                                    BattleMode m, int rounds, BattleTuning tuning) {
        return BattleEngine.simulate(
                new BattleInput("T", SEED, "test", rounds, units, skills, buffs(), m), tuning);
    }

    /** 第一次施放某条技能时所在的回合（按 ROUND_START 事件计数）。 */
    private static int firstCastRound(BattleResult r, long skillId) {
        int round = 0;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.ROUND_START) {
                round++;
            }
            if (e.type() == BattleEventType.SKILL_CAST
                    && ((Number) e.fields().get("skillId")).longValue() == skillId) {
                return round;
            }
        }
        return -1;
    }

    /** 第一条 DAMAGE 事件造成的伤害。 */
    private static long firstDamage(BattleResult r) {
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.DAMAGE) {
                return ((Number) e.fields().get("value")).longValue();
            }
        }
        return -1L;
    }

    /** 某个单位身上某条 buff 的 BUFF_ADD 事件有没有出现。 */
    private static boolean buffAdded(BattleResult r, String unitId, int buffId) {
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.BUFF_ADD
                    && unitId.equals(e.fields().get("unitId"))
                    && ((Number) e.fields().get("buffId")).longValue() == buffId) {
                return true;
            }
        }
        return false;
    }

    // ============================================================ 胜负规则

    @Test
    @DisplayName("winRule=ANNIHILATE：一方全灭即结束")
    void winRuleAnnihilate() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 5000, 100),
                unit(2, 0, 1, 10, 50)),
                Map.of(), mode(BattleMode.WIN_ANNIHILATE, false, 0, 0L, List.of(), List.of()),
                5, FLAT);
        assertEquals(BattleResult.Outcome.WIN, r.outcome, "敌方全灭应当判胜");
    }

    @Test
    @DisplayName("winRule=SURVIVE_ROUNDS：回合耗尽时存活人数多的胜（血量少也能赢）")
    void winRuleSurviveRounds() {
        // 我方 2 人（1 人被打残、1 人满血）合计血线低于敌方单人：
        // ANNIHILATE 会判负（血线低），SURVIVE_ROUNDS 判胜（活人多）。
        List<UnitDef> units = List.of(
                unit(1, 0, 1000, 1, 100),
                unit(1, 1, 1000, 1, 100),
                unit(2, 0, 10000, 200, 100));
        BattleResult annihilate = run(units, Map.of(),
                mode(BattleMode.WIN_ANNIHILATE, false, 0, 0L, List.of(), List.of()), 3, FLAT);
        BattleResult survive = run(units, Map.of(),
                mode(BattleMode.WIN_SURVIVE_ROUNDS, false, 0, 0L, List.of(), List.of()), 3, FLAT);
        assertEquals(BattleResult.Outcome.LOSE, annihilate.outcome, "血线口径应当判负");
        assertEquals(BattleResult.Outcome.WIN, survive.outcome, "存活人数口径应当判胜");
    }

    @Test
    @DisplayName("winRule=DAMAGE_RANK：回合耗尽时累计伤害高的胜（血量少也能赢）")
    void winRuleDamageRank() {
        // 我方 1 人输出高但被打残，敌方 1 人输出低但血线高：
        // ANNIHILATE 会判负（血线低），DAMAGE_RANK 判胜（伤害高）。
        List<UnitDef> units = List.of(
                unit(1, 0, 1000, 500, 100),
                unit(2, 0, 10000, 200, 100));
        BattleResult annihilate = run(units, Map.of(),
                mode(BattleMode.WIN_ANNIHILATE, false, 0, 0L, List.of(), List.of()), 3, FLAT);
        BattleResult rank = run(units, Map.of(),
                mode(BattleMode.WIN_DAMAGE_RANK, false, 0, 0L, List.of(), List.of()), 3, FLAT);
        assertEquals(BattleResult.Outcome.LOSE, annihilate.outcome, "血线口径应当判负");
        assertEquals(BattleResult.Outcome.WIN, rank.outcome, "伤害排名口径应当判胜");
    }

    // ============================================================ 能量条

    @Test
    @DisplayName("allowEnergy=true：能量不够时放不出技能，攒够才放")
    void energyGatesSkill() {
        Map<Integer, SkillSpec> skills = Map.of(1, new SkillSpec(1, SkillSpec.ON_TURN_READY,
                -1, -1, 0, 0, UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_SINGLE,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 10000L,
                        false, 0L, 0, null, 0, 0L, 0L, null, 0L)), 1500));
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100, 1),
                unit(2, 0, 100000, 100, 100)),
                skills, mode(BattleMode.WIN_ANNIHILATE, true, 0, 0L, List.of(), List.of()), 5, FLAT);
        // 行动 +1500：第 1 回合能量 0 放不出，第 2 回合攒到 1500 才放得出来
        assertEquals(2, firstCastRound(r, 1L), "能量不足的那一回合不该放出技能");
    }

    @Test
    @DisplayName("allowEnergy=false：energyCost 被忽略，技能照常放（能量完全不消费）")
    void energyOffIgnoresCost() {
        Map<Integer, SkillSpec> skills = Map.of(1, new SkillSpec(1, SkillSpec.ON_TURN_READY,
                -1, -1, 0, 0, UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_SINGLE,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 10000L,
                        false, 0L, 0, null, 0, 0L, 0L, null, 0L)), 1500));
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100, 1),
                unit(2, 0, 100000, 100, 100)),
                skills, mode(BattleMode.WIN_ANNIHILATE, false, 0, 0L, List.of(), List.of()), 5, FLAT);
        assertEquals(1, firstCastRound(r, 1L), "能量条关闭时 energyCost 不该拦技能");
    }

    // ============================================================ 天平模式

    @Test
    @DisplayName("天平模式：balanceStartRound 起每回合伤害加成递增")
    void balanceBoostsDamage() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 100, 100),
                unit(2, 0, 100000, 100, 100));
        BattleResult plain = run(units, Map.of(),
                mode(BattleMode.WIN_ANNIHILATE, false, 0, 0L, List.of(), List.of()), 3, FLAT);
        BattleResult balanced = run(units, Map.of(),
                mode(BattleMode.WIN_ANNIHILATE, false, 1, 500L, List.of(), List.of()), 3, FLAT);
        assertEquals(100L, firstDamage(plain), "无天平时伤害就是面板值");
        assertEquals(105L, firstDamage(balanced), "天平 +5% 后伤害应当是 105");
        assertEquals(500L, BattleEngine.balanceMultiplierPct(
                mode(BattleMode.WIN_ANNIHILATE, false, 1, 500L, List.of(), List.of()), 1),
                "天平系数口径：第 1 回合 +5%");
        assertEquals(1000L, BattleEngine.balanceMultiplierPct(
                mode(BattleMode.WIN_ANNIHILATE, false, 1, 500L, List.of(), List.of()), 2),
                "天平系数口径：第 2 回合 +10%");
    }

    // ============================================================ Boss 阶段 / 开场 buff

    @Test
    @DisplayName("Boss 阶段：血量降到阈值时挂入场 buff")
    void bossPhaseAppliesEntryBuff() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 600, 100),
                unit(2, 0, 1000, 10, 50)),
                Map.of(),
                mode(BattleMode.WIN_ANNIHILATE, false, 0, 0L, List.of(),
                        List.of(new BattleMode.BossPhase(5000L, BUFF_MARK))), 5, FLAT);
        assertTrue(buffAdded(r, "e0", BUFF_MARK), "Boss 血量跌破 50% 应当挂上入场 buff");
    }

    @Test
    @DisplayName("entryBuffs：开场给双方挂环境 buff")
    void entryBuffsApplied() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100),
                unit(2, 0, 100000, 100, 100)),
                Map.of(),
                mode(BattleMode.WIN_ANNIHILATE, false, 0, 0L, List.of(BUFF_MARK), List.of()), 3, FLAT);
        assertTrue(buffAdded(r, "p0", BUFF_MARK), "我方应当拿到开场环境 buff");
        assertTrue(buffAdded(r, "e0", BUFF_MARK), "敌方也应当拿到开场环境 buff");
    }

    @Test
    @DisplayName("allowAssist=true：助战位不参与九宫格寻敌、不可被选中")
    void assistUnitIsNotTargetable() {
        // 敌方 slot 0 是神兵（unitType 3 / specialPos 10），slot 3 是普通武将。
        // 我方 p0 在上路，普攻若能选中助战位就会打 e0（更靠前），
        // 助战位被摘出"存活"后只能打 e3。
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 100, 100),
                ub(2, 0, 100000, 10, 100).unitType(3).specialPos(10).build(),
                unit(2, 3, 100000, 10, 100));
        BattleResult r = run(units, Map.of(),
                new BattleMode(1, 0, 6, 6, false, false, true,
                        BattleMode.WIN_ANNIHILATE, true, 0L, 0, 0L, List.of(), List.of()),
                3, FLAT);
        boolean hitSomeone = false;
        for (BattleEvent e : r.events) {
            if (e.type() != BattleEventType.DAMAGE || !"p0".equals(e.fields().get("src"))) {
                continue;
            }
            hitSomeone = true;
            assertEquals("e3", e.fields().get("dst"), "助战位不应当被选成目标");
        }
        assertTrue(hitSomeone, "普攻应当照常打到敌方武将");
    }

    @Test
    @DisplayName("兼容模式（modeId=0）不吃 mode 上的新能力：开场 buff 不生效")
    void compatModeIgnoresEntryBuffs() {
        BattleMode compat = BattleMode.compat(3, true, 0L);
        BattleResult r = BattleEngine.simulate(
                new BattleInput("T", SEED, "test", 3, List.of(
                        unit(1, 0, 100000, 100, 100),
                        unit(2, 0, 100000, 100, 100)),
                        Map.of(), buffs(), compat),
                FLAT);
        assertFalse(buffAdded(r, "p0", BUFF_MARK), "兼容模式不该挂任何 buff");
    }
}
