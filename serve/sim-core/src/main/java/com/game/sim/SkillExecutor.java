package com.game.sim;

import java.util.ArrayList;
import java.util.List;

/**
 * 技能解释执行器：按配置把"触发条件 + 效果链"跑起来。
 *
 * <p><b>主动被动不分成两套执行器</b>（doc/04 §2.4）。一个主动技就是
 * {@code trigger.on == TURN_READY} 的技能，被动技就是其余触发类型，
 * 它们走完全相同的代码路径。分成两套的话，同一个"目标选择 + 效果结算"
 * 会被抄两遍，而两遍迟早会不一样。
 *
 * <p><b>触发链深度上限</b>（{@code triggerDepthLimit}）：反击触发反击会无限套娃。
 * 这里每层递归都带深度计数，超了直接不再展开——宁可少打一刀，也不能卡死线程。
 *
 * <p>本类<b>不持有任何状态</b>：冷却、触发次数、血量都由调用方（{@link BattleEngine}）
 * 的数组按下标管理。本类只做纯函数式的"判定"与"结算"，这样它可以脱离整场战斗单测。
 */
public final class SkillExecutor {

    /** 技能执行上下文：调用方把战场状态以只读方式传进来。 */
    public static final class Context {
        public final List<UnitDef> units;
        public final long[] hp;
        public final boolean[] alive;
        /** 每个单位身上的 buff（内层：buffId / 剩余回合 / 层数）。 */
        public final java.util.List<BuffStack>[] buffs;
        /** 每个单位每个技能的剩余冷却。 */
        public final int[][] cooldowns;
        /** 每个单位每个技能已触发次数，用于 limitPerBattle。 */
        public final int[][] fireCount;
        /** 每个单位<b>实际持有</b>的技能列表，顺序即 role.json 的 skills 数组。 */
        public final java.util.List<SkillSpec>[] owned;
        /** buff 配置表：id → 规格。属性取值与能否驱散都要查它。 */
        public final java.util.Map<Integer, BuffSpec> buffSpecs;
        /**
         * v2: shield value. Damage eats shield before HP; hitting zero fires ON_SHIELD_BREAK.
         *
         * <p>v1 has no shield, so this array is all-zero in compat mode and behavior
         * is bit-identical to v1.
         */
        public final long[] shield;
        /** v2: energy 0~10000. Constant zero in compat mode. */
        public final int[] energy;
        /**
         * v2: per-unit v2 buff states (coexists with {@link #buffs}).
         *
         * <p>Compat mode only uses {@link #buffs}; the v2 list is used only when new
         * mechanics are on. The two are never mixed, so a value cannot be counted twice.
         */
        public final java.util.List<BuffState>[] buffStates;
        /** v2: current round number (starts at 1). Used by ROUND_GE / ROUND_LT. */
        public int round;
        /** v2: current event context (attacker / victim / damage). Used by ATTACKER / STRUCK_BY. */
        private TriggerContext triggerContext = TriggerContext.NONE;

        /** Sets the current event context. The engine writes it before dispatching triggers. */
        public void setTriggerContext(TriggerContext ctx) {
            this.triggerContext = ctx == null ? TriggerContext.NONE : ctx;
        }

        /** Current event context; {@link TriggerContext#NONE} when there is none. */
        public TriggerContext triggerContext() {
            return triggerContext;
        }
        public final DeterministicRandom random;
        public final BattleTuning tuning;
        /**
         * 每个单位在战报里的唯一 id（{@code p0}~{@code p8} / {@code e0}~{@code e8}，
         * 即 side + slot）。<b>全场只有这一份</b>，技能、普攻、被动触发都从这里取。
         *
         * <p>不用 cardId 拼：敌方常有同 id 的小兵（三个黄巾兵），{@code e_20001}
         * 会撞名，客户端就分不清打的是哪一个。(side, slot) 由 {@link BattleInput} 保证唯一。
         */
        public final String[] unitIds;

        @SuppressWarnings("unchecked")
        public Context(List<UnitDef> units, long[] hp, boolean[] alive,
                       java.util.List<BuffStack>[] buffs, int[][] cooldowns, int[][] fireCount,
                       java.util.List<SkillSpec>[] owned,
                       java.util.Map<Integer, BuffSpec> buffSpecs,
                       DeterministicRandom random, BattleTuning tuning) {
            this(units, hp, alive, buffs, cooldowns, fireCount, owned, buffSpecs,
                    random, tuning, null, null, null);
        }

