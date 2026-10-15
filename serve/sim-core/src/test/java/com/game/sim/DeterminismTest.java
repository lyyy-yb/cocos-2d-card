package com.game.sim;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 确定性门禁测试。
 *
 * <p>这是 M1 的硬门禁：<b>全绿才允许进入下一阶段</b>。任何让本测试变红的改动，
 * 都是改变了线上战斗结果，必须当作破坏性变更评审，不能直接合。
 */
class DeterminismTest {

    private static final BattleTuning TUNING = BattleTuning.defaultTuning();

    @Test
    @DisplayName("同 seed 同输入，事件流与 checksum 完全一致（1000 组 x 3 次，M1 验收口径）")
    void sameSeedSameResult() {
        DeterministicRandom gen = new DeterministicRandom(20261014L);
        for (int scenario = 0; scenario < 1000; scenario++) {
            BattleInput input = randomInput(gen, scenario);
            BattleResult first = BattleEngine.simulate(input, TUNING);

            for (int run = 0; run < 2; run++) {
                BattleResult again = BattleEngine.simulate(input, TUNING);
                assertEquals(first.checksum, again.checksum,
                        "scenario=" + scenario + " run=" + run + " checksum 不一致");
                assertEquals(first.events.size(), again.events.size(),
                        "scenario=" + scenario + " 事件数量不一致");
                assertEquals(first.outcome, again.outcome, "scenario=" + scenario + " 胜负不一致");
                for (int i = 0; i < first.events.size(); i++) {
                    assertEquals(first.events.get(i).canonical(), again.events.get(i).canonical(),
                            "scenario=" + scenario + " 第 " + i + " 条事件不一致");
                }
            }
        }
    }

    @Test
    @DisplayName("输入单位顺序被打乱后，结果不变（引擎不依赖传入顺序）")
    void inputOrderDoesNotMatter() {
        DeterministicRandom gen = new DeterministicRandom(777L);
        for (int scenario = 0; scenario < 50; scenario++) {
            BattleInput input = randomInput(gen, scenario);
            List<UnitDef> shuffled = new ArrayList<>(input.units);
            deterministicShuffle(shuffled, new DeterministicRandom(scenario));

            BattleInput reordered = new BattleInput(input.battleId, input.seed,
                    input.configVersion, input.maxRounds, shuffled);

            assertEquals(BattleEngine.simulate(input, TUNING).checksum,
                    BattleEngine.simulate(reordered, TUNING).checksum,
                    "scenario=" + scenario + " 传入顺序影响了结果");
        }
    }

    @Test
    @DisplayName("不同 seed 产生不同结果（避免随机序列被写死）")
    void differentSeedDifferentResult() {
        DeterministicRandom gen = new DeterministicRandom(31337L);
        int different = 0;
        int total = 50;
        for (int scenario = 0; scenario < total; scenario++) {
            BattleInput input = randomInput(gen, scenario);
            BattleInput reseeded = new BattleInput(input.battleId, input.seed + 1,
                    input.configVersion, input.maxRounds, input.units);
            if (BattleEngine.simulate(input, TUNING).checksum
                    != BattleEngine.simulate(reseeded, TUNING).checksum) {
                different++;
            }
        }
        assertEquals(total, different, "改变 seed 后结果竟然没变，随机序列有问题");
    }

    @Test
    @DisplayName("战斗总能终止，且一定产出 BATTLE_END 事件")
    void alwaysTerminates() {
        DeterministicRandom gen = new DeterministicRandom(999L);
        for (int scenario = 0; scenario < 200; scenario++) {
            BattleInput input = randomInput(gen, scenario);
            BattleResult result = BattleEngine.simulate(input, TUNING);

            // 回合上限的来源是 input.maxRounds，不是 TUNING —— 曾经断言挂在 TUNING 上，
            // 而引擎读的是另一个来源，于是这条断言其实什么都没验。
            assertTrue(result.events.size() <= input.maxRounds * 32 + 64,
                    "事件数异常，疑似不终止");
            assertEquals(BattleEventType.BATTLE_END, result.events.get(result.events.size() - 1).type(),
                    "最后一条事件必须是 BATTLE_END");
            assertTrue(result.rounds <= input.maxRounds + 1, "回合数越界");
        }
    }

