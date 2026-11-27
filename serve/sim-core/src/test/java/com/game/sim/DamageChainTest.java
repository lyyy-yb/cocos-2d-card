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
 * 伤害结算链测试（doc/contracts/battle-core-v2-api.md §7.1）。
 *
 * <p>链的顺序是<b>跨语言契约</b>：改动即改基线。所以这里不只测"结果对不对"，
 * 还测<b>随机数消费了几次、什么顺序</b>——那才是跨语言对拍真正依赖的东西。
 *
 * <p>兼容模式的硬要求：{@code allowEnergy=false} 且没有新机制配置时，
 * RNG 消费顺序必须与 v1 相同（v1：目标选择 → 暴击 → 浮动）。
 * 新链路多出来的「命中」「格挡」两步在配置关闭时<b>一步都不掷骰</b>。
 */
class DamageChainTest {

    /** 零浮动调参：让断言可以写死期望值（浮动那一步仍然消费一次随机数）。 */
    private static final BattleTuning ZERO_VARIANCE = new BattleTuning(20000L, 0L);

    // ------------------------------------------------------------ 造数据

    private static UnitDef unit(int side, int slot, long hp, long atk, long pdef, long dodge) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(pdef).mdef(pdef).spd(100)
                .crit(0).critDmg(5000).atkCoef(10000)
                .hit(0).dodge(dodge)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }

    private static SkillSpec.EffectSpec damage(long coef, boolean crit) {
        return new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, coef,
                crit, 0L, 0, null, 0, 0L, 0L, null, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0, null);
    }

    private static SkillSpec skill(int id, SkillSpec.EffectSpec e) {
        return new SkillSpec(id, SkillSpec.ON_TURN_READY, -1, -1, 0, 100,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_SINGLE, List.of(e));
    }

    /** 带状态标记与数值参数的 buff。 */
    @SuppressWarnings("checkstyle:ParameterNumber")
    private static BuffSpec stateBuff(int id, String state, long guardTargetId, long absorbPct,
                                       long blockRate, long blockPct) {
        return new BuffSpec(id, BuffSpec.T_DEBUFF, BuffSpec.A_ATK, 0L, 3,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of(state), null, null,
                guardTargetId, absorbPct, blockRate, blockPct, 0L, 0L);
    }

    private static Map<Integer, BuffSpec> specs(BuffSpec... items) {
        Map<Integer, BuffSpec> m = new LinkedHashMap<>();
        for (BuffSpec b : items) {
            m.put(b.id, b);
        }
        return m;
    }

    /** v2 上下文：分配 buffStates / shield / energy。 */
    @SuppressWarnings("unchecked")
    private static SkillExecutor.Context v2ctx(List<UnitDef> units, long[] hp, boolean[] alive,
                                                long seed, Map<Integer, BuffSpec> specs,
                                                SkillSpec s) {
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
        List<SkillSpec>[] owned = (List<SkillSpec>[]) new List[n];
        for (int i = 0; i < n; i++) {
            owned[i] = List.of(s);
        }
        return new SkillExecutor.Context(units, hp, alive, buffs, cds, fires, owned, specs,
                new DeterministicRandom(seed), ZERO_VARIANCE,
                new long[n], new int[n], states);
    }

    /** 兼容模式上下文：三个 v2 数组全为 null —— 与 v1 逐位相同的前提。 */
    @SuppressWarnings("unchecked")
    private static SkillExecutor.Context compatCtx(List<UnitDef> units, long[] hp, boolean[] alive,
                                                   long seed, Map<Integer, BuffSpec> specs,
                                                   SkillSpec s) {
        int n = units.size();
        List<SkillExecutor.BuffStack>[] buffs =
                (List<SkillExecutor.BuffStack>[]) new List[n];
        for (int i = 0; i < n; i++) {
            buffs[i] = new ArrayList<>();
        }
        int[][] cds = new int[n][4];
        int[][] fires = new int[n][4];
        List<SkillSpec>[] owned = (List<SkillSpec>[]) new List[n];
        for (int i = 0; i < n; i++) {
            owned[i] = List.of(s);
        }
        return new SkillExecutor.Context(units, hp, alive, buffs, cds, fires, owned, specs,
                new DeterministicRandom(seed), ZERO_VARIANCE);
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

    private static List<BattleEvent> ofType(List<BattleEvent> events, BattleEventType type) {
        List<BattleEvent> out = new ArrayList<>();
        for (BattleEvent e : events) {
            if (e.type() == type) {
                out.add(e);
            }
        }
        return out;
    }

    private static long longOf(BattleEvent e, String key) {
        Object v = e.fields().get(key);
        return ((Number) v).longValue();
    }

    // ------------------------------------------------------------ 1. 命中判定

    @Test
    @DisplayName("命中判定：闪避时伤害为 0，并登记 ON_DODGED")
    void dodgeSkipsDamage() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 10000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = skill(40001, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(), s);
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(100000L, hp[1], "闪避后目标不该掉血");
        assertEquals(List.of(1), o.dodged, "被闪避的单位应登记，供引擎派发 ON_DODGED");
        List<BattleEvent> damages = ofType(o.events, BattleEventType.DAMAGE);
        assertEquals(1, damages.size(), "闪避也要有一条 DAMAGE 事件（value=0）");
        assertEquals(1L, longOf(damages.get(0), "hurtType"), "闪避的 HURT_TYPE 必须是 1");
        assertEquals(0L, longOf(damages.get(0), "value"), "闪避的伤害是 0");
    }

    @Test
    @DisplayName("命中判定：闪避加成不足 100% 时按概率命中")
    void hitChanceIsProportional() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 5000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = skill(40002, damage(10000L, false));
        // 固定 seed：命中与否必须可复现
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 7L, specs(), s);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        long after = hp[1];
        SkillExecutor.Context ctx2 = v2ctx(units, hp, alive, 7L, specs(), s);
        SkillExecutor.execute(s, ctx2, 0, 0L, 0);
        assertEquals(after, hp[1], "同 seed 下命中结果必须一致");
    }

    // ------------------------------------------------------------ 2. BLOCK

    @Test
    @DisplayName("BLOCK：格挡按 blockPct 减伤，并发 HURT_TYPE=9")
    void blockReducesDamage() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec block = stateBuff(401, BuffSpec.S_BLOCK, -1L, 0L, 10000L, 5000L);
        Map<Integer, BuffSpec> specs = specs(block);

        SkillSpec s = skill(40003, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        ctx.buffStates[1].add(new BuffState(401, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(99500L, hp[1], "1000 伤害被格挡 50% 后应是 500");
        List<BattleEvent> damages = ofType(o.events, BattleEventType.DAMAGE);
        assertEquals(9L, longOf(damages.get(0), "hurtType"), "格挡的 HURT_TYPE 必须是 9");
        assertEquals("5000,500", damages.get(0).fields().get("params"),
                "格挡 params 应是 [blockPct, 实际减伤]");
    }

    // ------------------------------------------------------------ 3. BARRIER

    @Test
    @DisplayName("BARRIER：结界按 absorbPct 减免，并发 HURT_TYPE=14")
    void barrierReducesDamage() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec barrier = stateBuff(402, BuffSpec.S_BARRIER, -1L, 3000L, 0L, 0L);
        Map<Integer, BuffSpec> specs = specs(barrier);

        SkillSpec s = skill(40004, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        ctx.buffStates[1].add(new BuffState(402, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(99300L, hp[1], "1000 伤害被结界减免 30% 后应是 700");
        List<BattleEvent> damages = ofType(o.events, BattleEventType.DAMAGE);
        assertEquals(14L, longOf(damages.get(0), "hurtType"), "结界的 HURT_TYPE 必须是 14");
    }

    // ------------------------------------------------------------ 4. GUARD 改道

    @Test
    @DisplayName("GUARD：伤害改由守护者承受")
    void guardRedirectsDamage() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),   // 0：施法者
                unit(1, 1, 100000, 1000, 0, 0),   // 1：守护者
                unit(2, 0, 100000, 1000, 0, 0));  // 2：被守护者（受击目标）
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(3);

        // 守护者身上的 GUARD 指向被守护者的下标 2
        BuffSpec guard = stateBuff(403, BuffSpec.S_GUARD, 2L, 0L, 0L, 0L);
        Map<Integer, BuffSpec> specs = specs(guard);

        SkillSpec s = skill(40005, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        ctx.buffStates[1].add(new BuffState(403, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(100000L, hp[2], "被守护者不该掉血");
        assertEquals(99000L, hp[1], "伤害应由守护者承受");
        List<BattleEvent> damages = ofType(o.events, BattleEventType.DAMAGE);
        assertEquals("p1", damages.get(0).fields().get("dst"), "落点应是守护者");
        assertEquals(12L, longOf(damages.get(0), "hurtType"), "守护的 HURT_TYPE 必须是 12");
    }

    // ------------------------------------------------------------ 5. 护盾吸收

    @Test
    @DisplayName("护盾吸收：伤害先扣护盾，溢出部分才扣血")
    void shieldAbsorbsFirst() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = skill(40006, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(), s);
        ctx.shield[1] = 300L;
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(0L, ctx.shield[1], "护盾应被吃完");
        assertEquals(99300L, hp[1], "1000 伤害里 300 被护盾吃掉，剩下 700 扣血");
    }

    @Test
    @DisplayName("护盾归零登记 ON_SHIELD_BREAK 信号")
    void shieldBreakIsSignalled() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = skill(40007, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(), s);
        ctx.shield[1] = 5000L;
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(4000L, ctx.shield[1], "护盾被打掉 1000，还剩 4000，不该发破碎信号");
        assertTrue(o.shieldBroken.isEmpty(), "护盾未归零时不该登记破碎");

        SkillExecutor.Context ctx2 = v2ctx(units, hp, alive, 1L, specs(), s);
        ctx2.shield[1] = 300L;
        SkillExecutor.Outcome o2 = SkillExecutor.execute(s, ctx2, 0, 0L, 0);
        assertEquals(List.of(1), o2.shieldBroken,
                "护盾从 >0 归零必须登记，供引擎派发 ON_SHIELD_BREAK");
    }

    // ------------------------------------------------------------ 6. INVINCIBLE

    @Test
    @DisplayName("INVINCIBLE：伤害归零（仍结算命中）")
    void invincibleZeroesDamage() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec inv = stateBuff(404, BuffSpec.S_INVINCIBLE, -1L, 0L, 0L, 0L);
        Map<Integer, BuffSpec> specs = specs(inv);

        SkillSpec s = skill(40008, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        ctx.buffStates[1].add(new BuffState(404, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(100000L, hp[1], "无敌单位不该掉血");
    }

    // ------------------------------------------------------------ 7. 减伤链

    @Test
    @DisplayName("减伤链：防御越高伤害越低")
    void defenseMitigates() {
        List<UnitDef> soft = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        List<UnitDef> hard = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 20000L, 0));

        SkillSpec s = skill(40009, damage(10000L, false));

        long softDmg = SkillExecutor.execute(s,
                v2ctx(soft, fullHp(soft), allAlive(2), 1L, specs(), s), 0, 0L, 0)
                .damages.get(0)[1];
        long hardDmg = SkillExecutor.execute(s,
                v2ctx(hard, fullHp(hard), allAlive(2), 1L, specs(), s), 0, 0L, 0)
                .damages.get(0)[1];

        assertTrue(hardDmg < softDmg, "防御 20000 的应比防御 0 的伤害低：" + hardDmg + " vs " + softDmg);
    }

    @Test
    @DisplayName("减伤链：DMG_TAKEN 减免生效")
    void dmgTakenReduces() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec taken = new BuffSpec(405, BuffSpec.T_DEBUFF, BuffSpec.A_DMG_TAKEN, 0L, 3,
                false, true, 1, BuffSpec.R_MAX,
                List.of(new BuffSpec.Modifier(BuffSpec.A_DMG_TAKEN, BuffSpec.M_PCT, -5000L)),
                List.of(), null, null, -1L, 0L, 0L, 0L, 0L, 0L);
        Map<Integer, BuffSpec> specs = specs(taken);

        SkillSpec s = skill(40010, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        ctx.buffStates[1].add(new BuffState(405, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(99500L, hp[1], "受到的伤害减免 50% 后应是 500");
    }

    // ------------------------------------------------------------ 8. 暴击

    @Test
    @DisplayName("暴击：CRIT_IMMUNE 先查，被抵抗时视为普通攻击")
    void critImmuneBeatsCrit() {
        List<UnitDef> units = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(100000).atk(1000)
                        .pdef(0).mdef(0).spd(100).crit(10000).critDmg(5000).atkCoef(10000).build(),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec immune = stateBuff(406, BuffSpec.S_CRIT_IMMUNE, -1L, 0L, 0L, 0L);
        Map<Integer, BuffSpec> specs = specs(immune);

        SkillSpec s = skill(40011, damage(10000L, true));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs, s);
        ctx.buffStates[1].add(new BuffState(406, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        List<BattleEvent> damages = ofType(o.events, BattleEventType.DAMAGE);
        assertFalse((Boolean) damages.get(0).fields().get("crit"), "被抵抗后不该是暴击");
        assertEquals(99000L, hp[1], "被抵抗的暴击应按普通伤害算（1000）");
        assertEquals(22L, longOf(damages.get(0), "hurtType"), "暴击抵抗的 HURT_TYPE 必须是 22");
    }

    @Test
    @DisplayName("暴击：没有抵抗时按暴击率掷骰并放大伤害")
    void critMultipliesDamage() {
        List<UnitDef> units = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(100000).atk(1000)
                        .pdef(0).mdef(0).spd(100).crit(10000).critDmg(5000).atkCoef(10000).build(),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = skill(40012, damage(10000L, true));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 1L, specs(), s);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertEquals(98500L, hp[1], "暴击 1.5 倍应打掉 1500");
    }

    // ------------------------------------------------------------ 9. 浮动

    @Test
    @DisplayName("浮动：variance 影响最终伤害，且始终消费一次随机数")
    void varianceApplies() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));

        SkillSpec.EffectSpec e = new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK,
                10000L, false, 5000L, 0, null, 0, 0L, 0L, null, 0L,
                false, 0L, 1, SkillSpec.SPLIT_EVEN, null, false, 0, false,
                SkillSpec.REVIVE_FLAT, null, null, 0, 0L, 0, null);
        SkillSpec s = skill(40013, e);

        long min = Long.MAX_VALUE;
        long max = Long.MIN_VALUE;
        for (long seed = 1; seed <= 30; seed++) {
            long dmg = SkillExecutor.execute(s,
                    v2ctx(units, fullHp(units), allAlive(2), seed, specs(), s), 0, 0L, 0)
                    .damages.get(0)[1];
            min = Math.min(min, dmg);
            max = Math.max(max, dmg);
        }
        assertTrue(max > min, "浮动应让不同 seed 的伤害不同：" + min + " ~ " + max);
        assertTrue(min >= 500L && max <= 1500L, "浮动范围应在 ±50% 内：" + min + " ~ " + max);
    }

    // ------------------------------------------------------------ RNG 顺序

    @Test
    @DisplayName("兼容模式：RNG 消费顺序与 v1 完全一致（只掷暴击与浮动）")
    void compatRngOrderMatchesV1() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = skill(40014, damage(10000L, true));

        // 兼容模式：三个 v2 数组全为 null
        SkillExecutor.Context ctx = compatCtx(units, hp, alive, 12345L, specs(), s);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);
        long after = ctx.random.nextLong();

        // v1 的消费：暴击判定一次 → 浮动一次
        DeterministicRandom expect = new DeterministicRandom(12345L);
        expect.nextInt(10000);
        expect.nextIntInclusive(-500, 500);

        assertEquals(expect.nextLong(), after,
                "兼容模式必须与 v1 消费同样的随机数序列（多一次都会让后续结果漂移）");
    }

    @Test
    @DisplayName("兼容模式：没有暴击时只消费一次（浮动）")
    void compatRngOrderWithoutCrit() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = skill(40015, damage(10000L, false));

        SkillExecutor.Context ctx = compatCtx(units, hp, alive, 999L, specs(), s);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);
        long after = ctx.random.nextLong();

        DeterministicRandom expect = new DeterministicRandom(999L);
        expect.nextIntInclusive(-500, 500);

        assertEquals(expect.nextLong(), after, "不暴击时只能消费浮动那一次");
    }

    @Test
    @DisplayName("v2 模式：格挡 → 暴击 → 浮动的消费顺序固定")
    void v2RngOrderIsFixed() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec block = stateBuff(407, BuffSpec.S_BLOCK, -1L, 0L, 10000L, 1000L);
        Map<Integer, BuffSpec> specs = specs(block);

        SkillSpec s = skill(40016, damage(10000L, true));

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 0L, specs, s);
        ctx.buffStates[1].add(new BuffState(407, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.execute(s, ctx, 0, 0L, 0);
        long after = ctx.random.nextLong();

        // 双方没有命中 / 闪避修正 ⇒ 命中判定不掷骰；于是只剩 格挡 → 暴击 → 浮动
        DeterministicRandom expect = new DeterministicRandom(0L);
        expect.nextInt(10000);              // 格挡判定
        expect.nextInt(10000);              // 暴击判定
        expect.nextIntInclusive(-500, 500); // 浮动

        assertEquals(expect.nextLong(), after,
                "v2 模式的随机数消费顺序必须是 格挡 → 暴击 → 浮动");
    }

    @Test
    @DisplayName("v2 模式：命中判定排在格挡之前消费随机数")
    void v2HitRollComesFirst() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 5000));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec block = stateBuff(408, BuffSpec.S_BLOCK, -1L, 0L, 10000L, 1000L);
        Map<Integer, BuffSpec> specs = specs(block);

        SkillSpec s = skill(40018, damage(10000L, true));

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 0L, specs, s);
        ctx.buffStates[1].add(new BuffState(408, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);
        long after = ctx.random.nextLong();

        DeterministicRandom expect = new DeterministicRandom(0L);
        expect.nextInt(10000);              // 命中判定（最先）
        if (o.dodged.isEmpty()) {
            expect.nextInt(10000);          // 格挡判定
            expect.nextInt(10000);          // 暴击判定
            expect.nextIntInclusive(-500, 500); // 浮动
        }

        assertEquals(expect.nextLong(), after,
                "命中判定必须排在格挡之前；被闪避时后面三步根本不该执行");
    }

    @Test
    @DisplayName("v2 模式：没配命中 / 格挡时不掷那两把骰")
    void v2SkipsClosedSteps() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        SkillSpec s = skill(40017, damage(10000L, false));

        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 0L, specs(), s);
        SkillExecutor.execute(s, ctx, 0, 0L, 0);
        long after = ctx.random.nextLong();

        DeterministicRandom expect = new DeterministicRandom(0L);
        expect.nextIntInclusive(-500, 500);

        assertEquals(expect.nextLong(), after,
                "配置关闭 ⇒ 不掷骰：命中 / 格挡两步都不该消费随机数");
    }

    @Test
    @DisplayName("SLEEP：受击按 wakeChance 概率唤醒，并摘掉 SLEEP")
    void sleepWakesOnHit() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        // wakeChance = 10000：必定唤醒
        BuffSpec sleep = new BuffSpec(409, BuffSpec.T_DEBUFF, BuffSpec.A_ATK, 0L, 3,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of(BuffSpec.S_SLEEP),
                null, null, -1L, 0L, 0L, 0L, 0L, 10000L);
        Map<Integer, BuffSpec> specs = specs(sleep);

        SkillSpec s = skill(40019, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 0L, specs, s);
        ctx.buffStates[1].add(new BuffState(409, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertFalse(SkillExecutor.hasState(ctx, 1, BuffSpec.S_SLEEP), "受击后应被唤醒");
        assertFalse(SkillExecutor.cannotAct(ctx, 1), "唤醒后不再是不能行动");
        boolean sawRemove = false;
        for (BattleEvent e : o.events) {
            if (e.type() == BattleEventType.BUFF_REMOVE && Boolean.TRUE.equals(e.fields().get("wakeUp"))) {
                sawRemove = true;
            }
        }
        assertTrue(sawRemove, "唤醒应发一条 BUFF_REMOVE，客户端才能摘掉睡眠图标");
    }

    @Test
    @DisplayName("SLEEP：wakeChance=0 时不掷骰，也不唤醒")
    void sleepWithoutWakeChanceStaysAsleep() {
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 1000, 0, 0),
                unit(2, 0, 100000, 1000, 0, 0));
        long[] hp = fullHp(units);
        boolean[] alive = allAlive(2);

        BuffSpec sleep = new BuffSpec(410, BuffSpec.T_DEBUFF, BuffSpec.A_ATK, 0L, 3,
                false, true, 1, BuffSpec.R_MAX, List.of(), List.of(BuffSpec.S_SLEEP),
                null, null, -1L, 0L, 0L, 0L, 0L, 0L);
        Map<Integer, BuffSpec> specs = specs(sleep);

        SkillSpec s = skill(40020, damage(10000L, false));
        SkillExecutor.Context ctx = v2ctx(units, hp, alive, 0L, specs, s);
        ctx.buffStates[1].add(new BuffState(410, BuffSpec.T_DEBUFF, 3, 1));
        SkillExecutor.execute(s, ctx, 0, 0L, 0);

        assertTrue(SkillExecutor.hasState(ctx, 1, BuffSpec.S_SLEEP), "没有唤醒概率就不该醒");
        assertTrue(SkillExecutor.cannotAct(ctx, 1), "睡着的人不能行动");
    }
}

