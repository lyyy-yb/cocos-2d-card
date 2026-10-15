package com.game.tools;

import com.game.config.SharedConfig;
import com.game.config.SkillDef;
import com.game.config.ConfigLoader;
import com.game.config.RoleDef;
import com.game.sim.BattleEngine;
import com.game.sim.BattleInput;
import com.game.sim.BattleResult;
import com.game.sim.BattleTuning;
import com.game.sim.BuffSpec;
import com.game.sim.DeterministicRandom;
import com.game.sim.SkillSpec;
import com.game.sim.UnitDef;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 物法防配平的批量验证工具（2026-10-14）。
 *
 * <p><b>存在的理由</b>：配平改的是「短板在哪」，不是「单体多强」——
 * 数字上看每一项都合理，但只有让模拟器真的跑一批阵容，才能回答
 * 「凑混合队伍到底有没有变强」这个玩家实际会遇到的问题。
 * 靠看配置表是看不出这个结论的。
 *
 * <p><b>跑什么</b>：三种阵容各打一遍，覆盖配平要验证的全部假设。
 * <ol>
 *   <li><b>纯物攻队</b>（全 WARRIOR/GUARD）vs <b>纯物防敌</b>（全 GUARD）</li>
 *   <li><b>纯法攻队</b>（全 STRATEGIST/SUPPORT）vs <b>纯法防敌</b></li>
 *   <li><b>混合队</b>（物法各半）vs 同一个敌人 —— 这一组才是重点：
 *       配平的意义就是让"凑齐物法"比"全押一边"更强</li>
 * </ol>
 *
 * <p>每组跑固定 seed × 多种等级，保证结果可复现（不做真随机，
 * 否则两次运行的差异分不清是配平的还是随机的）。
 */
public final class BalanceSweepMain {

    private static final int SEEDS = 40;
    private static final int LEVELS = 3;
    /**
     * 单队人数。
     *
     * <p><b>刻意取 1 而不是 5</b>：5v5 时两边一轮的输出都远超对方总血量，
     * 战斗必然在几回合内由单边速推结束（实测三种阵容全是 100% 胜率），
     * 胜率只反映「谁输出高」，完全不反映「谁的防御配平对」。
     * 单挑才能让防御成为决定胜负的变量——那才是这次要验证的东西。
     */
    private static final int TEAM_SIZE = 1;

    private BalanceSweepMain() {
    }

    public static void main(String[] args) throws IOException {
        Path configDir = Path.of(args.length > 0 ? args[0] : "../../shared-config");
        // load 是实例方法：它内部会跑一遍全表校验，
        // 所以配置有问题会在这里直接抛，而不是带着脏数据跑出一堆假结论。
        SharedConfig cfg = new ConfigLoader().load(configDir);

        Map<Integer, SkillSpec> skills = assembleSkills(cfg);
        Map<Integer, BuffSpec> buffs = assembleBuffs(cfg);

        System.out.println("=== 物法防配平批量验证 ===");
        System.out.printf("卡池 %d 张，seed ×%d，等级 %d 档%n%n",
                cfg.roles().size(), SEEDS, LEVELS);

        System.out.println("--- 0. 基础属性一览（配平后）---");
        printTable(cfg);

        System.out.println();
        System.out.println("--- 1. 物攻队 vs 物防队 ---");
        Result atkVsPdef = sweep(cfg, skills, buffs, Team.PHYSICAL_ATK, Team.PHYSICAL_DEF);
        System.out.printf("  攻方胜率 %.1f%%%n", atkVsPdef.winRate());

        System.out.println();
        System.out.println("--- 2. 法攻队 vs 法防队 ---");
        Result atkVsMdef = sweep(cfg, skills, buffs, Team.MAGIC_ATK, Team.MAGIC_DEF);
        System.out.printf("  攻方胜率 %.1f%%%n", atkVsMdef.winRate());

        System.out.println();
        System.out.println("--- 3. 混合队 vs 同一个敌人（配平的核心命题）---");
        System.out.println("  同一支敌人，分别对上「物法混合」与「全物攻」两种我方阵容");
        Result mixedVsPhysDef = sweep(cfg, skills, buffs, Team.MIXED, Team.PHYSICAL_DEF);
        Result physVsPhysDef = sweep(cfg, skills, buffs, Team.PHYSICAL_ATK, Team.PHYSICAL_DEF);
        System.out.printf("  我方混合队 vs 物防敌：%.1f%%%n", mixedVsPhysDef.winRate());
        System.out.printf("  我方物攻队 vs 物防敌：%.1f%%%n", physVsPhysDef.winRate());

        System.out.println();
        System.out.println("--- 4. 结论判据 ---");
        verdict("配平让物防真的有用（物攻队打物防敌 < 50%）",
                atkVsPdef.winRate() < 50.0);
        verdict("配平让法防真的有用（法攻队打法防敌 < 50%）",
                atkVsMdef.winRate() < 50.0);
        verdict("混合队不弱于纯物攻队（凑物法有意义）",
                mixedVsPhysDef.winRate() >= physVsPhysDef.winRate() - 3.0);
    }

