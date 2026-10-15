package com.game.tools;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.game.sim.BattleEngine;
import com.game.sim.BattleEvent;
import com.game.sim.BattleInput;
import com.game.sim.BattleResult;
import com.game.sim.BattleTuning;
import com.game.sim.BuffSpec;
import com.game.sim.Checksum;
import com.game.sim.DeterministicRandom;
import com.game.sim.SkillSpec;
import com.game.sim.UnitDef;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 战斗转储工具：跑一场固定的战斗，把战报写成 JSON，供客户端脚本做跨语言校验和对拍。
 *
 * <p>存在的唯一理由是让「Java 与 TypeScript 的 checksum 实现一致」这件事
 * <b>可被机器验证</b>，而不是靠人对着两段代码互相检查——那种检查在改动之后就失效了。
 *
 * <p>用法：
 * <pre>
 *   java -cp ... com.game.tools.BattleDumpMain &lt;输出目录&gt;
 * </pre>
 * 输出 {@code battle-report.json}，随后用 {@code tools/verify-checksum.mjs} 对拍。
 */
public final class BattleDumpMain {

    private BattleDumpMain() {
    }

    public static void main(String[] args) throws IOException {
        Path outDir = Path.of(args.length > 0 ? args[0] : "../build");
        Path configDir = Path.of(args.length > 1 ? args[1] : "../../shared-config");
        Files.createDirectories(outDir);

        // 技能 / buff 规格从**真实配置**来，而不是硬编码：
        // 硬编码的那份只覆盖了几个 id，配置改了（新增技能、改系数、配平防御）
        // 对拍样例完全感知不到——那样跨语言对拍就只在验证"两端实现一致"，
        // 验证不了"当前配置下两端确实算出同一个数"。
        com.game.config.SharedConfig cfg = new com.game.config.ConfigLoader().load(configDir);
        BattleDumpMain.cfg = cfg;
        Map<Integer, SkillSpec> skills = assembleSkills(cfg);
        Map<Integer, BuffSpec> buffs = assembleBuffs(cfg);

        ObjectMapper mapper = JsonMapper.builder().build();
        List<Map<String, Object>> reports = new ArrayList<>();

        for (int scenario = 0; scenario < 5; scenario++) {
            reports.add(dumpOne(mapper, scenario));
        }
        // 技能场景必须单独覆盖：纯普攻样例跑绿，证明不了 SKILL_CAST / HEAL /
        // BUFF_ADD 这些新事件在两端算出来一样——checksum 只在事件流上有意义。
        for (int scenario = 0; scenario < SKILL_SCENARIOS; scenario++) {
            reports.add(dumpSkill(mapper, scenario, skills, buffs));
        }

        Path out = outDir.resolve("battle-report.json");
        Files.writeString(out, mapper.writerWithDefaultPrettyPrinter()
                .writeValueAsString(Map.of("reports", reports)));
        System.out.println("已写出对拍样例: " + out.toAbsolutePath()
                + "（纯普攻 5 场 + 技能 " + SKILL_SCENARIOS + " 场，"
                + "技能 " + skills.size() + " 条 / buff " + buffs.size() + " 条取自 " + configDir + "）");
    }

    private static final int SKILL_SCENARIOS = 4;

