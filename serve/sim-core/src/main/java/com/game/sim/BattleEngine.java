package com.game.sim;

import java.util.ArrayList;
import java.util.List;

/**
 * 战斗模拟器（CTB 速度条行动制）。
 *
 * <p>本类是整个项目里唯一能改变「战斗结果」的代码。设计约束，逐条对应真实事故：
 * <ul>
 *   <li>无并发：一次调用一个线程，状态全在局部变量里。</li>
 *   <li>无浮点：全程 {@code long} 定点数。不同 CPU/JIT 对浮点中间优化不同，
 *       同一份代码可能给出不同的末位伤害，线上就会出现「昨天能过的关今天过不了」。</li>
 *   <li>无 {@code HashMap} 遍历：所有遍历都走有序 List 或显式扫描，顺序与插入顺序无关。</li>
 *   <li>无外部依赖：不读配置、不读数据库、不读时间、不读环境变量、不用静态可变状态。</li>
 * </ul>
 *
 * <p>同 seed + 同输入 = 同事件流 + 同 checksum。这条由 {@code DeterminismTest} 强制保证，
 * 改动本类后必须让它继续全绿。
 */
public final class BattleEngine {

    /**
     * CTB 时间基准。
     *
     * <p>行动条满值制下，攒满一条行动条需要 {@code CTB_BASE} 单位的战斗时间。
     * 取 1000 是为了让 spd=100 的单位正好 10 时间单位出手一次，
     * 而 {100, 300} 这类常见速度比在整数时间里能精确表达、不产生取整漂移。
     */
    private static final long CTB_BASE = 1000L;

    private BattleEngine() {
    }

