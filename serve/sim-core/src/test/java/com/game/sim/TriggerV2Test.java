package com.game.sim;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * v2 触发系统：15 种触发每种至少一条用例，外加两条派发规则。
 *
 * <p>全部用 {@code mode != null}（即 v2 模式）跑：兼容模式只派发 v1 的 6 种触发，
 * 新触发在兼容模式下不存在，测它们必须进 v2 模式。
 *
 * <p>断言方式统一看战报里的 {@code SKILL_CAST}：被动技触发时引擎会发一条
 * SKILL_CAST（caster = 触发者，skillId = 被动技 id），所以「这条被动有没有触发」
 * 就是「有没有那条 SKILL_CAST」。
 */
class TriggerV2Test {

    /** 标记 buff：被动技给自己挂它，用来证明被动真的结算了。 */
    private static final int BUFF_MARK = 900;
    private static final long SEED = 20261128L;

    /** v2 模式：modeId=1（非 0 → 不是兼容模式），maxRounds=0 表示沿用 input.maxRounds。 */
    private static BattleMode v2() {
        return new BattleMode(1, 0, 6, 6, false, false, false,
                BattleMode.WIN_ANNIHILATE, true, 0L, 0, 0L, List.of(), List.of());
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

    /** 主动技：造成伤害。 */
    private static SkillSpec damageSkill(int id, long coef) {
        return new SkillSpec(id, SkillSpec.ON_TURN_READY, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_SINGLE,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, coef,
                        false, 0L, 0, null, 0, 0L, 0L, null, 0L)));
    }

    /** 主动技：给自己回血（value 是治疗下限）。 */
    private static SkillSpec healSkill(int id) {
        return new SkillSpec(id, SkillSpec.ON_TURN_READY, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_HEAL, SkillSpec.A_MAX_HP, 0L,
                        false, 0L, 0, SkillSpec.T_SELF, 0, 100L, 0L, null, 0L)));
    }

    /** 主动技：给自己挂 buff（round 回合数）。 */
    private static SkillSpec buffSkill(int id, int rounds) {
        return new SkillSpec(id, SkillSpec.ON_TURN_READY, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L,
                        false, 0L, BUFF_MARK, SkillSpec.T_SELF, rounds, 0L, 0L, null, 0L)));
    }

    /** 被动技：触发时给自己挂标记 buff。 */
    private static SkillSpec passive(int id, String on) {
        return new SkillSpec(id, on, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L,
                        false, 0L, BUFF_MARK, SkillSpec.T_SELF, 2, 0L, 0L, null, 0L)));
    }

    /** 被动技：触发时打敌人（用来造「受击 → 反击 → 再受击」的环）。 */
    private static SkillSpec retaliate(int id, String on, long coef) {
        return new SkillSpec(id, on, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_ENEMY_SINGLE,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, SkillSpec.A_ATTACK, coef,
                        false, 0L, 0, null, 0, 0L, 0L, null, 0L)));
    }

    /** 血量阈值被动技。 */
    private static SkillSpec hpBelow(int id, int pct) {
        return new SkillSpec(id, SkillSpec.ON_HP_BELOW, pct, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L,
                        false, 0L, BUFF_MARK, SkillSpec.T_SELF, 2, 0L, 0L, null, 0L)));
    }

    /** 友方血量阈值被动技。 */
    private static SkillSpec allyHpBelow(int id, int pct) {
        return new SkillSpec(id, SkillSpec.ON_ALLY_HP_BELOW, pct, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L,
                        false, 0L, BUFF_MARK, SkillSpec.T_SELF, 2, 0L, 0L, null, 0L)));
    }

    private static BattleResult run(List<UnitDef> units, Map<Integer, SkillSpec> skills, int rounds) {
        return BattleEngine.simulate(
                new BattleInput("T", SEED, "test", rounds, units, skills, buffs(), v2()),
                BattleTuning.defaultTuning());
    }

    /** 某个单位施放某条技能的次数。 */
    private static int castCount(BattleResult r, String caster, long skillId) {
        int n = 0;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.SKILL_CAST
                    && caster.equals(e.fields().get("caster"))
                    && ((Number) e.fields().get("skillId")).longValue() == skillId) {
                n++;
            }
        }
        return n;
    }

    /** 战报里有没有带 warn 字段的事件（触发超限的记录）。 */
    private static int warnCount(BattleResult r) {
        int n = 0;
        for (BattleEvent e : r.events) {
            if (e.fields().containsKey("warn")) {
                n++;
            }
        }
        return n;
    }

    // ============================================================ 15 种触发

    @Test
    @DisplayName("TURN_READY：行动前放主动技")
    void turnReady() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100, 1),
                unit(2, 0, 100000, 100, 100)), Map.of(1, damageSkill(1, 10000L)), 3);
        assertTrue(castCount(r, "p0", 1) > 0, "TURN_READY 主动技应当放出");
    }

    @Test
    @DisplayName("BATTLE_START：开战触发")
    void battleStart() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100, 2),
                unit(2, 0, 100000, 100, 100)), Map.of(2, passive(2, SkillSpec.ON_BATTLE_START)), 3);
        assertTrue(castCount(r, "p0", 2) > 0, "BATTLE_START 被动应当触发");
    }

    @Test
    @DisplayName("ROUND_START：回合开始触发")
    void roundStart() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100, 3),
                unit(2, 0, 100000, 100, 100)), Map.of(3, passive(3, SkillSpec.ON_ROUND_START)), 3);
        assertTrue(castCount(r, "p0", 3) > 0, "ROUND_START 被动应当触发");
    }

    @Test
    @DisplayName("ROUND_END：回合边界触发（tick 之后）")
    void roundEnd() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100, 4),
                unit(2, 0, 100000, 100, 100)), Map.of(4, passive(4, SkillSpec.ON_ROUND_END)), 3);
        assertTrue(castCount(r, "p0", 4) > 0, "ROUND_END 被动应当触发");
    }

    @Test
    @DisplayName("ON_DEAL_DAMAGE：伤害发出后归施害者")
    void dealDamage() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100, 5),
                unit(2, 0, 100000, 100, 100)), Map.of(5, passive(5, SkillSpec.ON_DEAL_DAMAGE)), 3);
        assertTrue(castCount(r, "p0", 5) > 0, "打出伤害的一方应当触发 ON_DEAL_DAMAGE");
        assertEquals(0, castCount(r, "e0", 5), "挨打的一方不该触发 ON_DEAL_DAMAGE");
    }

    @Test
    @DisplayName("ON_STRUCK：伤害承受后归承受者，且在 ON_DEAL_DAMAGE 之后")
    void struck() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100),
                unit(2, 0, 100000, 100, 100, 6)), Map.of(6, passive(6, SkillSpec.ON_STRUCK)), 3);
        assertTrue(castCount(r, "e0", 6) > 0, "挨打的一方应当触发 ON_STRUCK");
        assertEquals(0, castCount(r, "p0", 6), "打人的一方不该触发 ON_STRUCK");
    }

    @Test
    @DisplayName("ON_KILL：击杀后归击杀者")
    void kill() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 5000, 100, 7),
                unit(2, 0, 1, 10, 50)), Map.of(7, passive(7, SkillSpec.ON_KILL)), 3);
        assertTrue(castCount(r, "p0", 7) > 0, "杀掉人的一方应当触发 ON_KILL");
    }

    @Test
    @DisplayName("ON_CRIT_DEALT：暴击后归施害者")
    void critDealt() {
        BattleResult r = run(List.of(
                ub(1, 0, 100000, 100, 100).crit(10000).skillIds(new int[]{8}).build(),
                unit(2, 0, 100000, 100, 100)), Map.of(8, passive(8, SkillSpec.ON_CRIT_DEALT)), 3);
        assertTrue(castCount(r, "p0", 8) > 0, "暴击的一方应当触发 ON_CRIT_DEALT");
    }

    @Test
    @DisplayName("ON_DODGED：被闪避后归被闪避方")
    void dodged() {
        // e0 闪避 10000 → 命中率压到下限 5%，几乎每下都被闪避。
        // 闪避本身是概率事件，所以扫一组**固定**种子：整段测试仍然是确定的，
        // 但不会因为某一个种子的运气而红。
        boolean sawDodge = false;
        for (long seed = 1L; seed <= 20L && !sawDodge; seed++) {
            BattleResult r = BattleEngine.simulate(
                    new BattleInput("T", seed, "test", 5, List.of(
                            unit(1, 0, 100000, 100, 100),
                            ub(2, 0, 100000, 100, 100).dodge(10000)
                                    .skillIds(new int[]{9}).build()),
                            Map.of(9, passive(9, SkillSpec.ON_DODGED)), buffs(), v2()),
                    BattleTuning.defaultTuning());
            sawDodge = castCount(r, "e0", 9) > 0;
        }
        assertTrue(sawDodge, "被闪避的一方应当触发 ON_DODGED");
    }

    @Test
    @DisplayName("ON_HEAL_DEALT：治疗后归治疗者")
    void healDealt() {
        // e0 速度更快，先把 p0 打掉血，p0 下一回合治疗自己时才有得治
        BattleResult r = run(List.of(
                unit(1, 0, 10000, 100, 100, 10, 11),
                unit(2, 0, 100000, 500, 300)),
                Map.of(10, healSkill(10), 11, passive(11, SkillSpec.ON_HEAL_DEALT)), 5);
        assertTrue(castCount(r, "p0", 11) > 0, "治疗的一方应当触发 ON_HEAL_DEALT");
    }

    @Test
    @DisplayName("ON_BUFF_EXPIRE：buff 到期后归持有者")
    void buffExpire() {
        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100, 12, 13),
                unit(2, 0, 100000, 100, 100)),
                Map.of(12, buffSkill(12, 1), 13, passive(13, SkillSpec.ON_BUFF_EXPIRE)), 3);
        assertTrue(castCount(r, "p0", 13) > 0, "buff 到期时应当触发 ON_BUFF_EXPIRE");
    }

    @Test
    @DisplayName("ON_SHIELD_BREAK：护盾从 >0 归零时归持有者")
    void shieldBreak() {
        // 护盾的吸收在 SkillExecutor 的伤害链里（本次工作包不碰那条链），
        // 所以这里直接驱动引擎的挂载点：登记一个「护盾破碎」的单位，
        // 断言 ON_SHIELD_BREAK 被动确实被派发。
        List<UnitDef> units = List.of(
                unit(1, 0, 100000, 100, 100, 14),
                unit(2, 0, 100000, 100, 100));
        List<SkillSpec>[] owned = newOwned(units, Map.of(14, passive(14, SkillSpec.ON_SHIELD_BREAK)));
        SkillExecutor.Context ctx = newContext(units, owned, buffs());
        List<BattleEvent> events = new ArrayList<>();

        BattleEngine.dispatchShieldBreaks(ctx, owned, events, List.of(0), 0L, 0,
                new BattleEngine.Dispatch(true), 1);

        int casts = 0;
        for (BattleEvent e : events) {
            if (e.type() == BattleEventType.SKILL_CAST
                    && ((Number) e.fields().get("skillId")).longValue() == 14L) {
                casts++;
            }
        }
        assertEquals(1, casts, "护盾破碎应当派发一次 ON_SHIELD_BREAK");
    }

    @Test
    @DisplayName("HP_BELOW：行动前血量低于阈值时触发")
    void hpBelow() {
        // e0 先手打掉 p0 一半血，p0 行动前已低于 60% 血线
        BattleResult r = run(List.of(
                unit(1, 0, 1000, 100, 100, 15),
                unit(2, 0, 100000, 100, 300)),
                Map.of(15, hpBelow(15, 9500)), 5);
        assertTrue(castCount(r, "p0", 15) > 0, "血量低于阈值时应当触发 HP_BELOW");
    }

    @Test
    @DisplayName("ALLY_DEAD：同侧友军阵亡时触发")
    void allyDead() {
        BattleResult r = run(List.of(
                unit(1, 0, 1, 10, 50),
                unit(1, 1, 100000, 10, 100, 16),
                unit(2, 0, 100000, 5000, 300)),
                Map.of(16, passive(16, SkillSpec.ON_ALLY_DEAD)), 3);
        assertTrue(castCount(r, "p1", 16) > 0, "友军阵亡时应当触发 ALLY_DEAD");
        assertEquals(0, castCount(r, "e0", 16), "凶手不是阵亡者的友军，不该触发");
    }

    @Test
    @DisplayName("ALLY_HP_BELOW：任一友方血量低于阈值时触发")
    void allyHpBelow() {
        BattleResult r = run(List.of(
                unit(1, 0, 1000, 100, 50),
                unit(1, 1, 100000, 100, 100, 17),
                unit(2, 0, 100000, 100, 300)),
                Map.of(17, allyHpBelow(17, 9500)), 5);
        assertTrue(castCount(r, "p1", 17) > 0, "友方血量低于阈值时应当触发 ALLY_HP_BELOW");
    }

    // ============================================================ 派发规则

    @Test
    @DisplayName("ON_HIT 是 ON_DEAL_DAMAGE 的别名：引擎读技能时统一归一化")
    void onHitAlias() {
        assertEquals(SkillSpec.ON_DEAL_DAMAGE, SkillSpec.normalizeTrigger(SkillSpec.ON_HIT),
                "别名归一化口径");

        BattleResult r = run(List.of(
                unit(1, 0, 100000, 100, 100, 18),
                unit(2, 0, 100000, 100, 100)),
                Map.of(18, passive(18, SkillSpec.ON_HIT)), 3);
        assertTrue(castCount(r, "p0", 18) > 0, "写着 ON_HIT 的技能应当按 ON_DEAL_DAMAGE 结算");
    }

    @Test
    @DisplayName("同一条事件链里每个单位的每条被动最多触发一次（超限记 WARN）")
    void oncePerChain() {
        // 双方都带 ON_DEAL_DAMAGE 反击被动：
        // p0 打 e0 → p0 的被动打 e0 → e0 的被动打 p0 → p0 的被动本该再触发（被拦下）
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(19, retaliate(19, SkillSpec.ON_DEAL_DAMAGE, 1000L));
        BattleResult r = run(List.of(
                unit(1, 0, 1000000, 100, 100, 19),
                unit(2, 0, 1000000, 100, 100, 19)),
                skills, 3);

        int p0Casts = castCount(r, "p0", 19);
        int e0Casts = castCount(r, "e0", 19);
        // 一回合一次行动 → 一条被动每次行动最多触发一次
        assertTrue(p0Casts <= 3, "p0 的反击被动触发次数应被限制，实际 " + p0Casts);
        assertTrue(e0Casts <= 3, "e0 的反击被动触发次数应被限制，实际 " + e0Casts);
        assertTrue(warnCount(r) > 0, "触发超限应当往战报里记 WARN");
    }

    // ============================================================ 工具

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static java.util.List<SkillExecutor.BuffStack>[] newBuffs(int n) {
        java.util.List<SkillExecutor.BuffStack>[] buffs =
                (java.util.List<SkillExecutor.BuffStack>[]) new java.util.List[n];
        for (int i = 0; i < n; i++) {
            buffs[i] = new ArrayList<>();
        }
        return buffs;
    }

    @SuppressWarnings("unchecked")
    private static List<SkillSpec>[] newOwned(List<UnitDef> units, Map<Integer, SkillSpec> skills) {
        List<SkillSpec>[] owned = new List[units.size()];
        for (int i = 0; i < units.size(); i++) {
            List<SkillSpec> list = new ArrayList<>();
            UnitDef u = units.get(i);
            if (u.skillIds != null) {
                for (int id : u.skillIds) {
                    SkillSpec s = skills.get(id);
                    if (s != null) {
                        list.add(s);
                    }
                }
            }
            owned[i] = list;
        }
        return owned;
    }

    private static SkillExecutor.Context newContext(List<UnitDef> units, List<SkillSpec>[] owned,
                                                     Map<Integer, BuffSpec> buffs) {
        int n = units.size();
        long[] hp = new long[n];
        boolean[] alive = new boolean[n];
        long[] shield = new long[n];
        int[] energy = new int[n];
        java.util.List<SkillExecutor.BuffStack>[] stacks = newBuffs(n);
        int[][] cooldowns = new int[n][];
        int[][] fireCount = new int[n][];
        for (int i = 0; i < n; i++) {
            hp[i] = units.get(i).maxHp;
            alive[i] = true;
            cooldowns[i] = new int[owned[i].size()];
            fireCount[i] = new int[owned[i].size()];
        }
        SkillExecutor.Context ctx = new SkillExecutor.Context(units, hp, alive, stacks,
                cooldowns, fireCount, owned, buffs, new DeterministicRandom(SEED),
                BattleTuning.defaultTuning(), shield, energy, null);
        assertNotNull(ctx, "上下文构造");
        return ctx;
    }
}
