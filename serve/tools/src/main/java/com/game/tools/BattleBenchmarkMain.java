package com.game.tools;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.game.config.ConfigLoader;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.sim.BattleEngine;
import com.game.sim.BattleInput;
import com.game.sim.BattleResult;
import com.game.sim.BattleTuning;
import com.game.sim.Checksum;
import com.game.sim.DeterministicRandom;
import com.game.sim.UnitDef;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 战斗引擎性能基准（1a-server-battle M4）。
 *
 * <p><b>这个工具要防的事</b>：往引擎里加一个新效果，往往不知不觉把一次战斗
 * 从「几十微秒」变成「几毫秒」。玩家不会 complain，他们只会觉得游戏变卡了，
 * 而且说不清是哪次改动带来的。基准跑不出来，就只能靠感觉。
 *
 * <p><b>口径</b>：
 * <ul>
 *   <li>12 个单位（6v6），真��� role 表属性，真技能表；</li>
 *   <li>默认跑 1000 场，输出平均 / P50 / P95 / P99 / 最大耗时；</li>
 *   <li>顺带跑一遍<b>确定性</b>校验：同一 seed 跑两次，checksum 必须相同；</li>
 *   <li>记录堆内存与 GC 次数的变化趋势。</li>
 * </ul>
 *
 * <p>用法：
 * <pre>
 *   mvn -q -pl tools exec:java \
 *       -Dexec.mainClass=com.game.tools.BattleBenchmarkMain \
 *       -Dexec.args="&lt;shared-config 目录&gt; [场数] [输出文件]"
 * </pre>
 */
public final class BattleBenchmarkMain {

    private BattleBenchmarkMain() {
    }

    public static void main(String[] args) throws IOException {
        String configDir = args.length > 0 ? args[0] : "../../shared-config";
        int battles = args.length > 1 ? Integer.parseInt(args[1]) : 1000;
        String outPath = args.length > 2 ? args[2] : "build/battle-benchmark.json";

        SharedConfig cfg = new ConfigLoader().load(Path.of(configDir));
        BattleTuning tuning = new com.game.config.BattleSpecAssembler(cfg).battleTuning();

        // ---- 预热：JIT 还没热的时候测出来的数字没有意义
        List<BattleInput> inputs = buildInputs(cfg, Math.min(battles, 50));
        for (BattleInput in : inputs) {
            BattleEngine.simulate(in, tuning);
        }

        Runtime rt = Runtime.getRuntime();
        System.gc();
        long heapBefore = rt.totalMemory() - rt.freeMemory();
        long gcBefore = gcCount();

        long[] samples = new long[battles];
        long eventTotal = 0L;
        long checksumXor = 0L;
        long roundsTotal = 0L;

        for (int i = 0; i < battles; i++) {
            BattleInput in = inputs.get(i % inputs.size());
            long t0 = System.nanoTime();
            BattleResult result = BattleEngine.simulate(in, tuning);
            long t1 = System.nanoTime();
            samples[i] = t1 - t0;
            eventTotal += result.events.size();
            roundsTotal += result.rounds;
            checksumXor ^= result.checksum;
        }

        long heapAfter = rt.totalMemory() - rt.freeMemory();
        long gcAfter = gcCount();

        // ---- 确定性抽查：同一 seed 再跑一遍，checksum 必须一致
        boolean deterministic = true;
        for (int i = 0; i < Math.min(inputs.size(), 20); i++) {
            BattleInput in = inputs.get(i);
            long a = BattleEngine.simulate(in, tuning).checksum;
            long b = BattleEngine.simulate(in, tuning).checksum;
            deterministic &= (a == b);
        }

        Map<String, Object> root = new LinkedHashMap<>();
        root.put("battles", battles);
        root.put("unitsPerBattle", 12);
        root.put("configVersion", cfg.configVersion());
        root.put("avgMs", round(avg(samples) / 1_000_000.0));
        root.put("p50Ms", round(percentile(samples, 50) / 1_000_000.0));
        root.put("p95Ms", round(percentile(samples, 95) / 1_000_000.0));
        root.put("p99Ms", round(percentile(samples, 99) / 1_000_000.0));
        root.put("maxMs", round(max(samples) / 1_000_000.0));
        root.put("avgEvents", round(eventTotal / (double) battles));
        root.put("avgRounds", round(roundsTotal / (double) battles));
        root.put("heapBeforeMb", round(heapBefore / 1048576.0));
        root.put("heapAfterMb", round(heapAfter / 1048576.0));
        root.put("gcCount", gcAfter - gcBefore);
        root.put("deterministic", deterministic);
        root.put("checksumXor", Checksum.hex(checksumXor));

        ObjectMapper mapper = JsonMapper.builder().build();
        Path out = Path.of(outPath);
        Files.createDirectories(out.getParent() == null ? Path.of(".") : out.getParent());
        Files.writeString(out, mapper.writerWithDefaultPrettyPrinter().writeValueAsString(root));

        System.out.println("=== 战斗引擎基准 ===");
        System.out.println("场数            : " + battles + "（12 单位 6v6）");
        System.out.println("平均耗时        : " + root.get("avgMs") + " ms");
        System.out.println("P50 / P95 / P99 : " + root.get("p50Ms") + " / " + root.get("p95Ms")
                + " / " + root.get("p99Ms") + " ms");
        System.out.println("最大耗时        : " + root.get("maxMs") + " ms");
        System.out.println("平均事件数      : " + root.get("avgEvents"));
        System.out.println("堆内存 前→后    : " + root.get("heapBeforeMb") + " → " + root.get("heapAfterMb") + " MB");
        System.out.println("GC 次数         : " + root.get("gcCount"));
        System.out.println("确定性抽查      : " + (deterministic ? "通过" : "**失败**"));
        System.out.println("结果已写出      : " + out.toAbsolutePath());
    }