        /** v2 full constructor: with shield, energy and v2 buff states. */
        @SuppressWarnings("checkstyle:ParameterNumber")
        public Context(List<UnitDef> units, long[] hp, boolean[] alive,
                       java.util.List<BuffStack>[] buffs, int[][] cooldowns, int[][] fireCount,
                       java.util.List<SkillSpec>[] owned,
                       java.util.Map<Integer, BuffSpec> buffSpecs,
                       DeterministicRandom random, BattleTuning tuning,
                       long[] shield, int[] energy,
                       java.util.List<BuffState>[] buffStates) {
            this.units = units;
            this.hp = hp;
            this.alive = alive;
            this.buffs = buffs;
            this.cooldowns = cooldowns;
            this.fireCount = fireCount;
            this.owned = owned;
            this.buffSpecs = buffSpecs;
            this.random = random;
            this.tuning = tuning;
            this.shield = shield;
            this.energy = energy;
            this.buffStates = buffStates;
            this.unitIds = new String[units.size()];
            for (int i = 0; i < unitIds.length; i++) {
                unitIds[i] = unitIdOf(units.get(i));
            }
        }

        /**
         * 测试便捷构造：所有单位的技能列表都是 {@code owned}。
         *
         * <p>仅供单测使用——线上每个单位的技能不同，走
         * {@link #Context} 的完整构造。
         */
        public Context(List<UnitDef> units, long[] hp, boolean[] alive,
                       java.util.List<BuffStack>[] buffs, int[][] cooldowns, int[][] fireCount,
                       List<SkillSpec> ownedForEveryone, DeterministicRandom random,
                       BattleTuning tuning) {
            this(units, hp, alive, buffs, cooldowns, fireCount,
                    uniform(ownedForEveryone, units.size()),
                    java.util.Map.of(), random, tuning);
        }

        @SuppressWarnings("unchecked")
        private static java.util.List<SkillSpec>[] uniform(List<SkillSpec> owned, int n) {
            java.util.List<SkillSpec>[] out = (java.util.List<SkillSpec>[]) new java.util.List[n];
            for (int i = 0; i < n; i++) {
                out[i] = owned;
            }
            return out;
        }
    }

    /** 一个已挂载的 buff。 */
    public static final class BuffStack {
        public final int buffId;
        public final int type;      // 1 = 加益 BUFF，2 = 减益 DEBUFF
        public int rounds;          // 剩余回合
        public int stacks;

        public BuffStack(int buffId, int type, int rounds, int stacks) {
            this.buffId = buffId;
            this.type = type;
            this.rounds = rounds;
            this.stacks = stacks;
        }
    }

    /** 执行结果：本次动作实际发生了什么，全部按发生顺序记录。 */
    public static final class Outcome {
        public final List<BattleEvent> events = new ArrayList<>();
        /** 实际造成的伤害，按目标下标。 */
        public final List<long[]> damages = new ArrayList<>();
        /** 本次挨了伤害的单位（按发生顺序，可能重复）：引擎据此派发 ON_HIT。 */
        public final List<Integer> hit = new ArrayList<>();
        /** 本次被打死的单位（按发生顺序）：引擎据此派发 ALLY_DEAD。 */
        public final List<Integer> killed = new ArrayList<>();

        public boolean isEmpty() {
            return events.isEmpty();
        }
    }

    private SkillExecutor() {
    }

    /** 判断某技能此刻能否触发。 */
    public static boolean canFire(SkillSpec s, Context ctx, int actor, int depth,
                                  String eventName) {
        if (depth > ctx.tuning.triggerDepthLimit) {
            return false;
        }
        if (!s.triggerOn.equals(eventName)) {
            return false;
        }
        if (s.isDeathGuard()) {
            // 免死技只在致命伤害那一刻由 applyDamage 拦截，不走常规派发
            return false;
        }
        int slot = slotOf(ctx.owned[actor], s.id);
        if (slot < 0 || ctx.cooldowns[actor][slot] > 0) {
            return false;
        }
        if (s.limitPerBattle >= 0 && ctx.fireCount[actor][slot] >= s.limitPerBattle) {
            return false;
        }
        if (SkillSpec.ON_HP_BELOW.equals(eventName)) {
            if (!ctx.alive[actor]) {
                return false;
            }
            long maxHp = StatResolver.maxHp(ctx.units.get(actor), ctx.buffs[actor], ctx.buffSpecs);
            if (maxHp <= 0) {
                return false;
            }
            // 血量百分比 万分比 比较，全程 long 不用浮点
            long pct = ctx.hp[actor] * SkillSpec.SCALE / maxHp;
            if (pct > s.triggerPct) {
                return false;
            }
        }
        return true;
    }

