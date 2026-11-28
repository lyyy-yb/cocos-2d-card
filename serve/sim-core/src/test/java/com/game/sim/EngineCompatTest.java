package com.game.sim;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 兼容模式门禁：同 seed 的战斗，结果必须与 v1 逐位相同。
 *
 * <p>写法：同一场战斗跑两遍——一遍 {@code input.mode == null}（引擎自己按
 * {@link BattleMode#compat} 解析），一遍显式塞一个 {@code BattleMode.compat(...)}
 * 对象（也就是「显式 v1 参数」）。两遍的事件流与 checksum 必须完全一样。
 *
 * <p>这组测试守的是整个 v2 改造最容易踩的坑：新能力是<b>增量</b>，
 * 开关关掉时一个字节都不能变。覆盖面分三类：纯普攻、带主动技、带被动触发
 * （被动那条链最容易因为派发顺序变化而漂）。
 */
class EngineCompatTest {

    private static final BattleTuning TUNING = BattleTuning.defaultTuning();
    private static final long SEED = 20261128L;
    private static final int BUFF_MARK = 900;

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

    /** 主动技：造成伤害（带冷却，冷却推进也是 v1 的一部分）。 */
    private static SkillSpec damageSkill(int id, int cooldown) {
        return new SkillSpec(id, SkillSpec.ON_TURN_READY, -1, -1, cooldown, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_SINGLE,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 12000L,
                        false, 0L, 0, null, 0, 0L, 0L, null, 0L)));
    }

    /** 被动技：给自己挂标记 buff。 */
    private static SkillSpec passive(int id, String on) {
        return new SkillSpec(id, on, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L,
                        false, 0L, BUFF_MARK, SkillSpec.T_SELF, 2, 0L, 0L, null, 0L)));
    }

    /** 断言两场战斗逐位相同。 */
    private static void assertSame(BattleInput plain, BattleInput explicit) {
        BattleResult a = BattleEngine.simulate(plain, TUNING);
        BattleResult b = BattleEngine.simulate(explicit, TUNING);
        assertEquals(a.outcome, b.outcome, "胜负结果不一致");
        assertEquals(a.rounds, b.rounds, "回合数不一致");
        assertEquals(a.durationMs, b.durationMs, "战斗时长不一致");
        assertEquals(a.events.size(), b.events.size(), "事件数量不一致");
        for (int i = 0; i < a.events.size(); i++) {
            assertEquals(a.events.get(i).canonical(), b.events.get(i).canonical(),
                    "第 " + i + " 条事件不一致");
        }
        assertEquals(a.checksum, b.checksum, "checksum 不一致");
    }

    /** 同一场战斗的两种写法：不给模式 / 显式给兼容模式。 */
    private static void assertCompat(List<UnitDef> units, Map<Integer, SkillSpec> skills, int rounds) {
        BattleInput plain = new BattleInput("T", SEED, "test", rounds, units, skills, buffs());
        BattleInput explicit = new BattleInput("T", SEED, "test", rounds, units, skills, buffs(),
                BattleMode.compat(rounds, TUNING.drawWinnerIsDefender, TUNING.drawMargin));
        assertSame(plain, explicit);
    }

    @Test
    @DisplayName("兼容模式：纯普攻")
    void compatBasicAttack() {
        assertCompat(List.of(
                unit(1, 0, 100000, 100, 100),
                unit(1, 1, 100000, 80, 60),
                unit(2, 0, 100000, 120, 150),
                unit(2, 1, 100000, 90, 70)), Map.of(), 5);
    }

    @Test
    @DisplayName("兼容模式：带主动技（冷却与优先级也参与结算）")
    void compatWithActiveSkill() {
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(1, damageSkill(1, 2));
        skills.put(2, damageSkill(2, 0));
        assertCompat(List.of(
                unit(1, 0, 100000, 100, 100, 1, 2),
                unit(2, 0, 100000, 120, 150, 1, 2)), skills, 6);
    }

    @Test
    @DisplayName("兼容模式：带被动触发（ON_HIT / ALLY_DEAD 派发顺序不能变）")
    void compatWithPassive() {
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(3, passive(3, SkillSpec.ON_HIT));
        skills.put(4, passive(4, SkillSpec.ON_ALLY_DEAD));
        skills.put(5, passive(5, SkillSpec.ON_BATTLE_START));
        skills.put(6, passive(6, SkillSpec.ON_ROUND_START));
        assertCompat(List.of(
                unit(1, 0, 200, 100, 100, 3),
                unit(1, 1, 100000, 80, 60, 4),
                unit(2, 0, 100000, 5000, 300, 3, 5, 6),
                unit(2, 1, 100000, 90, 70, 4)), skills, 6);
    }

    @Test
    @DisplayName("兼容模式：连续跑两遍结果也相同（兼容路径本身是确定的）")
    void compatIsDeterministic() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 100, 100),
                unit(2, 0, 100000, 120, 150));
        BattleInput in = new BattleInput("T", SEED, "test", 5, units, Map.of(), buffs());
        BattleResult a = BattleEngine.simulate(in, TUNING);
        BattleResult b = BattleEngine.simulate(in, TUNING);
        assertEquals(a.checksum, b.checksum, "同 seed 同输入必须同 checksum");
        assertEquals(a.events.size(), b.events.size(), "事件数量不一致");
    }

    @Test
    @DisplayName("兼容模式：战斗确实打完了（有伤害、有结果），不是空跑")
    void compatActuallyFights() {
        BattleResult r = BattleEngine.simulate(
                new BattleInput("T", SEED, "test", 5, List.of(
                        unit(1, 0, 100000, 100, 100),
                        unit(2, 0, 100000, 120, 150)), Map.of(), buffs()),
                TUNING);
        boolean damaged = false;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.DAMAGE) {
                damaged = true;
            }
        }
        assertTrue(damaged, "兼容模式应当照常结算伤害");
        assertFalse(r.events.isEmpty(), "战报不该是空的");
    }
}
