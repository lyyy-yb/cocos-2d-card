package com.game.tools;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.game.config.BattleSpecAssembler;
import com.game.config.ConfigLoader;
import com.game.config.RoleDef;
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
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 波 1 新战斗模式的真实战报样例生成器（2a-wave1 / C-5）。
 *
 * <p>产出给实验室（lab）当回放 / checksum / parity runner 的样例：
 * 日常副本（modeId=2）、试炼塔（modeId=5）、世界 Boss（modeId=6，伤害排名）各一场。
 *
 * <p><b>这些是引擎真跑出来的战报</b>（engine=true、synthetic=false）：
 * 单位属性取自 role.json + 成长曲线，技能与 buff 走真实配置，
 * 事件流与 checksum 由 sim-core 真跑一遍产出——
 * 和 v2 扩展样例那种「按契约手写的合成战报」不是一回事。
 *
 * <p><b>为什么不改 lab 侧的生成脚本与索引文件</b>：实验室的录制归 WorkBuddy。
 * 本工具只往 lab/fixtures/battle/ 新增 fixture 与一份同目录的
 * Markdown 索引（.md 不会被 runner 的 .json 通配吃掉）。
 *
 * <p>用法：
 * <pre>
 *   mvn -q -pl tools exec:java \
 *       -Dexec.mainClass=com.game.tools.Wave1FixtureMain \
 *       -Dexec.args="&lt;仓库根&gt; &lt;输出目录&gt;"
 * </pre>
 */
public final class Wave1FixtureMain {

    /** 模式 id：与 com.game.wave1.Wave1Mode 一致（这里不引 game-server 的类）。 */
    private static final int MODE_DUNGEON_EXP = 2;
    private static final int MODE_TOWER = 5;
    private static final int MODE_WORLD_BOSS = 6;

    private Wave1FixtureMain() {
    }

    /** 一个样例场景。 */
    private static final class Sample {
        final String name;
        final String title;
        final int modeId;
        final String winRule;
        final int maxRounds;
        final List<Integer> playerRoles;
        final int playerLevel;
        final List<Integer> enemyRoles;
        final int enemyLevel;
        final String covers;

        Sample(String name, String title, int modeId, String winRule, int maxRounds,
               List<Integer> playerRoles, int playerLevel,
               List<Integer> enemyRoles, int enemyLevel, String covers) {
            this.name = name;
            this.title = title;
            this.modeId = modeId;
            this.winRule = winRule;
            this.maxRounds = maxRounds;
            this.playerRoles = playerRoles;
            this.playerLevel = playerLevel;
            this.enemyRoles = enemyRoles;
            this.enemyLevel = enemyLevel;
            this.covers = covers;
        }
    }