    public static BattleResult simulate(BattleInput input, BattleTuning tuning) {
        if (!input.hasBothSides()) {
            throw new IllegalArgumentException("both sides must have at least one unit");
        }

        List<BattleEvent> events = new ArrayList<>();
        DeterministicRandom random = new DeterministicRandom(input.seed);

        // 内部运行时状态。列表顺序沿用输入的 (side, slot) 排序，全流程用下标比较，不依赖 hash。
        int n = input.units.size();
        long[] hp = new long[n];
        /** 当前有效最大生命：挂 hp buff 时上浮，buff 到期要跟着回落。 */
        long[] maxHp = new long[n];
        long[] actionBar = new long[n];
        int[] acts = new int[n];
        boolean[] alive = new boolean[n];

        // ---- 技能系统运行时状态（全部按下标，零依赖）
        List<SkillSpec>[] owned = ownedSkills(input);
        java.util.List<SkillExecutor.BuffStack>[] buffs = newBuffs(n);
        int[][] cooldowns = new int[n][];
        int[][] fireCount = new int[n][];
        for (int i = 0; i < n; i++) {
            int slots = owned[i].size();
            cooldowns[i] = new int[slots];
            fireCount[i] = new int[slots];
        }

        for (int i = 0; i < n; i++) {
            UnitDef u = input.units.get(i);
            maxHp[i] = u.maxHp;
            hp[i] = u.maxHp;
            alive[i] = true;
            // CTB 用「满值制」：行动条攒到自己的速度值才能出手，出手后清零。
            //
            // 为什么不是「出手后按速度累加」：那样快的一方行动条会一直领先，
            // 慢的一方在被打死之前一次都轮不上——实测 spd 300 vs 100 时
            // 慢速方出手 0 次，速度就成了纯粹的处刑工具。
            // 满值制下每"格"时间双方各攒 100/300，慢的一方只是先攒满而已，
            // 出手次数比 ≈ 3:1，这才是玩家理解的"快的人出手多"。
            actionBar[i] = 0L;
        }

        SkillExecutor.Context ctx = new SkillExecutor.Context(
                input.units, hp, alive, buffs, cooldowns, fireCount, owned,
                input.buffs, random, tuning);
        String[] unitIds = ctx.unitIds;

        long elapsed = 0L;
        events.add(new BattleEvent(0L, BattleEventType.BATTLE_START)
                .put("configVersion", input.configVersion));

        BattleResult.Outcome outcome;
        int round = 1;
        int actions = 0;
        int actedThisRound = 0;
        int aliveAtRoundStart = countAlive(alive);

        events.add(new BattleEvent(0L, BattleEventType.ROUND_START).put("round", round));

        // 开场触发：BATTLE_START 类被动技在此结算
        fireTriggers(ctx, owned, events, SkillSpec.ON_BATTLE_START, -1, elapsed, 0);

        while (true) {
            int allyAlive = 0;
            int enemyAlive = 0;
            for (int i = 0; i < n; i++) {
                if (!alive[i]) {
                    continue;
                }
                if (input.units.get(i).side == 1) {
                    allyAlive++;
                } else {
                    enemyAlive++;
                }
            }
            if (enemyAlive == 0) {
                outcome = BattleResult.Outcome.WIN;
                break;
            }
            if (allyAlive == 0) {
                outcome = BattleResult.Outcome.LOSE;
                break;
            }
            // 回合上限取 **input.maxRounds**，不是 tuning.maxRounds：
            // 同一场战斗的回合上限是这场战斗的属性（关卡定的），不是全局调参。
            // 两处都写着、只读一处的话，BattleInput.maxRounds 就成了摆设，
            // 而"字段存在 + 有校验 + 没人读"正是最难发现的一类问题。
            // 行动次数兜底取 tuning.actionHardCap（与 const 表同源），防止任何非预期的不终止分支
            if (round > input.maxRounds || actions >= tuning.actionHardCap) {
                outcome = decideByRemainingHp(input, tuning, hp, maxHp, alive);
                break;
            }

            // ---- CTB：行动条按「相对进度」计，满值恒为 CTB_BASE ----
            //
            // 每个单位的行动条按自己的速度比例增长：同样是 dt 时间，
            // spd 300 的涨 CTB_BASE/3，spd 100 的涨 CTB_BASE/10。
            // 攒满即可出手，出手扣掉一整条(=CTB_BASE)，剩余部分保留——
            // 所以快的一方在慢方行动期间攒够的多条，能连着打出来。
            // 出手次数比 ≈ 速度比，这才是"速度决定行动频率"应有的含义。
            //
            // 早先的两个错误都栽在这：①「出手后按 spd 累加」会让快方永远领先、
            // 慢方一次都轮不上；②「出手后清零」会把攒出的溢出全扔掉、
            // 出手次数被拉平成每轮一人一次。
            int actor = -1;
            long bestBar = Long.MIN_VALUE;
            boolean anyFull = false;
            for (int i = 0; i < n; i++) {
                if (alive[i] && actionBar[i] >= CTB_BASE) {
                    anyFull = true;
                }
            }
            long tick = 0L;
            if (!anyFull) {
                // 推进到"下一个能出手"的那一刻：各单位的 dt = (满 − 当前) × BASE / spd，取最小
                long bestDt = Long.MAX_VALUE;
                for (int i = 0; i < n; i++) {
                    if (!alive[i]) {
                        continue;
                    }
                    long spd = StatResolver.spd(input.units.get(i), buffs[i], input.buffs);
                    long need = CTB_BASE - actionBar[i];
                    long dt = (need * CTB_BASE + spd - 1L) / spd;
                    if (actor < 0 || dt < bestDt) {
                        actor = i;
                        bestDt = dt;
                        bestBar = actionBar[i];
                    }
                }
                tick = bestDt == Long.MAX_VALUE ? 0L : bestDt;
            } else {
                // 已有人攒满，不推进时间；按 actionBar 高者先动，同值按下标（天然稳定）
                for (int i = 0; i < n; i++) {
                    if (alive[i] && actionBar[i] >= CTB_BASE
                            && (actor < 0 || actionBar[i] > bestBar)) {
                        actor = i;
                        bestBar = actionBar[i];
                    }
                }
            }
            if (actor < 0) {
                outcome = BattleResult.Outcome.DRAW;
                break;
            }
            for (int i = 0; i < n; i++) {
                if (alive[i]) {
                    long spd = StatResolver.spd(input.units.get(i), buffs[i], input.buffs);
                    actionBar[i] += spd * tick / CTB_BASE;
                }
            }
            elapsed += tick;
            // 扣掉一整条，剩余进度保留（溢出即"还能再打"）。
            actionBar[actor] -= CTB_BASE;
            if (actionBar[actor] < 0L) {
                actionBar[actor] = 0L;
            }

            // 血量阈值类被动技在行动前判定：HP_BELOW 的条件是"行动那一刻血够低"，
            // 不是"这一回合开始时低"。放在 performAction 之后判定会晚一拍。
            fireTriggers(ctx, owned, events, SkillSpec.ON_HP_BELOW, actor, elapsed, 0);

            // HP_BELOW 结算后行动者可能已不在（理论上只有自伤类效果会这样），不再出手
            if (alive[actor]) {
                boolean castAny = performAction(events, actor, elapsed, ctx, owned);

                // 没打出任何技能就退回普攻。没有技能的单位本来就走普攻，
                // 所以这条只在"有技能但全部冷却中/无目标"时才真正生效。
                if (!castAny) {
                    performBasicAttack(input, tuning, random, events, actor, elapsed, ctx, owned);
                }
            }

            actedThisRound++;
            actions++;
            if (actedThisRound >= aliveAtRoundStart) {
                actedThisRound = 0;
                round++;
                aliveAtRoundStart = countAlive(alive);
                events.add(new BattleEvent(elapsed, BattleEventType.ROUND_START).put("round", round));
                // buff 到期会改变 maxHp（512 号加 1500 上限、99 回合），
                // 血量必须跟着回落，否则加血 buff 一过期人就是"凭空多出 1500 血"。
                SkillExecutor.tickBuffs(buffs, unitIds, elapsed, events);
                rebaseMaxHp(input, hp, maxHp, alive, buffs);
                SkillExecutor.tickCooldowns(cooldowns);
                fireTriggers(ctx, owned, events, SkillSpec.ON_ROUND_START, -1, elapsed, 0);
            }
        }

        events.add(new BattleEvent(elapsed, BattleEventType.BATTLE_END)
                .put("result", outcome.name()));

        long checksum = Checksum.of(events);
        return new BattleResult(input.battleId, input.seed, input.configVersion,
                outcome, Math.min(round, input.maxRounds), elapsed, events, checksum);
    }