    private static void verdict(String label, boolean ok) {
        System.out.printf("  [%s] %s%n", ok ? "PASS" : "FAIL", label);
    }

    // ------------------------------------------------------------ 阵容

    private enum Team {
        PHYSICAL_ATK, PHYSICAL_DEF, MAGIC_ATK, MAGIC_DEF, MIXED
    }

    /**
     * 按阵容类型挑 5 个单位。
     *
     * <p><b>同职业内按 id 升序取前 N 个</b>：不随机挑卡，
     * 否则两次跑的阵容不同，胜率差异分不清是配平的还是挑卡带来的。
     */
    private static List<RoleDef> pick(SharedConfig cfg, Team team, int n) {
        List<RoleDef> pool = new ArrayList<>();
        for (RoleDef r : cfg.roles().values()) {
            if (r.isLord()) {
                continue;   // 君主模板不是可上阵的卡
            }
            boolean physical = "WARRIOR".equals(r.profession()) || "GUARD".equals(r.profession());
            boolean ok;
            switch (team) {
                case PHYSICAL_ATK:
                    ok = physical && "WARRIOR".equals(r.profession());
                    break;
                case PHYSICAL_DEF:
                    ok = physical && "GUARD".equals(r.profession());
                    break;
                case MAGIC_ATK:
                    ok = !physical && "STRATEGIST".equals(r.profession());
                    break;
                case MAGIC_DEF:
                    ok = !physical && "SUPPORT".equals(r.profession());
                    break;
                case MIXED:
                default:
                    ok = true;
                    break;
            }
            if (ok) {
                pool.add(r);
            }
        }
        pool.sort((a, b) -> Integer.compare(a.id(), b.id()));
        if (pool.size() > n) {
            // 混合队取前 n 个时可能出现全物理或全法术——
            // 那就按 id 升序均匀取样，保证物法都有。
            if (team == Team.MIXED) {
                return sampleEvenly(pool, n);
            }
            return new ArrayList<>(pool.subList(0, n));
        }
        return pool;
    }

    /** 均匀取样：让取到的卡在职业上尽量分散，避免"混合队"其实是"纯物理队"。 */
    private static List<RoleDef> sampleEvenly(List<RoleDef> pool, int n) {
        List<RoleDef> out = new ArrayList<>();
        if (pool.isEmpty()) {
            return out;
        }
        for (int i = 0; i < n; i++) {
            out.add(pool.get((int) ((long) i * pool.size() / n)));
        }
        return out;
    }

    private record Result(int wins, int total) {
        double winRate() {
            return total == 0 ? 0.0 : wins * 100.0 / total;
        }
    }

