package com.game.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.json.JsonMapper;
import com.game.sim.BuffSpec;
import com.game.sim.SkillSpec;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 战斗内核 v2 的配置侧：schema 装配、名字归一化、装配期非法配置拦截。
 *
 * <p>三层防线各管一段：
 * <ul>
 *   <li>{@code ConfigValidator} 管"表里写的东西合不合法"（启动期，全表扫一遍）；</li>
 *   <li>{@code BattleSpecAssembler} 管"引擎能不能执行"（装配期，配错就在启动时炸，
 *       而不是等某场战斗放这个技能才炸）；</li>
 *   <li>引擎自己管"这一场打出来是什么结果"。</li>
 * </ul>
 *
 * <p>这里测的是前两层：<b>合法配置能装出来，非法配置一定装不出来</b>。
 */
class BattleSpecV2Test {

    private static final com.fasterxml.jackson.databind.ObjectMapper MAPPER =
            JsonMapper.builder().build();

    private static SharedConfig real() {
        String prop = System.getProperty("shared.config.dir");
        Path dir = Paths.get(prop != null ? prop : "../../shared-config").toAbsolutePath().normalize();
        return new ConfigLoader().load(dir);
    }

    private static BuffDef buff(String json) throws Exception {
        return MAPPER.readValue(json, BuffDef.class);
    }

    private static SkillDef skill(String json) throws Exception {
        return MAPPER.readValue(json, SkillDef.class);
    }

    // ============================================================ buff：v2 schema

    @Test
    @DisplayName("v2 buff：modifiers / state / tick / dotSchool 全部装进 BuffSpec")
    void v2BuffIsAssembled() throws Exception {
        BuffDef d = buff("""
                {
                  "id": 900, "nameTerm": 1, "type": "DEBUFF", "rounds": 3,
                  "stackable": true, "dispelable": true, "descTerm": 2,
                  "maxStacks": 5, "refreshPolicy": "INDEPENDENT",
                  "modifiers": [
                    { "attr": "atk", "mode": "PCT", "value": -1500 },
                    { "attr": "def", "mode": "FLAT", "value": 3000 }
                  ],
                  "state": [ "STUN", "SILENCE" ],
                  "tick": { "effectId": 9001, "onRound": "OWNER_END", "canCrit": true },
                  "dotSchool": "BURN",
                  "guardTargetId": 7, "absorbPct": 3000, "blockRate": 2500,
                  "blockPct": 2000, "eatPct": 1000, "wakeChance": 500
                }
                """);
        BuffSpec s = new BattleSpecAssembler(real()).toBuffSpec(d);

        assertEquals(900, s.id);
        assertEquals(BuffSpec.T_DEBUFF, s.type);
        assertEquals(3, s.rounds);
        assertEquals(5, s.maxStacks);
        assertEquals(BuffSpec.R_INDEPENDENT, s.refreshPolicy);
        assertEquals(2, s.modifiers.size());
        assertEquals(BuffSpec.A_ATK, s.modifiers.get(0).attr);
        assertEquals(BuffSpec.M_PCT, s.modifiers.get(0).mode);
        assertEquals(-1500L, s.modifiers.get(0).value);
        assertEquals(BuffSpec.M_FLAT, s.modifiers.get(1).mode);
        assertEquals(List.of(BuffSpec.S_STUN, BuffSpec.S_SILENCE), s.states);
        assertNotNull(s.tick);
        assertEquals(9001, s.tick.effectId);
        assertEquals(BuffSpec.T_OWNER_END, s.tick.onRound);
        assertTrue(s.tick.canCrit);
        assertEquals(BuffSpec.D_BURN, s.dotSchool);
        assertEquals(7L, s.guardTargetId);
        assertEquals(3000L, s.absorbPct);
        assertEquals(2500L, s.blockRate);
        assertEquals(2000L, s.blockPct);
        assertEquals(1000L, s.eatPct);
        assertEquals(500L, s.wakeChance);
    }

