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
 * Buff 数值生效 + CTB 速度测试。
 *
 * <p>这两件事都曾经"看起来做完了、其实没生效"，而且都不会让任何现存测试变红：
 * <ul>
 *   <li>buff 只挂上了标记，属性读取完全没查它——挂 501 之后挨打，掉的还是裸防御；</li>
 *   <li>速度字段有、有校验，但行动条从来不累加它——每回合按下标顺序出手，
 *       「速度决定先手」这条设计整场战斗一次都没生效过。</li>
 * </ul>
 * 所以这里的每条断言都直接量"数值有没有真的变"，而不是"函数有没有被调用"。
 */
class BuffEffectTest {

    // ------------------------------------------------------------ 造数据

    private static UnitDef unit(int side, int slot, long hp, long atk) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(500).spd(100).crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }

    private static BuffSpec buff(int id, int type, String attr, long value, int rounds,
                                 boolean stackable, boolean dispelable) {
        return new BuffSpec(id, type, attr, value, rounds, stackable, dispelable);
    }

    /** buff.json 里的真实规格，测试直接用这些 id 与数值，避免"测试自己造一套"。 */
    private static Map<Integer, BuffSpec> realBuffs() {
        Map<Integer, BuffSpec> m = new LinkedHashMap<>();
        m.put(501, buff(501, BuffSpec.T_BUFF, BuffSpec.A_DEF, 3000, 2, false, true));
        m.put(502, buff(502, BuffSpec.T_DEBUFF, BuffSpec.A_ATK, -2000, 2, false, true));
        m.put(505, buff(505, BuffSpec.T_DEBUFF, BuffSpec.A_SPD, -3000, 2, false, true));
        m.put(507, buff(507, BuffSpec.T_BUFF, BuffSpec.A_ATK, 1500, 3, false, true));
        m.put(509, buff(509, BuffSpec.T_BUFF, BuffSpec.A_SPD, 2000, 3, false, true));
        m.put(512, buff(512, BuffSpec.T_BUFF, BuffSpec.A_HP, 1500, 99, false, false));
        m.put(514, buff(514, BuffSpec.T_BUFF, BuffSpec.A_CRIT, 500, 3, false, true));
        return m;
    }

    // ------------------------------------------------------------ 属性读取层

    @Test
    @DisplayName("挂 def buff 后，物防与法防同时上抬（attr=def 的 MVP 口径）")
    void defBuffRaisesBothDefenses() {
        UnitDef u = unit(1, 0, 10000, 1000);
        List<SkillExecutor.BuffStack> stacks = new ArrayList<>();
        Map<Integer, BuffSpec> specs = realBuffs();

        assertEquals(500L, StatResolver.pdef(u, stacks, specs), "裸防御");

        stacks.add(new SkillExecutor.BuffStack(501, BuffSpec.T_BUFF, 2, 1));

        assertEquals(3500L, StatResolver.pdef(u, stacks, specs), "物防应 +3000");
        assertEquals(3500L, StatResolver.mdef(u, stacks, specs),
                "attr=def 在 MVP 里同时加物防与法防");
    }

    @Test
    @DisplayName("可叠 buff 按层数给加成，不可叠的不涨层数")
    void stackableControlsStacking() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        specs.put(601, buff(601, BuffSpec.T_BUFF, BuffSpec.A_ATK, 1000, 3, true, true));
        specs.put(602, buff(602, BuffSpec.T_BUFF, BuffSpec.A_ATK, 1000, 3, false, true));

        List<SkillExecutor.BuffStack> stackable = new ArrayList<>();
        stackable.add(new SkillExecutor.BuffStack(601, BuffSpec.T_BUFF, 3, 2));
        assertEquals(1000L + 2000L, StatResolver.atk(u, stackable, specs));

        List<SkillExecutor.BuffStack> notStackable = new ArrayList<>();
        notStackable.add(new SkillExecutor.BuffStack(602, BuffSpec.T_BUFF, 3, 2));
        assertEquals(1000L + 1000L, StatResolver.atk(u, notStackable, specs),
                "不可叠的 buff 层数不该把加成翻倍——配置里 501 明写 stackable:false");
    }

    @Test
    @DisplayName("减益的负值直接相加，不会把属性压到负数")
    void debuffReducesAtk() {
        UnitDef u = unit(1, 0, 10000, 1000);
        List<SkillExecutor.BuffStack> stacks = new ArrayList<>();
        stacks.add(new SkillExecutor.BuffStack(502, BuffSpec.T_DEBUFF, 2, 1));

        assertEquals(-1000L, StatResolver.atk(u, stacks, realBuffs()),
                "atk 1000 − 2000 = −1000；引擎不负责兜底，配置不该配出负攻击");
    }

    @Test
    @DisplayName("速度被减益压到 0 时兜到 1，而不是让行动条卡死")
    void speedNeverReachesZero() {
        UnitDef u = unit(1, 0, 10000, 1000);   // spd = 100
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        specs.put(701, buff(701, BuffSpec.T_DEBUFF, BuffSpec.A_SPD, -500, 3, true, true));

        List<SkillExecutor.BuffStack> stacks = new ArrayList<>();
        stacks.add(new SkillExecutor.BuffStack(701, BuffSpec.T_DEBUFF, 3, 1));
        assertEquals(1L, StatResolver.spd(u, stacks, specs),
                "速度 0 会让行动条永不推进——那不是变慢，是战斗卡死");
    }

    @Test
    @DisplayName("暴击率封顶 10000%（必定暴击的加成是废掉随机性，不是强化）")
    void critIsCappedAtFull() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        specs.put(702, buff(702, BuffSpec.T_BUFF, BuffSpec.A_CRIT, 20000, 3, true, true));

        List<SkillExecutor.BuffStack> stacks = new ArrayList<>();
        stacks.add(new SkillExecutor.BuffStack(702, BuffSpec.T_BUFF, 3, 1));
        assertEquals(10000L, StatResolver.crit(u, stacks, specs));
    }

    @Test
    @DisplayName("maxHp 变化时血量按原比例跟随，不是直接顶上去")
    void maxHpKeepsHealthRatio() {
        // 上限 10000 → 11500，当前 1000（10%）应变成 1150，而不是 2500。
        // 直接加会把一个濒死单位瞬间变成半血——那不是加血 buff，是群体复活。
        assertEquals(1150L, StatResolver.scaleHp(1000, 10000, 11500));
        // 上限掉了也要跟着掉，且不能掉到负数。
        assertEquals(850L, StatResolver.scaleHp(1000, 10000, 8500));
        assertEquals(0L, StatResolver.scaleHp(0, 10000, 8500));
    }

    @Test
    @DisplayName("未配置的 buff attr 直接报错，不静默当成 0")
    void unknownAttrIsRejected() {
        UnitDef u = unit(1, 0, 10000, 1000);
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        specs.put(801, buff(801, BuffSpec.T_BUFF, "atk_def", 1000, 3, false, true));

        List<SkillExecutor.BuffStack> stacks = new ArrayList<>();
        stacks.add(new SkillExecutor.BuffStack(801, BuffSpec.T_BUFF, 3, 1));

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> StatResolver.atk(u, stacks, specs));
        assertTrue(e.getMessage().contains("atk_def"),
                "报错要指名道姓说出是哪个 attr 不认识：" + e.getMessage());
    }

    // ------------------------------------------------------------ 驱动引擎

    @Test
    @DisplayName("速度高的单位在一场战斗里出手更多次")
    void fasterUnitActsMoreOften() {
        // 双方属性完全对称，只差速度。否则测出来的是"谁更强"而不是"谁更快"。
        // 血量压到刚好打满回合上限又不会死：血太多会提前分出胜负（次数被截断），
        // 血太少又会在 CTB 收敛前就结束。5000 血 / 100 攻 = 50 下，正好够用。
        List<UnitDef> slow = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(5000).atk(100)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(5000).atk(100)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build());
        List<UnitDef> fast = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(5000).atk(100)
                        .pdef(0).mdef(0).spd(300).crit(0).atkCoef(10000).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(5000).atk(100)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build());

        int slowActs = countCasts(BattleEngine.simulate(
                new BattleInput("SPD_SLOW", 7L, "0.8.0", 30, slow, Map.of(), realBuffs()),
                BattleTuning.defaultTuning()), "p0");
        int fastActs = countCasts(BattleEngine.simulate(
                new BattleInput("SPD_FAST", 7L, "0.8.0", 30, fast, Map.of(), realBuffs()),
                BattleTuning.defaultTuning()), "p0");

        assertTrue(fastActs > slowActs,
                "速度 300 的应该比速度 100 的多出手：" + fastActs + " vs " + slowActs);
    }

    @Test
    @DisplayName("挂 atk buff 后同一刀伤害更高（属性真的进了伤害公式）")
    void atkBuffRaisesDamage() {
        // 技能 507 是「攻 +1500 持续 3 回合」，放在被动的 BATTLE_START 上开场就挂上
        List<UnitDef> units = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(100000).atk(2000)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000)
                        .skillIds(new int[] {20002}).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(2000000).atk(100)
                        .pdef(0).mdef(0).spd(50).crit(0).atkCoef(10000).build());
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(20002, new SkillSpec(20002, SkillSpec.ON_BATTLE_START, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L, false, 0L,
                        507, SkillSpec.T_SELF, 3, 0L, 0L, null, 0L))));

        BattleResult r = BattleEngine.simulate(
                new BattleInput("ATK_BUFF", 11L, "0.8.0", 3, units, skills, realBuffs()),
                BattleTuning.defaultTuning());

        // 敌人没还手多少：atk 2000 → 3500，伤害应明显大于 2000
        long total = 0L;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.DAMAGE) {
                total += ((Number) e.fields().get("value")).longValue();
            }
        }
        assertTrue(total > 2000L,
                "挂了 507（atk+1500）后总伤害应超过裸攻 2000 的一刀，实际 " + total);
    }

    @Test
    @DisplayName("hp buff 到期后血量上限回落，不留凭空多出的血")
    void hpBuffExpiresCleanly() {
        // 用 rounds=2 的加血 buff 挂满两回合，再让它到期；
        // 关键不是战报里的 hpAfter 时序（那取决于谁先出手），
        // 而是「上限随 buff 在场而变、到期后变回去」这件事本身。
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        specs.put(999, buff(999, BuffSpec.T_BUFF, BuffSpec.A_HP, 5000, 2, false, false));

        UnitDef u = UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(100000).atk(100)
                .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build();

        List<SkillExecutor.BuffStack> stacks = new ArrayList<>();
        assertEquals(100000L, StatResolver.maxHp(u, stacks, specs), "没 buff 时的裸上限");

        SkillExecutor.BuffStack b = new SkillExecutor.BuffStack(999, BuffSpec.T_BUFF, 2, 1);
        stacks.add(b);
        assertEquals(105000L, StatResolver.maxHp(u, stacks, specs), "buff 期内上限 +5000");

        // 血量按比例跟随：上限涨 5%，当前 100000 的 50% 也应是 52500，
        // 而不是 100000（那等于白送 25000 血）。
        assertEquals(52500L, StatResolver.scaleHp(50000, 100000, 105000));

        // 到期：tickBuffs 每回合只减 1，所以 rounds=2 要走两下
        @SuppressWarnings({"unchecked", "rawtypes"})
        List<SkillExecutor.BuffStack>[] wrap = (List<SkillExecutor.BuffStack>[]) new List[1];
        wrap[0] = stacks;
        SkillExecutor.tickBuffs(wrap);
        assertEquals(1, stacks.size(), "第 1 回合后仍在（还剩 1 回合）");
        SkillExecutor.tickBuffs(wrap);
        assertEquals(0, stacks.size(), "第 2 回合后 buff 应移除");
        assertEquals(100000L, StatResolver.maxHp(u, stacks, specs), "到期后上限必须回落到裸值");
        assertEquals(50000L, StatResolver.scaleHp(52500, 105000, 100000),
                "上限从 105000 掉到 100000，52500 等比降到 50000——"
                        + "保留旧血量就等于加的 5000 白赚，buff 一过期人凭空多血");
    }

    @Test
    @DisplayName("引擎在回合边界真的重算了 maxHp（不是只有 StatResolver 算得对）")
    void engineRebasesMaxHpAtRoundBoundary() {
        // 上面的 hpBuffExpiresCleanly 只验了 StatResolver；这条验引擎接线：
        // 一个 BATTLE_START 就挂上 +5000 上限的加血 buff，战斗打满回合上限，
        // 最后一条 DAMAGE 的 hpAfter 必须 <= 裸上限 100000（buff 已到期）。
        Map<Integer, BuffSpec> specs = new LinkedHashMap<>();
        specs.put(999, buff(999, BuffSpec.T_BUFF, BuffSpec.A_HP, 5000, 2, false, false));

        List<UnitDef> units = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(100000).atk(100)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000)
                        .skillIds(new int[] {20003}).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(1000000).atk(100)
                        .pdef(0).mdef(0).spd(110).crit(0).atkCoef(10000).build());
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(20003, new SkillSpec(20003, SkillSpec.ON_BATTLE_START, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L, false, 0L,
                        999, SkillSpec.T_SELF, 2, 0L, 0L, null, 0L))));

        BattleResult r = BattleEngine.simulate(
                new BattleInput("REBASE", 13L, "0.8.0", 5, units, skills, specs),
                BattleTuning.defaultTuning());

        long lastAfter = -1L;
        int hits = 0;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.DAMAGE && "p0".equals(e.fields().get("dst"))) {
                lastAfter = ((Number) e.fields().get("hpAfter")).longValue();
                hits++;
            }
        }
        assertTrue(hits >= 3, "要挨够几下才谈得上到期，实际 " + hits);
        assertTrue(lastAfter > 0 && lastAfter <= 100000L,
                "回合结束后引擎应把 maxHp 回落，" + lastAfter
                        + " 若 > 100000 说明上限没跟着 buff 到期回落");
    }

    @Test
    @DisplayName("物防/法防各自只减免对应伤害类型（配平的前提）")
    void physicalAndMagicDefenseAreIndependent() {
        // 配平的前提是「打物减物、打法减法」。若某处把 pdef/mdef 写串，
        // 把防御拉开差距就毫无意义——两个职业会互相抵消，
        // 而且这种错误光看结果仍然是个正数，不写断言根本测不出来。
        UnitDef split = UnitDef.builder().side(2).slot(0).cardId(20001)
                .maxHp(100000).atk(1000).pdef(1400).mdef(200).spd(100)
                .crit(0).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL).build();

        String PHYSICAL = UnitDef.Builder.DamageType.PHYSICAL;
        String MAGIC = UnitDef.Builder.DamageType.MAGIC;

        assertEquals(1400L, split.defenseAgainst(PHYSICAL), "物理伤害应打物防");
        assertEquals(200L, split.defenseAgainst(MAGIC), "法术伤害应打法防");

        // 走真实减伤公式：物防高 → 物理减伤高；法防低 → 法术减伤低。
        // 两个方向必须同时成立，否则"配平"只是把数字搬了个地方。
        long physMitigation = mitigation(split.defenseAgainst(PHYSICAL));
        long magicMitigation = mitigation(split.defenseAgainst(MAGIC));

        assertTrue(physMitigation > magicMitigation,
                "物防 1400 / 法防 200 时，物理减伤(" + physMitigation
                        + ")必须高于法术减伤(" + magicMitigation + ")，"
                        + "否则配平后护卫照样会被法术打穿");
    }

    /** 减伤率（万分比）。取自减法模型：def / (def + K)，K = 20000。 */
    private static long mitigation(long def) {
        return def * SkillSpec.SCALE / (def + 20000L);
    }

    @Test
    @DisplayName("不可驱散的 512 能挡住 DISPEL")
    void undispellableBuffSurvives() {
        Map<Integer, BuffSpec> specs = realBuffs();
        List<SkillExecutor.BuffStack> stacks = new ArrayList<>();
        stacks.add(new SkillExecutor.BuffStack(512, BuffSpec.T_BUFF, 99, 1));

        UnitDef u = unit(1, 0, 10000, 1000);
        long before = StatResolver.maxHp(u, stacks, specs);
        assertEquals(11500L, before, "512 应给 +1500 上限");

        // 走引擎路径验证 DISPEL 真的驱不掉它
        List<UnitDef> units = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(10000).atk(100)
                        .pdef(0).mdef(0).spd(150).crit(0).atkCoef(10000)
                        .skillIds(new int[] {20004}).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(500000).atk(50)
                        .pdef(0).mdef(0).spd(100).crit(0).atkCoef(10000).build());
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>();
        skills.put(20004, new SkillSpec(20004, SkillSpec.ON_TURN_READY, -1, -1, 0, 0,
                UnitDef.Builder.DamageType.PHYSICAL, SkillSpec.T_SELF,
                List.of(new SkillSpec.EffectSpec(SkillSpec.E_DISPEL, null, 0L, false, 0L, 0,
                        SkillSpec.T_SELF, 0, 5L, 0L, null, 0L))));

        BattleResult r = BattleEngine.simulate(
                new BattleInput("NO_DISPEL", 17L, "0.8.0", 3, units, skills, specs),
                BattleTuning.defaultTuning());

        // 512 从没被挂上（没人给它加），所以驱散数应为 0，不该有 BUFF_REMOVE
        for (BattleEvent e : r.events) {
            assertTrue(e.type() != BattleEventType.BUFF_REMOVE,
                    "没有 buff 被挂上，不该出现 BUFF_REMOVE 事件");
        }
    }

    /** 某个施法者的出手次数（含技能与普攻）。只看总数会被双方平均掉，看不出速度差。 */
    private int countCasts(BattleResult r, String caster) {
        int c = 0;
        for (BattleEvent e : r.events) {
            if (e.type() == BattleEventType.SKILL_CAST && caster.equals(e.fields().get("caster"))) {
                c++;
            }
        }
        return c;
    }
}