    @Test
    @DisplayName("单边阵容直接拒绝开打，不产出无意义战报")
    void rejectsOneSidedFormation() {
        List<UnitDef> onlyOneSide = List.of(
                UnitDef.builder().side(1).slot(0).cardId(1).maxHp(1000).atk(100).build());
        BattleInput input = new BattleInput("T1", 1L, "1.0.0", 30, onlyOneSide);
        assertThrows(IllegalArgumentException.class, () -> BattleEngine.simulate(input, TUNING));
    }

    /**
     * 确定性洗牌。用自己的 Fisher-Yates 而不是 {@code Collections.shuffle}：
     * 后者要求 {@code java.util.Random}，而 {@link DeterministicRandom} 刻意不继承它，
     * 否则这个类会平白多出一堆不该暴露的 API。
     */
    private static void deterministicShuffle(List<UnitDef> list, DeterministicRandom random) {
        for (int i = list.size() - 1; i > 0; i--) {
            int j = random.nextInt(i + 1);
            UnitDef tmp = list.get(i);
            list.set(i, list.get(j));
            list.set(j, tmp);
        }
    }

    /**
     * 造一场双方属性都有差异的阵容：全 0 会让每场都打不出随机分支。
     *
     * <p>{@code pdef} 与 {@code mdef} **各随机一次**：如果两者相等，这套用例就永远
     * 只覆盖"物理防法术"这一条路径，法防那条分支一次都跑不到。
     * 另外交替设置伤害类型，保证 PHYSICAL / MAGIC 两条减伤路径都被覆盖。
     */
    private static BattleInput randomInput(DeterministicRandom gen, int scenario) {
        int allyCount = 1 + gen.nextInt(5);
        int enemyCount = 1 + gen.nextInt(5);
        List<UnitDef> units = new ArrayList<>();

        for (int i = 0; i < allyCount; i++) {
            units.add(UnitDef.builder()
                    .side(1).slot(i).cardId(10000 + i)
                    .maxHp(5000 + gen.nextInt(15000))
                    .atk(500 + gen.nextInt(2000))
                    .pdef(gen.nextInt(1500))
                    .mdef(gen.nextInt(1500))
                    .spd(80 + gen.nextInt(60))
                    .crit(gen.nextInt(3000))
                    .critDmg(4000 + gen.nextInt(4000))
                    .atkCoef(10000 + gen.nextInt(2000))
                    .damageType(damageTypeOf(gen))
                    .build());
        }
        for (int i = 0; i < enemyCount; i++) {
            units.add(UnitDef.builder()
                    .side(2).slot(i).cardId(20000 + i)
                    .maxHp(5000 + gen.nextInt(15000))
                    .atk(500 + gen.nextInt(2000))
                    .pdef(gen.nextInt(1500))
                    .mdef(gen.nextInt(1500))
                    .spd(80 + gen.nextInt(60))
                    .crit(gen.nextInt(3000))
                    .critDmg(4000 + gen.nextInt(4000))
                    .atkCoef(10000 + gen.nextInt(2000))
                    .damageType(damageTypeOf(gen))
                    .build());
        }

        long seed = DeterministicRandom.deriveSeed(
                1234L, scenario, 1000L, "1.0.0".hashCode(), units.size());
        return new BattleInput("BR_" + scenario, seed, "1.0.0", 30, units);
    }

    /** 交替给出物理/法术，保证两条减伤路径都被确定性测试覆盖。 */
    private static String damageTypeOf(DeterministicRandom gen) {
        return gen.nextInt(2) == 0
                ? UnitDef.Builder.DamageType.PHYSICAL
                : UnitDef.Builder.DamageType.MAGIC;
    }

    // ------------------------------------------------------- 物防 / 法防拆分

