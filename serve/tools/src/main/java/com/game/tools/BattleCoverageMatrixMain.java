package com.game.tools;

import com.game.config.ConfigLoader;
import com.game.config.SharedConfig;
import com.game.sim.BuffSpec;
import com.game.sim.SkillSpec;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 战斗机制覆盖矩阵生成器（1a-server-battle M1 交付物）。
 *
 * <p><b>这个工具要回答的问题</b>：「设计稿里说的机制，配置里到底有没有真家伙？」
 *
 * <p>设计稿 `9 要求「每类效果至少一个真实配置用例」。但设计稿列了 10 种效果、
 * 15 种触发、22 种目标、12 种 state，加起来 59 项——靠人对着配置表数，
 * 迟早数漏；而漏掉的那一项在代码里通常是「实现了但没人用」，
 * 既不会被单测覆盖（没人构造用例），也不会在运行时暴露（没人配它）。
 * 这种「实现了但从未被真正跑过」的代码是纯负债：它看起来在工作。
 *
 * <p>所以这里从<b>真实配置</b>反查覆盖情况，出一张表。
 *
 * <pre>
 *   mvn -q -pl tools exec:java \
 *       -Dexec.mainClass=com.game.tools.BattleCoverageMatrixMain \
 *       -Dexec.args="&lt;shared-config 目录&gt; [输出 markdown 路径]"
 * </pre>
 */
public final class BattleCoverageMatrixMain {

    private BattleCoverageMatrixMain() {
    }

    public static void main(String[] args) throws IOException {
        String configDir = args.length > 0 ? args[0] : "../../shared-config";
        String outPath = args.length > 1 ? args[1] : "build/battle-coverage-matrix.md";

        SharedConfig cfg = new ConfigLoader().load(Path.of(configDir));

        Map<String, List<Integer>> effects = new LinkedHashMap<>();
        for (String t : SkillSpec.EFFECT_TYPES) {
            effects.put(t, new ArrayList<>());
        }
        Map<String, List<Integer>> triggers = new LinkedHashMap<>();
        for (String t : SkillSpec.TRIGGERS) {
            triggers.put(t, new ArrayList<>());
        }
        Map<String, List<Integer>> targets = new LinkedHashMap<>();
        for (String t : SkillSpec.TARGET_TYPES) {
            targets.put(t, new ArrayList<>());
        }
        Map<String, List<Integer>> states = new LinkedHashMap<>();
        for (String s : BuffSpec.STATES) {
            states.put(s, new ArrayList<>());
        }

        for (var e : cfg.skills().entrySet()) {
            int id = e.getKey();
            String trigger = SkillSpec.normalizeTrigger(e.getValue().trigger().on());
            if (!triggers.containsKey(trigger)) {
                triggers.put(trigger, new ArrayList<>());
            }
            triggers.get(trigger).add(id);
            String skillTarget = e.getValue().targetType();
            if (skillTarget != null && targets.containsKey(skillTarget)) {
                targets.get(skillTarget).add(id);
            }
            for (var eff : e.getValue().effects()) {
                String type = SkillSpec.normalizeEffect(eff.type());
                if (!effects.containsKey(type)) {
                    effects.put(type, new ArrayList<>());
                }
                effects.get(type).add(id);
                String et = eff.target();
                if (et != null && !et.isBlank() && targets.containsKey(et)) {
                    targets.get(et).add(id);
                }
            }
        }

        for (var e : cfg.buffs().entrySet()) {
            int id = e.getKey();
            for (String s : e.getValue().states()) {
                if (!states.containsKey(s)) {
                    states.put(s, new ArrayList<>());
                }
                states.get(s).add(id);
            }
        }

        StringBuilder sb = new StringBuilder();
        sb.append("# 战斗机制覆盖矩阵\n\n");
        sb.append("> 由 BattleCoverageMatrixMain 从 shared-config 真实配置生成，勿手工编辑。\n\n");
        sb.append("> 口径：一个机制「有覆盖」= 配置里**真的有**用到它的行（技能 / buff id）。\n");
        sb.append("> 「有代码没配置」是纯负债——看起来在工作，实际从未被跑过。\n\n");

        // 别名条目：v1 的旧名归一化后不会出现新名字面量，
        // 所以它们的「无覆盖」是预期的，不是缺口——单独标出来，别混进缺口清单。
        java.util.Set<String> aliases = new java.util.HashSet<>(java.util.List.of(
                SkillSpec.E_BUFF, SkillSpec.E_DEBUFF, SkillSpec.ON_HIT));

        appendTable(sb, "效果类型（10 种）", SkillSpec.EFFECT_TYPES, effects, aliases);
        appendTable(sb, "触发事件（15 种）", SkillSpec.TRIGGERS, triggers, aliases);
        appendTable(sb, "目标类型（22 种）", SkillSpec.TARGET_TYPES, targets, aliases);
        appendTable(sb, "Buff 状态标记（12 种）", BuffSpec.STATES, states, aliases);

        Path out = Path.of(outPath);
        if (out.getParent() != null) {
            Files.createDirectories(out.getParent());
        }
        Files.writeString(out, sb.toString(), StandardCharsets.UTF_8);
        System.out.println("已写出覆盖矩阵：" + out.toAbsolutePath());
        System.out.println(sb);
    }

    private static void appendTable(StringBuilder sb, String title,
                                    List<String> names, Map<String, List<Integer>> used,
                                    java.util.Set<String> aliases) {
        sb.append("## ").append(title).append("\n\n");
        sb.append("| # | 机制 | 覆盖 | 真实配置行 |\n");
        sb.append("|---|---|---|---|\n");
        int i = 0;
        for (String name : names) {
            List<Integer> ids = used.getOrDefault(name, List.of());
            String cover = ids.isEmpty()
                    ? (aliases.contains(name) ? "别名（预期无）" : "**无**")
                    : "有";
            sb.append("| ").append(++i).append(" | `").append(name).append("` | ")
                    .append(cover)
                    .append(" | ").append(ids.isEmpty() ? "-" : String.join(", ", ids.stream()
                            .map(String::valueOf).toList()))
                    .append(" |\n");
        }
        sb.append("\n");
    }
}