    /**
     * 一个单位的行动：先尝试放技能，放不出来才普攻。
     *
     * <p><b>同一时刻多技能可触发时按 priority 降序、id 升序</b>。
     * 这个顺序必须写死并写进注释：它决定随机数的消费顺序，
     * 改了它就等于改了所有战斗结果。
     *
     * @return 是否真的打出了技能
     */
    private static boolean performAction(List<BattleEvent> events, int actor, long elapsed,
                                         SkillExecutor.Context ctx, List<SkillSpec>[] owned) {
        SkillSpec best = null;
        for (SkillSpec s : owned[actor]) {
            if (!SkillSpec.ON_TURN_READY.equals(s.triggerOn)) {
                continue;
            }
            if (!SkillExecutor.canFire(s, ctx, actor, 0, SkillSpec.ON_TURN_READY)) {
                continue;
            }
            if (best == null || higherPriority(s, best)) {
                best = s;
            }
        }
        if (best == null) {
            return false;
        }
        SkillExecutor.Outcome o =
                SkillExecutor.execute(best, ctx, actor, elapsed, 0);
        events.addAll(o.events);
        dispatchAftermath(ctx, owned, events, o, elapsed, 0);
        return !o.isEmpty();
    }

    /** priority 降序；相同则 id 升序。绝不用"后遇到的就替换"这种隐式顺序。 */
    private static boolean higherPriority(SkillSpec a, SkillSpec b) {
        if (a.priority != b.priority) {
            return a.priority > b.priority;
        }
        return a.id < b.id;
    }