    /** 造一批 12 单位（6v6）的战斗输入。属性取自真实 role 表。 */
    private static List<BattleInput> buildInputs(SharedConfig cfg, int count) {
        int[] pRoles = {10001, 10002, 10003, 10004, 10005, 10006};
        int[] eRoles = {10007, 10008, 10009, 10010, 80006, 80007};
        List<BattleInput> out = new ArrayList<>(count);
        for (int n = 0; n < count; n++) {
            List<UnitDef> units = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                units.add(fromRole(cfg, 1, i, pRoles[i]));
                units.add(fromRole(cfg, 2, i, eRoles[i]));
            }
            long seed = DeterministicRandom.deriveSeed(20261128L, n);
            out.add(new BattleInput("BENCH_" + n, seed, cfg.configVersion(), 30, units,
                    new com.game.config.BattleSpecAssembler(cfg).assemble(),
                    new com.game.config.BattleSpecAssembler(cfg).assembleBuffs()));
        }
        return out;
    }

    private static UnitDef fromRole(SharedConfig cfg, int side, int slot, int roleId) {
        RoleDef r = cfg.requireRole(roleId);
        RoleDef.Stats s = cfg.statsAt(r, 1);
        int[] skills = new int[4];
        for (int i = 0; i < 4; i++) {
            skills[i] = r.skills() != null && i < r.skills().size() ? r.skills().get(i) : 0;
        }
        return UnitDef.builder()
                .side(side).slot(slot).cardId(roleId)
                .maxHp(s.hp()).atk(s.atk()).pdef(s.pdef()).mdef(s.mdef()).spd(s.spd())
                .crit(1500).critDmg(5000).atkCoef(10000)
                .damageType(r.defaultDamageType())
                .skillIds(skills)
                .build();
    }

    private static long gcCount() {
        long total = 0L;
        for (java.lang.management.GarbageCollectorMXBean bean
                : java.lang.management.ManagementFactory.getGarbageCollectorMXBeans()) {
            long c = bean.getCollectionCount();
            if (c > 0) {
                total += c;
            }
        }
        return total;
    }

    private static long avg(long[] a) {
        long s = 0L;
        for (long v : a) {
            s += v;
        }
        return a.length == 0 ? 0L : s / a.length;
    }

    private static long max(long[] a) {
        long m = 0L;
        for (long v : a) {
            m = Math.max(m, v);
        }
        return m;
    }

    /** 百分位（最近秩法）：排序后取第 ceil(p/100 * n) 个。 */
    private static long percentile(long[] a, int p) {
        if (a.length == 0) {
            return 0L;
        }
        long[] s = a.clone();
        java.util.Arrays.sort(s);
        int idx = (int) Math.ceil(p / 100.0 * s.length) - 1;
        if (idx < 0) {
            idx = 0;
        }
        if (idx >= s.length) {
            idx = s.length - 1;
        }
        return s[idx];
    }

    private static double round(double v) {
        return Math.round(v * 10000.0) / 10000.0;
    }
}