    @Test
    @DisplayName("老 schema buff（只有 attr + value）照旧能用：兜成一条 FLAT 修正")
    void legacyBuffStillWorks() throws Exception {
        BuffDef d = buff("""
                { "id": 901, "nameTerm": 1, "type": "BUFF", "attr": "def", "value": 3000,
                  "target": "SELF", "rounds": 2, "stackable": false, "dispelable": true, "descTerm": 2 }
                """);
        BuffSpec s = new BattleSpecAssembler(real()).toBuffSpec(d);

        assertEquals(BuffSpec.A_DEF, s.attr);
        assertEquals(3000L, s.value);
        assertTrue(s.modifiers.isEmpty(), "老配置不该凭空长出 modifiers");
        List<BuffSpec.Modifier> effective = s.effectiveModifiers();
        assertEquals(1, effective.size());
        assertEquals(BuffSpec.A_DEF, effective.get(0).attr);
        assertEquals(BuffSpec.M_FLAT, effective.get(0).mode);
        assertEquals(3000L, effective.get(0).value);
        // 不可叠的 buff：层数上限 1，叠加策略默认 MAX。
        assertEquals(1, s.maxStacks);
        assertEquals(BuffSpec.R_MAX, s.refreshPolicy);
    }

    @Test
    @DisplayName("14 条老 buff 迁移后数值一个没变（老口径字段与 modifiers 完全一致）")
    void migratedBuffsKeepTheirNumbers() {
        SharedConfig cfg = real();
        // E3 数值修复（2026-11-28，1f-3 报告）：502/505/506 削攻削速量级下调，
        // 同时解除技能 20181 对 505 的挂载。此表锁定的是「迁移口径 + 当前已批准数值」，
        // 改数值必须同步更新这里，防止老口径字段与 modifiers 出现新的不一致。
        Map<Integer, String> before = Map.ofEntries(
                Map.entry(501, "def:3000"), Map.entry(502, "atk:-500"),
                Map.entry(503, "atk:2500"), Map.entry(504, "atk:2000"),
                Map.entry(505, "spd:-3000"), Map.entry(506, "atk:-600"),
                Map.entry(507, "atk:1500"), Map.entry(508, "def:-2000"),
                Map.entry(509, "spd:2000"), Map.entry(510, "def:2000"),
                Map.entry(511, "atk:2500"), Map.entry(512, "hp:1500"),
                Map.entry(513, "atk:-1500"), Map.entry(514, "crit:500"));
        Map<Integer, BuffSpec> assembled = new BattleSpecAssembler(cfg).assembleBuffs();

        for (Map.Entry<Integer, String> e : before.entrySet()) {
            BuffSpec s = assembled.get(e.getKey());
            assertNotNull(s, "buff " + e.getKey() + " 丢了");
            String[] parts = e.getValue().split(":");
            assertEquals(parts[0], s.attr, "buff " + e.getKey() + " 的 attr 变了");
            assertEquals(Long.parseLong(parts[1]), s.value, "buff " + e.getKey() + " 的数值变了");
            List<BuffSpec.Modifier> ms = s.effectiveModifiers();
            assertEquals(1, ms.size(), "buff " + e.getKey() + " 应当只有一条修正");
            assertEquals(parts[0], ms.get(0).attr);
            assertEquals(BuffSpec.M_FLAT, ms.get(0).mode);
            assertEquals(Long.parseLong(parts[1]), ms.get(0).value);
            assertEquals(1, s.maxStacks, "老 buff 全部不可叠");
            assertEquals(BuffSpec.R_MAX, s.refreshPolicy);
            assertFalse(s.stackable, "老 buff 全部 stackable=false");
        }
        // 512 号是不可驱散的常驻光环，这一行不许被改。
        BuffSpec hp = assembled.get(512);
        assertFalse(hp.dispelable, "512 号必须保持不可驱散");
        assertEquals(99, hp.rounds);
    }

    // ============================================================ 归一化

    @Test
    @DisplayName("别名归一化：ON_HIT 折成 ON_DEAL_DAMAGE，BUFF / DEBUFF 折成 ADD_BUFF")
    void aliasesAreNormalized() throws Exception {
        SkillDef d = skill("""
                { "id": 902, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2,
                  "effects": [
                    { "type": "BUFF", "buffId": 501, "target": "SELF", "rounds": 2 },
                    { "type": "DEBUFF", "buffId": 502, "target": "ENEMY_ALL", "rounds": 2 }
                  ] }
                """);
        BattleSpecAssembler v2 = new BattleSpecAssembler(real(), false, true);
        SkillSpec s = v2.toSpec(d);

        assertEquals(SkillSpec.ON_DEAL_DAMAGE, s.triggerOn, "ON_HIT 必须在装配期折成 ON_DEAL_DAMAGE");
        assertEquals(SkillSpec.E_ADD_BUFF, s.effects.get(0).type);
        assertEquals(SkillSpec.E_ADD_BUFF, s.effects.get(1).type);
    }

