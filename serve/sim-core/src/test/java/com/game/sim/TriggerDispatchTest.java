package com.game.sim;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 引擎层的触发派发、九宫格普攻寻敌与战报字段。
 *
 * <p>这些问题有个共同点：单测 {@link SkillExecutor} 时全都是绿的，因为执行器本身没错——
 * 错在<b>引擎从来没派发</b>（ON_HIT）、<b>派发给了错的人</b>（ALLY_DEAD 给了凶手）、
 * <b>根本等不到触发时机</b>（免死技在一刀被打死时没机会查血线，活着时又对自己 REVIVE 抛异常）。
 * 所以这里一律跑整场 {@link BattleEngine#simulate}，断言战报里真的出现了该出现的事件。
 */
class TriggerDispatchTest {

    private static final int BUFF_MARK = 900;

    private static UnitDef unit(int side, int slot, long hp, long atk, long spd, int... skills) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(0).mdef(0).spd(spd).crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .skillIds(skills)
                .build();
    }

    private static Map<Integer, BuffSpec> buffs() {
        Map<Integer, BuffSpec> m = new LinkedHashMap<>();
        m.put(BUFF_MARK, new BuffSpec(BUFF_MARK, BuffSpec.T_BUFF, BuffSpec.A_ATK, 1000, 2, false, true));
        return m;
    }

    private static SkillSpec selfBuff(int id, String on) {
        return new SkillSpec(id, on, -1, -1, 0, 0, UnitDef.Builder.DamageType.PHYSICAL,
                SkillSpec.T_SELF, List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L,
                false, 0L, BUFF_MARK, SkillSpec.T_SELF, 2, 0L, 0L, null, 0L)));
    }

    /** 与 skill.json 20006 拔矢啖睛同构：HP_BELOW 5% + 对自己 REVIVE 1 点，每场一次。 */
    private static SkillSpec deathGuard(int id) {
        return new SkillSpec(id, SkillSpec.ON_HP_BELOW, 500, 1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_REVIVE, null, 0L, false, 0L, 0,
                        SkillSpec.T_SELF, 0, 1L, 0L, null, 0L)));
    }

    private static BattleResult run(List<UnitDef> units, Map<Integer, SkillSpec> skills, int rounds) {
        return BattleEngine.simulate(
                new BattleInput("T", 11L, "test", rounds, units, skills, buffs()),
                BattleTuning.defaultTuning());
    }

    private static List<BattleEvent> casts(BattleResult r, String caster, long skillId) {
        List<BattleEvent> out = new ArrayList<>();
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.SKILL_CAST && caster.equals(e.fields().get("caster"))
                    && ((Number) e.fields().get("skillId")).longValue() == skillId) {
                out.add(e);
            }
        }
        return out;
    }

    @Test
    @DisplayName("ON_HIT：挨普攻后受击者的被动真的触发")
    void onHitFires() {
        Map<Integer, SkillSpec> skills = Map.of(1, selfBuff(1, SkillSpec.ON_HIT));
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 10, 100, 1),
                unit(2, 0, 100000, 10, 100)), skills, 3);

        assertFalse(casts(r, "p0", 1).isEmpty(), "p0 挨打后应触发 ON_HIT 被动");
    }

    @Test
    @DisplayName("ALLY_DEAD：阵亡者的友军触发，击杀者不触发")
    void allyDeadFiresForAlliesNotKiller() {
        Map<Integer, SkillSpec> skills = Map.of(2, selfBuff(2, SkillSpec.ON_ALLY_DEAD));
        // p0 一刀就死；p1 持有 ALLY_DEAD。敌方 e0 也持有同一个技能——它是凶手，不该触发。
        BattleResult r = run(List.of(
                unit(1, 0, 1, 10, 100),
                unit(1, 1, 100000, 10, 50, 2),
                unit(2, 0, 100000, 10, 300, 2)), skills, 3);

        assertEquals(1, casts(r, "p1", 2).size(), "p0 阵亡，同侧的 p1 应触发一次");
        assertTrue(casts(r, "e0", 2).isEmpty(), "击杀者 e0 不是阵亡者的友军，不该触发");
    }

    @Test
    @DisplayName("免死：致命一击停在 1 血、只触发一次，且不抛异常")
    void deathGuardSavesOnce() {
        Map<Integer, SkillSpec> skills = Map.of(6, deathGuard(6));
        BattleResult r = run(List.of(
                unit(1, 0, 1000, 10, 50, 6),
                unit(2, 0, 100000, 5000, 100)), skills, 5);

        assertEquals(1, casts(r, "p0", 6).size(), "免死每场只该触发一次");
        long firstLethalAfter = -1;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.DAMAGE && "p0".equals(e.fields().get("dst"))) {
                firstLethalAfter = ((Number) e.fields().get("hpAfter")).longValue();
                break;
            }
        }
        assertEquals(1L, firstLethalAfter, "第一下致命伤害后应停在 REVIVE 配的 1 点血");
        assertEquals(BattleResult.Outcome.LOSE, r.outcome, "第二下致命伤害照常阵亡");
    }

    @Test
    @DisplayName("免死在血线以下轮到自己行动时不抛异常（旧实现在此对活人 REVIVE SELF 直接崩）")
    void deathGuardOnOwnTurnDoesNotCrash() {
        Map<Integer, SkillSpec> skills = Map.of(6, deathGuard(6));
        // p0 速度是敌人 3 倍：被免死救下（1 血 < 5%）后还能连着行动好几次。
        // 旧实现每次行动前都走常规 HP_BELOW → 对活着的自己 REVIVE SELF → 抛异常。
        BattleResult r = run(List.of(
                unit(1, 0, 1000, 10, 300, 6),
                unit(2, 0, 100000, 5000, 100)), skills, 5);

        int p0ActsAfterSave = 0;
        boolean saved = false;
        for (BattleEvent e : r.events) {
            if (e.type() != BattleEventType.SKILL_CAST) {
                continue;
            }
            if (saved && "p0".equals(e.fields().get("caster"))) {
                p0ActsAfterSave++;
            }
            if (((Number) e.fields().get("skillId")).longValue() == 6L) {
                saved = true;
            }
        }
        assertTrue(saved);
        assertTrue(p0ActsAfterSave > 0, "要真的在 1 血状态下轮到行动，这条测试才有意义");
    }

    @Test
    @DisplayName("普攻走九宫格寻敌：同路最靠前，不打别路前排，也不随机")
    void basicAttackUsesLaneTargeting() {
        // 我方 p0 在上路（路 0）；敌方上路只有后排 e6，中路前排 e1。规则：同路优先 → 打 e6。
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 10, 100),
                unit(2, 1, 100000, 10, 1),
                unit(2, 6, 100000, 10, 1)), Map.of(), 2);

        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.DAMAGE && "p0".equals(e.fields().get("src"))) {
                assertEquals("e6", e.fields().get("dst"), "同路有敌人时必须打同路最靠前的");
            }
        }
    }

    @Test
    @DisplayName("同路无人时按 中 → 上 → 下 回退")
    void laneFallbackOrder() {
        List<UnitDef> units = List.of(
                unit(1, 2, 100, 10, 100),   // 我方在下路（路 2）
                unit(2, 0, 100, 10, 100),   // 敌方上路前排
                unit(2, 4, 100, 10, 100));  // 敌方中路中排
        long[] hp = {100, 100, 100};
        boolean[] alive = {true, true, true};
        List<Integer> got = TargetSelector.select(units, hp, alive, 0,
                SkillSpec.T_ENEMY_SINGLE, new DeterministicRandom(1L));
        assertEquals(List.of(2), got, "下路无人，先找中路（e4），而不是 slot 最小的上路 e0");
    }

    /** 我方一人站 slot 0，敌方按给定 slot 满血站位。 */
    private static List<Integer> pick(String type, int... enemySlots) {
        List<UnitDef> units = new ArrayList<>();
        units.add(unit(1, 0, 100, 10, 100));
        for (int s : enemySlots) {
            units.add(unit(2, s, 100, 10, 100));
        }
        long[] hp = new long[units.size()];
        boolean[] alive = new boolean[units.size()];
        java.util.Arrays.fill(hp, 100);
        java.util.Arrays.fill(alive, true);
        List<Integer> idx = TargetSelector.select(units, hp, alive, 0, type, new DeterministicRandom(1L));
        List<Integer> slots = new ArrayList<>();
        for (int i : idx) {
            slots.add(units.get(i).slot);
        }
        return slots;
    }

    @Test
    @DisplayName("ENEMY_BACK_RANK：打有人的最后一排（后排空了就打中排）")
    void backRank() {
        assertEquals(List.of(6, 8), pick(SkillSpec.T_ENEMY_BACK_RANK, 0, 4, 6, 8));
        assertEquals(List.of(3, 4), pick(SkillSpec.T_ENEMY_BACK_RANK, 0, 3, 4));
    }

    @Test
    @DisplayName("ENEMY_CROSS：以单体目标为中心的十字，边界格不绕回")
    void cross() {
        // 我方在上路，单体目标 = 上路最前的 e0（角格）：十字只含 e0、右边 e1、身后 e3
        assertEquals(List.of(0, 1, 3), pick(SkillSpec.T_ENEMY_CROSS, 0, 1, 2, 3, 4, 5, 6, 7, 8));
        // 上路前排空着：中心 = 上路中排 e3；十字含 e4（同排相邻路）、e6（身后），e5 不相邻
        assertEquals(List.of(3, 4, 6), pick(SkillSpec.T_ENEMY_CROSS, 3, 4, 5, 6, 8));
    }

    @Test
    @DisplayName("技能 DAMAGE 带 crit / hpAfter，buff 到期发 BUFF_REMOVE")
    void protocolFields() {
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(3, new SkillSpec(3, SkillSpec.ON_TURN_READY, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_SINGLE,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 10000L,
                        true, 0L, 0, null, 0, 0L, 0L, null, 0L))));
        skills.put(4, selfBuff(4, SkillSpec.ON_BATTLE_START));
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 10, 100, 3, 4),
                unit(2, 0, 100000, 10, 100)), skills, 5);

        boolean sawSkillDamage = false;
        boolean sawExpire = false;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.DAMAGE
                    && ((Number) e.fields().get("skillId")).longValue() == 3L) {
                sawSkillDamage = true;
                assertTrue(e.fields().containsKey("crit"), "技能伤害缺 crit");
                assertTrue(e.fields().containsKey("hpAfter"), "技能伤害缺 hpAfter，客户端血条无从更新");
            }
            if (e.type() == BattleEventType.BUFF_REMOVE && "p0".equals(e.fields().get("unitId"))
                    && ((Number) e.fields().get("buffId")).longValue() == BUFF_MARK) {
                sawExpire = true;
            }
        }
        assertTrue(sawSkillDamage);
        assertTrue(sawExpire, "2 回合的 buff 到期后应发 BUFF_REMOVE，否则客户端图标摘不掉");
    }

    @Test
    @DisplayName("回合耗尽血线相同：drawWinnerIsDefender 时判发起方 LOSE，否则 DRAW")
    void drawGoesToDefender() {
        // 镜像对局 + 零浮动零暴击：双方每下伤害完全相同，1 回合后血线必然相等
        List<UnitDef> units = List.of(unit(1, 0, 100000, 100, 100), unit(2, 0, 100000, 100, 100));
        BattleInput in = new BattleInput("D", 1L, "t", 1, units);
        BattleTuning defender = new BattleTuning(20000L, 0L, 3, 20000, 1L, 0L, true);
        BattleTuning neutral = new BattleTuning(20000L, 0L, 3, 20000, 1L, 0L, false);

        assertEquals(BattleResult.Outcome.LOSE, BattleEngine.simulate(in, defender).outcome);
        assertEquals(BattleResult.Outcome.DRAW, BattleEngine.simulate(in, neutral).outcome);
    }

    @Test
    @DisplayName("同侧重复 slot、越界 slot 拒绝构造")
    void inputRejectsBadSlots() {
        assertThrows(IllegalArgumentException.class, () -> new BattleInput("T", 1L, "t", 3,
                List.of(unit(1, 0, 1, 1, 1), unit(1, 0, 1, 1, 1), unit(2, 0, 1, 1, 1))));
        assertThrows(IllegalArgumentException.class, () -> new BattleInput("T", 1L, "t", 3,
                List.of(unit(1, 9, 1, 1, 1), unit(2, 0, 1, 1, 1))));
    }
}
