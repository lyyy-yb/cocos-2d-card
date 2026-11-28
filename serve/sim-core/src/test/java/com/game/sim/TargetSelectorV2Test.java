package com.game.sim;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 目标选择 v2：22 种目标类型逐条覆盖。
 *
 * <p>这个类的风险不是"选错人"，而是<b>不确定</b>：并列时的取舍、随机目标的消费次数，
 * 任何一处没定死，同一场战斗重放就会选到不同的人，而战报存档靠可重放来对账。
 * 所以每种目标类型都单独钉死口径，并额外钉死「随机数消费次数」。
 *
 * <p>覆盖完整性由 {@link #所有22种目标类型都有用例()} 兜底：新增目标类型却忘了写用例，
 * 那条测试会直接红。
 */
class TargetSelectorV2Test {

    // ------------------------------------------------------------ 造数据

    private static UnitDef unit(int side, int slot, long hp, long atk) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(500).spd(100)
                .crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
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

    // ------------------------------------------------------------ 旧 11 种（语义不许改）

    @Test
    @DisplayName("SELF 选中自己")
    void self() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 10000, 1000));
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(2), 0,
                SkillSpec.T_SELF, new DeterministicRandom(1L));
        assertEquals(List.of(0), got);
    }

    @Test
    @DisplayName("ENEMY_SINGLE 取同路最靠前的敌人")
    void enemySingle() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000));
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_ENEMY_SINGLE, new DeterministicRandom(1L));
        assertEquals(List.of(1), got, "同一路（col=0）里 row 最小的是下标 1");
    }

    @Test
    @DisplayName("ENEMY_RANDOM 只选一个存活敌人")
    void enemyRandom() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 6, 10000, 1000));
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(4), 0,
                SkillSpec.T_ENEMY_RANDOM, new DeterministicRandom(7L));
        assertEquals(1, got.size(), "只应选一个");
        assertTrue(List.of(1, 2, 3).contains(got.get(0)), "必须是敌人下标");
    }

    @Test
    @DisplayName("ENEMY_ALL 选中全部存活敌人，死的不算")
    void enemyAll() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 6, 10000, 1000));
        boolean[] alive = allAlive(4);
        alive[2] = false;
        List<Integer> got = TargetSelector.select(units, fullHp(units), alive, 0,
                SkillSpec.T_ENEMY_ALL, new DeterministicRandom(1L));
        assertEquals(List.of(1, 3), got);
    }

    @Test
    @DisplayName("ENEMY_FRONT_RANK 命中 row 最小的一整排")
    void enemyFrontRank() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 1, 10000, 1000),
                unit(2, 3, 10000, 1000));
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(4), 0,
                SkillSpec.T_ENEMY_FRONT_RANK, new DeterministicRandom(1L));
        assertEquals(List.of(1, 2), got, "row=0 的两个敌人同排全中");
    }

    @Test
    @DisplayName("ENEMY_BACK_RANK 命中 row 最大的一整排")
    void enemyBackRank() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 6, 10000, 1000),
                unit(2, 7, 10000, 1000));
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(4), 0,
                SkillSpec.T_ENEMY_BACK_RANK, new DeterministicRandom(1L));
        assertEquals(List.of(2, 3), got, "row=2 的两个敌人同排全中");
    }

    @Test
    @DisplayName("ENEMY_LANE 贯穿单体寻敌所在的那一路")
    void enemyLane() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 6, 10000, 1000),
                unit(2, 1, 10000, 1000));
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(5), 0,
                SkillSpec.T_ENEMY_LANE, new DeterministicRandom(1L));
        assertEquals(List.of(1, 2, 3), got, "col=0 这一路前中后全中；col=1 的敌人不中");
    }

    @Test
    @DisplayName("ENEMY_CROSS 命中以单体目标为中心的十字")
    void enemyCross() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 6, 10000, 1000),
                unit(2, 1, 10000, 1000));
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(5), 0,
                SkillSpec.T_ENEMY_CROSS, new DeterministicRandom(1L));
        // 中心是下标 1（slot 0）。十字 = slot 0/1/3 三个格子。
        assertEquals(List.of(1, 2, 4), got);
    }

    @Test
    @DisplayName("ENEMY_LOWEST_HP 选血量最低的敌人")
    void enemyLowestHp() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000));
        long[] hp = fullHp(units);
        hp[2] = 100L;
        List<Integer> got = TargetSelector.select(units, hp, allAlive(3), 0,
                SkillSpec.T_ENEMY_LOWEST_HP, new DeterministicRandom(1L));
        assertEquals(List.of(2), got);
    }

    @Test
    @DisplayName("ALLY_ALL 选中全部存活友方")
    void allyAll() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 1, 10000, 1000),
                unit(2, 0, 10000, 1000));
        boolean[] alive = allAlive(3);
        alive[1] = false;
        List<Integer> got = TargetSelector.select(units, fullHp(units), alive, 0,
                SkillSpec.T_ALLY_ALL, new DeterministicRandom(1L));
        assertEquals(List.of(0), got, "阵亡的友方不算");
    }

    @Test
    @DisplayName("ALLY_LOWEST_HP 选血量最低的友方")
    void allyLowestHp() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 1, 10000, 1000),
                unit(2, 0, 10000, 1000));
        long[] hp = fullHp(units);
        hp[1] = 100L;
        List<Integer> got = TargetSelector.select(units, hp, allAlive(3), 0,
                SkillSpec.T_ALLY_LOWEST_HP, new DeterministicRandom(1L));
        assertEquals(List.of(1), got);
    }

    // ------------------------------------------------------------ v2 新增 11 种

    @Test
    @DisplayName("ATTACKER 取上下文里的攻击方，没有则空列表")
    void attacker() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000));

        TriggerContext ctx = new TriggerContext(2, 1, -1, 100L, false, 7);
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 1,
                SkillSpec.T_ATTACKER, new DeterministicRandom(1L), ctx);
        assertEquals(List.of(2), got, "攻击方是下标 2");

        List<Integer> none = TargetSelector.select(units, fullHp(units), allAlive(3), 1,
                SkillSpec.T_ATTACKER, new DeterministicRandom(1L), TriggerContext.NONE);
        assertTrue(none.isEmpty(), "没有上下文时必须空列表");
    }

    @Test
    @DisplayName("STRUCK_BY 取上下文里的受击方，没有则空列表")
    void struckBy() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000));

        // TriggerContext(attacker=1, victim=2, ...): STRUCK_BY takes the victim side.
        TriggerContext ctx = new TriggerContext(1, 2, -1, 100L, false, 7);
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 2,
                SkillSpec.T_STRUCK_BY, new DeterministicRandom(1L), ctx);
        assertEquals(List.of(2), got, "受击方（victim）是下标 2");

        List<Integer> none = TargetSelector.select(units, fullHp(units), allAlive(3), 2,
                SkillSpec.T_STRUCK_BY, new DeterministicRandom(1L), TriggerContext.NONE);
        assertTrue(none.isEmpty(), "没有上下文时必须空列表");
    }

    @Test
    @DisplayName("ENEMY_RANDOM_N 随机取 N 个敌人，且只消费一次随机数")
    void enemyRandomN() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 6, 10000, 1000),
                unit(2, 7, 10000, 1000));
        TargetSelector.Extra extra = new TargetSelector.Extra(2L, null, null);

        DeterministicRandom used = new DeterministicRandom(2024L);
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(5), 0,
                SkillSpec.T_ENEMY_RANDOM_N, used, TriggerContext.NONE, extra);
        assertEquals(2, got.size(), "应选中 2 个");
        assertTrue(got.get(0) >= 1 && got.get(1) >= 1, "必须都是敌人下标");
        assertTrue(got.get(0) < got.get(1), "输出必须是下标升序");

        // 只消费一次随机数：参照随机源推进一次后的下一个值必须一致。
        DeterministicRandom probe = new DeterministicRandom(2024L);
        probe.nextLong();
        assertEquals(probe.nextLong(), used.nextLong(),
                "ENEMY_RANDOM_N 只能消费一次随机数（逐个掷骰会让随机序列随命中数漂移）");
    }

    @Test
    @DisplayName("ENEMY_RANDOM_N 的 N<=0 视为 1")
    void enemyRandomNZero() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000));
        TargetSelector.Extra extra = new TargetSelector.Extra(0L, null, null);
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_ENEMY_RANDOM_N, new DeterministicRandom(5L), TriggerContext.NONE, extra);
        assertEquals(1, got.size(), "N=0 按 1 处理");
    }

    @Test
    @DisplayName("ENEMY_FRONT_N 按 (row, slot) 升序取最前 N 个，且不消费随机数")
    void enemyFrontN() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 5, 10000, 1000),
                unit(2, 1, 10000, 1000),
                unit(2, 3, 10000, 1000));
        TargetSelector.Extra extra = new TargetSelector.Extra(2L, null, null);

        DeterministicRandom used = new DeterministicRandom(99L);
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(4), 0,
                SkillSpec.T_ENEMY_FRONT_N, used, TriggerContext.NONE, extra);
        assertEquals(List.of(2, 3), got,
                "最前两个是 slot=1(row0) 与 slot=3(row1,col0)；输出按下标升序");

        DeterministicRandom probe = new DeterministicRandom(99L);
        assertEquals(probe.nextLong(), used.nextLong(), "ENEMY_FRONT_N 不消费随机数");
    }

    @Test
    @DisplayName("ENEMY_HIGHEST_ATK 取攻击力最高者，并列取下标最小")
    void enemyHighestAtk() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 2000),
                unit(2, 3, 10000, 2000));
        // 1 号与 2 号攻击力并列（都是 2000），必须取下标最小的 1。
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_ENEMY_HIGHEST_ATK, new DeterministicRandom(1L));
        assertEquals(List.of(1), got, "并列取下标最小");
    }

    @Test
    @DisplayName("ENEMY_HIGHEST_ATK 用注入的读数（含 buff），没有注入时退回基础攻击力")
    void enemyHighestAtkWithBuff() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 2000),
                unit(2, 3, 10000, 1000));
        final List<UnitDef> board = units;
        // 模拟 2 号挂了 +5000 攻击力的 buff
        TargetSelector.Extra extra = new TargetSelector.Extra(1L,
                i -> board.get(i).atk + (i == 2 ? 5000L : 0L), null);
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_ENEMY_HIGHEST_ATK, new DeterministicRandom(1L),
                TriggerContext.NONE, extra);
        assertEquals(List.of(2), got, "含 buff 后 2 号攻击力最高");

        List<Integer> noBuff = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_ENEMY_HIGHEST_ATK, new DeterministicRandom(1L));
        assertEquals(List.of(1), noBuff, "没有注入读数时退回 UnitDef 基础攻击力");
    }

    @Test
    @DisplayName("ENEMY_LOWEST_ATK 取攻击力最低者，并列取下标最小")
    void enemyLowestAtk() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000));
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_ENEMY_LOWEST_ATK, new DeterministicRandom(1L));
        assertEquals(List.of(1), got, "三人攻击力并列，取下标最小的 1");
    }

    @Test
    @DisplayName("ENEMY_FURTHEST 取曼哈顿距离最大的敌人")
    void enemyFurthest() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 1, 10000, 1000),
                unit(2, 8, 10000, 1000));
        // 施法者 slot=0(row0,col0)：slot1 距离 1，slot8 距离 4。
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_ENEMY_FURTHEST, new DeterministicRandom(1L));
        assertEquals(List.of(2), got);
    }

    @Test
    @DisplayName("ENEMY_FURTHEST 完全并列时比 slot 序，仍并列取下标最小")
    void enemyFurthestTie() {
        List<UnitDef> units = List.of(
                unit(1, 4, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 5, 10000, 1000));
        // 施法者 slot=4(row1,col1)：slot3 与 slot5 距离都是 1、行距都是 0，
        // 由 slot 序决胜，slot=3 胜出。
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_ENEMY_FURTHEST, new DeterministicRandom(1L));
        assertEquals(List.of(1), got, "距离与行距都相同，slot 小的胜出");
    }

    @Test
    @DisplayName("ADJACENT_ALL 选中曼哈顿距离为 1 的存活单位（含友方）")
    void adjacentAll() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 1, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(1, 8, 10000, 1000),
                unit(2, 6, 10000, 1000));
        boolean[] alive = allAlive(5);
        alive[1] = false;
        List<Integer> got = TargetSelector.select(units, fullHp(units), alive, 0,
                SkillSpec.T_ADJACENT_ALL, new DeterministicRandom(1L));
        assertEquals(List.of(2), got,
                "只有下标 2（slot=3）活着且相邻；下标 1 相邻但已阵亡");
    }

    @Test
    @DisplayName("ALLY_DEAD_ONE 取已阵亡友方（拿不到阵亡顺序时取下标最小）")
    void allyDeadOne() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 1, 10000, 1000),
                unit(1, 3, 10000, 1000),
                unit(2, 5, 10000, 1000));
        boolean[] alive = allAlive(4);
        alive[1] = false;
        alive[2] = false;
        List<Integer> got = TargetSelector.selectIncludingDead(units, alive, 0,
                SkillSpec.T_ALLY_DEAD_ONE, TriggerContext.NONE);
        assertEquals(List.of(1), got, "两个阵亡友方取下标最小的 1");

        List<Integer> none = TargetSelector.selectIncludingDead(units, allAlive(4), 0,
                SkillSpec.T_ALLY_DEAD_ONE, TriggerContext.NONE);
        assertTrue(none.isEmpty(), "没有阵亡友方时是空列表");
    }

    @Test
    @DisplayName("DEAD_ALL 选出全体已阵亡单位（含敌方），按下标升序")
    void deadAll() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 1, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 5, 10000, 1000));
        boolean[] alive = allAlive(4);
        alive[1] = false;
        alive[3] = false;
        List<Integer> got = TargetSelector.selectIncludingDead(units, alive, 0,
                SkillSpec.T_DEAD_ALL, TriggerContext.NONE);
        assertEquals(List.of(1, 3), got);
    }

    @Test
    @DisplayName("TAUNT_TARGET 取带嘲讽状态的存活敌人，多个时取下标最小")
    void tauntTarget() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000));
        // 模拟下标 1、2 都带 TAUNT
        TargetSelector.Extra extra = new TargetSelector.Extra(1L, null, i -> i == 1 || i == 2);
        List<Integer> got = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_TAUNT_TARGET, new DeterministicRandom(1L), TriggerContext.NONE, extra);
        assertEquals(List.of(1), got, "多个嘲讽者取下标最小的 1");

        TargetSelector.Extra one = new TargetSelector.Extra(1L, null, i -> i == 2);
        List<Integer> got2 = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_TAUNT_TARGET, new DeterministicRandom(1L), TriggerContext.NONE, one);
        assertEquals(List.of(2), got2);

        TargetSelector.Extra none = new TargetSelector.Extra(1L, null, i -> false);
        List<Integer> got3 = TargetSelector.select(units, fullHp(units), allAlive(3), 0,
                SkillSpec.T_TAUNT_TARGET, new DeterministicRandom(1L), TriggerContext.NONE, none);
        assertTrue(got3.isEmpty(), "没有嘲讽者时是空列表");
    }

    // ------------------------------------------------------------ 口径守卫

    @Test
    @DisplayName("未知目标类型抛异常，不静默当空列表")
    void unknownTypeThrows() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 10000, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> TargetSelector.select(units, fullHp(units), allAlive(2), 0,
                        "NO_SUCH_TYPE", new DeterministicRandom(1L)));
    }

    @Test
    @DisplayName("v2 入口对旧 11 种目标的结果与 v1 签名逐字一致")
    void oldTypesUnchanged() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(1, 4, 10000, 1000),
                unit(2, 6, 10000, 1000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(5);
        alive[3] = false;

        String[] oldTypes = {
                SkillSpec.T_SELF, SkillSpec.T_ENEMY_SINGLE, SkillSpec.T_ENEMY_RANDOM,
                SkillSpec.T_ENEMY_ALL, SkillSpec.T_ENEMY_FRONT_RANK, SkillSpec.T_ENEMY_BACK_RANK,
                SkillSpec.T_ENEMY_LANE, SkillSpec.T_ENEMY_CROSS, SkillSpec.T_ENEMY_LOWEST_HP,
                SkillSpec.T_ALLY_ALL, SkillSpec.T_ALLY_LOWEST_HP};

        for (String type : oldTypes) {
            List<Integer> v1 = TargetSelector.select(units, hp, alive, 0, type,
                    new DeterministicRandom(31L));
            List<Integer> v2 = TargetSelector.select(units, hp, alive, 0, type,
                    new DeterministicRandom(31L), TriggerContext.NONE, TargetSelector.Extra.NONE);
            assertEquals(v1, v2, "目标类型 " + type + " 在 v2 入口下的结果变了");
        }
    }

    @Test
    @DisplayName("白名单里的 22 种目标类型全部实现了，没有漏在 default 分支里")
    void 所有22种目标类型都已实现() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 1, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000));
        boolean[] alive = allAlive(4);
        alive[1] = false;

        for (String type : SkillSpec.TARGET_TYPES) {
            // 存活路径与阵亡路径都不能因为"没实现"而抛"未知 targetType"。
            assertNoUnknownType(type, () -> TargetSelector.select(units, fullHp(units), alive, 0,
                    type, new DeterministicRandom(3L), TriggerContext.NONE,
                    TargetSelector.Extra.NONE));
            assertNoUnknownType(type, () -> TargetSelector.selectIncludingDead(units, alive, 0,
                    type, TriggerContext.NONE, TargetSelector.Extra.NONE));
        }
        assertEquals(22, SkillSpec.TARGET_TYPES.size(), "目标类型白名单应当是 22 种");
    }

    /** 只把"未知 targetType"当失败；复活路径对不支持的类型照旧抛异常。 */
    private static void assertNoUnknownType(String type, Runnable action) {
        try {
            action.run();
        } catch (IllegalArgumentException e) {
            if (String.valueOf(e.getMessage()).contains("未知 targetType")) {
                throw new AssertionError("目标类型 " + type + " 没有实现", e);
            }
        }
    }

    @Test
    @DisplayName("同一输入重复选择结果必须完全一致（可重放）")
    void deterministicRepeat() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(2, 0, 10000, 1000),
                unit(2, 3, 10000, 1000),
                unit(2, 6, 10000, 1000));
        TargetSelector.Extra extra = new TargetSelector.Extra(2L, null, null);
        List<Integer> first = TargetSelector.select(units, fullHp(units), allAlive(4), 0,
                SkillSpec.T_ENEMY_RANDOM_N, new DeterministicRandom(1234L),
                TriggerContext.NONE, extra);
        for (int i = 0; i < 20; i++) {
            List<Integer> again = TargetSelector.select(units, fullHp(units), allAlive(4), 0,
                    SkillSpec.T_ENEMY_RANDOM_N, new DeterministicRandom(1234L),
                    TriggerContext.NONE, extra);
            assertEquals(first, again, "同 seed 必须得到同一批目标");
        }
    }

    @Test
    @DisplayName("存活路径与阵亡路径对 ALLY_DEAD_ONE / DEAD_ALL 口径一致")
    void deadTypesSameInBothPaths() {
        List<UnitDef> units = List.of(
                unit(1, 0, 10000, 1000),
                unit(1, 1, 10000, 1000),
                unit(2, 3, 10000, 1000));
        boolean[] alive = allAlive(3);
        alive[1] = false;

        assertEquals(
                TargetSelector.selectIncludingDead(units, alive, 0,
                        SkillSpec.T_ALLY_DEAD_ONE, TriggerContext.NONE),
                TargetSelector.select(units, fullHp(units), alive, 0,
                        SkillSpec.T_ALLY_DEAD_ONE, new DeterministicRandom(1L),
                        TriggerContext.NONE, TargetSelector.Extra.NONE),
                "两条路径对 ALLY_DEAD_ONE 必须给出同一答案");

        assertEquals(
                TargetSelector.selectIncludingDead(units, alive, 0,
                        SkillSpec.T_DEAD_ALL, TriggerContext.NONE),
                TargetSelector.select(units, fullHp(units), alive, 0,
                        SkillSpec.T_DEAD_ALL, new DeterministicRandom(1L),
                        TriggerContext.NONE, TargetSelector.Extra.NONE),
                "两条路径对 DEAD_ALL 必须给出同一答案");
    }

    @Test
    @DisplayName("复活仍只支持既定的几种目标类型，其余照旧抛异常")
    void reviveUnsupportedTypeStillThrows() {
        List<UnitDef> units = List.of(unit(1, 0, 10000, 1000), unit(2, 0, 10000, 1000));
        assertThrows(IllegalArgumentException.class,
                () -> TargetSelector.selectIncludingDead(units, allAlive(2), 0,
                        SkillSpec.T_ENEMY_ALL, TriggerContext.NONE));
    }
}