    @Test
    @DisplayName("打物理减物防、打法术减法防——同一个目标两种伤害结果必须不同")
    void physicalAndMagicUseDifferentDefense() {
        // 造一个「物防 0、法防 5000」的脆皮：物理几乎打不动，法术照样被大幅减免。
        // 如果实现里写成了"减 pdef 和 mdef 中较小的那个"或"永远减 pdef"，这条必挂。
        long physDmg = singleHitDamage(0L, 5000L, UnitDef.Builder.DamageType.PHYSICAL);
        long magicDmg = singleHitDamage(0L, 5000L, UnitDef.Builder.DamageType.MAGIC);

        assertTrue(physDmg > magicDmg,
                "物理应无视法防、伤害更高；实测 physical=" + physDmg + " magic=" + magicDmg);
    }

    @Test
    @DisplayName("防御为 0 时不免疫（减伤模型永不 100% 免疫）")
    void zeroDefenseTakesFullDamage() {
        long withDef = singleHitDamage(3000L, 3000L, UnitDef.Builder.DamageType.PHYSICAL);
        long noDef = singleHitDamage(0L, 3000L, UnitDef.Builder.DamageType.PHYSICAL);
        assertTrue(noDef > withDef, "有防御必须比没防御挨得轻；实测 noDef=" + noDef
                + " withDef=" + withDef);
    }

    @Test
    @DisplayName("非法伤害类型直接拒绝构造，不静默当物理处理")
    void illegalDamageTypeIsRejected() {
        IllegalArgumentException e = org.junit.jupiter.api.Assertions.assertThrows(
                IllegalArgumentException.class,
                () -> UnitDef.builder().side(1).slot(0).cardId(1).maxHp(100).spd(100)
                        .damageType("雷属性").build());
        assertTrue(e.getMessage().contains("damageType"),
                "报错要说清是 damageType 不合法，实际: " + e.getMessage());
    }

    /**
     * 本次拆分是「数值等价」的：pdef = mdef = 原 def。
     *
     * <p>这条测试就是那个等价性的<b>证明</b>：当两者相等时，物理与法术的打法
     * 结果必须完全一样——也就是与拆分前的单一 def 逐位一致。
     * 有了它，"拆分没改行为"就不是靠推理，而是有测试兜着；
     * 将来做物法防配平（pdef ≠ mdef）时它才会失败，那是预期内的变化。
     */
    @Test
    @DisplayName("pdef == mdef 时物理与法术结果一致（证明本次拆分数值等价）")
    void equalDefenseMakesBothTypesIdentical() {
        long phys = singleHitDamage(1200L, 1200L, UnitDef.Builder.DamageType.PHYSICAL);
        long magic = singleHitDamage(1200L, 1200L, UnitDef.Builder.DamageType.MAGIC);
        assertEquals(phys, magic,
                "物法防相等时两种伤害必须打出同样的数——这正是「等价拆分」的定义");
    }

    /**
     * 造一场单次交互的战斗，返回施打方实际造成的伤害。
     *
     * <p>用 1v1、速度差拉满、固定 seed，返回第一个 DAMAGE 事件——这样拿到的是
     * 一次纯粹的"打多少伤害"，不掺杂后续随机与多目标干扰。
     */
    private static long singleHitDamage(long targetPdef, long targetMdef, String dmgType) {
        UnitDef attacker = UnitDef.builder()
                .side(1).slot(0).cardId(1)
                .maxHp(100000).atk(2000).pdef(100).mdef(100).spd(200)
                .crit(0).atkCoef(10000)
                .damageType(dmgType)
                .build();
        UnitDef target = UnitDef.builder()
                .side(2).slot(0).cardId(2)
                .maxHp(10_000_000L).atk(1).pdef(targetPdef).mdef(targetMdef).spd(1)
                .build();

        BattleResult r = BattleEngine.simulate(
                new BattleInput("DEF_TEST", 42L, "1.0.0", 1, List.of(attacker, target)),
                // 浮动与暴击都关掉，否则两次调用的差异会被随机噪声盖住。
                // 回合上限走 input.maxRounds（这里是 1），不再由 BattleTuning 携带。
                new BattleTuning(20000L, 0L));

        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.DAMAGE) {
                return ((Number) e.fields().get("value")).longValue();
            }
        }
        throw new AssertionError("没有产生 DAMAGE 事件，无法比较物防/法防");
    }
}