    private static Result sweep(SharedConfig cfg, Map<Integer, SkillSpec> skills,
                                Map<Integer, BuffSpec> buffs, Team atk, Team def) {
        List<RoleDef> a = pick(cfg, atk, TEAM_SIZE);
        List<RoleDef> d = pick(cfg, def, TEAM_SIZE);
        int wins = 0;
        int total = 0;
        for (int seedIdx = 0; seedIdx < SEEDS; seedIdx++) {
            for (int lv = 1; lv <= LEVELS; lv++) {
                List<UnitDef> units = new ArrayList<>();
                units.addAll(toUnits(cfg, a, 1, lv, 0));
                units.addAll(toUnits(cfg, d, 2, lv, 1));
                long seed = DeterministicRandom.deriveSeed(20261014L, seedIdx, lv);
                BattleResult r = BattleEngine.simulate(
                        new BattleInput("SWEEP", seed, "0.8.0", 30, units, skills, buffs),
                        BattleTuning.defaultTuning());
                total++;
                if (r.outcome == BattleResult.Outcome.WIN) {
                    wins++;
                }
            }
        }
        return new Result(wins, total);
    }

    /** 卡牌属性折算到指定等级；等级越高属性越高，但比例一致（不做压测调优）。 */
    private static List<UnitDef> toUnits(SharedConfig cfg, List<RoleDef> roles,
                                         int side, int level, int slotBase) {
        List<UnitDef> out = new ArrayList<>();
        int i = 0;
        for (RoleDef r : roles) {
            RoleDef.Stats s = r.statsAt(level);
            int[] skillIds = r.skills().stream().mapToInt(Integer::intValue).toArray();
            out.add(UnitDef.builder()
                    .side(side)
                    .slot(slotBase + i)
                    .cardId(r.id())
                    .maxHp(s.hp())
                    .atk(s.atk())
                    .pdef(s.pdef())
                    .mdef(s.mdef())
                    .spd(s.spd())
                    .crit(1000L)
                    .critDmg(5000L)
                    .atkCoef(10000L)
                    .damageType(r.defaultDamageType())
                    .skillIds(skillIds)
                    .build());
            i++;
        }
        return out;
    }

    private static void printTable(SharedConfig cfg) {
        System.out.printf("  %-6s %-11s %-8s %8s %8s %8s%n",
                "id", "职业", "伤害类型", "pdef", "mdef", "合计");
        for (RoleDef r : cfg.roles().values()) {
            RoleDef.Stats s = r.statsAt(1);
            System.out.printf("  %-6d %-11s %-8s %8d %8d %8d%n",
                    r.id(), r.profession(), r.defaultDamageType(),
                    s.pdef(), s.mdef(), s.pdef() + s.mdef());
        }
    }

    // ------------------------------------------------------------ 装配

    private static Map<Integer, SkillSpec> assembleSkills(SharedConfig cfg) {
        Map<Integer, SkillSpec> out = new LinkedHashMap<>();
        for (SkillDef d : cfg.skills().values()) {
            SkillDef.Trigger t = d.trigger();
            List<SkillSpec.EffectSpec> effects = new ArrayList<>();
            for (SkillDef.Effect e : d.effects()) {
                effects.add(new SkillSpec.EffectSpec(
                        e.type(), e.attr(), e.coef(), e.crit(), e.variance(),
                        e.buffId(), e.target(), e.rounds(), e.value(),
                        e.penDefPct(), e.cond(), e.condCoefBonus()));
            }
            int pct = t.pct() == null ? -1 : (int) (t.pct() * SkillSpec.SCALE / 100L);
            out.put(d.id(), new SkillSpec(
                    d.id(), t.on(), pct,
                    t.limitPerBattle() == null ? -1 : t.limitPerBattle(),
                    d.cooldown(), d.priority(), d.damageType(), d.targetType(), effects));
        }
        return out;
    }

    private static Map<Integer, BuffSpec> assembleBuffs(SharedConfig cfg) {
        Map<Integer, BuffSpec> out = new LinkedHashMap<>();
        for (var d : cfg.buffs().values()) {
            out.put(d.id(), new BuffSpec(
                    d.id(), "BUFF".equals(d.type()) ? BuffSpec.T_BUFF : BuffSpec.T_DEBUFF,
                    d.attr(), d.value(), d.rounds(), d.stackable(), d.dispelable()));
        }
        return out;
    }
}