    /**
     * 执行一个技能。
     *
     * @param depth 触发链深度，0 = 第一层
     */
    public static Outcome execute(SkillSpec s, Context ctx, int actor, long elapsed, int depth) {
        Outcome out = new Outcome();
        int slot = slotOf(ctx.owned[actor], s.id);
        if (slot < 0) {
            return out;
        }

        // 先把每个效果的目标**解析一次**，再决定要不要算作"空放"。
        //
        // 这里刻意不用技能级 targetType 做空放判定：效果可以覆盖目标，
        // 技能级写 ENEMY_ALL、效果打 ALLY_ALL 是合法配置（治疗技挂在
        // "打全场"技能下）。若按技能级判定，敌人全死时会把整个技能吞掉，
        // 友方一个都治不到——而且从战报上看只是"这次没放技能"，极难排查。
        List<List<Integer>> perEffect = new ArrayList<>(s.effects.size());
        boolean anyTarget = false;
        for (SkillSpec.EffectSpec e : s.effects) {
            List<Integer> t = selectFor(e, s, ctx, actor);
            perEffect.add(t);
            anyTarget |= !t.isEmpty();
        }

        if (!anyTarget) {
            // 所有效果都没有目标：不消耗冷却、不计触发次数。
            // "空放"如果也进冷却，玩家会觉得技能凭空消失了一次。
            return out;
        }

        ctx.cooldowns[actor][slot] = s.cooldown;
        ctx.fireCount[actor][slot]++;

        out.events.add(new BattleEvent(elapsed, BattleEventType.SKILL_CAST)
                .put("caster", ctx.unitIds[actor])
                .put("targets", joinIds(ctx, union(perEffect)))
                .put("skillId", (long) s.id));

        for (int i = 0; i < s.effects.size(); i++) {
            applyEffect(s.effects.get(i), s, ctx, actor, elapsed, depth, out, perEffect.get(i));
        }
        return out;
    }

    /**
     * 解析一个效果的目标。
     *
     * <p>REVIVE 必须能看到已阵亡的友方。普通目标选择一律只挑存活的单位——
     * 那是正确的（不能给死人上 buff、也不能打死人），但复活恰恰需要反过来。
     *
     * <p><b>每个效果只解析一次</b>：{@code ENEMY_RANDOM} 会消费随机源，
     * 若这里解析一次、结算时再解析一次，随机数会被消费两轮，
     * 打中的还可能不是同一个——那就不是"随机"而是"随机两次"。
     */
    private static List<Integer> selectFor(SkillSpec.EffectSpec e, SkillSpec s,
                                           Context ctx, int actor) {
        String targetType = e.effectiveTarget(s.targetType);
        return SkillSpec.E_REVIVE.equals(e.type)
                ? TargetSelector.selectIncludingDead(ctx.units, ctx.alive, actor, targetType)
                : TargetSelector.select(ctx.units, ctx.hp, ctx.alive,
                        actor, targetType, ctx.random);
    }

    /**
     * 多个效果的目标去重合并，下标升序——战报里的 targets 字段要能说明"打到了谁"。
     *
     * <p>用 {@link java.util.TreeSet} 而不是 HashSet：战报要参与跨语言 checksum 对拍，
     * 任何一处 hash 顺序都会让两端算出不同的值。
     */
    private static List<Integer> union(List<List<Integer>> lists) {
        java.util.TreeSet<Integer> all = new java.util.TreeSet<>();
        for (List<Integer> l : lists) {
            if (l != null) {
                all.addAll(l);
            }
        }
        return new ArrayList<>(all);
    }

