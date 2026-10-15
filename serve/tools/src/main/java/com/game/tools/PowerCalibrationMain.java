package com.game.tools;

import com.game.config.BattleSpecAssembler;
import com.game.config.ConfigLoader;
import com.game.config.PowerCalculator;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.sim.BattleEngine;
import com.game.sim.BattleInput;
import com.game.sim.BattleResult;
import com.game.sim.BattleTuning;
import com.game.sim.BuffSpec;
import com.game.sim.DeterministicRandom;
import com.game.sim.SkillSpec;
import com.game.sim.UnitDef;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 战力权重校准（02 §2.4）：用模拟对战反推 {@code power.w_*}。
 *
 * <p>做法：随机生成 N 场"真实卡 + 真实技能 + 随机等级"的对局，<b>只模拟一次</b>并记下胜负；
 * 然后对权重做坐标搜索，目标是"战力高的一方赢"的比例（一致率）最高。
 * 胜负不随权重变，所以搜索只是在重算加权和，几千场也是秒级。
 *
 * <p>输出建议权重与一致率。一致率是战力"能不能解释输赢"的直接度量：
 * 50% 等于瞎猜，越高说明玩家越能靠战力自我诊断卡关原因。
 *
 * <pre>java -cp ... com.game.tools.PowerCalibrationMain [shared-config 目录] [场次]</pre>
 */
public final class PowerCalibrationMain {

    private PowerCalibrationMain() {
    }

    /** 一场对局：双方单位与结果（1 = 我方胜，-1 = 我方负，0 = 平）。 */
    private record Match(List<UnitDef> a, List<UnitDef> b, int outcome) {
    }

    public static void main(String[] args) {
        Path dir = Path.of(args.length > 0 ? args[0] : "../shared-config");
        int n = args.length > 1 ? Integer.parseInt(args[1]) : 3000;
        SharedConfig cfg = new ConfigLoader().load(dir);
        BattleSpecAssembler asm = new BattleSpecAssembler(cfg);
        Map<Integer, SkillSpec> skills = asm.assemble();
        Map<Integer, BuffSpec> buffs = asm.assembleBuffs();
        BattleTuning tuning = asm.battleTuning();
        List<RoleDef> heroes = new ArrayList<>();
        List<RoleDef> mobs = new ArrayList<>();
        for (RoleDef r : cfg.roles().values()) {
            if (r.isHero()) {
                heroes.add(r);
            } else if (r.isMonster()) {
                mobs.add(r);
            }
        }

        DeterministicRandom gen = new DeterministicRandom(20261015L);
        List<Match> matches = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            // 一半对局是"玩家阵容 vs 关卡怪物"（武将带满技能 vs 无技能小兵 + 偶尔一个名将 Boss）：
            // 只用武将对武将校准时人人都是 4 技能，技能权重根本学不出来——
            // 推荐战力于是系统性低估玩家，教学关全标红却轻松打过（2026-10-15 模拟器实测发现）
            boolean pve = i % 2 == 1;
            List<UnitDef> a = randomSide(cfg, heroes, gen, 1, 1 + gen.nextInt(pve ? 3 : 5));
            List<UnitDef> b = pve
                    ? stageLike(cfg, mobs, heroes, gen)
                    : randomSide(cfg, heroes, gen, 2, 1 + gen.nextInt(5));
            List<UnitDef> all = new ArrayList<>(a);
            all.addAll(b);
            BattleResult r = BattleEngine.simulate(new BattleInput("CAL_" + i,
                    DeterministicRandom.deriveSeed(99L, i), cfg.configVersion(), 30, all, skills, buffs),
                    tuning);
            int o = r.outcome == BattleResult.Outcome.WIN ? 1 : (r.outcome == BattleResult.Outcome.LOSE ? -1 : 0);
            matches.add(new Match(a, b, o));
        }

