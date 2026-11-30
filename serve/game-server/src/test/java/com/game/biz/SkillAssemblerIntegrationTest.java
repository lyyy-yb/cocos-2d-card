package com.game.biz;

import com.game.config.SharedConfig;
import com.game.sim.BattleEngine;
import com.game.sim.BattleInput;
import com.game.sim.BattleResult;
import com.game.sim.BattleTuning;
import com.game.sim.BuffSpec;
import com.game.sim.SkillSpec;
import com.game.sim.UnitDef;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link SkillAssembler} 集成测试。
 *
 * <p>这一层最容易出"看起来对、其实静默降级"的错，所以断言都打在<b>口径</b>上：
 * 单位换算（百分数 → 万分比）换错一个数量级，伤害就整体差十倍；
 * 条件表达式被静默忽略，技能 20008 就会少一段加伤而没人发现。
 */
@SpringBootTest(properties = "game.config-dir=../../shared-config")
@ActiveProfiles("db")
class SkillAssemblerIntegrationTest {

    @Autowired
    private SkillAssembler assembler;

    @Autowired
    private SharedConfig config;

    @Test
    @DisplayName("全部技能转换成功，没有一条被跳过")
    void allSkillsConvert() {
        Map<Integer, SkillSpec> specs = assembler.assemble();
        assertEquals(config.skills().size(), specs.size(),
                "有技能没转换过来——通常意味着某个字段不认识却被悄悄放过了");
        // 只守下界不守等号：内容线每波都会补技能，写死总数会让「加了 68 条」误报成「转换失败」。
        assertTrue(specs.size() >= 139, "技能数不该少于波 3b 基线 139，实际 " + specs.size());
        assertNotEquals(0L, specs.get(20001).id);
    }

    @Test
    @DisplayName("HP_BELOW 的 pct 从百分数转成万分比（25 → 2500）")
    void hpBelowPctIsScaled() {
        SkillSpec s = assembler.toSpec(20113);   // skill.json: on=HP_BELOW, pct=25

        assertEquals(SkillSpec.ON_HP_BELOW, s.triggerOn);
        assertEquals(2500, s.triggerPct,
                "配置写 25（百分数），引擎吃万分比；换错就是 25 倍阈值差");
        assertEquals(1, s.limitPerBattle);

        // 25% 阈值：血量 24% 该触发，26% 不该
        assertTrue(thresholdHolds(s, 2400), "24% 应低于 25% 阈值");
        assertTrue(!thresholdHolds(s, 2600), "26% 不该低于 25% 阈值");
    }

    private boolean thresholdHolds(SkillSpec s, int hpPct) {
        long[] hp = {10_000L};
        boolean[] alive = {true};
        @SuppressWarnings({"unchecked", "rawtypes"})
        List<com.game.sim.SkillExecutor.BuffStack>[] buffs =
                (List<com.game.sim.SkillExecutor.BuffStack>[]) new List[1];
        buffs[0] = new ArrayList<>();
        List<UnitDef> units = List.of(unit(1, 0, 10_000L, 1000L, s.id));
        hp[0] = 10_000L * hpPct / 10_000L;
        SkillExecutorHolder ctx = new SkillExecutorHolder(units, hp, alive, buffs, s);
        return com.game.sim.SkillExecutor.canFire(s, ctx.context(), 0, 0, s.triggerOn);
    }

    /** 只为把 canFire 需要的 Context 拼起来，避免测试里写一堆无关样板。 */
    private static final class SkillExecutorHolder {
        private final com.game.sim.SkillExecutor.Context context;

        SkillExecutorHolder(List<UnitDef> units, long[] hp, boolean[] alive,
                            List<com.game.sim.SkillExecutor.BuffStack>[] buffs,
                            SkillSpec s) {
            this.context = new com.game.sim.SkillExecutor.Context(
                    units, hp, alive, buffs, new int[1][1], new int[1][1],
                    List.of(s), new com.game.sim.DeterministicRandom(1L),
                    BattleTuning.defaultTuning());
        }

        com.game.sim.SkillExecutor.Context context() {
            return context;
        }
    }

    @Test
    @DisplayName("attr=CURRENT_HP 的技能保留原样（20005）")
    void currentHpAttrIsPreserved() {
        SkillSpec s = assembler.toSpec(20005);
        SkillSpec.EffectSpec dmg = s.effects.get(0);

        assertEquals(SkillSpec.A_CURRENT_HP, dmg.attr);
        assertEquals(1500L, dmg.coef);
        assertEquals(SkillSpec.E_DAMAGE, dmg.type);
    }