    @Test
    @DisplayName("兼容口径（v2Names=false）保留旧名，行为与 v1 一致")
    void compatDialectKeepsLegacyNames() throws Exception {
        SkillDef d = skill("""
                { "id": 903, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2,
                  "effects": [ { "type": "BUFF", "buffId": 501, "target": "SELF", "rounds": 2 } ] }
                """);
        SkillSpec s = new BattleSpecAssembler(real(), false, false).toSpec(d);
        assertEquals(SkillSpec.ON_HIT, s.triggerOn);
        assertEquals(SkillSpec.E_BUFF, s.effects.get(0).type);
    }

    @Test
    @DisplayName("配置校验对旧名给警告而不是报错（旧写法还能用，但要点名）")
    void legacyNamesProduceWarnings() {
        List<String> warnings = new ConfigValidator().warnings(real());
        assertTrue(warnings.stream().anyMatch(w -> w.contains("ON_HIT") && w.contains("20103")),
                "20103 / 20123 / 20183 还在用 ON_HIT，应当有警告：\n" + warnings);
        assertTrue(warnings.stream().anyMatch(w -> w.contains("旧名")),
                "旧效果名 BUFF / DEBUFF 应当有警告：\n" + warnings);
    }

    // ============================================================ 装配期拦截

    @Test
    @DisplayName("buff 的非法取值在装配期就失败（属性 / 模式 / 策略 / DOT 分类 / tick 时机 / 状态）")
    void illegalBuffFailsAtAssembly() throws Exception {
        BattleSpecAssembler asm = new BattleSpecAssembler(real());

        // attr 大小写敏感：写 ATK 会被引擎静默忽略，必须在装配期拦下。
        assertThrows(IllegalArgumentException.class, () -> asm.toBuffSpec(buff("""
                { "id": 910, "nameTerm": 1, "type": "BUFF", "rounds": 2, "target": "SELF",
                  "stackable": false, "dispelable": true, "descTerm": 2,
                  "modifiers": [ { "attr": "ATK", "mode": "FLAT", "value": 1 } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toBuffSpec(buff("""
                { "id": 911, "nameTerm": 1, "type": "BUFF", "rounds": 2, "target": "SELF",
                  "stackable": false, "dispelable": true, "descTerm": 2,
                  "modifiers": [ { "attr": "atk", "mode": "ADD", "value": 1 } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toBuffSpec(buff("""
                { "id": 912, "nameTerm": 1, "type": "BUFF", "rounds": 2, "target": "SELF",
                  "stackable": false, "dispelable": true, "descTerm": 2,
                  "refreshPolicy": "TAKE_MAX" }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toBuffSpec(buff("""
                { "id": 913, "nameTerm": 1, "type": "BUFF", "rounds": 2, "target": "SELF",
                  "stackable": false, "dispelable": true, "descTerm": 2,
                  "dotSchool": "FIRE" }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toBuffSpec(buff("""
                { "id": 914, "nameTerm": 1, "type": "BUFF", "rounds": 2, "target": "SELF",
                  "stackable": false, "dispelable": true, "descTerm": 2,
                  "tick": { "effectId": 9001, "onRound": "TURN_END" } }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toBuffSpec(buff("""
                { "id": 915, "nameTerm": 1, "type": "BUFF", "rounds": 2, "target": "SELF",
                  "stackable": false, "dispelable": true, "descTerm": 2,
                  "state": [ "STUNNED" ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toBuffSpec(buff("""
                { "id": 916, "nameTerm": 1, "type": "BUFF", "rounds": 2, "target": "SELF",
                  "stackable": false, "dispelable": true, "descTerm": 2, "maxStacks": 0 }
                """)));
        // 既没有修正也没有状态也没有 tick：这条 buff 是空动作。
        assertThrows(IllegalArgumentException.class, () -> asm.toBuffSpec(buff("""
                { "id": 917, "nameTerm": 1, "type": "BUFF", "rounds": 2, "target": "SELF",
                  "stackable": false, "dispelable": true, "descTerm": 2 }
                """)));
    }

    @Test
    @DisplayName("技能的非法取值在装配期就失败（触发 / 目标 / 效果类型 / 条件树 / 新效果必填字段）")
    void illegalSkillFailsAtAssembly() throws Exception {
        BattleSpecAssembler asm = new BattleSpecAssembler(real());

        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 920, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_TICK" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2, "effects": [ { "type": "HEAL", "attr": "MAX_HP", "coef": 100 } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 921, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "ENEMY_ROW",
                  "descTerm": 2, "effects": [ { "type": "HEAL", "attr": "MAX_HP", "coef": 100 } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 922, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2, "effects": [ { "type": "SING" } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 923, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2,
                  "effects": [ { "type": "DAMAGE", "attr": "POWER", "coef": 100 } ] }
                """)));
        // 条件树：未知 op / 未知 type
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 924, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2,
                  "effects": [ { "type": "DAMAGE", "attr": "ATTACK", "coef": 100,
                    "condTree": { "op": "XOR", "children": [ { "type": "ROUND_GE", "value": 3 } ] } } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 925, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2,
                  "effects": [ { "type": "DAMAGE", "attr": "ATTACK", "coef": 100,
                    "condTree": { "type": "HP_LOW", "value": 3000 } } ] }
                """)));
        // 新效果类型的必填字段
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 926, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2, "effects": [ { "type": "SHIELD", "coef": 100 } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 927, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2, "effects": [ { "type": "ENERGY" } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 928, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2, "effects": [ { "type": "SWAP_POS", "targetA": "SELF" } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 929, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2, "effects": [ { "type": "PUSH_BAR" } ] }
                """)));
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 930, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2, "effects": [ { "type": "ALTERNATE" } ] }
                """)));
        // REVIVE 的目标形态：只支持 ALLY_ALL / ALLY_DEAD_ONE / HP_BELOW+SELF。
        assertThrows(IllegalArgumentException.class, () -> asm.toSpec(skill("""
                { "id": 931, "nameTerm": 1, "slotType": "PASSIVE", "trigger": { "on": "ON_HIT" },
                  "cooldown": 0, "priority": 0, "damageType": "PHYSICAL", "targetType": "SELF",
                  "descTerm": 2, "effects": [ { "type": "REVIVE", "value": 1 } ] }
                """)));
    }

    @Test
    @DisplayName("能量开关关着却有耗能技能：装配期失败")
    void energyCostNeedsEnergyMode() throws Exception {
        SkillDef d = skill("""
                { "id": 940, "nameTerm": 1, "slotType": "ACTIVE", "trigger": { "on": "TURN_READY" },
                  "cooldown": 3, "priority": 100, "damageType": "PHYSICAL", "targetType": "ENEMY_SINGLE",
                  "descTerm": 2, "energyCost": 3000,
                  "effects": [ { "type": "DAMAGE", "attr": "ATTACK", "coef": 1000, "crit": true } ] }
                """);
        SharedConfig cfg = real();

        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> new BattleSpecAssembler(cfg, false).toSpec(d));
        assertTrue(e.getMessage().contains("energyCost"), "报错要说清是 energyCost：" + e.getMessage());

        // 能量制战斗（allowEnergy=true）下同一条技能照常装配。
        SkillSpec ok = new BattleSpecAssembler(cfg, true).toSpec(d);
        assertEquals(3000, ok.energyCost);
    }

    @Test
    @DisplayName("仓库里的配置整表装配得出来：新机制都有真实配置用例")
    void realConfigAssembles() {
        SharedConfig cfg = real();
        BattleSpecAssembler asm = new BattleSpecAssembler(cfg);

        Map<Integer, SkillSpec> skills = asm.assemble();
        Map<Integer, BuffSpec> buffs = asm.assembleBuffs();

        // 新增的 5 种效果各自都有真实配置用例。
        assertTrue(hasEffect(skills, SkillSpec.E_SHIELD), "SHIELD 没有真实配置用例");
        assertTrue(hasEffect(skills, SkillSpec.E_ENERGY), "ENERGY 没有真实配置用例");
        assertTrue(hasEffect(skills, SkillSpec.E_SWAP_POS), "SWAP_POS 没有真实配置用例");
        assertTrue(hasEffect(skills, SkillSpec.E_PUSH_BAR), "PUSH_BAR 没有真实配置用例");
        assertTrue(hasEffect(skills, SkillSpec.E_ALTERNATE), "ALTERNATE 没有真实配置用例");

        // 12 种状态标记逐行有用例。
        for (String state : BuffSpec.STATES) {
            boolean found = false;
            for (BuffSpec b : buffs.values()) {
                if (b.hasState(state)) {
                    found = true;
                    break;
                }
            }
            assertTrue(found, "状态标记 " + state + " 没有任何 buff 用到");
        }

        // 3 种叠加策略都用上了。
        boolean max = false;
        boolean replace = false;
        boolean independent = false;
        for (BuffSpec b : buffs.values()) {
            max |= BuffSpec.R_MAX.equals(b.refreshPolicy);
            replace |= BuffSpec.R_REPLACE.equals(b.refreshPolicy);
            independent |= BuffSpec.R_INDEPENDENT.equals(b.refreshPolicy);
        }
        assertTrue(max && replace && independent, "三种 refreshPolicy 都要有真实配置用例");
    }

    @Test
    @DisplayName("DOT / HOT 的 buff 带 tick 与 dotSchool，且 tick 时机合法")
    void dotAndHotBuffsCarryTick() {
        Map<Integer, BuffSpec> buffs = new BattleSpecAssembler(real()).assembleBuffs();

        boolean burn = false;
        boolean poison = false;
        boolean bleed = false;
        boolean hot = false;
        for (BuffSpec b : buffs.values()) {
            if (b.tick == null) {
                continue;
            }
            assertTrue(BuffSpec.TICK_TIMES.contains(b.tick.onRound),
                    "buff " + b.id + " 的 tick.onRound 非法");
            if (BuffSpec.D_BURN.equals(b.dotSchool)) {
                burn = true;
            }
            if (BuffSpec.D_POISON.equals(b.dotSchool)) {
                poison = true;
            }
            if (BuffSpec.D_BLEED.equals(b.dotSchool)) {
                bleed = true;
            }
            if (b.dotSchool == null && !b.isDebuff()) {
                hot = true;
            }
        }
        assertTrue(burn && poison && bleed, "灼烧 / 中毒 / 流血都要有真实配置用例");
        assertTrue(hot, "回血 tick（HOT）要有真实配置用例");
    }

    @Test
    @DisplayName("condition tree 的条件类型是引擎认识的那几种")
    void condTreeTypesAreKnown() throws Exception {
        SkillDef d = skill("""
                { "id": 950, "nameTerm": 1, "slotType": "ACTIVE", "trigger": { "on": "TURN_READY" },
                  "cooldown": 3, "priority": 100, "damageType": "PHYSICAL", "targetType": "ENEMY_ALL",
                  "descTerm": 2,
                  "effects": [ { "type": "DAMAGE", "attr": "ATTACK", "coef": 1000, "crit": true,
                    "condTree": { "op": "OR", "children": [
                      { "type": "HP_PCT_LT", "target": "SELF", "value": 3000 },
                      { "type": "HAS_BUFF", "buffId": 501, "target": "SELF" }
                    ] } } ] }
                """);
        SkillSpec s = new BattleSpecAssembler(real()).toSpec(d);
        assertNotNull(s.effects.get(0).condTree);
        assertEquals("OR", s.effects.get(0).condTree.op);
        assertEquals(2, s.effects.get(0).condTree.children.size());
        assertEquals("HP_PCT_LT", s.effects.get(0).condTree.children.get(0).type);
        assertEquals(3000L, s.effects.get(0).condTree.children.get(0).value);
        assertEquals(501, s.effects.get(0).condTree.children.get(1).buffId);
    }

    private static boolean hasEffect(Map<Integer, SkillSpec> skills, String type) {
        for (SkillSpec s : skills.values()) {
            for (SkillSpec.EffectSpec e : s.effects) {
                if (type.equals(e.type)) {
                    return true;
                }
            }
        }
        return false;
    }
}
