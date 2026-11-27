package com.game.sim;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * v2 读数层（modifier 体系）测试。
 *
 * <p>读数公式：{@code base + Σ(flat×stacks) → ×(SCALE + Σpct)/SCALE → 上下限}。
 *
 * <p>这些断言全部直接量"数值有没有真的变"，而不是"函数有没有被调用"——
 * 读数层最容易出的错就是"算了但没进公式"（比如 pct 修正算出来了却没乘进去），
 * 那种错光看调用链根本看不出来。
 */
class StatResolverV2Test {

    private static final long SCALE = SkillSpec.SCALE;

    private static UnitDef unit(int side, int slot, long hp, long atk) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(800).spd(100)
                .crit(500).critDmg(5000).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }

    /** 带显式 modifier 的 buff。 */
    @SuppressWarnings("checkstyle:ParameterNumber")
    private static BuffSpec buff(int id, int type, String attr, long value, int rounds,
                                  boolean stackable, int maxStacks, String refreshPolicy,
                                  BuffSpec.Modifier... modifiers) {
        return new BuffSpec(id, type, attr, value, rounds, stackable, true,
                maxStacks, refreshPolicy, List.of(modifiers), List.of(), null, null,
                -1L, 0L, 0L, 0L, 0L, 0L);
    }

    private static Map<Integer, BuffSpec> specs(BuffSpec... items) {
        Map<Integer, BuffSpec> m = new LinkedHashMap<>();
        for (BuffSpec b : items) {
            m.put(b.id, b);
        }
        return m;
    }

    private static BuffState state(int buffId, int type, int rounds, int stacks) {
        return new BuffState(buffId, type, rounds, stacks);
    }

    // ------------------------------------------------------------ 公式

    @Test
    @DisplayName("FLAT 修正：base + flat")
    void flatModifier() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(buff(1, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 2,
                false, 1, BuffSpec.R_MAX, new BuffSpec.Modifier(BuffSpec.A_ATK, BuffSpec.M_FLAT, 500L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(1, BuffSpec.T_BUFF, 2, 1));

        assertEquals(1500L, StatResolver.stat(u, states, specs, BuffSpec.A_ATK),
                "1000 + 500 应为 1500");
    }

    @Test
    @DisplayName("PCT 修正：先加 flat 再乘 (SCALE+pct)/SCALE")
    void pctModifier() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(buff(2, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 2,
                false, 1, BuffSpec.R_MAX, new BuffSpec.Modifier(BuffSpec.A_ATK, BuffSpec.M_PCT, 2000L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(2, BuffSpec.T_BUFF, 2, 1));

        assertEquals(1200L, StatResolver.stat(u, states, specs, BuffSpec.A_ATK),
                "1000 × 1.2 应为 1200");
    }

    @Test
    @DisplayName("FLAT 与 PCT 混合：先加平加再乘百分比")
    void flatAndPctMixed() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(
                buff(3, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 2, false, 1, BuffSpec.R_MAX,
                        new BuffSpec.Modifier(BuffSpec.A_ATK, BuffSpec.M_FLAT, 500L)),
                buff(4, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 2, false, 1, BuffSpec.R_MAX,
                        new BuffSpec.Modifier(BuffSpec.A_ATK, BuffSpec.M_PCT, 1000L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(3, BuffSpec.T_BUFF, 2, 1));
        states.add(state(4, BuffSpec.T_BUFF, 2, 1));

        assertEquals(1650L, StatResolver.stat(u, states, specs, BuffSpec.A_ATK),
                "(1000 + 500) × 1.1 应为 1650");
    }

    @Test
    @DisplayName("层数参与读数：flat 与 pct 都按层数放大")
    void stacksScaleModifiers() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(
                buff(5, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 3, true, 3, BuffSpec.R_MAX,
                        new BuffSpec.Modifier(BuffSpec.A_ATK, BuffSpec.M_FLAT, 100L)),
                buff(6, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 3, true, 3, BuffSpec.R_MAX,
                        new BuffSpec.Modifier(BuffSpec.A_ATK, BuffSpec.M_PCT, 1000L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(5, BuffSpec.T_BUFF, 3, 3));
        states.add(state(6, BuffSpec.T_BUFF, 3, 3));

        assertEquals(1690L, StatResolver.stat(u, states, specs, BuffSpec.A_ATK),
                "(1000 + 300) × (1 + 0.3) 应为 1690");
    }

    @Test
    @DisplayName("不可叠的 buff 层数一律按 1 算（与 v1 口径一致）")
    void nonStackableCountsAsOne() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(buff(7, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 3,
                false, 1, BuffSpec.R_MAX, new BuffSpec.Modifier(BuffSpec.A_ATK, BuffSpec.M_FLAT, 500L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(7, BuffSpec.T_BUFF, 3, 3));

        assertEquals(1500L, StatResolver.stat(u, states, specs, BuffSpec.A_ATK),
                "不可叠 buff 挂三层也只能加一次");
    }

    @Test
    @DisplayName("没有显式 modifier 时退回单条 FLAT(attr, value)")
    void fallsBackToSingleFlat() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(
                new BuffSpec(8, BuffSpec.T_BUFF, BuffSpec.A_ATK, 500L, 2, false, true));

        List<BuffState> states = new ArrayList<>();
        states.add(state(8, BuffSpec.T_BUFF, 2, 1));

        assertEquals(1500L, StatResolver.stat(u, states, specs, BuffSpec.A_ATK),
                "老式 buff（只有 attr/value）也应能被新读数层解释");
    }

    @Test
    @DisplayName("纯修正属性（dmgDealt 等）返回修正量之和，没有面板可乘")
    void modifierOnlyAttrReturnsSum() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(
                buff(9, BuffSpec.T_BUFF, BuffSpec.A_DMG_DEALT, 0L, 2, false, 1, BuffSpec.R_MAX,
                        new BuffSpec.Modifier(BuffSpec.A_DMG_DEALT, BuffSpec.M_PCT, 1500L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(9, BuffSpec.T_BUFF, 2, 1));

        assertEquals(1500L, StatResolver.stat(u, states, specs, BuffSpec.A_DMG_DEALT),
                "DMG_DEALT 没有面板基数，应直接返回修正量 1500");
        assertEquals(1500L, StatResolver.pctOfState(BuffSpec.A_DMG_DEALT, states, specs),
                "pctOfState 应返回 1500");
        assertEquals(0L, StatResolver.bonusOfState(BuffSpec.A_DMG_DEALT, states, specs),
                "DMG_DEALT 没有平加修正");
    }

    @Test
    @DisplayName("法防用 mdef 当基数：同一份修正作用在两套防御上")
    void magicDefenseUsesOwnBase() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(buff(10, BuffSpec.T_BUFF, BuffSpec.A_DEF, 0L, 2,
                false, 1, BuffSpec.R_MAX, new BuffSpec.Modifier(BuffSpec.A_DEF, BuffSpec.M_FLAT, 3000L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(10, BuffSpec.T_BUFF, 2, 1));

        assertEquals(3500L, StatResolver.stat(u, states, specs, BuffSpec.A_DEF),
                "物防 500 + 3000 应为 3500");
        assertEquals(3800L, StatResolver.stat(u, states, specs, BuffSpec.A_DEF, u.mdef),
                "法防 800 + 3000 应为 3800");
    }

    // ------------------------------------------------------------ 上下限

    @Test
    @DisplayName("速度下限 1：减益叠满也不会让行动条卡死")
    void speedLowerBound() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(buff(11, BuffSpec.T_DEBUFF, BuffSpec.A_SPD, 0L, 2,
                false, 1, BuffSpec.R_MAX, new BuffSpec.Modifier(BuffSpec.A_SPD, BuffSpec.M_FLAT, -500L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(11, BuffSpec.T_DEBUFF, 2, 1));

        assertEquals(1L, StatResolver.stat(u, states, specs, BuffSpec.A_SPD),
                "速度 100 - 500 应被夹到下限 1");
    }

    @Test
    @DisplayName("暴击率封顶 10000、下限 0")
    void critBounds() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(
                buff(12, BuffSpec.T_BUFF, BuffSpec.A_CRIT, 0L, 2, false, 1, BuffSpec.R_MAX,
                        new BuffSpec.Modifier(BuffSpec.A_CRIT, BuffSpec.M_FLAT, 20000L)),
                buff(13, BuffSpec.T_DEBUFF, BuffSpec.A_CRIT, 0L, 2, false, 1, BuffSpec.R_MAX,
                        new BuffSpec.Modifier(BuffSpec.A_CRIT, BuffSpec.M_FLAT, -1000L)));

        List<BuffState> high = new ArrayList<>();
        high.add(state(12, BuffSpec.T_BUFF, 2, 1));
        assertEquals(SCALE, StatResolver.stat(u, high, specs, BuffSpec.A_CRIT),
                "暴击率封顶 10000（必定暴击的加成是废掉随机性）");

        List<BuffState> low = new ArrayList<>();
        low.add(state(13, BuffSpec.T_DEBUFF, 2, 1));
        assertEquals(0L, StatResolver.stat(u, low, specs, BuffSpec.A_CRIT),
                "暴击率下限 0");
    }

    @Test
    @DisplayName("最大生命下限 1")
    void maxHpLowerBound() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(buff(14, BuffSpec.T_DEBUFF, BuffSpec.A_HP, 0L, 2,
                false, 1, BuffSpec.R_MAX, new BuffSpec.Modifier(BuffSpec.A_HP, BuffSpec.M_FLAT, -20000L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(14, BuffSpec.T_DEBUFF, 2, 1));

        assertEquals(1L, StatResolver.stat(u, states, specs, BuffSpec.A_HP),
                "上限为 0 的单位没法参与任何结算，必须夹到 1");
    }

    // ------------------------------------------------------------ v1 兼容

    @Test
    @DisplayName("v1 读数路径逐位不变：bonusOf 与六个属性读数")
    void v1PathUnchanged() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(
                new BuffSpec(501, BuffSpec.T_BUFF, BuffSpec.A_DEF, 3000L, 2, false, true),
                new BuffSpec(507, BuffSpec.T_BUFF, BuffSpec.A_ATK, 1500L, 3, false, true),
                new BuffSpec(514, BuffSpec.T_BUFF, BuffSpec.A_CRIT, 500L, 3, false, true));

        List<SkillExecutor.BuffStack> stacks = new ArrayList<>();
        stacks.add(new SkillExecutor.BuffStack(501, BuffSpec.T_BUFF, 2, 1));
        stacks.add(new SkillExecutor.BuffStack(507, BuffSpec.T_BUFF, 3, 1));

        assertEquals(3000L, StatResolver.bonusOf(1, stacks, specs), "v1 bonusOf 不变");
        assertEquals(2500L, StatResolver.atk(u, stacks, specs), "v1 atk 读数不变");
        assertEquals(3500L, StatResolver.pdef(u, stacks, specs), "v1 物防读数不变");
        assertEquals(3800L, StatResolver.mdef(u, stacks, specs), "v1 法防读数不变（基数 800 + 3000）");
        assertEquals(100L, StatResolver.spd(u, stacks, specs), "v1 速度读数不变");
        assertEquals(500L, StatResolver.crit(u, stacks, specs), "v1 暴击读数不变");
        assertEquals(10000L, StatResolver.maxHp(u, stacks, specs), "v1 上限读数不变");
    }

    @Test
    @DisplayName("v1 与 v2 读数对同一份 buff 给出同样的平加结果")
    void v1AndV2AgreeOnFlat() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(
                new BuffSpec(501, BuffSpec.T_BUFF, BuffSpec.A_ATK, 1500L, 2, false, true));

        List<SkillExecutor.BuffStack> stacks = new ArrayList<>();
        stacks.add(new SkillExecutor.BuffStack(501, BuffSpec.T_BUFF, 2, 1));
        List<BuffState> states = new ArrayList<>();
        states.add(state(501, BuffSpec.T_BUFF, 2, 1));

        assertEquals(StatResolver.atk(u, stacks, specs),
                StatResolver.stat(u, states, specs, BuffSpec.A_ATK),
                "同一份老式 buff，两条读数路径必须一致");
    }

    // ------------------------------------------------------------ 负向

    @Test
    @DisplayName("未知 attr 直接报错，不静默当成 0")
    void unknownAttrIsRejected() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(
                new BuffSpec(801, BuffSpec.T_BUFF, "atk_def", 1000L, 3, false, true));

        List<BuffState> states = new ArrayList<>();
        states.add(state(801, BuffSpec.T_BUFF, 3, 1));

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> StatResolver.stat(u, states, specs, "atk_def"));
        assertTrue(e.getMessage().contains("atk_def"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("buff id 未配置直接报错")
    void unknownBuffIdIsRejected() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs();

        List<BuffState> states = new ArrayList<>();
        states.add(state(999, BuffSpec.T_BUFF, 3, 1));

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> StatResolver.stat(u, states, specs, BuffSpec.A_ATK));
        assertTrue(e.getMessage().contains("999"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("未知 modifier mode 直接报错，不静默跳过")
    void unknownModifierModeIsRejected() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = specs(buff(802, BuffSpec.T_BUFF, BuffSpec.A_ATK, 0L, 3,
                false, 1, BuffSpec.R_MAX, new BuffSpec.Modifier(BuffSpec.A_ATK, "PERCENT", 100L)));

        List<BuffState> states = new ArrayList<>();
        states.add(state(802, BuffSpec.T_BUFF, 3, 1));

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> StatResolver.stat(u, states, specs, BuffSpec.A_ATK));
        assertTrue(e.getMessage().contains("PERCENT"), "实际: " + e.getMessage());
    }
}