    private static void applyEffect(SkillSpec.EffectSpec e, SkillSpec s, Context ctx,
                                    int actor, long elapsed, int depth, Outcome out,
                                    List<Integer> targets) {
        switch (e.type) {
            case SkillSpec.E_DAMAGE: {
                for (int t : targets) {
                    if (!ctx.alive[t]) {
                        continue;
                    }
                    Hit h = calcDamage(e, s, ctx, actor, t, targets);
                    applyDamage(ctx, actor, t, h.value(), h.crit(), s.id, elapsed, depth, out);
                }
                return;
            }
            case SkillSpec.E_HEAL: {
                for (int t : targets) {
                    if (!ctx.alive[t]) {
                        continue;
                    }
                    long maxHp = StatResolver.maxHp(ctx.units.get(t), ctx.buffs[t], ctx.buffSpecs);
                    // 治疗的基数跟着**目标**走：attr=MAX_HP 指目标的上限，
                    // 传施法者的 maxHp 会让同一个奶量在不同目标身上差出好几倍。
                    // 注意必须乘 coef——少了这一步 "coef=0 的绝对量治疗" 会变成
                    // 按 maxHp 全力治疗，一次小奶直接把满血以外的都拉满。
                    long amount = baseValue(e, ctx, t) * e.coef / SkillSpec.SCALE;
                    amount = Math.max(amount, e.value);
                    long healed = Math.min(amount, maxHp - ctx.hp[t]);
                    if (healed <= 0) {
                        continue;
                    }
                    ctx.hp[t] += healed;
                    out.events.add(new BattleEvent(elapsed, BattleEventType.HEAL)
                            .put("src", ctx.unitIds[actor])
                            .put("dst", ctx.unitIds[t])
                            .put("value", healed)
                            .put("hpAfter", ctx.hp[t]));
                }
                return;
            }
            case SkillSpec.E_BUFF:
            case SkillSpec.E_DEBUFF: {
                int buffType = SkillSpec.E_BUFF.equals(e.type) ? 1 : 2;
                for (int t : targets) {
                    addBuff(ctx, t, e.buffId, buffType, e.rounds);
                    out.events.add(new BattleEvent(elapsed, BattleEventType.BUFF_ADD)
                            .put("unitId", ctx.unitIds[t])
                            .put("buffId", (long) e.buffId)
                            .put("rounds", (long) e.rounds));
                }
                return;
            }
            case SkillSpec.E_DISPEL: {
                for (int t : targets) {
                    // 每驱散一个发一条 BUFF_REMOVE（带 buffId）：客户端要知道摘掉哪个图标，
                    // 只给一个 count 它只能猜（01 §4.2 协议字段为 unitId + buffId）。
                    for (int buffId : removeBuffs(ctx, t, (int) Math.min(e.value, Integer.MAX_VALUE))) {
                        out.events.add(new BattleEvent(elapsed, BattleEventType.BUFF_REMOVE)
                                .put("unitId", ctx.unitIds[t])
                                .put("buffId", (long) buffId));
                    }
                }
                return;
            }
            case SkillSpec.E_REVIVE: {
                for (int t : targets) {
                    if (ctx.alive[t]) {
                        continue;
                    }
                    ctx.alive[t] = true;
                    ctx.hp[t] = Math.max(1L, e.value);
                    out.events.add(new BattleEvent(elapsed, BattleEventType.HEAL)
                            .put("src", ctx.unitIds[actor])
                            .put("dst", ctx.unitIds[t])
                            .put("value", ctx.hp[t])
                            .put("hpAfter", ctx.hp[t])
                            .put("revive", true));
                }
                return;
            }
            default:
                throw new IllegalArgumentException("未知 effect type: " + e.type);
        }
    }

