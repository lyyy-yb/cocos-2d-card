package com.game.tools;

import com.game.config.BattleSpecAssembler;
import com.game.config.ConfigLoader;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.sim.BattleEngine;
import com.game.sim.BattleEvent;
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
 * 配平批量验证工具（2026-10-14 起；2026-11-28 扩到 R19 + 防御常数）。
 *
 * <p><b>存在的理由</b>：配平改的是「短板在哪」，不是「单体多强」——
 * 数字上看每一项都合理，但只有让模拟器真的跑一批阵容，才能回答
 * 「凑混合队伍到底有没有变强」「治疗阵容是不是太强」这两个玩家实际会遇到的问题。
 * 靠看配置表是看不出这个结论的。
 *
 * <p><b>跑什么</b>：
 * <ol>
 *   <li><b>纯物攻队</b>（全 WARRIOR）vs <b>纯物防敌</b>（全 GUARD）</li>
 *   <li><b>纯法攻队</b>（全 STRATEGIST）vs <b>纯法防敌</b>（全 SUPPORT）</li>
 *   <li><b>混合队</b>（物法各半）vs 同一个敌人 —— 配平的核心命题</li>
 *   <li><b>防御常数</b>：全卡池的实际减伤率分布（现值 K=20000 时只有 3%~8%）</li>
 *   <li><b>R19 治疗阵容</b>：治疗队 vs 输出队，双向跑消掉先手偏差，
 *       并统计「治疗量 / 挨打量」与「打不死」场次</li>
 *   <li><b>K 敏感性</b>：换几个防御常数重跑，给内容线一张「改 K 会怎样」的对比表</li>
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
    /**
     * 治疗轴用 2v2。
     *
     * <p><b>为什么治疗轴不能单挑</b>：治疗要有人可治才有意义，
     * 1v1 时治疗量只能治自己，量出来的是「自愈」不是「续航」。
     * 2v2 是能看出「多带一个治疗位值多少」的最小规模。
     */
    private static final int HEAL_TEAM_SIZE = 2;
    /** 治疗轴的种子基数（对照组必须用同一批种子，差异才只来自治疗）。 */
    private static final long SEED_BASE = 20261128L;
    /** 治疗轴的对局回合上限（用于识别「打不死」）。 */
    private static final int HEAL_MAX_ROUNDS = 30;

    private BalanceSweepMain() {
    }

    public static void main(String[] args) throws IOException {
        Path configDir = Path.of(args.length > 0 ? args[0] : "../../shared-config");
        // load 是实例方法：它内部会跑一遍全表校验，
        // 所以配置有问题会在这里直接抛，而不是带着脏数据跑出一堆假结论。
        SharedConfig cfg = new ConfigLoader().load(configDir);
        BattleSpecAssembler asm = new BattleSpecAssembler(cfg);
        Map<Integer, SkillSpec> skills = asm.assemble();
        Map<Integer, BuffSpec> buffs = asm.assembleBuffs();

        // ★ 调参一律取 const 表（battle.def_const 等 7 项），不用 defaultTuning()。
        //   defaultTuning() 里的值是写死的：策划改 const 表时，扫批还在用旧值，
        //   结论看起来「怎么调都不动」——那正是数值只有一个来源这条铁律要防的事。
        BattleTuning tuning = asm.battleTuning();

        System.out.println("=== 物法防配平批量验证 ===");
        System.out.printf("卡池 %d 张，seed x%d，等级 %d 档%n", cfg.roles().size(), SEEDS, LEVELS);
        System.out.printf("调参来源：const 表（defConst=%d, variance=%d, actionHardCap=%d, minDamage=%d）%n%n",
                tuning.defConst, tuning.variancePct, tuning.actionHardCap, tuning.minDamage);

        System.out.println("--- 0. 基础属性一览（配平后）---");
        printTable(cfg);

        System.out.println();
        System.out.println("--- 1. 物攻队 vs 物防队 ---");
        Result atkVsPdef = sweep(cfg, skills, buffs, Team.PHYSICAL_ATK, Team.PHYSICAL_DEF, tuning);
        System.out.printf("  攻方胜率 %.1f%%%n", atkVsPdef.winRate());

        System.out.println();
        System.out.println("--- 2. 法攻队 vs 法防队 ---");
        Result atkVsMdef = sweep(cfg, skills, buffs, Team.MAGIC_ATK, Team.MAGIC_DEF, tuning);
        System.out.printf("  攻方胜率 %.1f%%%n", atkVsMdef.winRate());

        System.out.println();
        System.out.println("--- 3. 混合队 vs 同一个敌人（配平的核心命题）---");
        System.out.println("  同一支敌人，分别对上「物法混合」与「全物攻」两种我方阵容");
        Result mixedVsPhysDef = sweep(cfg, skills, buffs, Team.MIXED, Team.PHYSICAL_DEF, tuning);
        Result physVsPhysDef = sweep(cfg, skills, buffs, Team.PHYSICAL_ATK, Team.PHYSICAL_DEF, tuning);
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

        System.out.println();
        System.out.println("--- 5. 防御常数：全卡池实际减伤率 ---");
        printMitigation(cfg, tuning);

        System.out.println();
        System.out.println("--- 6. R19：治疗阵容强度 ---");
        printHealAxis(cfg, skills, buffs, tuning);

        System.out.println();
        System.out.println("--- 7. 防御常数 K 的敏感性（改 const 前的对比基线）---");
        printKSensitivity(cfg, skills, buffs, tuning);
    }

    private static void verdict(String label, boolean ok) {
        System.out.printf("  [%s] %s%n", ok ? "PASS" : "FAIL", label);
    }

    // ------------------------------------------------------------ 阵容

    private enum Team {
        PHYSICAL_ATK, PHYSICAL_DEF, MAGIC_ATK, MAGIC_DEF, MIXED, HEAL
    }

    /**
     * 按阵容类型挑 N 个单位。
     *
     * <p><b>同职业内按 id 升序取前 N 个</b>：不随机挑卡，
     * 否则两次跑的阵容不同，胜率差异分不清是配平的还是挑卡带来的。
     */
    private static List<RoleDef> pick(SharedConfig cfg, Team team, int n) {
        List<RoleDef> pool = new ArrayList<>();
        for (RoleDef r : cfg.roles().values()) {
            if (!r.isHero()) {
                continue;   // 君主模板与关卡怪物不进配平样本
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
                case HEAL:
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
                                Map<Integer, BuffSpec> buffs, Team atk, Team def,
                                BattleTuning tuning) {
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
                        tuning);
                total++;
                if (r.outcome == BattleResult.Outcome.WIN) {
                    wins++;
                }
            }
        }
        return new Result(wins, total);
    }

    // ---------------------------------------------------- 防御常数（减伤率）

    /**
     * 全卡池的实际减伤率分布。
     *
     * <p><b>为什么要单独列出来</b>：防御常数 K 在公式里是 {@code def/(def+K)}，
     * 看着合理，但 K 与卡池实际防御值不在一个量级时，减伤率会低到「防御形同虚设」。
     * 这个表把那个事实摆出来，比任何描述都直观。
     */
    private static void printMitigation(SharedConfig cfg, BattleTuning tuning) {
        System.out.printf("  防御常数 K = %d（减伤 = def/(def+K)）%n", tuning.defConst);
        System.out.printf("  %-6s %-11s %6s %6s %8s %10s%n",
                "id", "职业", "pdef", "mdef", "减伤%", "物防减伤%");
        long min = Long.MAX_VALUE;
        long max = Long.MIN_VALUE;
        int under10 = 0;
        int count = 0;
        for (RoleDef r : cfg.roles().values()) {
            if (!r.isHero()) {
                continue;
            }
            RoleDef.Stats s = cfg.statsAt(r, 1);
            long pdef = s.pdef();
            long mdef = s.mdef();
            long worst = Math.min(tuning.mitigationPct(pdef), tuning.mitigationPct(mdef));
            long pdefPct = tuning.mitigationPct(pdef);
            min = Math.min(min, worst);
            max = Math.max(max, worst);
            if (worst < 1000) {
                under10++;
            }
            count++;
            System.out.printf("  %-6d %-11s %6d %6d %8.2f %10.2f%n",
                    r.id(), r.profession(), pdef, mdef, worst / 100.0, pdefPct / 100.0);
        }
        System.out.printf("  → 1 级全卡池减伤区间 %.2f%% ~ %.2f%%；低于 10%% 的卡 %d/%d 张%n",
                min / 100.0, max / 100.0, under10, count);
        verdict("防御常数让防御真的影响胜负（1 级最低减伤 >= 10%）", min >= 1000);
    }

    // ---------------------------------------------------------- R19 治疗轴

    /**
     * 一轮对局的血量账。
     *
     * @param winsA   A 队胜场
     * @param winsB   B 队胜场
     * @param draws   回合上限内没分出胜负的场次（= 治疗方「打不死」的证据）
     * @param healedA A 队累计治疗量
     * @param hurtA   A 队累计承受伤害
     * @param healedB B 队累计治疗量
     * @param hurtB   B 队累计承受伤害
     * @param total   场次
     */
    private record HealResult(int winsA, int winsB, int draws,
                               long healedA, long hurtA, long dealtA,
                               long healedB, long hurtB, long dealtB,
                               long rounds, int total) {
        double aWinRate() {
            return total == 0 ? 0.0 : winsA * 100.0 / total;
        }
    }

    /**
     * R19：治疗阵容到底有多强。
     *
     * <p><b>怎么量</b>：治疗队（SUPPORT）vs 输出队（WARRIOR），同人数 2v2。
     * 两个方向各跑一遍——只跑一个方向的话，「先手优势」会被误读成「治疗强势」。
     *
     * <p><b>看三个数</b>：
     * <ol>
     *   <li><b>综合胜率</b>：双向跑完的综合胜率（去掉先手偏差）</li>
     *   <li><b>治疗倍率</b>：累计治疗量 / 累计承受伤害。倍率越高，续航越强</li>
     *   <li><b>打不死场次</b>：回合打满还没分胜负 —— 治疗阵容「强势」的最硬证据</li>
     * </ol>
     */
    private static void printHealAxis(SharedConfig cfg, Map<Integer, SkillSpec> skills,
                                       Map<Integer, BuffSpec> buffs, BattleTuning tuning) {
        List<RoleDef> heal = pick(cfg, Team.HEAL, HEAL_TEAM_SIZE);
        List<RoleDef> dps = pick(cfg, Team.PHYSICAL_ATK, HEAL_TEAM_SIZE);
        System.out.printf("  治疗队：%s%n", ids(heal));
        System.out.printf("  输出队：%s%n", ids(dps));
        System.out.printf("  规模：%dv%d，seed x%d，等级 %d 档，回合上限 %d%n",
                HEAL_TEAM_SIZE, HEAL_TEAM_SIZE, SEEDS, LEVELS, HEAL_MAX_ROUNDS);

        HealResult fwd = healSweep(cfg, skills, buffs, heal, dps, tuning, SEED_BASE);
        HealResult rev = healSweep(cfg, skills, buffs, dps, heal, tuning, SEED_BASE);

        // 对照组：同样这两张治疗卡，但把所有 HEAL 效果摘掉。
        // 这一组把「卡牌数值」与「治疗本身」分开——没有它，
        // 「治疗队赢得多」分不清是治疗打出来的，还是这批卡本来就更强
        // （治疗队是 4 稀有度，输出队是 5 稀有度，本来就吃亏）。
        Map<Integer, SkillSpec> noHeal = stripHeal(skills);
        HealResult ctrlFwd = healSweep(cfg, noHeal, buffs, heal, dps, tuning, SEED_BASE);
        HealResult ctrlRev = healSweep(cfg, noHeal, buffs, dps, heal, tuning, SEED_BASE);
        // 反向跑里「A 队」是输出队，所以输出队的胜率要反过来算。
        double healWin = (fwd.winsA() + rev.winsB()) * 100.0 / (2.0 * fwd.total());
        double dpsWin = (fwd.winsB() + rev.winsA()) * 100.0 / (2.0 * fwd.total());
        double draws = (fwd.draws() + rev.draws()) * 100.0 / (2.0 * fwd.total());

        System.out.printf("  治疗队先手：治疗 %d 胜 / 输出 %d 胜 / 打满 %d（共 %d 场）%n",
                fwd.winsA(), fwd.winsB(), fwd.draws(), fwd.total());
        System.out.printf("  输出队先手：治疗 %d 胜 / 输出 %d 胜 / 打满 %d（共 %d 场）%n",
                rev.winsB(), rev.winsA(), rev.draws(), rev.total());
        System.out.printf("  → 治疗队综合胜率 %.1f%%，输出队综合胜率 %.1f%%，打满未分胜负 %.1f%%%n",
                healWin, dpsWin, draws);
        double ctrlWin = (ctrlFwd.winsA() + ctrlRev.winsB()) * 100.0 / (2.0 * ctrlFwd.total());
        System.out.printf("  → 对照组（摘掉 HEAL 效果）治疗队综合胜率 %.1f%%%n", ctrlWin);
        System.out.printf("  → 治疗本身带来的胜率差：%+.1f 个百分点%n", healWin - ctrlWin);
        System.out.printf("  → 治疗倍率（治疗量/挨打量）：治疗队 %.2f，输出队 %.2f%n",
                ratio(fwd.healedA(), fwd.hurtA()), ratio(fwd.healedB(), fwd.hurtB()));
        System.out.printf("  → 伤害账（治疗队在前手那组）：治疗队造成 %d / 承受 %d / 被治 %d%n",
                fwd.dealtA(), fwd.hurtA(), fwd.healedA());
        System.out.printf("  → 伤害账（输出队在前手那组）：输出队造成 %d / 承受 %d / 被治 %d%n",
                fwd.dealtB(), fwd.hurtB(), fwd.healedB());
        System.out.printf("  → 平均回合数 %.1f%n", (double) fwd.rounds() / fwd.total());
        System.out.printf("  → 对照组治疗量（应为 0，证明摘 HEAL 生效）：%d%n",
                ctrlFwd.healedA() + ctrlRev.healedB());
        System.out.println();
        System.out.println("  --- 第一场的逐事件明细（治疗队先手，seed 0，1 级）---");
        dumpFirstBattle(cfg, skills, buffs, heal, dps, tuning);
        verdict("治疗阵容没有压过输出阵容（综合胜率 <= 55%）", healWin <= 55.0);
        verdict("治疗阵容不会把对手拖到打不死（打满场次 <= 5%）", draws <= 5.0);
    }

    private static double ratio(long healed, long hurt) {
        return hurt == 0 ? 0.0 : (double) healed / (double) hurt;
    }

    /** 治疗轴的对局：A 队在 side 1，B 队在 side 2，逐场统计胜负与血量账。 */
    private static HealResult healSweep(SharedConfig cfg, Map<Integer, SkillSpec> skills,
                                         Map<Integer, BuffSpec> buffs,
                                         List<RoleDef> a, List<RoleDef> b,
                                         BattleTuning tuning, long seedBase) {
        int winsA = 0;
        int winsB = 0;
        int draws = 0;
        int total = 0;
        long healedA = 0;
        long hurtA = 0;
        long dealtA = 0;
        long healedB = 0;
        long hurtB = 0;
        long dealtB = 0;
        long rounds = 0;
        for (int seedIdx = 0; seedIdx < SEEDS; seedIdx++) {
            for (int lv = 1; lv <= LEVELS; lv++) {
                List<UnitDef> units = new ArrayList<>();
                units.addAll(toUnits(cfg, a, 1, lv, 0));
                units.addAll(toUnits(cfg, b, 2, lv, 1));
                long seed = DeterministicRandom.deriveSeed(seedBase, seedIdx, lv);
                BattleResult r = BattleEngine.simulate(
                        new BattleInput("HEAL_SWEEP", seed, "0.20.0", HEAL_MAX_ROUNDS,
                                units, skills, buffs),
                        tuning);
                total++;
                switch (r.outcome) {
                    case WIN:
                        winsA++;
                        break;
                    case LOSE:
                        winsB++;
                        break;
                    default:
                        draws++;
                        break;
                }
                long[] acc = bloodAccount(r);
                healedA += acc[0];
                hurtA += acc[1];
                dealtA += acc[2];
                healedB += acc[3];
                hurtB += acc[4];
                dealtB += acc[5];
                rounds += r.rounds;
            }
        }
        return new HealResult(winsA, winsB, draws, healedA, hurtA, dealtA,
                healedB, hurtB, dealtB, rounds, total);
    }

    /**
     * 从事件流里算血量账：{治A, A挨打, 治B, B挨打}。
     *
     * <p>靠事件算而不是靠结局算：结局只说「谁赢了」，说不清「赢在什么机制上」。
     * 治疗量与挨打量才是 R19 的直接证据。
     */
    private static long[] bloodAccount(BattleResult r) {
        long[] acc = new long[6];
        for (BattleEvent e : r.events) {
            String type = e.type().name();
            if ("HEAL".equals(type)) {
                // HEAL 事件带的是 dst（被治疗者），不是 unitId。
                // 读错字段名会让治疗量记成 0，看起来像「治疗完全没生效」。
                Object v = e.fields().get("value");
                Object who = e.fields().get("dst");
                if (v instanceof Long && who instanceof String) {
                    if (((String) who).startsWith("p")) {
                        acc[0] += (Long) v;
                    } else {
                        acc[2] += (Long) v;
                    }
                }
            } else if ("DAMAGE".equals(type)) {
                Object v = e.fields().get("value");
                Object dst = e.fields().get("dst");
                Object src = e.fields().get("src");
                if (v instanceof Long && dst instanceof String) {
                    if (((String) dst).startsWith("p")) {
                        acc[1] += (Long) v;
                    } else {
                        acc[4] += (Long) v;
                    }
                }
                if (v instanceof Long && src instanceof String) {
                    if (((String) src).startsWith("p")) {
                        acc[2] += (Long) v;
                    } else {
                        acc[5] += (Long) v;
                    }
                }
            }
        }
        return acc;
    }

    /**
     * 导出第一场的逐事件明细：胜负结论说不清「赢在什么机制上」，事件流能。
     */
    private static void dumpFirstBattle(SharedConfig cfg, Map<Integer, SkillSpec> skills,
                                        Map<Integer, BuffSpec> buffs,
                                        List<RoleDef> a, List<RoleDef> b,
                                        BattleTuning tuning) {
        List<UnitDef> units = new ArrayList<>();
        units.addAll(toUnits(cfg, a, 1, 1, 0));
        units.addAll(toUnits(cfg, b, 2, 1, 1));
        long seed = DeterministicRandom.deriveSeed(SEED_BASE, 0, 1);
        BattleResult r = BattleEngine.simulate(
                new BattleInput("HEAL_DUMP", seed, "0.20.0", HEAL_MAX_ROUNDS, units, skills, buffs),
                tuning);
        for (BattleEvent e : r.events) {
            System.out.println("    " + e.canonical());
        }
        System.out.printf("    => 结果 %s，%d 回合%n", r.outcome.name(), r.rounds);
    }

    /**
     * 把所有技能里的 HEAL 效果摘掉（对照组用）。
     *
     * <p>剩下的技能照常施放、照常占一个回合，只是不再回血——
     * 这样「有治疗」与「没治疗」的差别就是唯一变量。
     */
    private static Map<Integer, SkillSpec> stripHeal(Map<Integer, SkillSpec> skills) {
        Map<Integer, SkillSpec> out = new LinkedHashMap<>();
        for (Map.Entry<Integer, SkillSpec> e : skills.entrySet()) {
            SkillSpec s = e.getValue();
            List<SkillSpec.EffectSpec> kept = new ArrayList<>();
            boolean changed = false;
            for (SkillSpec.EffectSpec ef : s.effects) {
                if ("HEAL".equals(ef.type)) {
                    changed = true;
                    continue;
                }
                kept.add(ef);
            }
            out.put(e.getKey(), changed
                    ? new SkillSpec(s.id, s.triggerOn, s.triggerPct, s.limitPerBattle,
                            s.cooldown, s.priority, s.damageType, s.targetType, kept, s.energyCost)
                    : s);
        }
        return out;
    }

    private static String ids(List<RoleDef> roles) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < roles.size(); i++) {
            if (i > 0) {
                sb.append(", ");
            }
            sb.append(roles.get(i).id()).append('(').append(roles.get(i).profession()).append(')');
        }
        return sb.toString();
    }

    // ------------------------------------------------------ K 敏感性对比

    /**
     * 换几个防御常数重跑核心三组，给内容线一张「改 K 会怎样」的对比表。
     *
     * <p><b>为什么不直接改 const 表</b>：{@code battle.def_const} 在 shared-config，
     * 归属内容线；本线只出对比数据，不替内容线改数值。
     * 而且改 K 会动全部战斗节奏（连 v1 兼容模式的 checksum 都会变），
     * 这种事必须由内容线决策、整体重出一份基线，不能夹带在收尾工作包里。
     */
    private static void printKSensitivity(SharedConfig cfg, Map<Integer, SkillSpec> skills,
                                          Map<Integer, BuffSpec> buffs, BattleTuning tuning) {
        long[] candidates = {tuning.defConst, 10000L, 5000L, 2000L};
        System.out.println("  K      物攻vs物防   法攻vs法防   混合vs物防   1级最低减伤");
        for (long k : candidates) {
            BattleTuning t = new BattleTuning(k, tuning.variancePct,
                    tuning.triggerDepthLimit, tuning.actionHardCap, tuning.minDamage,
                    tuning.drawMargin, tuning.drawWinnerIsDefender);
            Result a = sweep(cfg, skills, buffs, Team.PHYSICAL_ATK, Team.PHYSICAL_DEF, t);
            Result m = sweep(cfg, skills, buffs, Team.MAGIC_ATK, Team.MAGIC_DEF, t);
            Result x = sweep(cfg, skills, buffs, Team.MIXED, Team.PHYSICAL_DEF, t);
            System.out.printf("  %-6d %9.1f%% %9.1f%% %11.1f%% %11.2f%%%n",
                    k, a.winRate(), m.winRate(), x.winRate(), lowestMitigation(cfg, t) / 100.0);
        }
        System.out.println("  （K 与胜率一起看：K 变小 → 减伤变强 → 物防队更抗揍，胜率整体上移）");
    }

    /** 1 级卡池里最低的减伤率（万分比）。 */
    private static long lowestMitigation(SharedConfig cfg, BattleTuning tuning) {
        long min = Long.MAX_VALUE;
        for (RoleDef r : cfg.roles().values()) {
            if (!r.isHero()) {
                continue;
            }
            RoleDef.Stats s = cfg.statsAt(r, 1);
            min = Math.min(min, Math.min(tuning.mitigationPct(s.pdef()),
                    tuning.mitigationPct(s.mdef())));
        }
        return min;
    }

    /** 卡牌属性折算到指定等级；等级越高属性越高，但比例一致（不做压测调优）。 */
    private static List<UnitDef> toUnits(SharedConfig cfg, List<RoleDef> roles,
                                         int side, int level, int slotBase) {
        List<UnitDef> out = new ArrayList<>();
        int i = 0;
        for (RoleDef r : roles) {
            RoleDef.Stats s = cfg.statsAt(r, level);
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
            RoleDef.Stats s = cfg.statsAt(r, 1);
            System.out.printf("  %-6d %-11s %-8s %8d %8d %8d%n",
                    r.id(), r.profession(), r.defaultDamageType(),
                    s.pdef(), s.mdef(), s.pdef() + s.mdef());
        }
    }
}