    @Test
    @DisplayName("条件 TARGET_COUNT_LT_3 被保留（20008）")
    void conditionIsPreserved() {
        SkillSpec s = assembler.toSpec(20008);
        SkillSpec.EffectSpec dmg = s.effects.get(0);

        assertEquals(SkillSpec.C_TARGET_COUNT_LT_3, dmg.cond);
        assertEquals(3000L, dmg.condCoefBonus);
    }

    @Test
    @DisplayName("不支持的条件表达式直接报错，不静默当成不成立")
    void unknownConditionIsRejected() {
        var bad = new com.game.config.SkillDef(
                99999, 1, "ACTIVE",
                new com.game.config.SkillDef.Trigger("TURN_READY", null, null),
                0, 0, "PHYSICAL", "ENEMY_ALL", false, 1,
                List.of(new com.game.config.SkillDef.Effect(
                        "DAMAGE", "ATTACK", 10000L, false, 500L, 0,
                        null, 0, 0L, 0L, "SOMETHING_ELSE", 3000L)));

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> assembler.toSpec(bad));
        assertTrue(e.getMessage().contains("SOMETHING_ELSE"),
                "报错要指名道姓说出是哪个条件不认识：" + e.getMessage());
    }

    @Test
    @DisplayName("非 HP_BELOW 却配了 pct，启动就失败")
    void pctOnWrongTriggerIsRejected() {
        var bad = new com.game.config.SkillDef(
                99998, 1, "ACTIVE",
                new com.game.config.SkillDef.Trigger("TURN_READY", 25, null),
                0, 0, "PHYSICAL", "ENEMY_ALL", false, 1,
                List.of(new com.game.config.SkillDef.Effect(
                        "DAMAGE", "ATTACK", 10000L, false, 500L, 0,
                        null, 0, 0L, 0L, null, 0L)));

        assertThrows(IllegalArgumentException.class, () -> assembler.toSpec(bad));
    }

    @Test
    @DisplayName("引擎没实现的 targetType 在装配期就失败，而不是开打才崩")
    void unimplementedTargetTypeIsRejected() {
        var bad = new com.game.config.SkillDef(
                99997, 1, "ACTIVE",
                new com.game.config.SkillDef.Trigger("TURN_READY", null, null),
                0, 0, "PHYSICAL", "ALLY_SINGLE", false, 1,
                List.of(new com.game.config.SkillDef.Effect(
                        "HEAL", "MAX_HP", 1000L, false, 0L, 0,
                        null, 0, 0L, 0L, null, 0L)));

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> assembler.toSpec(bad));
        assertTrue(e.getMessage().contains("ALLY_SINGLE"), e.getMessage());
    }

    @Test
    @DisplayName("REVIVE 只接受 ALLY_ALL 或 HP_BELOW+SELF 免死两种形态")
    void reviveShapeIsChecked() {
        var bad = new com.game.config.SkillDef(
                99996, 1, "ACTIVE",
                new com.game.config.SkillDef.Trigger("TURN_READY", null, null),
                0, 0, "PHYSICAL", "SELF", false, 1,
                List.of(new com.game.config.SkillDef.Effect(
                        "REVIVE", null, 0L, false, 0L, 0,
                        "SELF", 0, 1L, 0L, null, 0L)));

        assertThrows(IllegalArgumentException.class, () -> assembler.toSpec(bad));
        assertTrue(assembler.toSpec(20006).isDeathGuard(),
                "20006 拔矢啖睛应被识别为免死技，由致命伤害拦截触发");
    }

    @Test
    @DisplayName("真实配置全量技能：随机阵容 300 场 × 3 次同结果，且每类被动都真的在战报里放出过")
    void realConfigDeterministicAndEveryTriggerFires() {
        Map<Integer, SkillSpec> skills = assembler.assemble();
        Map<Integer, BuffSpec> buffs = assembler.assembleBuffs();
        List<com.game.config.RoleDef> heroes = new ArrayList<>();
        for (com.game.config.RoleDef r : config.roles().values()) {
            if ("HERO".equals(r.roleType())) {
                heroes.add(r);
            }
        }
        com.game.sim.DeterministicRandom gen = new com.game.sim.DeterministicRandom(20261015L);
        java.util.Set<Long> cast = new java.util.TreeSet<>();

        for (int scenario = 0; scenario < 300; scenario++) {
            List<UnitDef> units = new ArrayList<>();
            for (int side = 1; side <= 2; side++) {
                List<Integer> slots = new ArrayList<>(List.of(0, 1, 2, 3, 4, 5, 6, 7, 8));
                List<com.game.config.RoleDef> pool = new ArrayList<>(heroes);
                int count = 3 + gen.nextInt(3);
                for (int k = 0; k < count; k++) {
                    com.game.config.RoleDef r = pool.remove(gen.nextInt(pool.size()));
                    int slot = slots.remove(gen.nextInt(slots.size()));
                    com.game.config.RoleDef.Stats s = config.statsAt(r, 1 + gen.nextInt(60));
                    units.add(UnitDef.builder().side(side).slot(slot).cardId(r.id())
                            .maxHp(s.hp()).atk(s.atk()).pdef(s.pdef()).mdef(s.mdef()).spd(s.spd())
                            .crit(1500).critDmg(5000).atkCoef(10000)
                            .damageType(r.defaultDamageType())
                            .skillIds(r.skills().stream().mapToInt(Integer::intValue).toArray())
                            .build());
                }
            }
            BattleInput in = new BattleInput("RC_" + scenario,
                    com.game.sim.DeterministicRandom.deriveSeed(7L, scenario),
                    config.configVersion(), 30, units, skills, buffs);
            BattleResult first = BattleEngine.simulate(in, BattleTuning.defaultTuning());
            for (int run = 0; run < 2; run++) {
                assertEquals(first.checksum,
                        BattleEngine.simulate(in, BattleTuning.defaultTuning()).checksum,
                        "真实配置下同 seed 结果不一致，scenario=" + scenario);
            }
            for (com.game.sim.BattleEvent e : first.events) {
                if (e.type() == com.game.sim.BattleEventType.SKILL_CAST) {
                    cast.add(((Number) e.fields().get("skillId")).longValue());
                }
            }
        }
        // 每类被动挑一个代表断言"真的放出来过"：这几类都曾经配了却永远不触发
        assertTrue(cast.contains(20103L), "ON_HIT 被动 20103 一次都没放出来");
        assertTrue(cast.contains(20133L) || cast.contains(20173L), "ALLY_DEAD 被动一次都没放出来");
        assertTrue(cast.contains(20006L), "免死 20006 一次都没放出来");
        assertTrue(cast.contains(20102L), "BATTLE_START 被动一次都没放出来");
        assertTrue(cast.contains(20113L) || cast.contains(20122L), "HP_BELOW 被动一次都没放出来");
    }

    @Test
    @DisplayName("转换后的技能能被模拟器真的跑起来（不是只转换不用）")
    void assembledSkillsActuallyRun() {
        // 20001 的效果里有 BUFF 501，所以必须同时装配 buff 表：
        // 挂一个没配置的 buff 会直接报错——那正是要的行为。
        Map<Integer, SkillSpec> skills = assembler.assemble();
        Map<Integer, BuffSpec> buffs = assembler.assembleBuffs();

        List<UnitDef> units = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(20000).atk(2500)
                        .pdef(600).mdef(600).spd(120).skillIds(new int[] {20001}).build(),
                UnitDef.builder().side(1).slot(3).cardId(10002).maxHp(18000).atk(2200)
                        .pdef(500).mdef(500).spd(100).skillIds(new int[] {20001}).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(30000).atk(2000)
                        .pdef(700).mdef(700).spd(100).skillIds(new int[] {20999}).build(),
                UnitDef.builder().side(2).slot(3).cardId(20002).maxHp(22000).atk(2400)
                        .pdef(600).mdef(600).spd(110).skillIds(new int[] {20999}).build());

        long first = -1L;
        for (int run = 0; run < 10; run++) {
            BattleResult r = BattleEngine.simulate(
                    new BattleInput("ASSEMBLY", 1L, config.configVersion(), 30,
                            units, skills, buffs),
                    BattleTuning.defaultTuning());
            if (run == 0) {
                first = r.checksum;
                assertNotEquals(0L, first, "没跑出任何事件");
                int casts = 0;
                for (var e : r.events) {
                    if (e.type() == com.game.sim.BattleEventType.SKILL_CAST
                            && ((Number) e.fields().get("skillId")).longValue() != 0L) {
                        casts++;
                    }
                }
                assertTrue(casts > 0, "真实配置装配后一次技能都没放出去");
            } else {
                assertEquals(first, r.checksum, "第 " + run + " 次重放 checksum 变了");
            }
        }
    }

    @Test
    @DisplayName("内置普攻技（20999）存在且 targetType 正确")
    void builtInAttackIsPresent() {
        SkillSpec s = assembler.toSpec(20999);

        assertEquals(SkillSpec.T_ENEMY_RANDOM, s.targetType);
        assertEquals(0, s.cooldown);
        assertEquals(SkillSpec.A_ATTACK, s.effects.get(0).attr);
    }

    // ------------------------------------------------------------ buff

    @Test
    @DisplayName("全部 buff 全部转换，attr 都在白名单内")
    void allBuffsConvert() {
        Map<Integer, BuffSpec> specs = assembler.assembleBuffs();

        assertEquals(config.buffs().size(), specs.size());
        assertEquals(67, specs.size(), "buff.json 行数变了，同步更新断言");
        for (BuffSpec b : specs.values()) {
            assertTrue(com.game.sim.BuffSpec.ATTRS.contains(b.attr),
                    "attr 逃出了白名单: " + b.attr);
            assertTrue(b.rounds > 0, "rounds 必须为正");
        }
    }

    @Test
    @DisplayName("502（减攻）保留负值，debuff 标记正确")
    void debuffKeepsNegativeValue() {
        BuffSpec b = assembler.toBuffSpec(502);

        assertEquals(BuffSpec.T_DEBUFF, b.type);
        assertTrue(b.isDebuff());
        assertEquals(-500L, b.value, "减益的负值必须原样传下去，不能取绝对值");
        assertEquals(BuffSpec.A_ATK, b.attr);
    }

    @Test
    @DisplayName("512 是不可驱散的常驻光环")
    void undispellableBuffKeepsFlag() {
        BuffSpec b = assembler.toBuffSpec(512);

        assertEquals(BuffSpec.A_HP, b.attr);
        assertEquals(99, b.rounds);
        assertTrue(!b.dispelable, "512 配置写 dispelable:false，驱散时必须跳过它");
    }

    @Test
    @DisplayName("503 的 attr 已从 atk_def 修正为 atk")
    void buff503AttrFixed() {
        BuffSpec b = assembler.toBuffSpec(503);

        assertEquals(BuffSpec.A_ATK, b.attr,
                "attr=atk_def 在属性表里不存在；配置不改就会在启动时炸掉");
        assertEquals(2500L, b.value);
    }

    @Test
    @DisplayName("未知的 buff attr 直接报错，不静默当成 0")
    void unknownBuffAttrIsRejected() {
        var bad = new com.game.config.BuffDef(
                999, 1, "BUFF", "atk_def", 1000L, "SELF", 2, false, true, 1);

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> assembler.toBuffSpec(bad));
        assertTrue(e.getMessage().contains("atk_def"), "实际: " + e.getMessage());
    }

    @Test
    @DisplayName("装配后的技能与 buff 能一起被模拟器跑起来")
    void assembledSkillsAndBuffsRunTogether() {
        Map<Integer, SkillSpec> skills = assembler.assemble();
        Map<Integer, BuffSpec> buffs = assembler.assembleBuffs();

        List<UnitDef> units = List.of(
                UnitDef.builder().side(1).slot(0).cardId(10001).maxHp(20000).atk(2500)
                        .pdef(600).mdef(600).spd(120).skillIds(new int[] {20001, 20193}).build(),
                UnitDef.builder().side(1).slot(3).cardId(10002).maxHp(18000).atk(2200)
                        .pdef(500).mdef(500).spd(100).skillIds(new int[] {20193}).build(),
                UnitDef.builder().side(2).slot(0).cardId(20001).maxHp(30000).atk(2000)
                        .pdef(700).mdef(700).spd(110).skillIds(new int[] {20102, 20003}).build(),
                UnitDef.builder().side(2).slot(3).cardId(20002).maxHp(22000).atk(2400)
                        .pdef(600).mdef(600).spd(100).skillIds(new int[] {20003}).build());

        long first = -1L;
        for (int run = 0; run < 10; run++) {
            BattleResult r = BattleEngine.simulate(
                    new BattleInput("SKILL_BUFF", 3L, config.configVersion(), 30,
                            units, skills, buffs),
                    BattleTuning.defaultTuning());
            if (run == 0) {
                first = r.checksum;
                assertNotEquals(0L, first, "没跑出任何事件");
                boolean sawBuff = false;
                for (var e : r.events) {
                    if (e.type() == com.game.sim.BattleEventType.BUFF_ADD) {
                        sawBuff = true;
                    }
                }
                assertTrue(sawBuff, "真实配置装配后一次 buff 都没挂上");
            } else {
                assertEquals(first, r.checksum, "第 " + run + " 次重放 checksum 变了");
            }
        }
    }

    private static UnitDef unit(int side, int slot, long hp, long atk, int skillId) {
        return UnitDef.builder()
                .side(side).slot(slot).cardId(10000 + side * 100 + slot)
                .maxHp(hp).atk(atk).pdef(500).mdef(500).spd(100).crit(0).atkCoef(10000)
                .skillIds(new int[] {skillId})
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .build();
    }
}
