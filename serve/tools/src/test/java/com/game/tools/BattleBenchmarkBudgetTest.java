package com.game.tools;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.game.config.ConfigLoader;
import com.game.config.SharedConfig;
import com.game.sim.BattleEngine;
import com.game.sim.BattleResult;
import com.game.sim.Checksum;
import com.game.sim.DeterministicRandom;
import com.game.sim.UnitDef;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 战斗引擎性能门禁（1a-server-battle M4，CI 里长期跑）。
 *
 * <p><b>为什么要有这条门禁</b>：往引擎里加一个新效果，往往不知不觉把一次战斗
 * 从「几十微秒」变成「几毫秒」。玩家不会 complain，他们只会觉得游戏变卡了，
 * 而且说不清是哪次改动带来的——因为每次改动单独看都「只多了一点」。
 *
 * <p>所以预算写在测试里，超了就是回归。要放宽预算，必须显式改这里的数字
 * 并在报告里写清理由，不能让它悄悄涨上去。
 *
 * <p>预算取的是<b>宽裕</b>的值：这里要抓的是「数量级劣化」，
 * 不是「慢了 10%」。CI 机器性能波动大，窄预算只会制造假红。
 */
class BattleBenchmarkBudgetTest {

    /** 12 单位战斗的平均耗时预算：20ms。实际值通常在 1ms 以内。 */
    private static final double AVG_BUDGET_MS = 20.0;
    /** P95 耗时预算：50ms。 */
    private static final double P95_BUDGET_MS = 50.0;
    /** 跑多少场：够稳定，又不至于让 CI 太慢。 */
    private static final int BATTLES = 200;

    @Test
    @DisplayName("12 单位战斗：平均与 P95 在预算内，且同 seed 结果稳定")
    void battlePerformanceWithinBudget() {
        SharedConfig cfg = new ConfigLoader().load(Path.of("../../shared-config"));
        var assembler = new com.game.config.BattleSpecAssembler(cfg);
        var tuning = assembler.battleTuning();

        List<com.game.sim.BattleInput> inputs = buildInputs(cfg, assembler);
        // 预热：JIT 没热时测出来的数字没有意义
        for (var in : inputs) {
            BattleEngine.simulate(in, tuning);
        }

        long[] samples = new long[BATTLES];
        for (int i = 0; i < BATTLES; i++) {
            var in = inputs.get(i % inputs.size());
            long t0 = System.nanoTime();
            BattleEngine.simulate(in, tuning);
            samples[i] = System.nanoTime() - t0;
        }

        double avgMs = avg(samples) / 1_000_000.0;
        double p95Ms = percentile(samples, 95) / 1_000_000.0;
        System.out.println("[BENCH] 12 单位 " + BATTLES + " 场：avg=" + avgMs
                + "ms p95=" + p95Ms + "ms");

        assertTrue(avgMs < AVG_BUDGET_MS,
                "12 单位战斗平均耗时 " + avgMs + "ms 超过预算 " + AVG_BUDGET_MS
                        + "ms——引擎里有东西变慢了，查最近一次改动");
        assertTrue(p95Ms < P95_BUDGET_MS,
                "12 单位战斗 P95 " + p95Ms + "ms 超过预算 " + P95_BUDGET_MS + "ms");
    }

    @Test
    @DisplayName("同 seed 重复跑 200 次：事件流与 checksum 完全一致")
    void sameSeedAlwaysSameResult() {
        SharedConfig cfg = new ConfigLoader().load(Path.of("../../shared-config"));
        var assembler = new com.game.config.BattleSpecAssembler(cfg);
        var tuning = assembler.battleTuning();
        List<com.game.sim.BattleInput> inputs = buildInputs(cfg, assembler);

        for (var in : inputs.subList(0, Math.min(5, inputs.size()))) {
            BattleResult first = BattleEngine.simulate(in, tuning);
            String firstChecksum = Checksum.hex(first.checksum);
            int firstEvents = first.events.size();
            for (int i = 0; i < 200; i++) {
                BattleResult again = BattleEngine.simulate(in, tuning);
                assertEquals(firstChecksum, Checksum.hex(again.checksum),
                        in.battleId + " 第 " + i + " 次重跑的 checksum 变了："
                                + "同 seed 必须同结果，这是战斗可回放的前提");
                assertEquals(firstEvents, again.events.size(),
                        in.battleId + " 第 " + i + " 次重跑的事件条数变了");
            }
        }
    }

    /** 12 单位（6v6）战斗输入，属性取自真实 role 表。 */
    private static List<com.game.sim.BattleInput> buildInputs(
            SharedConfig cfg, com.game.config.BattleSpecAssembler assembler) {
        int[] pRoles = {10001, 10002, 10003, 10004, 10005, 10006};
        int[] eRoles = {10007, 10008, 10009, 10010, 80006, 80007};
        List<com.game.sim.BattleInput> out = new ArrayList<>();
        for (int n = 0; n < 20; n++) {
            List<UnitDef> units = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                units.add(fromRole(cfg, 1, i, pRoles[i]));
                units.add(fromRole(cfg, 2, i, eRoles[i]));
            }
            long seed = DeterministicRandom.deriveSeed(20261128L, n);
            out.add(new com.game.sim.BattleInput("BENCH_" + n, seed, cfg.configVersion(), 30,
                    units, assembler.assemble(), assembler.assembleBuffs()));
        }
        return out;
    }

    private static UnitDef fromRole(SharedConfig cfg, int side, int slot, int roleId) {
        var r = cfg.requireRole(roleId);
        var s = cfg.statsAt(r, 1);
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

    private static double avg(long[] a) {
        long s = 0L;
        for (long v : a) {
            s += v;
        }
        return a.length == 0 ? 0.0 : (double) s / a.length;
    }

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
}
