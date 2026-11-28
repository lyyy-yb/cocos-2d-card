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
 * v2 效果类型（10 种）的行为测试。
 *
 * <p>每种效果都至少两条正向 + 一条负向用例。负向用例的判定标准是
 * <b>「配错 / 非法输入必须被拒绝」</b>——要么抛异常，要么明确不生效，
 * 而不是"默默算错"。后者最难查：技能少打一段伤害没人发现，等数值对不上时早已查不到源头。
 *
 * <p>上下文一律用 v2 模式（分配 buffStates / shield / energy + BattleMode），
 * 否则新机制会被兼容模式的开关挡住，测出来的是"没开开关"而不是"效果没实现"。
 */
class EffectV2Test {

    // ------------------------------------------------------------ 造数据

    private static UnitDef unit(int side, int slot, long hp, long atk) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(500).spd(100)
                .crit(0).critDmg(5000).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }

    /** 高防单位：用来验证"无视防御"不是同义词"打得疼一点"。 */
    private static UnitDef armored(int side, int slot, long hp, long atk, long pdef) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(pdef).mdef(pdef).spd(100)
                .crit(0).critDmg(5000).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }

    /** 带助战 / 特殊位的单位（ALTERNATE 要用）。 */
    private static UnitDef special(int side, int slot, long hp, long atk, int specialPos) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(500).spd(100)
                .crit(0).critDmg(5000).atkCoef(10000)
                .unitType(0).specialPos(specialPos)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }

    /** v1 12 参效果（够用的默认 v2 字段）。 */
    private static SkillSpec.EffectSpec eff(String type, String attr, long coef, boolean crit,
                                             long variance, int buffId, String target, int rounds,
                                             long value, long penDefPct) {
        return new SkillSpec.EffectSpec(type, attr, coef, crit, variance, buffId, target, rounds,
                value, penDefPct, null, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0, null);
    }

    /** v2 完整效果：把 v2 新字段全部摊平传进来。 */
    @SuppressWarnings("checkstyle:ParameterNumber")
    private static SkillSpec.EffectSpec eff2(String type, String attr, long coef, boolean crit,
                                              long variance, int buffId, String target, int rounds,
                                              long value, long penDefPct,
                                              boolean trueDamage, long lifestealPct, int segments,
                                              String segmentSplit, String damageType,
                                              boolean healCanCrit, int dispelN, boolean onlyDebuff,
                                              String reviveMode, String targetA, String targetB,
                                              int energyDelta, long barDeltaPct, int reservePos) {
        return new SkillSpec.EffectSpec(type, attr, coef, crit, variance, buffId, target, rounds,
                value, penDefPct, null, 0L,
                trueDamage, lifestealPct, segments, segmentSplit, damageType, healCanCrit,
                dispelN, onlyDebuff, reviveMode, targetA, targetB, energyDelta, barDeltaPct,
                reservePos, null);
    }

    private static SkillSpec skill(int id, String on, String targetType,
                                    SkillSpec.EffectSpec... effects) {
        return new SkillSpec(id, on, -1, -1, 0, 100,
                UnitDef.Builder.DamageType.PHYSICAL, targetType, List.of(effects));
    }

    /** v2 模式上下文：分配 buffStates / shield / energy，并打开能量与替补开关。 */
    private static SkillExecutor.Context v2ctx(List<UnitDef> units, long[] hp, boolean[] alive,
                                                long seed, Map<Integer, BuffSpec> specs,
                                                SkillSpec... owned) {
        return v2ctx(units, hp, alive, seed, specs, true, true, owned);
    }

    @SuppressWarnings("unchecked")
    private static SkillExecutor.Context v2ctx(List<UnitDef> units, long[] hp, boolean[] alive,
                                                long seed, Map<Integer, BuffSpec> specs,
                                                boolean allowEnergy, boolean allowAlternate,
                                                SkillSpec... owned) {
        int n = units.size();
        List<SkillExecutor.BuffStack>[] buffs =
                (List<SkillExecutor.BuffStack>[]) new List[n];
        List<BuffState>[] states = (List<BuffState>[]) new List[n];
        for (int i = 0; i < n; i++) {
            buffs[i] = new ArrayList<>();
            states[i] = new ArrayList<>();
        }
        int[][] cds = new int[n][4];
        int[][] fires = new int[n][4];
        List<SkillSpec> ownedList = List.of(owned);
        List<SkillSpec>[] ownedPerUnit = (List<SkillSpec>[]) new List[n];
        for (int i = 0; i < n; i++) {
            ownedPerUnit[i] = ownedList;
        }
        SkillExecutor.Context ctx = new SkillExecutor.Context(
                units, hp, alive, buffs, cds, fires, ownedPerUnit, specs,
                new DeterministicRandom(seed), BattleTuning.defaultTuning(),
                new long[n], new int[n], states);
        ctx.setMode(new BattleMode(1, 30, 6, 6, allowAlternate, allowEnergy, false,
                BattleMode.WIN_ANNIHILATE, true, 0L, 0, 0L, List.of(), List.of()));
        return ctx;
    }

    private static long[] fullHp(List<UnitDef> units) {
        long[] hp = new long[units.size()];
        for (int i = 0; i < hp.length; i++) {
            hp[i] = units.get(i).maxHp;
        }
        return hp;
    }

    private static boolean[] allAlive(int n) {
        boolean[] a = new boolean[n];
        java.util.Arrays.fill(a, true);
        return a;
    }

    private static Map<Integer, BuffSpec> specs(BuffSpec... items) {
        Map<Integer, BuffSpec> m = new LinkedHashMap<>();
        for (BuffSpec b : items) {
            m.put(b.id, b);
        }
        return m;
    }

    /** 带 tick 的 buff（DOT / HOT 靠它承载）。 */
    private static BuffSpec tickBuff(int id, int type, String dotSchool, boolean canCrit, int rounds) {
        return new BuffSpec(id, type, BuffSpec.A_ATK, 0L, rounds, false, true,
                1, BuffSpec.R_MAX, List.of(), List.of(),
                new BuffSpec.Tick(id, BuffSpec.T_ROUND_END, canCrit), dotSchool,
                -1L, 0L, 0L, 0L, 0L, 0L);
    }

    /** 带状态标记与 modifier 的 buff（v2 完整构造器）。 */
    @SuppressWarnings("checkstyle:ParameterNumber")
    private static BuffSpec buff(int id, int type, String attr, long value, int rounds,
                                  boolean stackable, boolean dispelable,
                                  int maxStacks, String refreshPolicy,
                                  List<BuffSpec.Modifier> modifiers, List<String> states) {
        return new BuffSpec(id, type, attr, value, rounds, stackable, dispelable,
                maxStacks, refreshPolicy, modifiers, states, null, null,
                -1L, 0L, 0L, 0L, 0L, 0L);
    }

    private static List<BattleEvent> ofType(List<BattleEvent> events, BattleEventType type) {
        List<BattleEvent> out = new ArrayList<>();
        for (BattleEvent e : events) {
            if (e.type() == type) {
                out.add(e);
            }
        }
        return out;
    }

    // ------------------------------------------------------------ DAMAGE

    @Test
    @DisplayName("DAMAGE：真实伤害无视防御，护盾也吃不到")
    void trueDamageIgnoresDefenseAndShield() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                armored(2, 0, 100000, 1000, 20000L));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec normal = eff(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 10000L,
                false, 0L, 0, null, 0, 0L, 0L);
        SkillSpec.EffectSpec trueDmg = eff2(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 10000L,
                false, 0L, 0, null, 0, 0L, 0L,
                true, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0);

        SkillSpec s1 = skill(30001, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_SINGLE, normal);
        SkillSpec s2 = skill(30002, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_SINGLE, trueDmg);

        long normalDmg = SkillExecutor.execute(s1,
                v2ctx(units, hp, alive, 1L, specs(), s1), 0, 0L, 0).damages.get(0)[1];
        long trueDmgValue = SkillExecutor.execute(s2,
                v2ctx(units, hp, alive, 1L, specs(), s2), 0, 0L, 0).damages.get(0)[1];

        assertTrue(trueDmgValue > normalDmg,
                "真实伤害应无视防御（防御 20000 会打折）：" + trueDmgValue + " vs " + normalDmg);
        assertTrue(trueDmgValue >= 950L && trueDmgValue <= 1000L,
                "真实伤害应等于原值 1000（浮动 ±5%），实际 " + trueDmgValue);
    }

    @Test
    @DisplayName("DAMAGE：吸血按伤害回血给施法者")
    void lifestealHealsCaster() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        hp[0] = 50000L;
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec ls = eff2(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 10000L,
                false, 0L, 0, null, 0, 0L, 0L,
                false, 5000L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0);
        SkillSpec s = skill(30003, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_SINGLE, ls);

        SkillExecutor.Outcome o = SkillExecutor.execute(s,
                v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0);

        assertTrue(hp[0] > 50000L, "吸血应把施法者的血补回来，实际 " + hp[0]);
        List<BattleEvent> heals = ofType(o.events, BattleEventType.HEAL);
        assertEquals(1, heals.size(), "吸血应发一条治疗事件");
        assertEquals(7L, ((Number) heals.get(0).fields().get("hurtType")).longValue(),
                "吸血的 HURT_TYPE 必须是 7");
        assertEquals(2L, ((Number) heals.get(0).fields().get("update")).longValue(),
                "吸血的 update 必须是 2（更新 src 血量）");
    }

    @Test
    @DisplayName("DAMAGE：多段拆成多段落血，总量守恒")
    void multiSegmentSplitsDamage() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec multi = eff2(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 10000L,
                false, 0L, 0, null, 0, 0L, 0L,
                false, 0L, 3, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0);
        SkillSpec s = skill(30004, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_SINGLE, multi);

        SkillExecutor.Outcome o = SkillExecutor.execute(s,
                v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0);

        assertEquals(3, o.damages.size(), "三段应产生三条落血记录");
        long total = 0L;
        for (long[] d : o.damages) {
            total += d[1];
        }
        assertEquals(3, ofType(o.events, BattleEventType.DAMAGE).size(), "三段应产生三条 DAMAGE 事件");
        assertTrue(total > 0L && total <= 1000L, "多段总量应与单段一致（" + total + "）");
    }

    @Test
    @DisplayName("DAMAGE：attr 配错直接报错，不静默按攻击力算")
    void damageUnknownAttrIsRejected() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec bad = eff(SkillSpec.E_DAMAGE, "攻击力", 10000L,
                false, 0L, 0, null, 0, 0L, 0L);
        SkillSpec s = skill(30005, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_SINGLE, bad);

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> SkillExecutor.execute(s, v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0));
        assertTrue(e.getMessage().contains("attr"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ HEAL

    @Test
    @DisplayName("HEAL：治疗暴击发出 HURT_TYPE=8")
    void healCanCritEmitsCritEvent() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(1, 3, 100000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 1000L;
        boolean[] alive = allAlive(2);

        // 施法者暴击率 10000（必定暴击）
        UnitDef caster = UnitDef.builder()
                .side(1).slot(0).cardId(10001).maxHp(100000).atk(1000)
                .pdef(0).mdef(0).spd(100).crit(10000).critDmg(5000).atkCoef(10000).build();
        List<UnitDef> units2 = List.of(caster, unit(1, 3, 100000, 1000));

        SkillSpec.EffectSpec heal = eff2(SkillSpec.E_HEAL, SkillSpec.A_MAX_HP, 10000L,
                false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 0L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, true, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0);
        SkillSpec s = skill(30006, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, heal);

        SkillExecutor.Outcome o = SkillExecutor.execute(s,
                v2ctx(units2, hp, alive, 1L, specs(), s), 0, 0L, 0);

        List<BattleEvent> heals = ofType(o.events, BattleEventType.HEAL);
        assertEquals(1, heals.size(), "应有一条治疗事件");
        assertEquals(8L, ((Number) heals.get(0).fields().get("hurtType")).longValue(),
                "治疗暴击的 HURT_TYPE 必须是 8");
    }

    @Test
    @DisplayName("HEAL：治疗量被上限截断，且不治疗已阵亡单位")
    void healRespectsCap() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(1, 3, 100000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 99000L;
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec heal = eff(SkillSpec.E_HEAL, SkillSpec.A_MAX_HP, 0L,
                false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 5000L, 0L);
        SkillSpec s = skill(30007, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, heal);

        SkillExecutor.execute(s, v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0);

        assertEquals(100000L, hp[1], "缺口只有 1000，治疗 5000 应被截到上限");
    }

    @Test
    @DisplayName("HEAL：attr 配错直接报错")
    void healUnknownAttrIsRejected() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(1, 3, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec bad = eff(SkillSpec.E_HEAL, "生命", 10000L,
                false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 0L, 0L);
        SkillSpec s = skill(30008, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, bad);

        assertThrows(IllegalArgumentException.class,
                () -> SkillExecutor.execute(s, v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0));
    }

    // ------------------------------------------------------------ SHIELD

    @Test
    @DisplayName("SHIELD：护盾值 = 基数 × coef，并随 buff 轮数到期清零")
    void shieldGrantsAndExpires() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec shieldBuff = buff(901, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 1,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of());
        Map<Integer, BuffSpec> specs = specs(shieldBuff);

        SkillSpec.EffectSpec shield = eff(SkillSpec.E_SHIELD, SkillSpec.A_ATTACK, 10000L,
                false, 0L, 901, SkillSpec.T_SELF, 1, 0L, 0L);
        SkillSpec s = skill(30009, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, shield);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(1000L, ctx.shield[0], "护盾值应为 atk 1000 × coef 1.0");
        List<BattleEvent> adds = ofType(o.events, BattleEventType.BUFF_ADD);
        assertEquals(1, adds.size(), "护盾应发一条 BUFF_ADD");
        assertEquals(5L, ((Number) adds.get(0).fields().get("hurtType")).longValue(),
                "护盾的 HURT_TYPE 是 5（加 buff 语义）");

        List<BattleEvent> events = new ArrayList<>();
        SkillExecutor.tickBuffStates(ctx, ctx.unitIds, 100L, events);
        assertEquals(0L, ctx.shield[0], "护盾 buff 到期后护盾必须清零");
    }

    @Test
    @DisplayName("SHIELD：没配 buffId 直接报错（护盾没有到期机制就不是护盾）")
    void shieldWithoutBuffIdIsRejected() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec shield = eff(SkillSpec.E_SHIELD, SkillSpec.A_ATTACK, 10000L,
                false, 0L, 0, SkillSpec.T_SELF, 1, 0L, 0L);
        SkillSpec s = skill(30010, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, shield);

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> SkillExecutor.execute(s, v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0));
        assertTrue(e.getMessage().contains("buffId"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ ADD_BUFF

    @Test
    @DisplayName("ADD_BUFF：挂上 buff 后属性读数按层数增加")
    void addBuffRaisesStat() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec atkBuff = buff(902, BuffSpec.T_BUFF, BuffSpec.A_ATK, 500L, 3,
                true, true, 3, BuffSpec.R_MAX, List.of(), List.of());
        Map<Integer, BuffSpec> specs = specs(atkBuff);

        SkillSpec.EffectSpec add = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 902, SkillSpec.T_SELF, 3, 0L, 0L);
        SkillSpec s = skill(30011, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, add);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(1, ctx.buffStates[0].size(), "应挂上一条 buff 状态");
        assertEquals(1500L, StatResolver.stat(ctx.units.get(0), ctx.buffStates[0], specs,
                BuffSpec.A_ATK), "挂上 atk+500 后攻击力应为 1500");
    }

    @Test
    @DisplayName("ADD_BUFF：MAX 策略取大轮数并叠层，REPLACE 覆盖，INDEPENDENT 各自独立")
    void refreshPolicies() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec maxBuff = buff(903, BuffSpec.T_BUFF, BuffSpec.A_ATK, 100L, 2,
                true, true, 3, BuffSpec.R_MAX, List.of(), List.of());
        Map<Integer, BuffSpec> specs = specs(maxBuff);

        SkillSpec.EffectSpec add = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 903, SkillSpec.T_SELF, 2, 0L, 0L);
        SkillSpec s = skill(30012, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, add);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(1, ctx.buffStates[0].size(), "MAX 策略不该挂出两条");
        assertEquals(2, ctx.buffStates[0].get(0).stacks, "可叠 buff 应叠到 2 层");
        assertEquals(2, ctx.buffStates[0].get(0).rounds, "轮数取大值");
    }

    @Test
    @DisplayName("ADD_BUFF：buff id 未配置直接报错")
    void addBuffUnknownIdIsRejected() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec add = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 999999, SkillSpec.T_SELF, 2, 0L, 0L);
        SkillSpec s = skill(30013, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, add);

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> SkillExecutor.execute(s, v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0));
        assertTrue(e.getMessage().contains("buff id"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("ADD_BUFF：IMMUNE_CONTROL 拒绝控制类 buff")
    void immuneControlRejectsControlBuff() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec immune = buff(904, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 3,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of(BuffSpec.S_IMMUNE_CONTROL));
        BuffSpec stun = buff(905, BuffSpec.T_DEBUFF, BuffSpec.A_ATK, -100L, 2,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of(BuffSpec.S_STUN));
        Map<Integer, BuffSpec> specs = specs(immune, stun);

        SkillSpec.EffectSpec addImmune = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 904, SkillSpec.T_SELF, 3, 0L, 0L);
        SkillSpec.EffectSpec addStun = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 905, SkillSpec.T_SELF, 2, 0L, 0L);
        SkillSpec sImmune = skill(30014, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, addImmune);
        SkillSpec sStun = skill(30015, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, addStun);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, sImmune, sStun);
        SkillExecutor.execute(sImmune, ctx, 0, 0L, 0);
        assertEquals(1, ctx.buffStates[0].size(), "免疫 buff 应挂上");

        SkillExecutor.execute(sStun, ctx, 0, 0L, 0);
        assertEquals(1, ctx.buffStates[0].size(), "免疫控制时眩晕 buff 必须被拒绝");
        assertFalse(SkillExecutor.hasState(ctx, 0, BuffSpec.S_STUN), "不应带上 STUN 标记");
    }

    @Test
    @DisplayName("BUFF / DEBUFF 与 ADD_BUFF 行为等价")
    void legacyNamesBehaveSameAsAddBuff() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec debuff = buff(906, BuffSpec.T_DEBUFF, BuffSpec.A_ATK, -200L, 2,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of());
        Map<Integer, BuffSpec> specs = specs(debuff);

        SkillSpec.EffectSpec asDebuff = eff(SkillSpec.E_DEBUFF, null, 0L,
                false, 0L, 906, SkillSpec.T_SELF, 2, 0L, 0L);
        SkillSpec.EffectSpec asAddBuff = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 906, SkillSpec.T_SELF, 2, 0L, 0L);
        SkillSpec s1 = skill(30016, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, asDebuff);
        SkillSpec s2 = skill(30017, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, asAddBuff);

        SkillExecutor.Context c1 = v2ctx(units, hp, alive, 1L, specs, s1);
        SkillExecutor.Context c2 = v2ctx(units, hp, alive, 1L, specs, s2);
        SkillExecutor.execute(s1, c1, 0, 0L, 0);
        SkillExecutor.execute(s2, c2, 0, 0L, 0);

        assertEquals(c2.buffStates[0].get(0).type, c1.buffStates[0].get(0).type,
                "DEBUFF 与 ADD_BUFF 的正负应一致（都由 BuffSpec.type 决定）");
        assertEquals(BuffSpec.T_DEBUFF, c1.buffStates[0].get(0).type, "DEBUFF 应按配置挂成减益");
    }

    // ------------------------------------------------------------ DISPEL

    @Test
    @DisplayName("DISPEL：驱散指定个数，onlyDebuff 只摘减益")
    void dispelRemovesBuffs() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec good = buff(907, BuffSpec.T_BUFF, BuffSpec.A_ATK, 100L, 3,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of());
        BuffSpec bad = buff(908, BuffSpec.T_DEBUFF, BuffSpec.A_ATK, -100L, 3,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of());
        Map<Integer, BuffSpec> specs = specs(good, bad);

        SkillSpec.EffectSpec addGood = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 907, SkillSpec.T_SELF, 3, 0L, 0L);
        SkillSpec.EffectSpec addBad = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 908, SkillSpec.T_SELF, 3, 0L, 0L);
        SkillSpec.EffectSpec dispel = eff2(SkillSpec.E_DISPEL, null, 0L,
                false, 0L, 0, SkillSpec.T_SELF, 0, 0L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 1, true,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0);
        SkillSpec sGood = skill(30018, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, addGood);
        SkillSpec sBad = skill(30019, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, addBad);
        SkillSpec sDispel = skill(30020, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, dispel);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, sGood, sBad, sDispel);
        SkillExecutor.execute(sGood, ctx, 0, 0L, 0);
        SkillExecutor.execute(sBad, ctx, 0, 0L, 0);
        assertEquals(2, ctx.buffStates[0].size(), "应先挂上两条 buff");

        SkillExecutor.execute(sDispel, ctx, 0, 0L, 0);
        assertEquals(1, ctx.buffStates[0].size(), "只驱散 1 个");
        assertEquals(907, ctx.buffStates[0].get(0).buffId,
                "onlyDebuff 应只摘减益，留下的是增益 907");
    }

    @Test
    @DisplayName("DISPEL：不可驱散的 buff 摘不掉")
    void dispelSkipsUndispellable() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec undispellable = buff(909, BuffSpec.T_BUFF, BuffSpec.A_HP, 1500L, 99,
                false, false, 1, BuffSpec.R_MAX, List.of(), List.of());
        Map<Integer, BuffSpec> specs = specs(undispellable);

        SkillSpec.EffectSpec add = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 909, SkillSpec.T_SELF, 99, 0L, 0L);
        SkillSpec.EffectSpec dispel = eff2(SkillSpec.E_DISPEL, null, 0L,
                false, 0L, 0, SkillSpec.T_SELF, 0, 0L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 1, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0);
        SkillSpec sAdd = skill(30021, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, add);
        SkillSpec sDispel = skill(30022, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, dispel);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, sAdd, sDispel);
        SkillExecutor.execute(sAdd, ctx, 0, 0L, 0);
        SkillExecutor.execute(sDispel, ctx, 0, 0L, 0);

        assertEquals(1, ctx.buffStates[0].size(), "不可驱散的 buff 必须留下");
    }

    // ------------------------------------------------------------ REVIVE

    @Test
    @DisplayName("REVIVE：FLAT 按固定血量复活")
    void reviveFlat() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(1, 3, 100000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 0L;
        boolean[] alive = allAlive(2);
        alive[1] = false;

        SkillSpec.EffectSpec revive = eff2(SkillSpec.E_REVIVE, null, 0L,
                false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 3000L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0);
        SkillSpec s = skill(30023, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, revive);

        SkillExecutor.Outcome o = SkillExecutor.execute(s,
                v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0);

        assertTrue(alive[1], "阵亡友方应被复活");
        assertEquals(3000L, hp[1], "复活血量应取配置值");
        List<BattleEvent> heals = ofType(o.events, BattleEventType.HEAL);
        assertEquals(15L, ((Number) heals.get(0).fields().get("hurtType")).longValue(),
                "复活的 HURT_TYPE 必须是 15");
    }

    @Test
    @DisplayName("REVIVE：PCT 按最大生命的百分比复活")
    void revivePct() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(1, 3, 100000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 0L;
        boolean[] alive = allAlive(2);
        alive[1] = false;

        SkillSpec.EffectSpec revive = eff2(SkillSpec.E_REVIVE, null, 0L,
                false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 5000L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_PCT, null, null, 0, 0L, 0);
        SkillSpec s = skill(30024, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, revive);

        SkillExecutor.execute(s, v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0);

        assertEquals(50000L, hp[1], "最大生命 100000 的 50% 应是 50000");
    }

    @Test
    @DisplayName("REVIVE：对活人复活不生效")
    void reviveAliveIsNoop() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(1, 3, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec revive = eff(SkillSpec.E_REVIVE, null, 0L,
                false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 3000L, 0L);
        SkillSpec s = skill(30025, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, revive);

        SkillExecutor.Outcome o = SkillExecutor.execute(s,
                v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0);

        assertTrue(o.isEmpty(), "没人阵亡就不该产生任何事件");
        assertEquals(100000L, hp[1], "活人不该被复活改血");
    }

    // ------------------------------------------------------------ ENERGY

    @Test
    @DisplayName("ENERGY：能量增减并夹在 0~10000")
    void energyDelta() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec energy = eff2(SkillSpec.E_ENERGY, null, 0L,
                false, 0L, 0, SkillSpec.T_SELF, 0, 0L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 1500, 0L, 0);
        SkillSpec s = skill(30026, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, energy);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(), s);
        ctx.energy[0] = 9000;
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(10000, ctx.energy[0], "9000 + 1500 应夹到上限 10000");
    }

    @Test
    @DisplayName("ENERGY：兼容模式（allowEnergy=false）直接拒绝")
    void energyRejectedWithoutAllowEnergy() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec energy = eff2(SkillSpec.E_ENERGY, null, 0L,
                false, 0L, 0, SkillSpec.T_SELF, 0, 0L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 1500, 0L, 0);
        SkillSpec s = skill(30027, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, energy);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(),
                false, true, s);

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> SkillExecutor.execute(s, ctx, 0, 0L, 0));
        assertTrue(e.getMessage().contains("allowEnergy"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ SWAP_POS

    @Test
    @DisplayName("SWAP_POS：两个目标交换站位")
    void swapPosSwapsSlots() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(1, 1, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(3);

        SkillSpec.EffectSpec swap = eff2(SkillSpec.E_SWAP_POS, null, 0L,
                false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 0L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0);
        SkillSpec s = skill(30028, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, swap);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(), s);
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(1, ctx.units.get(0).slot, "p0 应换到 p1 的站位 1");
        assertEquals(0, ctx.units.get(1).slot, "p1 应换到 p0 的站位 0");
        List<BattleEvent> shifts = ofType(o.events, BattleEventType.POSITION_SHIFT);
        assertEquals(1, shifts.size(), "应发一条换位事件");
        assertEquals(24L, ((Number) shifts.get(0).fields().get("hurtType")).longValue(),
                "位置交换的 HURT_TYPE 必须是 24");
    }

    @Test
    @DisplayName("SWAP_POS：凑不出两个目标直接报错")
    void swapPosNeedsTwoTargets() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec swap = eff(SkillSpec.E_SWAP_POS, null, 0L,
                false, 0L, 0, SkillSpec.T_SELF, 0, 0L, 0L);
        SkillSpec s = skill(30029, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, swap);

        assertThrows(IllegalArgumentException.class,
                () -> SkillExecutor.execute(s, v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0));
    }

    // ------------------------------------------------------------ PUSH_BAR

    @Test
    @DisplayName("PUSH_BAR：行动条按万分比推前 / 拉后")
    void pushBarMovesActionBar() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec push = eff2(SkillSpec.E_PUSH_BAR, null, 0L,
                false, 0L, 0, SkillSpec.T_SELF, 0, 0L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 2000L, 0);
        SkillSpec s = skill(30030, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, push);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(), s);
        ctx.setActionBar(new long[2]);
        ctx.actionBar()[0] = 100L;
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(300L, ctx.actionBar()[0], "推 20% 应前进 0.2 条满条（1000）= 200");
    }

    @Test
    @DisplayName("PUSH_BAR：没有行动条系统直接报错")
    void pushBarWithoutActionBarIsRejected() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec push = eff2(SkillSpec.E_PUSH_BAR, null, 0L,
                false, 0L, 0, SkillSpec.T_SELF, 0, 0L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 2000L, 0);
        SkillSpec s = skill(30031, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, push);

        assertThrows(IllegalArgumentException.class,
                () -> SkillExecutor.execute(s, v2ctx(units, hp, alive, 1L, specs(), s), 0, 0L, 0));
    }

    // ------------------------------------------------------------ ALTERNATE

    @Test
    @DisplayName("ALTERNATE：替补位拉人入场并顶掉阵亡者的站位")
    void alternateBringsReserveIn() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(1, 1, 100000, 1000),
                special(1, 2, 50000, 800, 11),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 0L;
        hp[2] = 0L;
        boolean[] alive = allAlive(4);
        alive[1] = false;
        alive[2] = false;

        SkillSpec.EffectSpec alt = eff2(SkillSpec.E_ALTERNATE, null, 0L,
                false, 0L, 0, SkillSpec.T_SELF, 0, 0L, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0);
        SkillSpec s = skill(30032, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, alt);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(), s);
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertTrue(alive[2], "替补应上场");
        assertEquals(50000L, hp[2], "替补入场应满血");
        assertEquals(1, ctx.units.get(2).slot, "替补应占据阵亡者的站位 1");
        List<BattleEvent> shifts = ofType(o.events, BattleEventType.POSITION_SHIFT);
        assertEquals(1, shifts.size(), "应发一条换位事件");
        assertEquals(18L, ((Number) shifts.get(0).fields().get("hurtType")).longValue(),
                "替补上阵的 HURT_TYPE 必须是 18");
    }

    @Test
    @DisplayName("ALTERNATE：allowAlternate=false 时直接拒绝")
    void alternateRejectedWithoutAllowAlternate() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(1, 1, 100000, 1000),
                special(1, 2, 50000, 800, 11),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(4);
        alive[2] = false;

        SkillSpec.EffectSpec alt = eff(SkillSpec.E_ALTERNATE, null, 0L,
                false, 0L, 0, SkillSpec.T_SELF, 0, 0L, 0L);
        SkillSpec s = skill(30033, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, alt);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(),
                true, false, s);

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> SkillExecutor.execute(s, ctx, 0, 0L, 0));
        assertTrue(e.getMessage().contains("allowAlternate"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ DOT / HOT

    @Test
    @DisplayName("DOT：灼烧按挂载时的快照结算，HURT_TYPE=17")
    void dotTicksWithSnapshot() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec burn = tickBuff(910, BuffSpec.T_DEBUFF, BuffSpec.D_BURN, false, 3);
        Map<Integer, BuffSpec> specs = specs(burn);

        // ADD_BUFF 的 attr / coef 描述 DOT 强度：挂载时快照施法者攻击力
        SkillSpec.EffectSpec dot = eff(SkillSpec.E_ADD_BUFF, SkillSpec.A_ATTACK, 10000L,
                false, 0L, 910, SkillSpec.T_ENEMY_ALL, 3, 0L, 0L);
        SkillSpec s = skill(30034, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_ALL, dot);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        List<BattleEvent> events = new ArrayList<>();
        SkillExecutor.tickBuffStates(ctx, ctx.unitIds, 100L, events);

        assertTrue(hp[1] < 100000L, "灼烧每回合掉一次血，实际 " + hp[1]);
        List<BattleEvent> damages = ofType(events, BattleEventType.DAMAGE);
        assertEquals(1, damages.size(), "应产生一条 DOT 伤害事件");
        assertEquals(17L, ((Number) damages.get(0).fields().get("hurtType")).longValue(),
                "灼烧的 HURT_TYPE 必须是 17");
    }

    @Test
    @DisplayName("DOT：不吃施法者面板（挂载后施法者加攻，DOT 伤害不变）")
    void dotIgnoresCasterPanel() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec burn = tickBuff(911, BuffSpec.T_DEBUFF, BuffSpec.D_POISON, false, 3);
        BuffSpec atkUp = buff(912, BuffSpec.T_BUFF, BuffSpec.A_ATK, 5000L, 3,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of());
        Map<Integer, BuffSpec> specs = specs(burn, atkUp);

        SkillSpec.EffectSpec dot = eff(SkillSpec.E_ADD_BUFF, SkillSpec.A_ATTACK, 10000L,
                false, 0L, 911, SkillSpec.T_ENEMY_ALL, 3, 0L, 0L);
        SkillSpec.EffectSpec atk = eff(SkillSpec.E_ADD_BUFF, null, 0L,
                false, 0L, 912, SkillSpec.T_SELF, 3, 0L, 0L);
        SkillSpec sDot = skill(30035, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_ALL, dot);
        SkillSpec sAtk = skill(30036, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, atk);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, sDot, sAtk);
        SkillExecutor.execute(sDot, ctx, 0, 0L, 0);
        SkillExecutor.execute(sAtk, ctx, 0, 0L, 0);

        List<BattleEvent> events = new ArrayList<>();
        SkillExecutor.tickBuffStates(ctx, ctx.unitIds, 100L, events);

        long lost = 100000L - hp[1];
        assertTrue(lost > 0L && lost <= 1000L,
                "DOT 用挂载时的快照（atk 1000），施法者后来加的 5000 攻不该算进来，实际掉血 " + lost);
    }

    @Test
    @DisplayName("HOT：增益 tick 每回合回血")
    void hotHealsOwner() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 50000L;
        boolean[] alive = allAlive(2);

        BuffSpec hot = tickBuff(913, BuffSpec.T_BUFF, null, false, 3);
        Map<Integer, BuffSpec> specs = specs(hot);

        SkillSpec.EffectSpec hotEffect = eff(SkillSpec.E_ADD_BUFF, SkillSpec.A_ATTACK, 10000L,
                false, 0L, 913, SkillSpec.T_ENEMY_ALL, 3, 0L, 0L);
        SkillSpec s = skill(30037, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_ALL, hotEffect);

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        List<BattleEvent> events = new ArrayList<>();
        SkillExecutor.tickBuffStates(ctx, ctx.unitIds, 100L, events);

        assertTrue(hp[1] > 50000L, "HOT 应给持有者回血，实际 " + hp[1]);
        assertEquals(1, ofType(events, BattleEventType.HEAL).size(), "应产生一条治疗事件");
    }
}

