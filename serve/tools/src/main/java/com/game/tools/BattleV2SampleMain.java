package com.game.tools;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.game.config.BattleSpecAssembler;
import com.game.config.ConfigLoader;
import com.game.config.SharedConfig;
import com.game.sim.BattleEngine;
import com.game.sim.BattleEvent;
import com.game.sim.BattleInput;
import com.game.sim.BattleMode;
import com.game.sim.BattleResult;
import com.game.sim.BattleTuning;
import com.game.sim.BuffSpec;
import com.game.sim.Checksum;
import com.game.sim.DeterministicRandom;
import com.game.sim.SkillSpec;
import com.game.sim.UnitDef;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * v2 扩展事件战报样例生成器（1f-battle-close / W3-2）。
 *
 * <p>产出给实验室（lab）当回放 / checksum / 性能 runner 的样例：
 * 护盾、能量、行动条推移、位置交换、buff 叠层，每样至少一场。
 *
 * <p><b>为什么不直接用 BattleDumpMain</b>：那个工具产的是 v1 口径的样例
 * （普攻 + 老技能），跑不到 v2 的新分支——护盾吸收、能量条、行动条推移、
 * 位置交换、buff 叠层这五条链路，一行都没被 v1 样例覆盖到。
 *
 * <p><b>产物落在 lab/fixtures/battle/ 与 v1 样例平铺</b>：实验室的
 * checksum runner 会把该目录下所有 .json 当 fixture 逐个用客户端
 * BattleChecksum.ts 重算校验和，replay runner 也内置了
 * {@code version === 'v2'} 分支——v2 样例平铺进去才真的被实验室验到。
 * 本工具因此<b>不改</b> lab 侧的生成脚本与索引文件，只新增 fixture 与
 * 一份同目录的 Markdown 索引（.md 不会被 runner 的 .json 通配吃掉）。
 *
 * <p>用法：
 * <pre>
 *   mvn -q -pl tools exec:java \
 *       -Dexec.mainClass=com.game.tools.BattleV2SampleMain \
 *       -Dexec.args="&lt;仓库根&gt; &lt;输出目录&gt;"
 * </pre>
 */
public final class BattleV2SampleMain {

    // ------------------------------------------------------- 配置里的 v2 技能

    /**
     * 护盾技能（配置里没配 buffId，真跑会抛 IllegalArgumentException）。
     * 这里只登记它的存在用于缺口说明，<b>不</b>用来生成样例。
     */
    private static final int SKILL_SHIELD_MISCONFIGURED = 21001;
    /** 能量技能（真实配置，可用）。 */
    private static final int SKILL_ENERGY = 21002;
    /** 位置交换（真实配置，可用）。 */
    private static final int SKILL_SWAP = 21003;
    /** 行动条推移（真实配置，可用）。 */
    private static final int SKILL_PUSH_BAR = 21004;

    /** 可叠 buff：531（stackable=true / maxStacks=5 / refreshPolicy=MAX）。 */
    private static final int BUFF_STACKABLE = 531;
    /** 护盾来源 buff：借 524（结界，BUFF 态）承载护盾。 */
    private static final int BUFF_SHIELD_SOURCE = 524;

    /**
     * 合成技能 id：配置里没有等价物。
     *
     * <p><b>为什么要合成</b>：配置里可叠的 buff 是 531 / 536 / 537，
     * 但<b>没有任何一条技能应用它们</b>（查 shared-config/skill.json 全表，
     * 37 处 buffId 引用里没有它们）。也就是说叠层机制在真实对局里从来没被触发过。
     * 这个样例用合成技能把那条链路跑出来，同时把「配置缺口」记进样例元数据，
     * 交给内容线补一条真技能。
     */
    private static final int SKILL_SYNTH_STACK = 29090;

