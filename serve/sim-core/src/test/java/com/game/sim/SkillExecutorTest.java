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
 * 技能系统测试：九宫格目标选择 + 效果执行 + 确定性。
 *
 * <p>技能系统最大的风险不是"打错人"，而是<b>不确定</b>：任何一处依赖了 hash 顺序
 * 或 {@code Random}，重放同一场战斗就会得到不同结果，而战报存档正是靠可重放来对账的。
 * 所以这里对每类目标选择都跑"同输入多次，结果必须完全一致"。
 */
class SkillExecutorTest {

    // ------------------------------------------------------------ 造数据

    private static UnitDef unit(int side, int slot, long hp, long atk) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(500).spd(100)
                .crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }

    private static SkillSpec.EffectSpec damage(long coef) {
        return new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, coef,
                false, 0L, 0, null, 0, 0L, 0L, null, 0L);
    }

    private static SkillSpec skill(int id, String on, String targetType,
                                    List<SkillSpec.EffectSpec> effects) {
        return new SkillSpec(id, on, -1, -1, 0, 100,
                UnitDef.Builder.DamageType.PHYSICAL, targetType, effects);
    }

    /** 固定 seed + 零浮动 + 禁暴击：让断言可以写死期望值。 */
    private static SkillSpec exactDamageSkill(int id, String attr, long coef) {
        return new SkillSpec(id, SkillSpec.ON_TURN_READY, -1, -1, 0, 100,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, attr, coef,
                        false, 0L, 0, null, 0, 0L, 0L, null, 0L)));
    }

    /**
     * 测试便捷构造：所有单位都持有 {@code ownedForEveryone} 里的技能，
     * buff 表给一份「任意 buffId 都可挂、不可叠、可驱散」的默认配置。
     *
     * <p>默认值走 {@link #looseBuffSpecs()} 而不是空表：挂一个没配置的 buff 必须是
     * 报错（那是配置真出问题了），但单测只想验挂载/到期/驱散的行为本身。
     */
    private static SkillExecutor.Context ctx(List<UnitDef> units, long[] hp, boolean[] alive,
                                              long seed, SkillSpec... ownedForEveryone) {
        // ownedForEveryone 即该测试里所有单位共享的技能列表
        int n = units.size();
        @SuppressWarnings({"unchecked", "rawtypes"})
        List<SkillExecutor.BuffStack>[] buffs =
                (List<SkillExecutor.BuffStack>[]) new List[n];
        for (int i = 0; i < n; i++) {
            buffs[i] = new ArrayList<>();
        }
        int[][] cds = new int[n][4];
        int[][] fires = new int[n][4];
        List<SkillSpec> owned = new ArrayList<>(List.of(ownedForEveryone));
        @SuppressWarnings({"unchecked", "rawtypes"})
        List<SkillSpec>[] ownedPerUnit = (List<SkillSpec>[]) new List[n];
        for (int i = 0; i < n; i++) {
            ownedPerUnit[i] = owned;
        }
        return new SkillExecutor.Context(units, hp, alive, buffs, cds, fires, ownedPerUnit,
                looseBuffSpecs(), new DeterministicRandom(seed), BattleTuning.defaultTuning());
    }

    /** 任意 id 都能挂的宽松 buff 表：可叠、不可驱散以外的都放开。 */
    private static Map<Integer, BuffSpec> looseBuffSpecs() {
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        for (int id = 500; id <= 620; id++) {
            specs.put(id, new BuffSpec(id, BuffSpec.T_BUFF, BuffSpec.A_ATK,
                    1000L, 2, true, true));
        }
        return specs;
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

    // ------------------------------------------------------------ 目标选择

    @Test
    @DisplayName("ENEMY_ALL 选中全部存活敌人，死的不算")
    void enemyAll() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 6, 10000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(4);
        alive[2] = false;

        List<Integer> got = TargetSelector.select(units, hp, alive, 0,
                SkillSpec.T_ENEMY_ALL, new DeterministicRandom(1L));

        assertEquals(List.of(1, 3), got, "应选中下标 1、3（下标 2 已阵亡）");
    }

    @Test
    @DisplayName("ENEMY_FRONT_RANK 命中 row 最小的一整排")
    void enemyFrontRank() {
        // slot = row*3 + col：0/1/2 是第 0 排
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),   // row 0
                unit(2, 1, 10000, 1000),   // row 0
                unit(2, 3, 10000, 1000),   // row 1
                unit(2, 6, 10000, 1000));  // row 2
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(5);

        List<Integer> got = TargetSelector.select(units, hp, alive, 0,
                SkillSpec.T_ENEMY_FRONT_RANK, new DeterministicRandom(1L));

        assertEquals(List.of(1, 2), got, "应命中第 0 排的两个敌人，而不是只打一个");
    }

    @Test
    @DisplayName("ENEMY_LANE 只打同一列")
    void enemyLane() {
        // 施法者在 slot=4（row1,col1）
        List<UnitDef> units = List.of(
                unit(1, 4, 10000, 1000),   // row1 col1
                unit(2, 1, 10000, 1000),   // row0 col1  同列
                unit(2, 4, 10000, 1000),   // row1 col1  同列
                unit(2, 5, 10000, 1000));  // row1 col2  不同列
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(4);

        List<Integer> got = TargetSelector.select(units, hp, alive, 0,
                SkillSpec.T_ENEMY_LANE, new DeterministicRandom(1L));

        assertEquals(List.of(1, 2), got, "只应命中同列（col=1）的两个敌人");
    }

    @Test
    @DisplayName("ENEMY_LOWEST_HP 血量最低者；并列时取下标最小")
    void enemyLowestHp() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 500;
        hp[2] = 500;   // 与下标 1 并列
        boolean[] alive = allAlive(3);

        List<Integer> got = TargetSelector.select(units, hp, alive, 0,
                SkillSpec.T_ENEMY_LOWEST_HP, new DeterministicRandom(1L));

        assertEquals(List.of(1), got,
                "并列时必须取下标最小，否则同一场战斗重放会打中不同的人");
    }

    @Test
    @DisplayName("目标选择是确定性的：同输入跑 50 次结果完全一致")
    void targetSelectionIsDeterministic() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 4, 10000, 1000),
                unit(2, 8, 10000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(5);

        List<Integer> first = null;
        for (int i = 0; i < 50; i++) {
            List<Integer> got = TargetSelector.select(units, hp, alive, 0,
                    SkillSpec.T_ENEMY_RANDOM, new DeterministicRandom(42L));
            if (first == null) {
                first = got;
            } else {
                assertEquals(first, got, "同一个 seed 下随机选目标必须稳定");
            }
        }
    }

    @Test
    @DisplayName("未知 targetType 直接报错，不静默当 SELF")
    void unknownTargetTypeIsRejected() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 10000, 1000));
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> TargetSelector.select(units, fullHp(units), allAlive(2), 0,
                        "打全场所有人", new DeterministicRandom(1L)));
        assertTrue(e.getMessage().contains("targetType"), "实际: " + e.getMessage());
    }

    // ------------------------------------------------------------ 效果执行

    @Test
    @DisplayName("DAMAGE 效果按系数打，并扣血写事件")
    void damageEffect() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = skill(20001, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_ALL,
                List.of(damage(10000L)));
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx(units, hp, alive, 7L, s), 0, 100L, 0);

        assertEquals(1, o.damages.size(), "ENEMY_ALL 当前只有一个敌人");
        assertEquals(1L, o.damages.get(0)[0], "应打中敌人");
        assertTrue(o.damages.get(0)[1] > 0, "伤害必须大于 0");
        assertTrue(hp[1] < units.get(1).maxHp, "目标血量应减少");
    }

    @Test
    @DisplayName("BUFF 效果挂上 buff，重复施加叠层")
    void buffStacks() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 10000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);


        SkillSpec.EffectSpec buff = new SkillSpec.EffectSpec(
                SkillSpec.E_BUFF, null, 0L, false, 0L, 501, SkillSpec.T_SELF, 2, 0L, 0L, null, 0L);
        SkillSpec s = skill(20002, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, List.of(buff));

        SkillExecutor.Context c = ctx(units, hp, alive, 1L, s);
        SkillExecutor.execute(s, c, 0, 0L, 0);
        SkillExecutor.execute(s, c, 0, 0L, 0);

        assertEquals(1, c.buffs[0].size(), "同一 buffId 不应重复挂两行");
        assertEquals(2, c.buffs[0].get(0).stacks, "重复施加应叠层");
        assertEquals(2, c.buffs[0].get(0).rounds, "回合取较大值，不该被第二次清零");
    }

    @Test
    @DisplayName("buff 到期自动移除")
    void buffExpires() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 10000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec buff = new SkillSpec.EffectSpec(
                SkillSpec.E_BUFF, null, 0L, false, 0L, 502, SkillSpec.T_SELF, 2, 0L, 0L, null, 0L);
        SkillSpec s = skill(20003, SkillSpec.ON_TURN_READY, SkillSpec.T_SELF, List.of(buff));
        SkillExecutor.Context c = ctx(units, hp, alive, 1L, s);

        SkillExecutor.execute(s, c, 0, 0L, 0);
        assertEquals(1, c.buffs[0].size());

        SkillExecutor.tickBuffs(c.buffs);
        assertEquals(1, c.buffs[0].size(), "1 回合后仍在");

        SkillExecutor.tickBuffs(c.buffs);
        assertEquals(0, c.buffs[0].size(), "2 回合后应移除");
    }

    @Test
    @DisplayName("HEAL 不能超过上限，且不会给死人回血")
    void healRespectsCapAndDeath() {
        // 下标 0、1 是施法者与受伤友方（side=1），下标 2 是敌方，下标 3 是阵亡友方。
        // ALLY_ALL 只选同阵营，敌我摆反了测试就测不到东西。
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 3, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(1, 6, 10000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 9000;
        hp[3] = 0;
        boolean[] alive = allAlive(4);
        alive[3] = false;

        // 技能级 targetType 与效果级 targetType 故意不一致：
        // "敌人全死也照样该救人"只有这样才测得到。
        SkillSpec.EffectSpec heal = new SkillSpec.EffectSpec(
                SkillSpec.E_HEAL, SkillSpec.A_MAX_HP, 0L, false, 0L, 0, SkillSpec.T_ALLY_ALL, 0,
                5000L, 0L, null, 0L);
        SkillSpec s = skill(20004, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_ALL, List.of(heal));

        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx(units, hp, alive, 1L, s), 0, 0L, 0);

        assertEquals(10000L, hp[1],
                "治疗量 5000 超过缺口 1000，应被截到上限——满血再多也该是 10000");
        assertEquals(10000L, hp[0], "施法者满血，不该被治疗");
        assertEquals(10000L, hp[2], "敌方不该被治疗");
        assertEquals(0L, hp[3], "已阵亡的友方不该被治好——那得靠 REVIVE，不是 HEAL");
    }

    @Test
    @DisplayName("效果级 targetType 与技能级不一致时，按效果级执行（治疗技挂在打全场技能下）")
    void effectTargetOverridesSkillTarget() {
        // 只有敌方全死时才能暴露这个 bug：按技能级 ENEMY_ALL 判空放，
        // 会把整个技能吞掉，友方一个都治不到，战报上只表现为"这次没放技能"。
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 3, 10000, 1000),   // 友方：满血 10000
                unit(2, 0, 10000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 5000;          // 受伤友方：缺口 2000
        boolean[] alive = allAlive(3);
        alive[2] = false;   // 唯一敌人已阵亡

        SkillSpec.EffectSpec heal = new SkillSpec.EffectSpec(
                SkillSpec.E_HEAL, SkillSpec.A_MAX_HP, 0L, false, 0L, 0,
                SkillSpec.T_ALLY_ALL, 0, 2000L, 0L, null, 0L);
        SkillSpec s = skill(20013, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_ALL, List.of(heal));

        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx(units, hp, alive, 1L, s), 0, 0L, 0);

        assertEquals(7000L, hp[1], "敌人已死也应照样治到友方");
        assertFalse(o.isEmpty(), "有目标就不该被判成空放");
    }

    @Test
    @DisplayName("REVIVE 在无人阵亡时算空放，不消耗冷却")
    void reviveWithNobodyDeadIsNoop() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 3, 10000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec revive = new SkillSpec.EffectSpec(
                SkillSpec.E_REVIVE, null, 0L, false, 0L, 0, SkillSpec.T_ALLY_ALL, 0, 3000L, 0L, null, 0L);
        SkillSpec s = skill(20006, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, List.of(revive));

        SkillExecutor.Context c = ctx(units, hp, alive, 1L, s);
        SkillExecutor.Outcome o = SkillExecutor.execute(s, c, 0, 0L, 0);

        assertTrue(o.isEmpty(), "没人阵亡就不该产生事件");
        assertTrue(SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_TURN_READY),
                "无人阵亡的复活该算空放，不该白白进冷却");
    }

    @Test
    @DisplayName("attr=CURRENT_HP：伤害按施法者当前血量算，血越低伤害越低")
    void currentHpAttrScalesWithCasterHp() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec byCurrentHp = exactDamageSkill(20021, SkillSpec.A_CURRENT_HP, 10000L);

        hp[0] = 10000;   // 满血
        SkillExecutor.Outcome full = SkillExecutor.execute(byCurrentHp,
                ctx(units, hp, alive, 1L, byCurrentHp), 0, 0L, 0);
        hp[0] = 5000;    // 半血
        SkillExecutor.Outcome half = SkillExecutor.execute(byCurrentHp,
                ctx(units, hp, alive, 1L, byCurrentHp), 0, 0L, 0);

        long atFull = full.damages.get(0)[1];
        long atHalf = half.damages.get(0)[1];
        assertEquals(2L, atFull / atHalf,
                "满血打 10000、半血打 5000，减伤相同则伤害正好一半；实际 "
                        + atFull + " vs " + atHalf);
        // 减伤 243/10000 → 满血期望 9757
        assertTrue(Math.abs(atFull - 9757L) <= 2L,
                "满血时应等于 maxHp × (1 - 减伤)，实际 " + atFull);
    }

    @Test
    @DisplayName("attr=MAX_HP 与 ATTACK 是两套基数，差一个数量级")
    void maxHpAttrDiffersFromAttack() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 300),      // atk 300、maxHp 10000
                unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec byAtk = exactDamageSkill(20022, SkillSpec.A_ATTACK, 10000L);
        SkillSpec byMaxHp = exactDamageSkill(20023, SkillSpec.A_MAX_HP, 10000L);

        long d1 = SkillExecutor.execute(byAtk, ctx(units, hp, alive, 1L, byAtk), 0, 0L, 0)
                .damages.get(0)[1];
        long d2 = SkillExecutor.execute(byMaxHp, ctx(units, hp, alive, 1L, byMaxHp), 0, 0L, 0)
                .damages.get(0)[1];

        assertTrue(d2 > d1 * 20,
                "同一个 coef 下，按 maxHp 的伤害应远大于按 atk：" + d2 + " vs " + d1);
    }

    @Test
    @DisplayName("条件 TARGET_COUNT_LT_3 成立时加系数，否则不加")
    void targetCountConditionAddsCoef() {
        // 复刻 skill.json 20008：目标少于 3 个时 coef +3000
        SkillSpec withCond = new SkillSpec(20025, SkillSpec.ON_TURN_READY, -1, -1, 0, 100,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 10000L,
                        false, 0L, 0, null, 0, 0L, 0L,
                        SkillSpec.C_TARGET_COUNT_LT_3, 3000L)));
        SkillSpec noCond = exactDamageSkill(20026, SkillSpec.A_ATTACK, 10000L);

        // 2 个敌人：条件成立
        List<UnitDef> two = List.of(unit(1, 0, 10000, 1000),
                unit(2, 0, 100000, 1000), unit(2, 3, 100000, 1000));
        long[] hpTwo = fullHp(two);
        boolean[] aliveTwo = allAlive(3);
        long boosted = SkillExecutor.execute(withCond,
                ctx(two, hpTwo, aliveTwo, 1L, withCond), 0, 0L, 0).damages.get(0)[1];
        long plain = SkillExecutor.execute(noCond,
                ctx(two, hpTwo, aliveTwo, 1L, noCond), 0, 0L, 0).damages.get(0)[1];

        // 3 个敌人：条件不成立，两者应完全相等
        List<UnitDef> three = List.of(unit(1, 0, 10000, 1000),
                unit(2, 0, 100000, 1000), unit(2, 3, 100000, 1000), unit(2, 6, 100000, 1000));
        long[] hpThree = fullHp(three);
        boolean[] aliveThree = allAlive(4);
        long boosted3 = SkillExecutor.execute(withCond,
                ctx(three, hpThree, aliveThree, 1L, withCond), 0, 0L, 0).damages.get(0)[1];
        long plain3 = SkillExecutor.execute(noCond,
                ctx(three, hpThree, aliveThree, 1L, noCond), 0, 0L, 0).damages.get(0)[1];

        assertTrue(boosted > plain,
                "目标少于 3 个时应吃到 +3000 系数：" + boosted + " vs " + plain);
        assertEquals(plain3, boosted3, "目标满 3 个时条件不成立，两者必须完全一致");
    }

    @Test
    @DisplayName("未知条件表达式直接报错，不静默少算伤害")
    void unknownConditionIsRejected() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = new SkillSpec(20024, SkillSpec.ON_TURN_READY, -1, -1, 0, 100,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, 10000L,
                        false, 0L, 0, null, 0, 0L, 0L, "SOMETHING_ELSE", 3000L)));

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> SkillExecutor.execute(s, ctx(units, hp, alive, 1L, s), 0, 0L, 0));
        assertTrue(e.getMessage().contains("条件"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("DISPEL 移除指定数量的 buff")
    void dispelRemovesBuffs() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 10000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        // 先声明 3 个挂 buff 的技能 + 1 个驱散技能，一次性放进 owned
        List<SkillSpec> owned = new ArrayList<>();
        for (int id = 601; id <= 603; id++) {
            owned.add(skill(20000 + id, SkillSpec.ON_TURN_READY,
                    SkillSpec.T_ENEMY_ALL,
                    List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L, false, 0L,
                            id, SkillSpec.T_ENEMY_ALL, 3, 0L, 0L, null, 0L))));
        }
        SkillSpec dispelSkill = skill(20099, SkillSpec.ON_TURN_READY,
                SkillSpec.T_ENEMY_ALL,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DISPEL, null, 0L, false, 0L, 0,
                        SkillSpec.T_ENEMY_ALL, 0, 2L, 0L, null, 0L)));
        owned.add(dispelSkill);

        SkillExecutor.Context c = ctx(units, hp, alive, 1L,
                owned.toArray(new SkillSpec[0]));

        // 先给敌人挂 3 个不同 buff
        for (int i = 0; i < 3; i++) {
            SkillExecutor.execute(owned.get(i), c, 0, 0L, 0);
        }
        assertEquals(3, c.buffs[1].size());

        SkillExecutor.execute(dispelSkill, c, 0, 0L, 0);

        assertEquals(1, c.buffs[1].size(), "应只移除 2 个，剩 1 个");
    }

    @Test
    @DisplayName("REVIVE 让阵亡单位复活并带设定血量")
    void reviveBringsBack() {
        // 两个单位必须同阵营：复活选的是"同阵营的阵亡者"，
        // 把敌人放在下标 1 的话根本选不到（这里踩过一次）。
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 3, 10000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 0;
        boolean[] alive = allAlive(2);
        alive[1] = false;

        SkillSpec.EffectSpec revive = new SkillSpec.EffectSpec(
                SkillSpec.E_REVIVE, null, 0L, false, 0L, 0, SkillSpec.T_ALLY_ALL, 0,
                3000L, 0L, null, 0L);
        SkillSpec s = skill(20005, SkillSpec.ON_TURN_READY, SkillSpec.T_ALLY_ALL, List.of(revive));

        SkillExecutor.execute(s, ctx(units, hp, alive, 1L, s), 0, 0L, 0);

        assertTrue(alive[1], "阵亡的友方应被复活");
        assertEquals(3000L, hp[1], "复活血量应取配置值");
    }

    // ------------------------------------------------------------ 触发与冷却

    @Test
    @DisplayName("冷却中的技能不触发；冷却走完恢复")
    void cooldownBlocksThenClears() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = new SkillSpec(20006, SkillSpec.ON_TURN_READY, -1, -1,
                2, 100, UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(damage(10000L)));
        SkillExecutor.Context c = ctx(units, hp, alive, 1L, s);

        assertTrue(SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_TURN_READY));
        SkillExecutor.execute(s, c, 0, 0L, 0);
        assertTrue(!SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_TURN_READY),
                "刚放完应在冷却中");

        SkillExecutor.tickCooldowns(c.cooldowns);
        assertTrue(!SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_TURN_READY), "1 回合后仍在冷却");
        SkillExecutor.tickCooldowns(c.cooldowns);
        assertTrue(SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_TURN_READY), "2 回合后应恢复");
    }

    @Test
    @DisplayName("limitPerBattle=1 表示整场只触发一次")
    void limitPerBattle() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = new SkillSpec(20007, SkillSpec.ON_TURN_READY, -1, 1,
                0, 100, UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(damage(10000L)));
        SkillExecutor.Context c = ctx(units, hp, alive, 1L, s);

        assertTrue(SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_TURN_READY));
        SkillExecutor.execute(s, c, 0, 0L, 0);
        assertTrue(!SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_TURN_READY),
                "整场上限 1 次，放过一次后不能再放");
    }

    @Test
    @DisplayName("HP_BELOW 在血量高于阈值时不触发")
    void hpBelowThreshold() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 10000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = new SkillSpec(20008, SkillSpec.ON_HP_BELOW, 3000, -1,
                0, 100, UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(damage(10000L)));
        SkillExecutor.Context c = ctx(units, hp, alive, 1L, s);

        assertTrue(!SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_HP_BELOW), "满血不该触发");

        hp[0] = 2000;   // 20% < 30%
        assertTrue(SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_HP_BELOW), "血量低于阈值应触发");

        hp[0] = 3500;   // 35% > 30%
        assertTrue(!SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_HP_BELOW));
    }

    @Test
    @DisplayName("触发链深度超限后不再展开（防止反击无限套娃）")
    void triggerDepthLimitStopsRecursion() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = new SkillSpec(20009, SkillSpec.ON_TURN_READY, -1, -1,
                0, 100, UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(damage(10000L)));
        SkillExecutor.Context c = ctx(units, hp, alive, 1L, s);

        assertTrue(SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_TURN_READY));
        assertTrue(!SkillExecutor.canFire(s, c, 0, 99, SkillSpec.ON_TURN_READY),
                "深度超过上限时必须拒绝触发，否则反击能无限套娃直到卡死");
    }

    @Test
    @DisplayName("没有目标时不放技能，也不进冷却（空放不该被吞掉一次）")
    void noTargetNoCooldown() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(1);

        SkillSpec s = new SkillSpec(20010, SkillSpec.ON_TURN_READY, -1, -1,
                3, 100, UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(damage(10000L)));
        SkillExecutor.Context c = ctx(units, hp, alive, 1L, s);

        SkillExecutor.Outcome o = SkillExecutor.execute(s, c, 0, 0L, 0);

        assertTrue(o.isEmpty(), "没有敌人时不应产生任何事件");
        assertTrue(SkillExecutor.canFire(s, c, 0, 0, SkillSpec.ON_TURN_READY),
                "空放不该消耗冷却，否则玩家会觉得技能凭空消失一次");
    }

    @Test
    @DisplayName("破防是打折防御，不是跳过减伤（否则破防=无敌）")
    void penDefReducesDefenseNotBypasses() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 100000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec.EffectSpec plain = damage(10000L);
        SkillSpec.EffectSpec pen = new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE,
                SkillSpec.A_ATTACK, 10000L,
                false, 0L, 0, null, 0, 0L, 10000L, null, 0L);

        SkillSpec plainSkill = skill(20011, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_ALL,
                List.of(damage(10000L)));
        SkillSpec penSkill = skill(20012, SkillSpec.ON_TURN_READY, SkillSpec.T_ENEMY_ALL,
                List.of(pen));

        SkillExecutor.Outcome a = SkillExecutor.execute(plainSkill,
                ctx(units, hp, alive, 3L, plainSkill), 0, 0L, 0);
        SkillExecutor.Outcome b = SkillExecutor.execute(penSkill,
                ctx(units, hp, alive, 3L, penSkill), 0, 0L, 0);

        long noPen = a.damages.get(0)[1];
        long withPen = b.damages.get(0)[1];
        assertTrue(withPen > noPen, "破防应提高伤害：" + withPen + " vs " + noPen);
        assertTrue(withPen < 1000L, "破防 100% 也只是让防御归零，仍要走减伤公式；"
                + "直接跳过减伤的话破防就成了无敌，实际=" + withPen);
    }

    @Test
    @DisplayName("同 seed 同输入：技能战斗结果完全可复现")
    void skillBattleIsReproducible() {
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(20001, new SkillSpec(20001, SkillSpec.ON_TURN_READY, -1, -1, 1, 100,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(damage(18000L))));
        skills.put(20002, new SkillSpec(20002, SkillSpec.ON_BATTLE_START, -1, 1, 0, 50,
                UnitDef.Builder.DamageType.MAGIC, SkillSpec.T_ENEMY_ALL,
                List.of(damage(12000L))));

        List<UnitDef> units = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(20000).atk(2500)
                        .pdef(600).mdef(600).spd(120).skillIds(new int[] {20001, 20002}).build(),
                UnitDef.builder().side(1).slot(4).cardId(10003).maxHp(15000).atk(3000)
                        .pdef(500).mdef(500).spd(90).skillIds(new int[] {20001}).build(),
                UnitDef.builder().side(2).slot(2).cardId(20001).maxHp(30000).atk(2200)
                        .pdef(700).mdef(700).spd(100).skillIds(new int[] {20001}).build(),
                UnitDef.builder().side(2).slot(5).cardId(20002).maxHp(18000).atk(2600)
                        .pdef(650).mdef(650).spd(110).skillIds(new int[] {20001, 20002}).build());

        long first = -1;
        for (int run = 0; run < 30; run++) {
            BattleResult r = BattleEngine.simulate(
                    new BattleInput("SKILL", 99L, "0.8.0", 30, units, skills),
                    BattleTuning.defaultTuning());
            if (run == 0) {
                first = r.checksum;
                assertNotEquals(0L, first, "checksum 不该为 0，否则说明没跑出事件");
            } else {
                assertEquals(first, r.checksum,
                        "第 " + run + " 次重放 checksum 变了——技能系统里混进了不确定因素");
            }
        }
    }

    @Test
    @DisplayName("技能真的被放出去了（引擎确实走技能而不是一直普攻）")
    void engineActuallyCastsSkills() {
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(20001, new SkillSpec(20001, SkillSpec.ON_TURN_READY, -1, -1, 0, 100,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_ALL,
                List.of(damage(18000L))));

        List<UnitDef> withSkill = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(20000).atk(2500)
                        .pdef(600).mdef(600).spd(120).skillIds(new int[] {20001}).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(30000).atk(2000)
                        .pdef(700).mdef(700).spd(100).build());

        BattleResult r = BattleEngine.simulate(
                new BattleInput("CAST", 5L, "0.8.0", 5, withSkill, skills),
                BattleTuning.defaultTuning());

        int skillCasts = 0;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.SKILL_CAST && ((Number) e.fields().get("skillId")).longValue() != 0L) {
                skillCasts++;
            }
        }
        assertTrue(skillCasts > 0, "配了技能却一次都没放出去——技能系统等于没接上");
    }
}
