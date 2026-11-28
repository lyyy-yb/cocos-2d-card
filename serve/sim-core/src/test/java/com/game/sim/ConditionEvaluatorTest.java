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
 * 条件表达式树求值：11 种叶子 + AND/OR/NOT + RANDOM_PCT 的位置固定。
 *
 * <p>这个类的风险有两类：判错（条件该成立却判不成立，技能永远不放），
 * 以及<b>不确定</b>（随机条件的消费位置漂移，同一场战斗重放结果不同）。
 * 后者更致命，所以这里把随机数的消费次数与位置都钉死成断言。
 */
class ConditionEvaluatorTest {

    // ------------------------------------------------------------ 造数据

    private static UnitDef unit(int side, int slot, long hp, long atk) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(500).spd(100)
                .crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }

    /**
     * 测试用的战场：
     * <pre>
     * 下标 0：side1 施法者，hp 3000/10000
     * 下标 1：side1 友方，  hp 8000/10000
     * 下标 2：side2 敌人，  hp 5000/10000
     * 下标 3：side2 敌人，  hp 2000/10000
     * </pre>
     */
    private static final List<UnitDef> BOARD = List.of(
            unit(1, 0, 10000, 1000),
            unit(1, 1, 10000, 1000),
            unit(2, 0, 10000, 1000),
            unit(2, 1, 10000, 1000));

    private static final long[] HP = {3000L, 8000L, 5000L, 2000L};

    /** 带状态标记的 buff：id=501，带 TAUNT。 */
    private static BuffSpec tauntBuff() {
        return new BuffSpec(501, BuffSpec.T_DEBUFF, BuffSpec.A_ATK, 0L, 2, false, true,
                1, BuffSpec.R_MAX, List.of(), List.of(BuffSpec.S_TAUNT), null, null,
                -1L, 0L, 0L, 0L, 0L, 0L);
    }

    private static SkillExecutor.Context ctx(long seed, int[] energy, int buffOwner,
                                            Map<Integer, BuffSpec> specs) {
        int n = BOARD.size();
        @SuppressWarnings({"unchecked", "rawtypes"})
        List<SkillExecutor.BuffStack>[] buffs = (List<SkillExecutor.BuffStack>[]) new List[n];
        @SuppressWarnings({"unchecked", "rawtypes"})
        List<BuffState>[] buffStates = (List<BuffState>[]) new List[n];
        @SuppressWarnings({"unchecked", "rawtypes"})
        List<SkillSpec>[] owned = (List<SkillSpec>[]) new List[n];
        for (int i = 0; i < n; i++) {
            buffs[i] = new ArrayList<>();
            buffStates[i] = new ArrayList<>();
            owned[i] = new ArrayList<>();
        }
        if (buffOwner >= 0) {
            buffStates[buffOwner].add(new BuffState(501, BuffSpec.T_DEBUFF, 2, 1));
        }
        boolean[] alive = new boolean[n];
        java.util.Arrays.fill(alive, true);
        return new SkillExecutor.Context(BOARD, HP.clone(), alive, buffs,
                new int[n][4], new int[n][4], owned, specs,
                new DeterministicRandom(seed), BattleTuning.defaultTuning(),
                new long[n], energy, buffStates);
    }

    /** 无 buff、无能量的干净上下文（兼容模式口径）。 */
    private static SkillExecutor.Context plainCtx(long seed) {
        return ctx(seed, null, -1, Map.of());
    }

    private static ConditionSpec leaf(String type, String target, long value) {
        return new ConditionSpec(type, target, value, 0, 0, null);
    }

    private static ConditionSpec buffLeaf(int buffId, String target) {
        return new ConditionSpec(ConditionSpec.HAS_BUFF, target, 0L, buffId, 0, null);
    }

    private static ConditionSpec stateLeaf(String state, String target) {
        return new ConditionSpec(ConditionSpec.HAS_STATE, target, 0L, 0, 0, state);
    }

    private static ConditionSpec campLeaf(int camp, String target) {
        return new ConditionSpec(ConditionSpec.CAMP_IS, target, 0L, 0, camp, null);
    }

    // ------------------------------------------------------------ 叶子节点

    @Test
    @DisplayName("HP_PCT_LT：血量百分比（万分比）小于阈值")
    void hpPctLt() {
        SkillExecutor.Context c = plainCtx(1L);
        // 施法者 3000/10000 = 3000（万分比）
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.HP_PCT_LT, ConditionSpec.TGT_SELF, 5000L), c, 0,
                List.of(1, 2), 1, new DeterministicRandom(1L)), "3000 < 5000");
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.HP_PCT_LT, ConditionSpec.TGT_SELF, 2000L), c, 0,
                List.of(1, 2), 1, new DeterministicRandom(1L)), "3000 < 2000 不成立");
    }

    @Test
    @DisplayName("HP_PCT_GE：血量百分比（万分比）大于等于阈值")
    void hpPctGe() {
        SkillExecutor.Context c = plainCtx(1L);
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 3000L), c, 0,
                List.of(1, 2), 1, new DeterministicRandom(1L)), "3000 >= 3000");
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 3001L), c, 0,
                List.of(1, 2), 1, new DeterministicRandom(1L)), "3000 >= 3001 不成立");
    }

    @Test
    @DisplayName("ROUND_GE / ROUND_LT：按当前回合号判断")
    void roundConditions() {
        SkillExecutor.Context c = plainCtx(1L);
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.ROUND_GE, ConditionSpec.TGT_SELF, 5L), c, 0,
                List.of(), 5, new DeterministicRandom(1L)));
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.ROUND_GE, ConditionSpec.TGT_SELF, 6L), c, 0,
                List.of(), 5, new DeterministicRandom(1L)));
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.ROUND_LT, ConditionSpec.TGT_SELF, 6L), c, 0,
                List.of(), 5, new DeterministicRandom(1L)));
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.ROUND_LT, ConditionSpec.TGT_SELF, 5L), c, 0,
                List.of(), 5, new DeterministicRandom(1L)));
    }

    @Test
    @DisplayName("TARGET_COUNT_LT / TARGET_COUNT_GT：按目标数量判断")
    void targetCount() {
        SkillExecutor.Context c = plainCtx(1L);
        List<Integer> targets = List.of(1, 2, 3);
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.TARGET_COUNT_LT, ConditionSpec.TGT_SELF, 4L), c, 0,
                targets, 1, new DeterministicRandom(1L)), "3 < 4");
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.TARGET_COUNT_LT, ConditionSpec.TGT_SELF, 3L), c, 0,
                targets, 1, new DeterministicRandom(1L)), "3 < 3 不成立");
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.TARGET_COUNT_GT, ConditionSpec.TGT_SELF, 2L), c, 0,
                targets, 1, new DeterministicRandom(1L)), "3 > 2");
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.TARGET_COUNT_GT, ConditionSpec.TGT_SELF, 3L), c, 0,
                targets, 1, new DeterministicRandom(1L)), "3 > 3 不成立");
    }

    @Test
    @DisplayName("HAS_BUFF：目标身上有指定 buff")
    void hasBuff() {
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        specs.put(501, tauntBuff());
        SkillExecutor.Context c = ctx(1L, null, 1, specs);

        assertTrue(ConditionEvaluator.evaluate(
                buffLeaf(501, ConditionSpec.TGT_ALLY), c, 0, List.of(1), 1,
                new DeterministicRandom(1L)), "下标 1 挂着 501");
        assertFalse(ConditionEvaluator.evaluate(
                buffLeaf(501, ConditionSpec.TGT_SELF), c, 0, List.of(1), 1,
                new DeterministicRandom(1L)), "施法者自己没挂 501");
        assertFalse(ConditionEvaluator.evaluate(
                buffLeaf(999, ConditionSpec.TGT_ALLY), c, 0, List.of(1), 1,
                new DeterministicRandom(1L)), "999 没挂过");
    }

    @Test
    @DisplayName("HAS_STATE：目标身上有指定状态标记")
    void hasState() {
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        specs.put(501, tauntBuff());
        SkillExecutor.Context c = ctx(1L, null, 1, specs);

        assertTrue(ConditionEvaluator.evaluate(
                stateLeaf(BuffSpec.S_TAUNT, ConditionSpec.TGT_ALLY), c, 0, List.of(1), 1,
                new DeterministicRandom(1L)), "下标 1 的 501 带 TAUNT");
        assertFalse(ConditionEvaluator.evaluate(
                stateLeaf(BuffSpec.S_STUN, ConditionSpec.TGT_ALLY), c, 0, List.of(1), 1,
                new DeterministicRandom(1L)), "501 不带 STUN");
        assertFalse(ConditionEvaluator.evaluate(
                stateLeaf(BuffSpec.S_TAUNT, ConditionSpec.TGT_SELF), c, 0, List.of(1), 1,
                new DeterministicRandom(1L)), "施法者身上没有 TAUNT");
    }

    @Test
    @DisplayName("CAMP_IS：按 side 判阵营（1=玩家方 / 2=敌方）")
    void campIs() {
        SkillExecutor.Context c = plainCtx(1L);
        assertTrue(ConditionEvaluator.evaluate(
                campLeaf(1, ConditionSpec.TGT_SELF), c, 0, List.of(), 1,
                new DeterministicRandom(1L)), "施法者是玩家方");
        assertFalse(ConditionEvaluator.evaluate(
                campLeaf(2, ConditionSpec.TGT_SELF), c, 0, List.of(), 1,
                new DeterministicRandom(1L)), "施法者不是敌方");
        assertTrue(ConditionEvaluator.evaluate(
                campLeaf(2, ConditionSpec.TGT_ENEMY), c, 0, List.of(2), 1,
                new DeterministicRandom(1L)), "下标 2 是敌方");
    }

    @Test
    @DisplayName("CAMP_IS 的 camp 不是 1/2 时抛异常（阵营口径未定义，不能瞎猜）")
    void campIsUndefinedThrows() {
        SkillExecutor.Context c = plainCtx(1L);
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> ConditionEvaluator.evaluate(campLeaf(3, ConditionSpec.TGT_SELF), c, 0,
                        List.of(), 1, new DeterministicRandom(1L)));
        assertTrue(String.valueOf(e.getMessage()).contains("阵营"),
                "异常信息要说明是阵营口径问题: " + e.getMessage());
    }

    @Test
    @DisplayName("ENERGY_GE：读施法者的能量，兼容模式下没有能量按 0 处理")
    void energyGe() {
        SkillExecutor.Context withEnergy = ctx(1L, new int[]{5000, 0, 0, 0}, -1, Map.of());
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.ENERGY_GE, ConditionSpec.TGT_SELF, 5000L), withEnergy, 0,
                List.of(), 1, new DeterministicRandom(1L)), "5000 >= 5000");
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.ENERGY_GE, ConditionSpec.TGT_SELF, 5001L), withEnergy, 0,
                List.of(), 1, new DeterministicRandom(1L)), "5000 >= 5001 不成立");

        SkillExecutor.Context noEnergy = ctx(1L, null, -1, Map.of());
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.ENERGY_GE, ConditionSpec.TGT_SELF, 1L), noEnergy, 0,
                List.of(), 1, new DeterministicRandom(1L)), "没有能量时按 0 处理");
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.ENERGY_GE, ConditionSpec.TGT_SELF, 0L), noEnergy, 0,
                List.of(), 1, new DeterministicRandom(1L)), "0 >= 0");
    }

    @Test
    @DisplayName("RANDOM_PCT：万分比概率判定，且消耗一次随机数")
    void randomPct() {
        SkillExecutor.Context c = plainCtx(1L);
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.RANDOM_PCT, ConditionSpec.TGT_SELF, 10000L), c, 0,
                List.of(), 1, new DeterministicRandom(1L)), "10000 恒成立");
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.RANDOM_PCT, ConditionSpec.TGT_SELF, 0L), c, 0,
                List.of(), 1, new DeterministicRandom(1L)), "0 恒不成立");

        DeterministicRandom used = new DeterministicRandom(555L);
        ConditionEvaluator.evaluate(
                leaf(ConditionSpec.RANDOM_PCT, ConditionSpec.TGT_SELF, 3000L), c, 0,
                List.of(), 1, used);
        DeterministicRandom probe = new DeterministicRandom(555L);
        probe.nextLong();
        assertEquals(probe.nextLong(), used.nextLong(), "RANDOM_PCT 只能消费一次随机数");
    }

    // ------------------------------------------------------------ 组合节点

    @Test
    @DisplayName("AND：全部子条件成立才成立")
    void and() {
        SkillExecutor.Context c = plainCtx(1L);
        ConditionSpec tree = new ConditionSpec(ConditionSpec.OP_AND, List.of(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 1000L),
                leaf(ConditionSpec.ROUND_GE, ConditionSpec.TGT_SELF, 3L)));
        assertTrue(ConditionEvaluator.evaluate(tree, c, 0, List.of(1), 3,
                new DeterministicRandom(1L)));

        ConditionSpec bad = new ConditionSpec(ConditionSpec.OP_AND, List.of(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 1000L),
                leaf(ConditionSpec.ROUND_GE, ConditionSpec.TGT_SELF, 9L)));
        assertFalse(ConditionEvaluator.evaluate(bad, c, 0, List.of(1), 3,
                new DeterministicRandom(1L)), "回合 3 < 9，AND 不成立");
    }

    @Test
    @DisplayName("OR：任一子条件成立即成立")
    void or() {
        SkillExecutor.Context c = plainCtx(1L);
        ConditionSpec tree = new ConditionSpec(ConditionSpec.OP_OR, List.of(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 9000L),
                leaf(ConditionSpec.ROUND_GE, ConditionSpec.TGT_SELF, 3L)));
        assertTrue(ConditionEvaluator.evaluate(tree, c, 0, List.of(1), 3,
                new DeterministicRandom(1L)), "回合条件成立即可");

        ConditionSpec bad = new ConditionSpec(ConditionSpec.OP_OR, List.of(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 9000L),
                leaf(ConditionSpec.ROUND_GE, ConditionSpec.TGT_SELF, 9L)));
        assertFalse(ConditionEvaluator.evaluate(bad, c, 0, List.of(1), 3,
                new DeterministicRandom(1L)));
    }

    @Test
    @DisplayName("NOT：子条件不成立时成立")
    void not() {
        SkillExecutor.Context c = plainCtx(1L);
        ConditionSpec tree = new ConditionSpec(ConditionSpec.OP_NOT, List.of(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 9000L)));
        assertTrue(ConditionEvaluator.evaluate(tree, c, 0, List.of(1), 1,
                new DeterministicRandom(1L)), "3000 >= 9000 不成立，取反后成立");

        ConditionSpec bad = new ConditionSpec(ConditionSpec.OP_NOT, List.of(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 1000L)));
        assertFalse(ConditionEvaluator.evaluate(bad, c, 0, List.of(1), 1,
                new DeterministicRandom(1L)));
    }

    @Test
    @DisplayName("RANDOM_PCT 的位置固定：放在子条件首尾，结果与随机数消费都相同")
    void randomPositionFixed() {
        SkillExecutor.Context c = plainCtx(1L);
        ConditionSpec randomFirst = new ConditionSpec(ConditionSpec.OP_AND, List.of(
                leaf(ConditionSpec.RANDOM_PCT, ConditionSpec.TGT_SELF, 10000L),
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 0L)));
        ConditionSpec randomLast = new ConditionSpec(ConditionSpec.OP_AND, List.of(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 0L),
                leaf(ConditionSpec.RANDOM_PCT, ConditionSpec.TGT_SELF, 10000L)));

        DeterministicRandom r1 = new DeterministicRandom(4242L);
        DeterministicRandom r2 = new DeterministicRandom(4242L);
        boolean b1 = ConditionEvaluator.evaluate(randomFirst, c, 0, List.of(1), 1, r1);
        boolean b2 = ConditionEvaluator.evaluate(randomLast, c, 0, List.of(1), 1, r2);

        assertEquals(b1, b2, "随机条件放在子条件首尾，结果必须一致");
        assertEquals(r1.nextLong(), r2.nextLong(),
                "随机条件的位置不能改变随机数的消费序列");
    }

    @Test
    @DisplayName("组合节点不短路：随机子条件仍然消费随机数（消费次数只由树结构决定）")
    void compositeDoesNotShortCircuit() {
        SkillExecutor.Context c = plainCtx(1L);
        // 血量条件恒假（施法者只有 3000/10000），随机条件恒真（10000）。
        ConditionSpec tree = new ConditionSpec(ConditionSpec.OP_AND, List.of(
                leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 10000L),
                leaf(ConditionSpec.RANDOM_PCT, ConditionSpec.TGT_SELF, 10000L)));

        DeterministicRandom used = new DeterministicRandom(31337L);
        boolean r = ConditionEvaluator.evaluate(tree, c, 0, List.of(1), 1, used);
        assertFalse(r, "血量条件不成立，AND 不成立");

        DeterministicRandom probe = new DeterministicRandom(31337L);
        probe.nextLong();
        assertEquals(probe.nextLong(), used.nextLong(),
                "随机子条件必须照样消费随机数——否则消费次数会随战况漂移，破坏可重放");
    }

    @Test
    @DisplayName("嵌套组合节点：随机叶子在整棵树里永远最后求值")
    void nestedComposite() {
        SkillExecutor.Context c = plainCtx(1L);
        ConditionSpec tree = new ConditionSpec(ConditionSpec.OP_AND, List.of(
                new ConditionSpec(ConditionSpec.OP_OR, List.of(
                        leaf(ConditionSpec.RANDOM_PCT, ConditionSpec.TGT_SELF, 10000L),
                        leaf(ConditionSpec.HP_PCT_GE, ConditionSpec.TGT_SELF, 0L))),
                leaf(ConditionSpec.ROUND_GE, ConditionSpec.TGT_SELF, 1L)));

        DeterministicRandom used = new DeterministicRandom(8080L);
        assertTrue(ConditionEvaluator.evaluate(tree, c, 0, List.of(1), 1, used));

        DeterministicRandom probe = new DeterministicRandom(8080L);
        probe.nextLong();
        assertEquals(probe.nextLong(), used.nextLong(), "整棵树只应消费一次随机数");
    }

    // ------------------------------------------------------------ 目标解析与异常

    @Test
    @DisplayName("ALLY / ENEMY 取目标里对应阵营的代表：血量百分比最低的那个")
    void targetRepresentative() {
        SkillExecutor.Context c = plainCtx(1L);
        List<Integer> targets = List.of(1, 2, 3);
        // 友方只有下标 1（8000）；敌方是下标 2（5000）与 3（2000），代表取血量最低的 3。
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.HP_PCT_LT, ConditionSpec.TGT_ALLY, 9000L), c, 0, targets, 1,
                new DeterministicRandom(1L)), "友方代表 8000 < 9000");
        assertTrue(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.HP_PCT_LT, ConditionSpec.TGT_ENEMY, 3000L), c, 0, targets, 1,
                new DeterministicRandom(1L)), "敌方代表 2000 < 3000");
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.HP_PCT_LT, ConditionSpec.TGT_ENEMY, 1000L), c, 0, targets, 1,
                new DeterministicRandom(1L)), "敌方代表 2000 < 1000 不成立");
    }

    @Test
    @DisplayName("目标里没有对应阵营的人时条件不成立")
    void noTargetOfCamp() {
        SkillExecutor.Context c = plainCtx(1L);
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.HP_PCT_LT, ConditionSpec.TGT_ALLY, 10000L), c, 0,
                List.of(2), 1, new DeterministicRandom(1L)), "目标里只有敌人，没有友方");
        assertFalse(ConditionEvaluator.evaluate(
                leaf(ConditionSpec.HP_PCT_LT, ConditionSpec.TGT_ENEMY, 10000L), c, 0,
                List.of(), 1, new DeterministicRandom(1L)), "没有目标");
    }

    @Test
    @DisplayName("没有条件（null）时恒成立")
    void nullCondition() {
        SkillExecutor.Context c = plainCtx(1L);
        assertTrue(ConditionEvaluator.evaluate(null, c, 0, List.of(1), 1,
                new DeterministicRandom(1L)));
    }

    @Test
    @DisplayName("未知 type 抛 IllegalArgumentException，不静默当不成立")
    void unknownTypeThrows() {
        SkillExecutor.Context c = plainCtx(1L);
        assertThrows(IllegalArgumentException.class,
                () -> ConditionEvaluator.evaluate(
                        leaf("NO_SUCH_TYPE", ConditionSpec.TGT_SELF, 0L), c, 0, List.of(1), 1,
                        new DeterministicRandom(1L)));
    }

    @Test
    @DisplayName("未知 op 抛 IllegalArgumentException")
    void unknownOpThrows() {
        SkillExecutor.Context c = plainCtx(1L);
        ConditionSpec bad = new ConditionSpec("XOR", List.of(
                leaf(ConditionSpec.ROUND_GE, ConditionSpec.TGT_SELF, 1L)));
        assertThrows(IllegalArgumentException.class,
                () -> ConditionEvaluator.evaluate(bad, c, 0, List.of(1), 1,
                        new DeterministicRandom(1L)));
    }

    @Test
    @DisplayName("未知 target 抛 IllegalArgumentException")
    void unknownTargetThrows() {
        SkillExecutor.Context c = plainCtx(1L);
        assertThrows(IllegalArgumentException.class,
                () -> ConditionEvaluator.evaluate(
                        leaf(ConditionSpec.HP_PCT_LT, "FRIEND", 0L), c, 0, List.of(1), 1,
                        new DeterministicRandom(1L)));
    }

    @Test
    @DisplayName("同一棵树重复求值结果一致（可重放）")
    void deterministicRepeat() {
        SkillExecutor.Context c = plainCtx(1L);
        ConditionSpec tree = new ConditionSpec(ConditionSpec.OP_AND, List.of(
                leaf(ConditionSpec.HP_PCT_LT, ConditionSpec.TGT_SELF, 5000L),
                leaf(ConditionSpec.RANDOM_PCT, ConditionSpec.TGT_SELF, 3000L)));
        boolean first = ConditionEvaluator.evaluate(tree, c, 0, List.of(1), 1,
                new DeterministicRandom(77L));
        for (int i = 0; i < 20; i++) {
            assertEquals(first, ConditionEvaluator.evaluate(tree, c, 0, List.of(1), 1,
                    new DeterministicRandom(77L)), "同 seed 必须得到同一结论");
        }
    }
}