    /**
     * 普攻。没有技能、冷却中或无目标时的兜底。
     *
     * <p>选目标不消费随机数（九宫格寻敌是确定的）；随机数消费顺序固定为「暴击判定 → 伤害浮动」。
     */
    private static void performBasicAttack(BattleInput input, BattleTuning tuning,
                                          DeterministicRandom random, List<BattleEvent> events,
                                          int actor, long elapsed, SkillExecutor.Context ctx,
                                          List<SkillSpec>[] owned) {
        UnitDef self = input.units.get(actor);

        // 普攻目标走九宫格单体寻敌（00 §2.2），与 ENEMY_SINGLE 技能同一个实现。
        // 早先这里是"在所有存活敌人里随机挑一个"：后排和前排同样挨打，
        // 站位设计在出手最多的动作上完全失效。
        List<Integer> picked = TargetSelector.select(input.units, ctx.hp, ctx.alive,
                actor, SkillSpec.T_ENEMY_SINGLE, random);
        if (picked.isEmpty()) {
            return;
        }
        int target = picked.get(0);
        UnitDef foe = input.units.get(target);

        events.add(new BattleEvent(elapsed, BattleEventType.SKILL_CAST)
                .put("caster", ctx.unitIds[actor])
                .put("targets", ctx.unitIds[target])
                .put("skillId", 0L));

        Damage d = calcDamage(tuning, random, self, foe, self.damageType, ctx, actor, target);
        SkillExecutor.Outcome o = new SkillExecutor.Outcome();
        SkillExecutor.applyDamage(ctx, actor, target, d.value, d.crit, 0, elapsed, 0, o);
        events.addAll(o.events);
        dispatchAftermath(ctx, owned, events, o, elapsed, 0);
    }

    /**
     * 一次出手结算完之后，派发它引起的被动：先 ON_HIT（挨打者反应），再 ALLY_DEAD（阵亡者的友军反应）。
     *
     * <p>顺序写死：受击单位按下标升序、去重（AOE 打中三个人就是三个人各触发一次，
     * 同一人挨两段只触发一次）；阵亡按发生顺序，每死一个，<b>其同侧存活单位</b>按下标升序各触发一次。
     * 被动自己打出的伤害/击杀继续递归派发，深度由 {@code triggerDepthLimit} 截断。
     *
     * <p>ALLY_DEAD 早先是"击杀者自己触发"——凶手给自己上 buff，与描述
     * 「每当有友军阵亡」正好相反；ON_HIT 则根本没人派发，配了也永远不触发。
     */
    private static void dispatchAftermath(SkillExecutor.Context ctx, List<SkillSpec>[] owned,
                                          List<BattleEvent> events, SkillExecutor.Outcome o,
                                          long elapsed, int depth) {
        if (o.hit.isEmpty() && o.killed.isEmpty()) {
            return;
        }
        java.util.TreeSet<Integer> victims = new java.util.TreeSet<>(o.hit);
        for (int t : victims) {
            if (ctx.alive[t]) {
                fireTriggers(ctx, owned, events, SkillSpec.ON_HIT, t, elapsed, depth + 1);
            }
        }
        for (int dead : o.killed) {
            int side = ctx.units.get(dead).side;
            for (int i = 0; i < ctx.units.size(); i++) {
                if (i != dead && ctx.alive[i] && ctx.units.get(i).side == side) {
                    fireTriggers(ctx, owned, events, SkillSpec.ON_ALLY_DEAD, i, elapsed, depth + 1);
                }
            }
        }
    }