        // 坐标搜索：w_hp 固定为锚点（10000 = 1 点血 1 战力），其余乘性调整
        long[] w = {
            cfg.requireConst("power.w_atk"), cfg.requireConst("power.w_pdef"), cfg.requireConst("power.w_mdef"),
            cfg.requireConst("power.w_hp"), cfg.requireConst("power.w_spd"), cfg.requireConst("power.w_skill")};
        String[] names = {"w_atk", "w_pdef", "w_mdef", "w_hp", "w_spd", "w_skill"};
        double start = score(matches, w);
        double[] steps = {0.5, 0.7, 0.85, 1.15, 1.4, 2.0};
        for (int round = 0; round < 40; round++) {
            boolean improved = false;
            for (int k = 0; k < w.length; k++) {
                if (k == 3) {
                    continue;
                }
                long best = w[k];
                double bestScore = score(matches, w);
                for (double f : steps) {
                    long old = w[k];
                    w[k] = Math.max(1L, Math.round(old * f));
                    double s = score(matches, w);
                    if (s > bestScore + 1e-9) {
                        bestScore = s;
                        best = w[k];
                    }
                    w[k] = old;
                }
                if (best != w[k]) {
                    w[k] = best;
                    improved = true;
                }
            }
            if (!improved) {
                break;
            }
        }
        System.out.printf("对局 %d 场；一致率（战力高者胜）：当前配置 %.1f%% → 建议权重 %.1f%%%n",
                matches.size(), start * 100, score(matches, w) * 100);
        for (int k = 0; k < w.length; k++) {
            System.out.printf("  power.%s = %d%n", names[k], w[k]);
        }
    }

    /**
     * 一方 1~5 张随机卡；同一方同一 roleId 不重复，站位随机不重叠。
     *
     * <p>一半对局双方基准等级相同（只差 ±5 级抖动）：等级差悬殊的对局里任何权重都能猜对，
     * 只有同级对局才在检验"战力能不能解释阵容与站位的差别"——那才是卡关时玩家要用它判断的事。
     */
    private static int sharedLevel = 1;

    private static List<UnitDef> randomSide(SharedConfig cfg, List<RoleDef> pool, DeterministicRandom gen,
                                            int side, int count) {
        List<RoleDef> left = new ArrayList<>(pool);
        List<Integer> slots = new ArrayList<>(List.of(0, 1, 2, 3, 4, 5, 6, 7, 8));
        if (side == 1) {
            sharedLevel = 1 + gen.nextInt(60);
        }
        int baseLevel = side == 2 && gen.nextInt(2) == 0 ? sharedLevel : 1 + gen.nextInt(60);
        List<UnitDef> out = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            RoleDef r = left.remove(gen.nextInt(left.size()));
            int level = Math.max(1, baseLevel + gen.nextInt(11) - 5);
            RoleDef.Stats s = cfg.statsAt(r, level);
            out.add(UnitDef.builder().side(side).slot(slots.remove(gen.nextInt(slots.size()))).cardId(r.id())
                    .maxHp(s.hp()).atk(s.atk()).pdef(s.pdef()).mdef(s.mdef()).spd(s.spd())
                    .crit(cfg.requireConst("battle.base_crit")).critDmg(cfg.requireConst("battle.base_crit_dmg"))
                    .atkCoef(cfg.requireConst("battle.scale")).damageType(r.defaultDamageType())
                    .skillIds(r.skills().stream().filter(x -> x != 0).mapToInt(Integer::intValue).toArray())
                    .build());
        }
        return out;
    }

    /** 关卡式敌方：2~5 个小兵（可重复），三成概率中排再加一个名将 Boss。 */
    private static List<UnitDef> stageLike(SharedConfig cfg, List<RoleDef> mobs, List<RoleDef> heroes,
                                           DeterministicRandom gen) {
        List<RoleDef> picks = new ArrayList<>();
        int count = 2 + gen.nextInt(4);
        for (int k = 0; k < count; k++) {
            picks.add(mobs.get(gen.nextInt(mobs.size())));
        }
        if (gen.nextInt(10) < 3) {
            picks.set(0, heroes.get(gen.nextInt(heroes.size())));
        }
        List<UnitDef> out = randomSide(cfg, picks, gen, 2, picks.size());
        return out;
    }

    /** 一致率：分出胜负的对局里，战力高的一方赢的比例（战力相等算半对）。 */
    private static double score(List<Match> matches, long[] w) {
        PowerCalculator pc = new PowerCalculator(w[0], w[1], w[2], w[3], w[4], w[5]);
        double hit = 0;
        int total = 0;
        for (Match m : matches) {
            if (m.outcome() == 0) {
                continue;
            }
            long d = pc.teamPower(m.a()) - pc.teamPower(m.b());
            total++;
            if (d == 0) {
                hit += 0.5;
            } else if (Long.signum(d) == m.outcome()) {
                hit += 1;
            }
        }
        return total == 0 ? 0 : hit / total;
    }
}