    /**
     * 技能伤害 = 基数 × 系数 × 条件加成 − 减伤。
     *
     * <p>与 {@link BattleEngine} 的普攻公式同构，差别只在多三项：
     * 基数可由 {@code attr} 切换、技能自带 {@code variance}、以及 {@code penDefPct} 破防。
     * 破防的处理方式是<b>把防御值按比例打折</b>再进减伤公式——
     * 直接跳过减伤会让破防变成无敌，那不是破防。
     */
    private static Hit calcDamage(SkillSpec.EffectSpec e, SkillSpec s, Context ctx,
                                  int actor, int target, List<Integer> targets) {
        UnitDef self = ctx.units.get(actor);
        UnitDef foe = ctx.units.get(target);

        long coef = e.coef;
        if (e.cond != null && !e.cond.isBlank() && conditionMet(e.cond, ctx, actor, targets)) {
            coef += e.condCoefBonus;
        }

        long raw = baseValue(e, ctx, actor) * coef / SkillSpec.SCALE;
        long defense = defenseAgainst(e, s, ctx, target);
        if (e.penDefPct > 0) {
            defense = defense * (SkillSpec.SCALE - Math.min(e.penDefPct, SkillSpec.SCALE))
                    / SkillSpec.SCALE;
        }
        long mitigation = ctx.tuning.mitigationPct(defense);
        long dmg = raw * (SkillSpec.SCALE - mitigation) / SkillSpec.SCALE;

        boolean crit = false;
        if (e.crit) {
            crit = ctx.random.hit(StatResolver.crit(self, ctx.buffs[actor], ctx.buffSpecs));
            if (crit) {
                dmg = dmg * (SkillSpec.SCALE + self.critDmg) / SkillSpec.SCALE;
            }
        }
        long variance = e.variance > 0 ? e.variance : ctx.tuning.variancePct;
        long v = ctx.random.nextIntInclusive((int) -variance, (int) variance);
        dmg = dmg * (SkillSpec.SCALE + v) / SkillSpec.SCALE;
        return new Hit(dmg < ctx.tuning.minDamage ? ctx.tuning.minDamage : dmg, crit);
    }

    /** 一次伤害计算的产物：伤害值 + 是否暴击（暴击要进战报给客户端飘字）。 */
    record Hit(long value, boolean crit) {
    }

    /**
     * 把一次伤害落到目标身上。<b>技能与普攻共用这一处</b>——扣血、DAMAGE/UNIT_DEAD 事件、
     * 免死拦截、ON_HIT/ALLY_DEAD 的登记都只写一遍，不会出现"技能打死会触发、普攻打死不触发"。
     *
     * <p>DAMAGE 事件字段与 01 §4.2 协议一致：{@code src, dst, value, crit, hpAfter, skillId}
     * （普攻 skillId = 0）。客户端血条直接跳 {@code hpAfter}，不自己减。
     *
     * <p><b>免死</b>：伤害足以致死且目标持有可用的免死技（{@link SkillSpec#isDeathGuard}）时，
     * 血量停在 REVIVE 配的值（至少 1），随后发该技能的 SKILL_CAST，并结算它的其余效果。
     */
    static void applyDamage(Context ctx, int src, int t, long dmg, boolean crit, int skillId,
                            long elapsed, int depth, Outcome out) {
        long applied = Math.min(dmg, ctx.hp[t]);
        SkillSpec guard = applied >= ctx.hp[t] ? readyDeathGuard(ctx, t) : null;
        long guardHp = 0L;
        if (guard != null) {
            guardHp = Math.max(1L, reviveValue(guard));
            applied = Math.max(0L, ctx.hp[t] - guardHp);
        }
        ctx.hp[t] -= applied;
        out.damages.add(new long[] {t, applied});
        out.hit.add(t);
        out.events.add(new BattleEvent(elapsed, BattleEventType.DAMAGE)
                .put("src", ctx.unitIds[src])
                .put("dst", ctx.unitIds[t])
                .put("value", applied)
                .put("crit", crit)
                .put("hpAfter", ctx.hp[t])
                .put("skillId", (long) skillId));

        if (guard != null) {
            int slot = slotOf(ctx.owned[t], guard.id);
            ctx.cooldowns[t][slot] = guard.cooldown;
            ctx.fireCount[t][slot]++;
            out.events.add(new BattleEvent(elapsed, BattleEventType.SKILL_CAST)
                    .put("caster", ctx.unitIds[t])
                    .put("targets", ctx.unitIds[t])
                    .put("skillId", (long) guard.id));
            for (SkillSpec.EffectSpec e : guard.effects) {
                if (!SkillSpec.E_REVIVE.equals(e.type)) {
                    applyEffect(e, guard, ctx, t, elapsed, depth, out, selectFor(e, guard, ctx, t));
                }
            }
            return;
        }
        if (ctx.hp[t] <= 0) {
            ctx.alive[t] = false;
            out.killed.add(t);
            out.events.add(new BattleEvent(elapsed, BattleEventType.UNIT_DEAD)
                    .put("unitId", ctx.unitIds[t]));
        }
    }