    /**
     * 合成护盾技能 id。
     *
     * <p><b>为什么不用配置里的 21001</b>：那条技能是 SHIELD 效果但<b>没配 buffId</b>，
     * 而引擎要求 SHIELD 必须挂一个来源 buff（护盾随它到期清零，没有 buff 就没有到期这件事）。
     * 真跑到那条技能会直接抛 IllegalArgumentException。
     *
     * <p>所以样例用合成技能 + 借 524（结界）承载护盾，
     * 并把「配置缺一条专门的护盾来源 buff」记进样例元数据，交给内容线补。
     */
    private static final int SKILL_SYNTH_SHIELD = 29091;

    /** 样例里我方单位的最大生命（护盾样例用它判断「没掉血」）。 */
    private static final long PLAYER_MAX_HP = 40000L;
    /** 样例里我方单位的 id（护盾样例断言用）。 */
    private static final String PLAYER_UNIT_ID = "p0";

    /** 样例每场跑几回合。 */
    private static final int MAX_ROUNDS = 8;

    /**
     * 一条机制断言：某个事件类型 + 某个字段必须出现。
     *
     * <p>「事件出现了」不等于「机制跑到了」——护盾那条要额外确认
     * <b>被击中却没掉血</b>，否则可能只是挂了个盾而没发生吸收。
     */
    private static final class Expect {
        /** 事件类型名。 */
        final String event;
        /** 该事件必须带的字段名。 */
        final String field;
        /** 只看这个目标的事件（null = 不限）。 */
        final String dst;
        /** 该目标在这条事件里必须没掉血（护盾全吸收）。 */
        final boolean noHpLoss;
        /** 断言意图（报错时给人看的）。 */
        final String why;

        Expect(String event, String field, String dst, boolean noHpLoss, String why) {
            this.event = event;
            this.field = field;
            this.dst = dst;
            this.noHpLoss = noHpLoss;
            this.why = why;
        }
    }

    /** 一个样例。 */
    private static final class Sample {
        final String name;
        final String title;
        /** 覆盖的 v2 机制（写进 fixture 的 mechanism 字段）。 */
        final String mechanism;
        final List<Expect> expects;
        final List<UnitDef> units;
        final Map<Integer, SkillSpec> extraSkills;
        final boolean allowEnergy;

        Sample(String name, String title, String mechanism, List<Expect> expects,
               List<UnitDef> units, Map<Integer, SkillSpec> extraSkills, boolean allowEnergy) {
            this.name = name;
            this.title = title;
            this.mechanism = mechanism;
            this.expects = expects;
            this.units = units;
            this.extraSkills = extraSkills;
            this.allowEnergy = allowEnergy;
        }
    }

    private BattleV2SampleMain() {
    }