    /**
     * 扫描并结算某一类触发事件。
     *
     * <p>顺序固定为 <b>(side, slot, 技能列表下标)</b> 升序——不依赖任何 hash。
     * 这条顺序决定了被动技之间的先后，而被动技会改变血量，进而影响后续判定，
     * 所以它必须是结果的一部分，不能是"随便一个稳定顺序"。
     *
     * @param single 只结算这一个单位（= -1 时结算全体）
     */
    @SuppressWarnings("unchecked")
    private static void fireTriggers(SkillExecutor.Context ctx, List<SkillSpec>[] owned,
                                     List<BattleEvent> events, String eventName,
                                     int single, long elapsed, int depth) {
        if (depth > ctx.tuning.triggerDepthLimit) {
            return;
        }
        for (int i = 0; i < owned.length; i++) {
            if (single >= 0 && i != single) {
                continue;
            }
            if (!ctx.alive[i]) {
                continue;
            }
            List<SkillSpec> list = owned[i];
            for (int si = 0; si < list.size(); si++) {
                SkillSpec s = list.get(si);
                if (!SkillExecutor.canFire(s, ctx, i, depth, eventName)) {
                    continue;
                }
                // 被动可能在前一个被动结算时被打死（反击打死了另一个持有者）
                if (!ctx.alive[i]) {
                    break;
                }
                SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, i, elapsed, depth);
                events.addAll(o.events);
                dispatchAftermath(ctx, owned, events, o, elapsed, depth);
            }
        }
    }

    /** 每个单位实际持有的技能（按 skillIds 顺序，跳过未配置的 id）。 */
    private static List<SkillSpec>[] ownedSkills(BattleInput input) {
        @SuppressWarnings("unchecked")
        List<SkillSpec>[] owned = new List[input.units.size()];
        for (int i = 0; i < owned.length; i++) {
            UnitDef u = input.units.get(i);
            List<SkillSpec> list = new ArrayList<>();
            if (u.skillIds != null) {
                for (int id : u.skillIds) {
                    SkillSpec s = input.skills.get(id);
                    if (s != null) {
                        list.add(s);
                    }
                }
            }
            owned[i] = list;
        }
        return owned;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static java.util.List<SkillExecutor.BuffStack>[] newBuffs(int n) {
        // 泛型数组不能直接 new，只能借原始类型绕一次——这是 Java 的语言限制，
        // 不是可以"优化掉"的东西。
        java.util.List<SkillExecutor.BuffStack>[] buffs =
                (java.util.List<SkillExecutor.BuffStack>[]) new java.util.List[n];
        for (int i = 0; i < n; i++) {
            buffs[i] = new ArrayList<>();
        }
        return buffs;
    }

    /** 一次伤害结算的产物：伤害值 + 是否暴击。 */
    private static final class Damage {
        final long value;
        final boolean crit;

        Damage(long value, boolean crit) {
            this.value = value;
            this.crit = crit;
        }
    }

    /**
     * 伤害公式。全部定点数运算，顺序即文档 §2.2 的顺序。
     *
     * <p>减法模型：减伤 = def / (def + K)，防御越高收益递减但永不 100% 免疫。
     *
     * <p><b>攻击与防御都取 {@link StatResolver} 的值</b>（含 buff），
     * 打哪种防由伤害类型决定（02 §2.2）：PHYSICAL 减物防，MAGIC 减法防。
     * 攻击方用的是**技能**的伤害类型（普攻才用单位自己的）。
     */
    private static Damage calcDamage(BattleTuning tuning, DeterministicRandom random,
                                     UnitDef self, UnitDef foe, String damageType,
                                     SkillExecutor.Context ctx, int actor, int target) {
        long atkEff = StatResolver.atk(self, ctx.buffs[actor], ctx.buffSpecs);
        long defEff = UnitDef.Builder.DamageType.MAGIC.equals(damageType)
                ? StatResolver.mdef(foe, ctx.buffs[target], ctx.buffSpecs)
                : StatResolver.pdef(foe, ctx.buffs[target], ctx.buffSpecs);
        long mitigation = tuning.mitigationPct(defEff);
        long dmg = atkEff * self.atkCoef / BattleTuning.SCALE;
        dmg = dmg * (BattleTuning.SCALE - mitigation) / BattleTuning.SCALE;
        boolean crit = random.hit(StatResolver.crit(self, ctx.buffs[actor], ctx.buffSpecs));
        if (crit) {
            dmg = dmg * (BattleTuning.SCALE + self.critDmg) / BattleTuning.SCALE;
        }
        int v = random.nextIntInclusive((int) -tuning.variancePct, (int) tuning.variancePct);
        dmg = dmg * (BattleTuning.SCALE + v) / BattleTuning.SCALE;
        return new Damage(dmg < 1 ? 1 : dmg, crit);
    }

    private static int countAlive(boolean[] alive) {
        int c = 0;
        for (boolean b : alive) {
            if (b) {
                c++;
            }
        }
        return c;
    }

    /**
     * 重算每个单位的有效最大生命，并让当前血量按<b>原血线比例</b>跟随。
     *
     * <p>为什么按比例而不是直接加减：512 号给全队 +1500 上限，如果在挂上瞬间
     * 直接把当前血量也 +1500，一个 10% 血的人会瞬间变成"血量接近满"——
     * 那不是加血 buff，那是群体满血复活。比例跟随让血线位置不变，
     * 玩家看到的始终是"人变厚了"，不是"人被治了"。
     *
     * <p>只对存活单位做：死人不需要维持血线，复活时按配置血量重设。
     */
    private static void rebaseMaxHp(BattleInput input, long[] hp, long[] maxHp,
                                     boolean[] alive,
                                     java.util.List<SkillExecutor.BuffStack>[] buffs) {
        for (int i = 0; i < maxHp.length; i++) {
            long next = StatResolver.maxHp(input.units.get(i), buffs[i], input.buffs);
            if (next == maxHp[i]) {
                continue;
            }
            if (alive[i]) {
                hp[i] = StatResolver.scaleHp(hp[i], maxHp[i], next);
            }
            maxHp[i] = next;
        }
    }

    /**
     * 回合耗尽的判定：比较双方剩余血量百分比。
     *
     * <p>{@code drawMargin = 0} 时用交叉相乘（hpA * maxHpB vs hpB * maxHpA）精确比较，避免浮点；
     * 否则两边百分比（万分比）相差不超过 {@code drawMargin} 即判平。
     *
     * <p><b>平局归属</b>（01 §3.2）：{@code drawWinnerIsDefender} 时平局判防守方胜。
     * 约定 side 1 是发起方（推关的玩家、天梯的挑战者），所以平局 = 发起方 LOSE——
     * 玩家不会在关卡里卡在一个"平了算什么"的结果上。
     */
    private static BattleResult.Outcome decideByRemainingHp(BattleInput input, BattleTuning tuning,
                                                            long[] hp, long[] maxHp,
                                                            boolean[] alive) {
        long ally = 0;
        long allyMax = 0;
        long enemy = 0;
        long enemyMax = 0;
        for (int i = 0; i < hp.length; i++) {
            if (input.units.get(i).side == 1) {
                allyMax += maxHp[i];
                if (alive[i]) {
                    ally += hp[i];
                }
            } else {
                enemyMax += maxHp[i];
                if (alive[i]) {
                    enemy += hp[i];
                }
            }
        }
        int cmp;
        if (tuning.drawMargin <= 0) {
            cmp = Long.compare(ally * enemyMax, enemy * allyMax);
        } else {
            long allyPct = allyMax == 0 ? 0 : ally * BattleTuning.SCALE / allyMax;
            long enemyPct = enemyMax == 0 ? 0 : enemy * BattleTuning.SCALE / enemyMax;
            cmp = Math.abs(allyPct - enemyPct) <= tuning.drawMargin ? 0 : Long.compare(allyPct, enemyPct);
        }
        if (cmp > 0) {
            return BattleResult.Outcome.WIN;
        }
        if (cmp < 0) {
            return BattleResult.Outcome.LOSE;
        }
        return tuning.drawWinnerIsDefender ? BattleResult.Outcome.LOSE : BattleResult.Outcome.DRAW;
    }
}