    /** 目标身上第一个可用的免死技（按技能列表顺序）；没有返回 null。 */
    private static SkillSpec readyDeathGuard(Context ctx, int t) {
        List<SkillSpec> list = ctx.owned[t];
        for (int slot = 0; slot < list.size(); slot++) {
            SkillSpec s = list.get(slot);
            if (!s.isDeathGuard() || ctx.cooldowns[t][slot] > 0) {
                continue;
            }
            if (s.limitPerBattle >= 0 && ctx.fireCount[t][slot] >= s.limitPerBattle) {
                continue;
            }
            return s;
        }
        return null;
    }

    private static long reviveValue(SkillSpec s) {
        for (SkillSpec.EffectSpec e : s.effects) {
            if (SkillSpec.E_REVIVE.equals(e.type)) {
                return e.value;
            }
        }
        return 1L;
    }

    /**
     * 打哪种防，仍走 {@link UnitDef#defenseAgainst} 的口径——
     * 只是把 buff 加成插进去，而不是另写一份三元。
     */
    private static long defenseAgainst(SkillSpec.EffectSpec e, SkillSpec s,
                                       Context ctx, int target) {
        UnitDef foe = ctx.units.get(target);
        return UnitDef.Builder.DamageType.MAGIC.equals(s.damageType)
                ? StatResolver.mdef(foe, ctx.buffs[target], ctx.buffSpecs)
                : StatResolver.pdef(foe, ctx.buffs[target], ctx.buffSpecs);
    }

    /**
     * 按 {@code effect.attr} 取基数（已含 buff 加成），再乘上 {@code coef}。
     *
     * @throws IllegalArgumentException attr 未配置或取值不在白名单内
     */
    private static long baseValue(SkillSpec.EffectSpec e, Context ctx, int actor) {
        UnitDef self = ctx.units.get(actor);
        String attr = e.attr == null ? SkillSpec.A_ATTACK : e.attr;
        switch (attr) {
            case SkillSpec.A_ATTACK:
                return StatResolver.atk(self, ctx.buffs[actor], ctx.buffSpecs);
            case SkillSpec.A_MAX_HP:
                return StatResolver.maxHp(self, ctx.buffs[actor], ctx.buffSpecs);
            case SkillSpec.A_CURRENT_HP:
                return Math.max(0L, ctx.hp[actor]);
            default:
                throw new IllegalArgumentException(
                        "未知 attr: " + attr + "，合法取值为 " + SkillSpec.ATTRS);
        }
    }

    /**
     * 条件表达式。格式：{@code 条件名} 或 {@code !条件名}。
     *
     * <p>MVP 只实现配置里真实存在的 {@code TARGET_COUNT_LT_3}（技能 20008）。
     * 遇到白名单外的条件直接抛异常——<b>不静默当作不成立</b>：
     * 那会让配错的技能少一段伤害却没人发现，等数值对不上时早已查不到源头。
     */
    private static boolean conditionMet(String cond, Context ctx, int actor, List<Integer> targets) {
        String c = cond.startsWith("!") ? cond.substring(1) : cond;
        boolean neg = cond.startsWith("!");
        boolean actual;
        if (SkillSpec.C_TARGET_COUNT_LT_3.equals(c)) {
            actual = targets.size() < 3;
        } else {
            throw new IllegalArgumentException(
                    "未知条件表达式: " + c + "，MVP 只支持 " + SkillSpec.CONDITIONS
                            + "（新增条件必须同时在 skill.json 里有真实用例，否则等于没测过的代码）");
        }
        return neg != actual;
    }

    // ------------------------------------------------------------ buff 与工具