    public static void main(String[] args) throws Exception {
        String repoRoot = args.length > 0 ? args[0] : "../..";
        String outDir = args.length > 1 ? args[1] : repoRoot + "/lab/fixtures/battle";

        SharedConfig cfg = new ConfigLoader().load(Path.of(repoRoot, "shared-config"));
        BattleSpecAssembler assembler = new BattleSpecAssembler(cfg);
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>(assembler.assemble());
        Map<Integer, BuffSpec> buffs = assembler.assembleBuffs();
        BattleTuning tuning = assembler.battleTuning();

        // 合成技能：叠层与护盾两条链路在真实配置里没有可用技能（见 gaps）。
        Map<Integer, SkillSpec> synthShield = Map.of(
                SKILL_SYNTH_SHIELD, new SkillSpec(SKILL_SYNTH_SHIELD, SkillSpec.ON_TURN_READY,
                        -1, -1, 0, 100, "PHYSICAL", SkillSpec.T_SELF,
                        List.of(new SkillSpec.EffectSpec(SkillSpec.E_SHIELD, SkillSpec.A_ATTACK,
                                8000L, false, 0L, BUFF_SHIELD_SOURCE, SkillSpec.T_SELF,
                                3, 0L, 0L, null, 0L))));
        Map<Integer, SkillSpec> synthStack = Map.of(
                SKILL_SYNTH_STACK, new SkillSpec(SKILL_SYNTH_STACK, SkillSpec.ON_TURN_READY,
                        -1, -1, 0, 100, "PHYSICAL", SkillSpec.T_SELF,
                        List.of(new SkillSpec.EffectSpec(SkillSpec.E_ADD_BUFF, null,
                                0L, false, 0L, BUFF_STACKABLE, SkillSpec.T_SELF,
                                3, 0L, 0L, null, 0L))));

        List<Sample> samples = List.of(
                new Sample("v2-shield",
                        "护盾：挂盾并吸收伤害（合成技能；配置里的 21001 缺 buffId）",
                        "SHIELD",
                        List.of(
                                new Expect("BUFF_ADD", "shield", null, false,
                                        "挂盾事件必须带 shield 字段（护盾值）"),
                                new Expect("DAMAGE", "hpAfter", PLAYER_UNIT_ID, true,
                                        "挂盾单位被击中却没掉血 = 伤害被护盾吸收")),
                        units(SKILL_SYNTH_SHIELD), synthShield, false),
                new Sample("v2-energy",
                        "能量：能量条增减（真实技能 21002）",
                        "ENERGY",
                        List.of(
                                new Expect("ENERGY_CHANGE", "energy", null, false,
                                        "能量变化事件必须带 energy 字段")),
                        units(SKILL_ENERGY), Map.of(), true),
                new Sample("v2-push-bar",
                        "行动条：推移行动条（真实技能 21004）",
                        "PUSH_BAR",
                        List.of(
                                new Expect("POSITION_SHIFT", "barBefore", null, false,
                                        "行动条推移事件必须带 barBefore 字段")),
                        units(SKILL_PUSH_BAR), Map.of(), false),
                new Sample("v2-swap-pos",
                        "位置：交换站位（真实技能 21003）",
                        "SWAP_POS",
                        List.of(
                                new Expect("POSITION_SHIFT", "swappedWith", null, false,
                                        "位置交换事件必须带 swappedWith 字段")),
                        units(SKILL_SWAP), Map.of(), false),
                new Sample("v2-buff-stack",
                        "叠层：可叠 buff 层数上涨（合成技能；配置里可叠 buff 无人应用）",
                        "ADD_BUFF_STACK",
                        List.of(
                                new Expect("BUFF_ADD", "stacks", null, false,
                                        "叠层事件必须带 stacks 字段（层数 > 1）")),
                        units(SKILL_SYNTH_STACK), synthStack, false));

        ObjectMapper mapper = JsonMapper.builder().build();
        Path out = Path.of(outDir);
        Files.createDirectories(out);

        List<String> written = new ArrayList<>();
        for (Sample s : samples) {
            Map<Integer, SkillSpec> all = new LinkedHashMap<>(skills);
            all.putAll(s.extraSkills);

            BattleMode mode = new BattleMode(1, MAX_ROUNDS, 6, 6, false, s.allowEnergy, false,
                    BattleMode.WIN_ANNIHILATE, true, 0L, 0, 0L, List.of(), List.of());
            long seed = DeterministicRandom.deriveSeed(20261128L, s.name.hashCode());
            BattleInput input = new BattleInput("BR_" + s.name.toUpperCase().replace('-', '_'),
                    seed, cfg.configVersion(), MAX_ROUNDS, s.units, all, buffs, mode);
            BattleResult result = BattleEngine.simulate(input, tuning);

            verify(result, s);

            Map<String, Object> root = new LinkedHashMap<>();
            root.put("name", s.name);
            root.put("version", "v2");
            root.put("title", s.title);
            root.put("mechanism", s.mechanism);
            root.put("source", "serve/tools/src/main/java/com/game/tools/BattleV2SampleMain.java");
            root.put("battleId", result.battleId);
            root.put("seed", String.valueOf(result.seed));
            root.put("configVersion", result.configVersion);
            root.put("result", result.outcome.name());
            root.put("rounds", result.rounds);
            root.put("durationMs", result.durationMs);
            root.put("checksum", Checksum.hex(result.checksum));
            root.put("units", unitsOf(s.units));
            List<Map<String, Object>> events = new ArrayList<>();
            for (BattleEvent e : result.events) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("t", e.t());
                row.put("type", e.type().name());
                row.putAll(e.fields());
                events.add(row);
            }
            root.put("events", events);

            Path file = out.resolve(s.name + ".json");
            Files.writeString(file, mapper.writerWithDefaultPrettyPrinter()
                    .writeValueAsString(root) + "\n", StandardCharsets.UTF_8);
            written.add(s.name + ".json");
        }