    public static void main(String[] args) throws Exception {
        String repoRoot = args.length > 0 ? args[0] : "../..";
        String outDir = args.length > 1 ? args[1] : repoRoot + "/lab/fixtures/battle";

        SharedConfig cfg = new ConfigLoader().load(Path.of(repoRoot, "shared-config"));
        BattleSpecAssembler assembler = new BattleSpecAssembler(cfg);
        Map<Integer, SkillSpec> skills = new LinkedHashMap<>(assembler.assemble());
        Map<Integer, BuffSpec> buffs = assembler.assembleBuffs();
        BattleTuning tuning = assembler.battleTuning();

        List<Sample> samples = List.of(
                new Sample("wave1-dungeon-exp-v2",
                        "日常副本（经验）：modeId=2 的全灭规则战斗",
                        MODE_DUNGEON_EXP, BattleMode.WIN_ANNIHILATE, 30,
                        List.of(10001, 10002, 10003), 5,
                        List.of(80001), 8,
                        "副本模式的战斗模式 id 与全灭胜负规则"),
                new Sample("wave1-tower-v2",
                        "试炼塔：modeId=5 的爬塔战斗（多方敌人）",
                        MODE_TOWER, BattleMode.WIN_ANNIHILATE, 30,
                        List.of(10001, 10002, 10003), 8,
                        List.of(80001, 80002, 80003), 12,
                        "试炼塔模式的战斗模式 id 与多敌布局"),
                new Sample("wave1-world-boss-v2",
                        "世界 Boss：modeId=6 伤害排名（不打输赢只打伤害）",
                        MODE_WORLD_BOSS, BattleMode.WIN_DAMAGE_RANK, 30,
                        List.of(10001, 10002, 10003), 20,
                        List.of(10008), 20,
                        "世界 Boss 的伤害排名胜负规则：战报要能反映打了多少伤害"));

        ObjectMapper mapper = JsonMapper.builder().build();
        Path out = Path.of(outDir);
        Files.createDirectories(out);

        List<String> written = new ArrayList<>();
        for (Sample s : samples) {
            List<UnitDef> units = units(cfg, s);
            BattleMode mode = new BattleMode(s.modeId, s.maxRounds, s.playerRoles.size(),
                    s.enemyRoles.size(), false, false, false,
                    s.winRule, true, 0L, 0, 0L, List.of(), List.of());
            long seed = DeterministicRandom.deriveSeed(20261129L, s.name.hashCode());
            BattleInput input = new BattleInput("BR_" + s.name.toUpperCase().replace('-', '_'),
                    seed, cfg.configVersion(), s.maxRounds, units, skills, buffs, mode);
            BattleResult result = BattleEngine.simulate(input, tuning);

            Map<String, Object> root = new LinkedHashMap<>();
            root.put("name", s.name);
            root.put("version", "v2");
            root.put("title", s.title);
            root.put("covers", s.covers);
            // 引擎真跑：不是按契约手写的合成战报，实验室据此区分两类样例。
            root.put("engine", true);
            root.put("synthetic", false);
            root.put("battleMode", s.modeId);
            root.put("winRule", s.winRule);
            root.put("source", "serve/tools/src/main/java/com/game/tools/Wave1FixtureMain.java（真实引擎生成）");
            root.put("battleId", result.battleId);
            root.put("seed", String.valueOf(result.seed));
            root.put("configVersion", result.configVersion);
            root.put("result", result.outcome.name());
            root.put("rounds", result.rounds);
            root.put("durationMs", result.durationMs);
            root.put("checksum", Checksum.hex(result.checksum));
            root.put("units", unitsOf(units));
            List<Map<String, Object>> events = new ArrayList<>();
            for (BattleEvent e : result.events) {
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("t", e.t());
                row.put("type", e.type().name());
                row.putAll(e.fields());
                events.add(row);
            }
            root.put("events", events);
            // 伤害排名模式下，伤害是结算口径，必须落在样例里（服务端从事件流统计）。
            root.put("damageDealt", damageOf(events, "p"));

            Path file = out.resolve(s.name + ".json");
            Files.writeString(file, mapper.writerWithDefaultPrettyPrinter()
                    .writeValueAsString(root) + "\n", StandardCharsets.UTF_8);
            written.add(s.name + ".json");
            System.out.println("[波 1 样例] " + s.name + " mode=" + s.modeId
                    + " rule=" + s.winRule + " result=" + result.outcome
                    + " rounds=" + result.rounds + " checksum=" + Checksum.hex(result.checksum));
        }

        writeIndex(out);
        System.out.println("[波 1 样例][OK] 已写出 " + written.size() + " 场到 " + out.toAbsolutePath());
    }

    /**
     * 按配置造单位：属性取 role.json + 成长曲线，暴击走 const，伤害类型走 role。
     *
     * <p>这样造出来的单位和服务端 LineupService 造的是同一套数字，
     * 样例里的伤害与真实对局可比。
     */
    private static List<UnitDef> units(SharedConfig cfg, Sample s) {
        List<UnitDef> out = new ArrayList<>();
        long scale = cfg.requireConst("battle.scale");
        long crit = cfg.requireConst("battle.base_crit");
        long critDmg = cfg.requireConst("battle.base_crit_dmg");

        int slot = 0;
        for (int roleId : s.playerRoles) {
            RoleDef role = cfg.requireRole(roleId);
            RoleDef.Stats st = cfg.statsAt(role, s.playerLevel);
            out.add(UnitDef.builder().side(1).slot(slot).cardId(roleId)
                    .maxHp(st.hp()).atk(st.atk()).pdef(st.pdef()).mdef(st.mdef()).spd(st.spd())
                    .crit(crit).critDmg(critDmg).atkCoef(scale)
                    .damageType(typeOf(role))
                    .skillIds(toIntArray(role.skills())).build());
            slot++;
        }

        slot = 0;
        for (int roleId : s.enemyRoles) {
            RoleDef role = cfg.requireRole(roleId);
            RoleDef.Stats st = cfg.statsAt(role, s.enemyLevel);
            out.add(UnitDef.builder().side(2).slot(slot).cardId(roleId)
                    .maxHp(st.hp()).atk(st.atk()).pdef(st.pdef()).mdef(st.mdef()).spd(st.spd())
                    .crit(crit).critDmg(critDmg).atkCoef(scale)
                    .damageType(typeOf(role))
                    .skillIds(toIntArray(role.skills())).build());
            slot++;
        }
        return out;
    }