    private static Map<String, Object> dumpSkill(ObjectMapper mapper, int scenario,
                                                Map<Integer, SkillSpec> skills,
                                                Map<Integer, BuffSpec> buffs) {
        BattleInput input = buildSkillInput(scenario, skills, buffs);
        BattleResult result = BattleEngine.simulate(input, BattleTuning.defaultTuning());

        Map<String, Object> root = new LinkedHashMap<>();
        root.put("battleId", result.battleId);
        root.put("seed", String.valueOf(result.seed));
        root.put("configVersion", result.configVersion);
        root.put("result", result.outcome.name());
        root.put("rounds", result.rounds);
        root.put("durationMs", result.durationMs);
        root.put("checksum", Checksum.hex(result.checksum));

        List<Map<String, Object>> events = new ArrayList<>(result.events.size());
        for (BattleEvent e : result.events) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("t", e.t());
            row.put("type", e.type().name());
            row.putAll(e.fields());
            events.add(row);
        }
        root.put("events", events);
        return root;
    }

    /**
     * 技能场景：覆盖主动技伤害、被动 BATTLE_START 上 buff、治疗、破防与条件加伤。
     *
     * <p><b>单位属性取自真实 role.json</b>：这样物法防配平、成长曲线、
     * 职业伤害类型都会体现在对拍 checksum 里。硬编码属性的话，
     * 配置改了 checksum 纹丝不动，对拍就只在验证"两端实现一致"，
     * 验证不了"当前配置下两端算出的确实是同一个数"。
     */
    private static BattleInput buildSkillInput(int scenario, Map<Integer, SkillSpec> skills,
                                               Map<Integer, BuffSpec> buffs) {
        List<UnitDef> units = new ArrayList<>();
        long seed = DeterministicRandom.deriveSeed(20261014L, 100 + scenario);

        // 玩家方：护卫 10001（物厚法薄）、武将 10003、谋士 10004
        units.add(fromRole(cfg, 1, 0, 10001, 10001, new int[] {20001}));
        units.add(fromRole(cfg, 1, 1, 10003, 10003, new int[] {20005, 20103}));
        units.add(fromRole(cfg, 1, 2, 10004, 10004, new int[] {20010}));

        // 敌方用另外三张真实卡（role.json 里没有 2xxxx 的 id，
        // 所以属性取自真实卡、cardId 另给 20001/20002/20003，只为让战报看得出敌我）。
        units.add(fromRole(cfg, 2, 0, 10006, 20001, new int[] {20003}));
        units.add(fromRole(cfg, 2, 1, 10007, 20002, new int[] {20102}));
        units.add(fromRole(cfg, 2, 2, 10008, 20003, new int[] {20121}));

        // 每个 scenario 微调一点血量，让四场不会完全同一条事件流。
        for (int i = 0; i < units.size(); i++) {
            UnitDef u = units.get(i);
            units.set(i, UnitDef.builder()
                    .side(u.side).slot(u.slot).cardId(u.cardId)
                    .maxHp(u.maxHp + scenario * (i + 1) * 100L)
                    .atk(u.atk).pdef(u.pdef).mdef(u.mdef).spd(u.spd)
                    .crit(u.crit).critDmg(u.critDmg).atkCoef(u.atkCoef)
                    .damageType(u.damageType).skillIds(u.skillIds)
                    .build());
        }

        return new BattleInput("BR_SKILL_" + scenario, seed, "0.2.0", 30, units, skills, buffs);
    }

    /** 按 roleId 从真实配置构造单位。找不到就报错，不静默用默认值。 */
    private static UnitDef fromRole(com.game.config.SharedConfig cfg, int side, int slot,
                                    int roleId, int cardId, int[] skillIds) {
        com.game.config.RoleDef r = cfg.requireRole(roleId);
        com.game.config.RoleDef.Stats s = r.statsAt(1);
        return UnitDef.builder()
                .side(side).slot(slot).cardId(cardId)
                .maxHp(s.hp()).atk(s.atk()).pdef(s.pdef()).mdef(s.mdef()).spd(s.spd())
                .crit(1500).critDmg(5000).atkCoef(10000)
                .damageType(r.defaultDamageType())
                .skillIds(skillIds)
                .build();
    }

    /** 从真实配置装配 buff 表（全部，不挑子集）。 */
    private static Map<Integer, BuffSpec> assembleBuffs(com.game.config.SharedConfig cfg) {
        Map<Integer, BuffSpec> m = new LinkedHashMap<>();
        for (com.game.config.BuffDef d : cfg.buffs().values()) {
            m.put(d.id(), new BuffSpec(
                    d.id(),
                    "BUFF".equals(d.type()) ? BuffSpec.T_BUFF : BuffSpec.T_DEBUFF,
                    d.attr(), d.value(), d.rounds(), d.stackable(), d.dispelable()));
        }
        return m;
    }

    /** 从真实配置装配技能表（全部）。 */
    private static Map<Integer, SkillSpec> assembleSkills(com.game.config.SharedConfig cfg) {
        Map<Integer, SkillSpec> m = new LinkedHashMap<>();
        for (com.game.config.SkillDef d : cfg.skills().values()) {
            com.game.config.SkillDef.Trigger t = d.trigger();
            List<SkillSpec.EffectSpec> effects = new ArrayList<>();
            for (com.game.config.SkillDef.Effect e : d.effects()) {
                effects.add(new SkillSpec.EffectSpec(
                        e.type(), e.attr(), e.coef(), e.crit(), e.variance(),
                        e.buffId(), e.target(), e.rounds(), e.value(),
                        e.penDefPct(), e.cond(), e.condCoefBonus()));
            }
            int pct = t.pct() == null ? -1 : (int) (t.pct() * SkillSpec.SCALE / 100L);
            m.put(d.id(), new SkillSpec(
                    d.id(), t.on(), pct,
                    t.limitPerBattle() == null ? -1 : t.limitPerBattle(),
                    d.cooldown(), d.priority(), d.damageType(), d.targetType(), effects));
        }
        return m;
    }

    /** 由 main 写入的全局配置，供 buildSkillInput 使用。 */
    private static com.game.config.SharedConfig cfg;


    private static SkillSpec.EffectSpec damage(long coef, String attr, boolean crit,
                                                long variance, long penDefPct) {
        return new SkillSpec.EffectSpec(SkillSpec.E_DAMAGE, attr, coef, crit, variance,
                0, null, 0, 0L, penDefPct, null, 0L);
    }

    private static SkillSpec.EffectSpec buff(int buffId, String target, int rounds) {
        return new SkillSpec.EffectSpec(SkillSpec.E_BUFF, null, 0L, false, 0L,
                buffId, target, rounds, 0L, 0L, null, 0L);
    }

    private static Map<String, Object> dumpOne(ObjectMapper mapper, int scenario) {
        BattleInput input = buildInput(scenario);
        BattleResult result = BattleEngine.simulate(input, BattleTuning.defaultTuning());

        Map<String, Object> root = new LinkedHashMap<>();
        root.put("battleId", result.battleId);
        root.put("seed", String.valueOf(result.seed));
        root.put("configVersion", result.configVersion);
        root.put("result", result.outcome.name());
        root.put("rounds", result.rounds);
        root.put("durationMs", result.durationMs);
        // 必须是字符串：Java long 超出 JS 安全整数范围，当 JSON number 下发会被截断。
        root.put("checksum", Checksum.hex(result.checksum));

        List<Map<String, Object>> events = new ArrayList<>(result.events.size());
        for (BattleEvent e : result.events) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("t", e.t());
            row.put("type", e.type().name());
            row.putAll(e.fields());
            events.add(row);
        }
        root.put("events", events);
        return root;
    }

    /** 固定阵容：两边属性刻意不对称，覆盖「目标多/目标少」「有暴击/无暴击」等分支。 */
    private static BattleInput buildInput(int scenario) {
        List<UnitDef> units = new ArrayList<>();
        long seed = DeterministicRandom.deriveSeed(20261014L, scenario);

        units.add(UnitDef.builder().side(1).slot(0).cardId(10001)
                .maxHp(18600 + scenario * 1000L).atk(2400).pdef(1300).mdef(1300).spd(100)
                .crit(1500).critDmg(5000).build());
        units.add(UnitDef.builder().side(1).slot(1).cardId(10003)
                .maxHp(14200).atk(3200).pdef(950).mdef(950).spd(125)
                .crit(2500).critDmg(6000).build());
        units.add(UnitDef.builder().side(1).slot(2).cardId(10004)
                .maxHp(12800).atk(2700).pdef(850).mdef(850).spd(110)
                .crit(1000).critDmg(5000).build());

        units.add(UnitDef.builder().side(2).slot(0).cardId(20001)
                .maxHp(15000 + scenario * 700L).atk(2100).pdef(1100).mdef(1100).spd(95)
                .crit(1200).critDmg(5000).build());
        units.add(UnitDef.builder().side(2).slot(1).cardId(20002)
                .maxHp(13500).atk(2500).pdef(950).mdef(950).spd(115)
                .crit(2000).critDmg(5500).build());
        units.add(UnitDef.builder().side(2).slot(2).cardId(20003)
                .maxHp(11000).atk(2900).pdef(800).mdef(800).spd(130)
                .crit(3000).critDmg(6000).build());

        return new BattleInput("BR_DUMP_" + scenario, seed, "0.2.0", 30, units);
    }
}