    /**
     * 挂 buff。
     *
     * <p><b>不可叠的 buff 重复施加不涨层数</b>，只把持续回合取大值。
     * 之前这里无条件 {@code stacks++}，等于"def+3000 挂两次就变 def+6000"，
     * 而配置里 501 明写 {@code stackable:false}——配置说了不算，才最要命。
     */
    private static void addBuff(Context ctx, int target, int buffId, int type, int rounds) {
        java.util.List<BuffStack> list = ctx.buffs[target];
        BuffSpec spec = ctx.buffSpecs.get(buffId);
        if (spec == null) {
            throw new IllegalArgumentException("buff id 未配置: " + buffId);
        }
        for (BuffStack b : list) {
            if (b.buffId == buffId) {
                b.rounds = Math.max(b.rounds, rounds);
                if (spec.stackable) {
                    b.stacks++;
                }
                return;
            }
        }
        list.add(new BuffStack(buffId, type, rounds, 1));
    }

    /**
     * 驱散 buff，从后往前移除。
     *
     * <p><b>不可驱散的跳过</b>：512 号（maxHp+1500，99 回合）是设计上的常驻光环，
     * {@code dispelable:false}。跳过它时 count 照常扣减——"驱散 2 个"在只有一个
     * 可驱散 buff 时就该只驱掉 1 个，而不是把 count 退回去去凑数。
     */
    private static List<Integer> removeBuffs(Context ctx, int target, int count) {
        java.util.List<BuffStack> list = ctx.buffs[target];
        List<Integer> removed = new ArrayList<>();
        for (int i = list.size() - 1; i >= 0 && removed.size() < count; i--) {
            BuffSpec spec = ctx.buffSpecs.get(list.get(i).buffId);
            if (spec != null && !spec.dispelable) {
                continue;
            }
            removed.add(list.remove(i).buffId);
        }
        return removed;
    }

    /** 回合推进：所有 buff 减 1 回合，归零的移除（不出事件，单测用）。 */
    public static void tickBuffs(java.util.List<BuffStack>[] buffs) {
        tickBuffs(buffs, null, 0L, null);
    }

    /**
     * 回合推进，并为每个到期的 buff 发一条 BUFF_REMOVE。
     *
     * <p>到期不发事件的话，客户端头顶的状态图标永远摘不掉——它不允许自己数回合（铁律 4）。
     * 扫描顺序固定为 (单位下标, buff 列表从后往前)，事件顺序因此确定。
     */
    public static void tickBuffs(java.util.List<BuffStack>[] buffs, String[] unitIds,
                                 long elapsed, List<BattleEvent> events) {
        for (int u = 0; u < buffs.length; u++) {
            java.util.List<BuffStack> list = buffs[u];
            for (int i = list.size() - 1; i >= 0; i--) {
                if (--list.get(i).rounds <= 0) {
                    BuffStack gone = list.remove(i);
                    if (events != null) {
                        events.add(new BattleEvent(elapsed, BattleEventType.BUFF_REMOVE)
                                .put("unitId", unitIds[u])
                                .put("buffId", (long) gone.buffId));
                    }
                }
            }
        }
    }

    /** 冷却推进。 */
    public static void tickCooldowns(int[][] cooldowns) {
        for (int[] row : cooldowns) {
            for (int i = 0; i < row.length; i++) {
                if (row[i] > 0) {
                    row[i]--;
                }
            }
        }
    }

    /**
 * 该技能在<b>单位已装备技能列表</b>里的下标；不在则返回 -1。
 *
 * <p>刻意用 {@code skillId} 反查而不是记位置：单位换技能（君主装配、升级学新技）
 * 时记的位置会失效，而 skillId 是稳定的。
 *
 * <p><b>没有技能的单位这里返回 -1，技能一律不触发</b>——这不是"兜底成普攻"，
 * 因为普攻由 {@link BattleEngine} 在"没打出任何技能"时才接手。
 */
    private static int slotOf(List<SkillSpec> owned, int skillId) {
        for (int i = 0; i < owned.size(); i++) {
            if (owned.get(i).id == skillId) {
                return i;
            }
        }
        return -1;
    }

    /**
     * 战报单位 id：side + slot，如 {@code p4} / {@code e0}。<b>全项目唯一的生成处</b>——
     * game-server 出战报快照也调它，不另拼字符串。见 {@link Context#unitIds}。
     */
    public static String unitIdOf(UnitDef u) {
        return (u.side == 1 ? "p" : "e") + u.slot;
    }

    private static String joinIds(Context ctx, List<Integer> targets) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < targets.size(); i++) {
            if (i > 0) {
                sb.append(',');
            }
            sb.append(ctx.unitIds[targets.get(i)]);
        }
        return sb.toString();
    }
}