        writeIndex(out, written);

        System.out.println("[v2 样例][OK] 已写出 " + written.size() + " 场到 "
                + out.toAbsolutePath());
        for (String w : written) {
            System.out.println("         " + w);
        }
    }

    /**
     * 机制断言：样例必须真的覆盖到目标机制，覆盖不到就等于没产出。
     *
     * <p>失败时把实际见过的事件类型与字段全列出来——不列的话，
     * 「没出现预期事件」这句话本身不告诉人差在哪。
     */
    private static void verify(BattleResult r, Sample s) {
        List<String> seen = new ArrayList<>();
        for (BattleEvent e : r.events) {
            seen.add(e.type().name() + e.fields().keySet());
        }
        for (Expect x : s.expects) {
            boolean hit = false;
            for (BattleEvent e : r.events) {
                if (!e.type().name().equals(x.event)) {
                    continue;
                }
                if (x.dst != null && !x.dst.equals(String.valueOf(e.fields().get("dst")))) {
                    continue;
                }
                if (!e.fields().containsKey(x.field)) {
                    continue;
                }
                if (x.noHpLoss) {
                    Object hp = e.fields().get("hpAfter");
                    if (!(hp instanceof Long) || ((Long) hp).longValue() != PLAYER_MAX_HP) {
                        continue;
                    }
                }
                hit = true;
                break;
            }
            if (!hit) {
                throw new IllegalStateException("样例 " + s.name + " 没覆盖到目标机制："
                        + x.why + "（找 " + x.event + " 事件上的 " + x.field + " 字段）"
                        + "——这条链路没被触发，样例等于没产出。实际事件：" + seen);
            }
        }
    }

    /** 同目录索引（Markdown，不进 runner 的 .json 通配）。 */
    private static void writeIndex(Path out, List<String> written) throws IOException {
        StringBuilder sb = new StringBuilder();
        sb.append("# v2 扩展事件战报样例（索引）\n\n");
        sb.append("本目录下的 @@v2-*.json@@ 是 v2 战斗内核的扩展事件样例，")
                .append("由 @@serve/tools/src/main/java/com/game/tools/BattleV2SampleMain.java@@ 生成。\n\n");
        sb.append("生成命令（PowerShell 下 @@-Dexec.args@@ 必须整体单引号，否则被拆成多个参数）：\n\n");
        sb.append("__FENCE__\n");
        sb.append("cd serve\n");
        sb.append("mvn -q -pl tools exec:java @@-Dexec.mainClass=com.game.tools.BattleV2SampleMain@@ ")
                .append("@@-Dexec.args=<仓库根> <仓库根>/lab/fixtures/battle@@\n");
        sb.append("__FENCE__\n\n");
        sb.append("## 样例清单\n\n");
        sb.append("| 文件 | 覆盖机制 | 关键事件 | 关键字段 |\n");
        sb.append("| --- | --- | --- | --- |\n");
        sb.append("| @@v2-shield.json@@ | SHIELD 护盾 | @@BUFF_ADD@@ | @@shield@@ |\n");
        sb.append("| @@v2-energy.json@@ | ENERGY 能量条 | @@ENERGY_CHANGE@@ | @@energy@@ |\n");
        sb.append("| @@v2-push-bar.json@@ | PUSH_BAR 行动条推移 | @@POSITION_SHIFT@@ | @@barBefore@@ |\n");
        sb.append("| @@v2-swap-pos.json@@ | SWAP_POS 位置交换 | @@POSITION_SHIFT@@ | @@swappedWith@@ |\n");
        sb.append("| @@v2-buff-stack.json@@ | ADD_BUFF 叠层 | @@BUFF_ADD@@ | @@stacks@@ |\n\n");
        sb.append("> 这些样例是 v2 口径（@@version: \"v2\"@@）。实验室的 checksum runner 会用")
                .append("客户端 @@BattleChecksum.ts@@ 重算校验和比对；replay runner 对 @@version === \"v2\"@@ ")
                .append("的样例按 v1 动态事件播放（v2 适配器尚未提供）。\n\n");
        sb.append("## 配置缺口（内容线待补）\n\n");
        sb.append("1. 技能 21001（SHIELD）没配 @@buffId@@，而引擎要求 SHIELD 必须有来源 buff")
                .append("（护盾随它到期清零）——真跑到那条技能会抛 @@IllegalArgumentException@@；")
                .append("本样例用合成技能 29091 + 借 524（结界）承载。\n");
        sb.append("2. 配置里可叠的 buff（531 / 536 / 537）没有任何技能应用，叠层链路在真实对局里从未触发；")
                .append("本样例用合成技能 29090 跑出该链路，真实技能待内容线补。\n");
        sb.append("3. 配置里没有专门的「护盾来源 buff」，建议内容线补一条（如 538 护盾）并挂到 SHIELD 技能上。\n");
        sb.append("4. 承载 v2 技能的 6 个怪物（80013~80018）没有任何关卡会刷出来，")
                .append("所以 v2 的五条新链路在真实对局里一次都没跑过。\n");
        sb.append("5. 护盾吸收的量<b>没有进战报</b>：引擎算出了 @@shieldAbsorbed@@ 但没有任何事件字段承载它，")
                .append("客户端只能看到「被打了但没掉血」，分不清是护盾吸收还是打空了。\n");
        String bt = String.valueOf((char) 96);
        String md = String.join(bt.repeat(3), String.join(bt, sb.toString().split("__FENCE__")));
        Files.writeString(out.resolve("v2-samples.md"), md, StandardCharsets.UTF_8);
    }

    /** 我方一个带技能的单位 + 敌方两个普通单位。 */
    private static List<UnitDef> units(int skillId) {
        List<UnitDef> out = new ArrayList<>();
        out.add(UnitDef.builder().side(1).slot(0).cardId(10001)
                .maxHp(PLAYER_MAX_HP).atk(2000).pdef(1000).mdef(1000).spd(100)
                .crit(1000).critDmg(5000).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .skillIds(new int[] {skillId}).build());
        out.add(UnitDef.builder().side(2).slot(0).cardId(20001)
                .maxHp(40000).atk(1500).pdef(900).mdef(900).spd(100)
                .crit(0).critDmg(5000).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .skillIds(new int[] {0}).build());
        out.add(UnitDef.builder().side(2).slot(1).cardId(20002)
                .maxHp(40000).atk(1500).pdef(900).mdef(900).spd(100)
                .crit(0).critDmg(5000).atkCoef(10000)
                .damageType(UnitDef.Builder.DamageType.PHYSICAL)
                .skillIds(new int[] {0}).build());
        return out;
    }

    /** 战报里的单位快照（与实验室既有 fixture 同形）。 */
    private static List<Map<String, Object>> unitsOf(List<UnitDef> units) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (UnitDef u : units) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("unitId", (u.side == 1 ? "p" : "e") + u.slot);
            row.put("cardId", u.cardId);
            row.put("side", u.side);
            row.put("slot", u.slot);
            row.put("isLord", u.side == 1 && u.slot == 0);
            row.put("hp", u.maxHp);
            row.put("maxHp", u.maxHp);
            row.put("atk", u.atk);
            row.put("pdef", u.pdef);
            row.put("mdef", u.mdef);
            row.put("spd", u.spd);
            row.put("camp", "ANY");
            row.put("skills", u.skillIds);
            row.put("icon", "role_" + u.cardId);
            out.add(row);
        }
        return out;
    }
}