    /** 配置里的技能列表是 List，引擎要 int[]——转换只留这一份。 */
    private static int[] toIntArray(List<Integer> values) {
        int[] out = new int[values.size()];
        for (int i = 0; i < out.length; i++) {
            out[i] = values.get(i);
        }
        return out;
    }

    private static String typeOf(RoleDef role) {
        String t = role.defaultDamageType();
        return "MAGIC".equals(t)
                ? UnitDef.Builder.DamageType.MAGIC
                : UnitDef.Builder.DamageType.PHYSICAL;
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

    /** 从事件流里统计某一方造成的伤害（与服务端口径一致：只认 DAMAGE 事件）。 */
    private static long damageOf(List<Map<String, Object>> events, String sidePrefix) {
        long sum = 0;
        for (Map<String, Object> e : events) {
            if (!"DAMAGE".equals(e.get("type"))) {
                continue;
            }
            Object src = e.get("src");
            if (src == null || !String.valueOf(src).startsWith(sidePrefix)) {
                continue;
            }
            Object v = e.get("value");
            if (v instanceof Number n) {
                sum += n.longValue();
            }
        }
        return sum;
    }

    /** 索引：同目录 Markdown（.md 不会被 runner 的 .json 通配吃掉）。 */
    private static void writeIndex(Path out) throws Exception {
        StringBuilder sb = new StringBuilder();
        sb.append("# 波 1 新战斗模式战报样例\n\n");
        sb.append("> 生成器：`serve/tools/src/main/java/com/game/tools/Wave1FixtureMain.java`\n");
        sb.append("> 这些是**真实引擎跑出来的战报**（engine=true、synthetic=false），");
        sb.append("不是按契约手写的合成战报——单位属性取 role.json + 成长曲线，");
        sb.append("技能与 buff 走真实配置，事件流与 checksum 由 sim-core 真跑一遍产出。\n\n");
        sb.append("| 样例 | 玩法 | 模式 id | 胜负规则 | 覆盖点 |\n");
        sb.append("|---|---|---|---|---|\n");
        sb.append("| `wave1-dungeon-exp-v2.json` | 日常副本（经验） | 2 | ANNIHILATE | 副本模式的战斗模式 id |\n");
        sb.append("| `wave1-tower-v2.json` | 试炼塔 | 5 | ANNIHILATE | 塔的多敌布局与模式 id |\n");
        sb.append("| `wave1-world-boss-v2.json` | 世界 Boss | 6 | DAMAGE_RANK | 伤害排名：战报要能反映打了多少伤害 |\n\n");
        sb.append("> 实验室的 checksum runner 会用客户端 `BattleChecksum.ts` 重算校验和比对；");
        sb.append("replay runner 对 `version === \"v2\"` 的样例按 v1 动态事件播放。\n\n");
        sb.append("## 边界\n\n");
        sb.append("1. 本次只**新增** fixture 与本索引，");
        sb.append("不改 lab 侧的生成脚本与索引文件（实验室录制归 WorkBuddy）。\n");
        sb.append("2. 样例用的敌方角色与等级取 provisional 配置；");
        sb.append("内容线补完数值表后，重跑本工具即可刷新样例。\n");
        sb.append("3. `wave1-world-boss-v2.json` 的 `damageDealt` 字段是服务端结算口径的对照值：");
        sb.append("服务端从事件流累加 DAMAGE 事件得到伤害，两者必须一致。\n");
        Files.writeString(out.resolve("wave1-samples.md"), sb.toString(), StandardCharsets.UTF_8);
    }
}