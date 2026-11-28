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
 * <p><b>v2：效果类型 6 → 10</b>。新增 SHIELD / ADD_BUFF / REVIVE / ENERGY /
 * SWAP_POS / PUSH_BAR / ALTERNATE，伤害走固定结算链
 * （doc/contracts/battle-core-v2-api.md §7.1）：
 * <pre>
 *   命中判定 → BLOCK → BARRIER → GUARD 改道 → 护盾吸收 → INVINCIBLE 归零
 *   → 减伤链（防御 → DMG_TAKEN → BARRIER 减免）→ 暴击（CRIT_IMMUNE 先查）→ 浮动
 * </pre>
 * RNG 消费顺序固定：{@code 目标选择 → 条件 RANDOM_PCT → 命中 → 格挡 → 暴击 → 浮动}。
 *
 * <p><b>兼容铁律</b>：兼容模式（未分配 v2 运行时数组）下，
 * 结算链里的新步骤<b>一步都不消费随机数</b>，事件字段与 v1 逐字节相同，
 * 因此旧技能的 checksum 不会因为这次扩展而变化。
 *
 * <p>本类<b>不持有任何状态</b>：冷却、触发次数、血量都由调用方（{@link BattleEngine}）
 * 的数组按下标管理。本类只做纯函数式的"判定"与"结算"，这样它可以脱离整场战斗单测。
 */
public final class SkillExecutor {

    // ============================================================ HURT_TYPE（战报 v2 §3）

    /** 普通伤害。 */
    public static final int HURT_NORMAL = 0;
    /** 闪避。 */
    public static final int HURT_DODGE = 1;
    /** 暴击（由事件里已有的 crit 字段表达，不额外写 hurtType）。 */
    public static final int HURT_CRIT = 2;
    /** 回复。 */
    public static final int HURT_HEAL = 3;
    /** 真实伤害。 */
    public static final int HURT_TRUE_DAMAGE = 4;
    /** 加 buff（含 SHIELD / 能量变化）。 */
    public static final int HURT_ADD_BUFF = 5;
    /** 删 buff。 */
    public static final int HURT_REMOVE_BUFF = 6;
    /** 吸血。 */
    public static final int HURT_LIFESTEAL = 7;
    /** 治疗暴击。 */
    public static final int HURT_HEAL_CRIT = 8;
    /** 格挡。 */
    public static final int HURT_BLOCK = 9;
    /** 法术吞噬。 */
    public static final int HURT_SPELL_EAT = 10;
    /** 流血。 */
    public static final int HURT_BLEED = 11;
    /** 守护（代伤）。 */
    public static final int HURT_GUARD = 12;
    /** 中毒。 */
    public static final int HURT_POISON = 13;
    /** 结界。 */
    public static final int HURT_BARRIER = 14;
    /** 复活。 */
    public static final int HURT_REVIVE = 15;
    /** 灼烧。 */
    public static final int HURT_BURN = 17;
    /** 替补上阵。 */
    public static final int HURT_ALTERNATE = 18;
    /** 暴击抵抗。 */
    public static final int HURT_CRIT_IMMUNE = 22;
    /** 位置交换。 */
    public static final int HURT_SWAP_POS = 24;

    /** DOT 表现分类 → HURT_TYPE（doc/10 §8.2）。 */
    private static int hurtTypeOfDotSchool(String school) {
        if (BuffSpec.D_BURN.equals(school)) {
            return HURT_BURN;
        }
        if (BuffSpec.D_POISON.equals(school)) {
            return HURT_POISON;
        }
        if (BuffSpec.D_BLEED.equals(school)) {
            return HURT_BLEED;
        }
        return HURT_NORMAL;
    }

    /**
     * 控制类状态标记白名单：{@code IMMUNE_CONTROL} 拒的是这一组。
     *
     * <p>「不能行动」三类（STUN / FREEZE / SLEEP）与 SILENCE、TAUNT 都属于控制——
     * 它们共同点是"替对方决定他能不能动/打谁"，而不是数值增减。
     */
    public static final List<String> CONTROL_STATES = List.of(
            BuffSpec.S_STUN, BuffSpec.S_FREEZE, BuffSpec.S_SLEEP,
            BuffSpec.S_SILENCE, BuffSpec.S_TAUNT);

    /**
     * 命中判定的下限，万分比（5%）。
     *
     * <p>设计稿说这个下限"由 const 配置"，但 const 表还没进 sim-core（{@link BattleTuning}
     * 是引擎侧调参，不含战斗常量），先在这里留一个常量并写明出处，
     * 等 const 落地后由装配期替换——<b>不要</b>在别处再写一份 5%。
     */
    public static final long MIN_HIT_CHANCE = 500L;

    /**
     * CTB 行动条满值。
     *
     * <p>与 {@code BattleEngine} 里的同名常量一致（1000）。PUSH_BAR 的百分比按它换算：
     * 推 20% = 前进 0.2 条行动条。改这里必须同步改引擎那份，否则推拉幅度会差一截。
     */
    public static final long CTB_BASE = 1000L;

    /** 能量上限（万分比口径的 100%）。 */
    public static final int ENERGY_MAX = 10000;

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
        /**
         * v2: 战斗模式；null = 兼容模式（行为与 v1 逐位相同）。
         *
         * <p>能量（{@code allowEnergy}）与替补（{@code allowAlternate}）两个开关都读它。
         * 兼容模式不设它，于是这两个新机制在兼容模式下<b>直接拒绝</b>而不是静默无效。
         */
        private BattleMode mode;
        /**
         * v2: 行动条（PUSH_BAR 用）；null = 没有行动条系统。
         *
         * <p>行动条归引擎所有，所以由引擎在构造后塞进来；执行器只读不写状态以外的语义。
         */
        private long[] actionBar;

        /** Sets the current event context. The engine writes it before dispatching triggers. */
        public void setTriggerContext(TriggerContext ctx) {
            this.triggerContext = ctx == null ? TriggerContext.NONE : ctx;
        }

        /** Current event context; {@link TriggerContext#NONE} when there is none. */
        public TriggerContext triggerContext() {
            return triggerContext;
        }
        /** v2: current event context (attacker / victim / damage). Used by ATTACKER / STRUCK_BY. */
        private TriggerContext triggerContext = TriggerContext.NONE;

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
            // 拷贝一份可变的单位列表：SWAP_POS / ALTERNATE 要换站位，
            // 而 BattleInput 给的是不可变列表（Collections.unmodifiableList），
            // 直接 set 会抛 UnsupportedOperationException。
            // 引擎侧若要在换位后仍按新站位寻敌，须改用 ctx.units 或 SkillExecutor.slotOf。
            this.units = new ArrayList<>(units);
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

        /** 设定 v2 战斗模式；null 表示兼容模式。 */
        public void setMode(BattleMode mode) {
            this.mode = mode;
        }

        /** 当前战斗模式；null = 兼容模式。 */
        public BattleMode mode() {
            return mode;
        }

        /** 塞入行动条（PUSH_BAR 用）。 */
        public void setActionBar(long[] actionBar) {
            this.actionBar = actionBar;
        }

        /** 行动条；null = 没有行动条系统。 */
        public long[] actionBar() {
            return actionBar;
        }

        /**
         * v2 机制是否开启：<b>分配了 buffStates 数组即为 v2</b>。
         *
         * <p>这是全引擎唯一的"兼容 / 新机制"开关：
         * 兼容模式三个 v2 数组（shield / energy / buffStates）全传 null，
         * 于是状态标记、护盾、能量一律不存在，结算链里的新步骤一步都不执行，
         * RNG 消费顺序与事件字段与 v1 逐字节相同。
         */
        public boolean v2Buffs() {
            return buffStates != null;
        }

        /** 能量是否允许：模式开了 allowEnergy 且有能量数组。 */
        public boolean allowEnergy() {
            return mode != null && mode.allowEnergy && energy != null;
        }

        /** 替补是否允许：模式开了 allowAlternate。 */
        public boolean allowAlternate() {
            return mode != null && mode.allowAlternate;
        }
    }

    /** 一个已挂载的 buff（v1 容器，兼容模式用）。 */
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
        /** 本次被闪避的单位：引擎据此派发 ON_DODGED。 */
        public final List<Integer> dodged = new ArrayList<>();
        /** 本次护盾从 &gt;0 归零的单位：引擎据此派发 ON_SHIELD_BREAK。 */
        public final List<Integer> shieldBroken = new ArrayList<>();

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
        if (SkillSpec.E_REVIVE.equals(e.type)) {
            return TargetSelector.selectIncludingDead(ctx.units, ctx.alive, actor, targetType,
                    ctx.triggerContext());
        }
        // Extra 承载 v2 新目标类型需要的额外输入：
        // N（ENEMY_RANDOM_N 从效果 value 取）、含 buff 的攻击力、状态标记查询。
        TargetSelector.Extra extra = new TargetSelector.Extra(
                e.value,
                i -> atkOf(ctx, i),
                i -> hasState(ctx, i, BuffSpec.S_TAUNT));
        return TargetSelector.select(ctx.units, ctx.hp, ctx.alive, actor, targetType,
                ctx.random, ctx.triggerContext(), extra);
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

    // ============================================================ 效果分发（10 种）

    private static void applyEffect(SkillSpec.EffectSpec e, SkillSpec s, Context ctx,
                                    int actor, long elapsed, int depth, Outcome out,
                                    List<Integer> targets) {
        switch (e.type) {
            case SkillSpec.E_DAMAGE:
                applyDamageEffect(e, s, ctx, actor, targets, out, elapsed, depth);
                return;
            case SkillSpec.E_HEAL:
                applyHealEffect(e, s, ctx, actor, targets, out, elapsed);
                return;
            case SkillSpec.E_SHIELD:
                applyShieldEffect(e, ctx, actor, targets, out, elapsed);
                return;
            case SkillSpec.E_ADD_BUFF:
            case SkillSpec.E_BUFF:
            case SkillSpec.E_DEBUFF:
                applyAddBuffEffect(e, ctx, actor, targets, out, elapsed);
                return;
            case SkillSpec.E_DISPEL:
                applyDispelEffect(e, ctx, targets, out, elapsed);
                return;
            case SkillSpec.E_REVIVE:
                applyReviveEffect(e, ctx, actor, targets, out, elapsed);
                return;
            case SkillSpec.E_ENERGY:
                applyEnergyEffect(e, ctx, targets, out, elapsed);
                return;
            case SkillSpec.E_SWAP_POS:
                applySwapPosEffect(e, ctx, actor, targets, out, elapsed);
                return;
            case SkillSpec.E_PUSH_BAR:
                applyPushBarEffect(e, ctx, targets, out, elapsed);
                return;
            case SkillSpec.E_ALTERNATE:
                applyAlternateEffect(e, ctx, actor, out, elapsed);
                return;
            default:
                throw new IllegalArgumentException("未知 effect type: " + e.type);
        }
    }

    // ------------------------------------------------------------ DAMAGE

    /**
     * 伤害效果：多段、真实伤害、吸血都在这里收口。
     *
     * <p><b>多段只算一次链</b>：命中 / 格挡 / 暴击 / 浮动对整条效果只跑一遍，
     * 跑完再把总伤拆成 N 段分别落血。这样"多段"的随机数消耗次数是固定的
     * （一次链 + RANDOM 分配的 N 次取样），不会随目标数量漂移。
     */
    private static void applyDamageEffect(SkillSpec.EffectSpec e, SkillSpec s, Context ctx,
                                          int actor, List<Integer> targets, Outcome out,
                                          long elapsed, int depth) {
        int segments = e.segments < 1 ? 1 : e.segments;
        for (int t : targets) {
            if (!ctx.alive[t]) {
                continue;
            }
            DmgInput in = new DmgInput();
            in.raw = rawDamage(e, s, ctx, actor, targets);
            in.canCrit = e.crit;
            in.variance = e.variance;
            in.trueDamage = e.trueDamage;
            in.penDefPct = e.penDefPct;
            in.damageType = e.damageType != null ? e.damageType : s.damageType;
            in.skillId = s.id;

            Chain ch = runChain(ctx, in, actor, t, out, elapsed);
            if (ch.dodged) {
                continue;
            }
            long[] parts = splitDamage(ctx, ch.dmg, segments, e.segmentSplit);
            for (int i = 0; i < parts.length; i++) {
                applyDamage(ctx, actor, ch.target, parts[i], ch.crit, s.id, elapsed, depth, out,
                        damageExtra(ch, e));
            }
            // 吸血：按这一刀的伤害量回血给施法者
            if (e.lifestealPct > 0L) {
                applyLifesteal(ctx, actor, t, ch.dmg, e.lifestealPct, out, elapsed);
            }
            // 法术吞噬：被法术命中时按 eatPct 转为自身血量
            applySpellEat(ctx, ch, in, out, elapsed);
        }
    }

    /**
     * 伤害基础值：基数 × 系数（条件成立时加系数）+ 施法者的 DMG_DEALT 修正。
     *
     * <p><b>条件求值放在最前面</b>：条件里的 {@code RANDOM_PCT} 要在命中判定之前
     * 消费随机数（RNG 顺序：目标选择 → 条件 RANDOM_PCT → 命中 → 格挡 → 暴击 → 浮动）。
     */
    private static long rawDamage(SkillSpec.EffectSpec e, SkillSpec s, Context ctx,
                                   int actor, List<Integer> targets) {
        long coef = e.coef;
        boolean met;
        if (e.condTree != null) {
            met = ConditionEvaluator.evaluate(e.condTree, ctx, actor, targets, ctx.round, ctx.random);
        } else {
            met = e.cond != null && !e.cond.isBlank()
                    && conditionMet(e.cond, ctx, actor, targets);
        }
        if (met) {
            coef += e.condCoefBonus;
        }
        long raw = baseValue(e, ctx, actor) * coef / SkillSpec.SCALE;
        long dealt = modifierPctOf(ctx, actor, BuffSpec.A_DMG_DEALT);
        if (dealt != 0L) {
            raw = raw * (SkillSpec.SCALE + dealt) / SkillSpec.SCALE;
        }
        return raw;
    }

    /** 多段拆分：EVEN 均分（余数给第一段），RANDOM 按随机权重分配（总量守恒）。 */
    private static long[] splitDamage(Context ctx, long total, int segments, String split) {
        long[] parts = new long[segments];
        if (segments == 1) {
            parts[0] = total;
            return parts;
        }
        if (SkillSpec.SPLIT_RANDOM.equals(split)) {
            long[] weight = new long[segments];
            long sum = 0L;
            for (int i = 0; i < segments; i++) {
                weight[i] = ctx.random.nextIntInclusive(1, (int) SkillSpec.SCALE);
                sum += weight[i];
            }
            long acc = 0L;
            for (int i = 0; i < segments - 1; i++) {
                parts[i] = total * weight[i] / sum;
                acc += parts[i];
            }
            parts[segments - 1] = total - acc;
            return parts;
        }
        long each = total / segments;
        long rest = total - each * segments;
        for (int i = 0; i < segments; i++) {
            parts[i] = each;
        }
        parts[0] += rest;
        return parts;
    }

    // ------------------------------------------------------------ HEAL

    /** 治疗效果：基数跟着<b>目标</b>走（见 v1 口径），治疗暴击走 crit 字段与 hurtType=8。 */
    private static void applyHealEffect(SkillSpec.EffectSpec e, SkillSpec s, Context ctx,
                                        int actor, List<Integer> targets, Outcome out,
                                        long elapsed) {
        for (int t : targets) {
            if (!ctx.alive[t]) {
                continue;
            }
            long maxHp = maxHpOf(ctx, t);
            long amount = baseValue(e, ctx, t) * e.coef / SkillSpec.SCALE;
            amount = Math.max(amount, e.value);
            boolean crit = false;
            if (e.healCanCrit) {
                crit = ctx.random.hit(critOf(ctx, actor));
                if (crit) {
                    amount = amount * (SkillSpec.SCALE + critDmgOf(ctx, actor)) / SkillSpec.SCALE;
                }
            }
            long dealt = modifierPctOf(ctx, actor, BuffSpec.A_HEAL_DEALT);
            long taken = modifierPctOf(ctx, t, BuffSpec.A_HEAL_TAKEN);
            if (dealt != 0L || taken != 0L) {
                amount = amount * (SkillSpec.SCALE + dealt + taken) / SkillSpec.SCALE;
            }
            long healed = Math.min(amount, maxHp - ctx.hp[t]);
            if (healed <= 0) {
                continue;
            }
            ctx.hp[t] += healed;
            BattleEvent ev = new BattleEvent(elapsed, BattleEventType.HEAL)
                    .put("src", ctx.unitIds[actor])
                    .put("dst", ctx.unitIds[t])
                    .put("value", healed)
                    .put("hpAfter", ctx.hp[t]);
            if (crit) {
                ev.put("hurtType", (long) HURT_HEAL_CRIT);
            }
            out.events.add(ev);
        }
    }

    // ------------------------------------------------------------ SHIELD

    /**
     * 护盾：护盾值 = 基数（attr）× coef，随 buff 轮数到期清零。
     *
     * <p>护盾必须配 {@code buffId}——护盾的存续期就是那条 buff 的轮数，
     * 没有 buff 就没有"到期清零"这件事，只能变成永久护盾（那不是护盾，是第二条血条）。
     */
    private static void applyShieldEffect(SkillSpec.EffectSpec e, Context ctx, int actor,
                                          List<Integer> targets, Outcome out, long elapsed) {
        if (e.buffId <= 0) {
            throw new IllegalArgumentException(
                    "SHIELD 效果必须配置 buffId：护盾随该 buff 的轮数到期清零");
        }
        if (ctx.shield == null) {
            throw new IllegalArgumentException("SHIELD 效果需要护盾数组（v2 机制）");
        }
        BuffSpec spec = buffSpecOf(ctx, e.buffId);
        long amount = baseValue(e, ctx, actor) * e.coef / SkillSpec.SCALE;
        for (int t : targets) {
            if (!ctx.alive[t]) {
                continue;
            }
            ctx.shield[t] += amount;
            addBuffState(ctx, t, spec, e.rounds, amount, SHIELD_GRANT_MARK);
            BattleEvent ev = new BattleEvent(elapsed, BattleEventType.BUFF_ADD)
                    .put("unitId", ctx.unitIds[t])
                    .put("buffId", (long) e.buffId)
                    .put("rounds", (long) e.rounds);
            if (ctx.v2Buffs()) {
                ev.put("shield", amount)
                        .put("hurtType", (long) HURT_ADD_BUFF);
            }
            out.events.add(ev);
        }
    }

    /**
     * 护盾授予标记：写在 {@link BuffState#snapCoef} 上，表示"这条 buff 是护盾来源"。
     *
     * <p>护盾到期要清零，但 buff 表里没有"这条 buff 是护盾"的字段；
     * 与其新增字段（BuffSpec 不是本工作包的），不如用 snapCoef 的取值区分：
     * 正常 tick 的 snapCoef 是系数（非负），护盾用 {@code -1} 占位。
     */
    public static final int SHIELD_GRANT_MARK = -1;

    // ------------------------------------------------------------ ADD_BUFF

    /**
     * 挂 buff。正负由 {@link BuffSpec#type} 决定（ADD_BUFF / BUFF / DEBUFF 行为等价）。
     *
     * <p>兼容模式走 v1 的 {@link BuffStack}；v2 模式走 {@link BuffState}。
     * 两套容器互不混用，所以同一个修正不会被读两遍。
     */
    private static void applyAddBuffEffect(SkillSpec.EffectSpec e, Context ctx, int actor,
                                            List<Integer> targets, Outcome out, long elapsed) {
        BuffSpec spec = buffSpecOf(ctx, e.buffId);
        long snapValue = 0L;
        int snapCoef = 0;
        if (spec.tick != null) {
            // DOT / HOT：挂载时快照数值，之后不吃施法者面板
            snapValue = baseValue(e, ctx, actor);
            snapCoef = (int) e.coef;
        }
        for (int t : targets) {
            if (!ctx.alive[t]) {
                continue;
            }
            if (!ctx.v2Buffs()) {
                int type = buffTypeOf(e, spec);
                addBuff(ctx, t, e.buffId, type, e.rounds);
            } else {
                if (hasState(ctx, t, BuffSpec.S_IMMUNE_CONTROL) && hasControlState(spec)) {
                    // 免疫控制：拒绝挂这条 buff（不加、不叠、不发事件）
                    continue;
                }
                addBuffState(ctx, t, spec, e.rounds, snapValue, snapCoef);
            }
            BattleEvent ev = new BattleEvent(elapsed, BattleEventType.BUFF_ADD)
                    .put("unitId", ctx.unitIds[t])
                    .put("buffId", (long) e.buffId)
                    .put("rounds", (long) e.rounds);
            if (ctx.v2Buffs()) {
                int stacks = stacksOf(ctx, t, e.buffId);
                if (stacks > 1) {
                    ev.put("stacks", (long) stacks);
                }
            }
            out.events.add(ev);
        }
    }

    /** 效果类型 → buff 正负：兼容模式按旧名（E_BUFF/E_DEBUFF）取值，v2 一律以 buff 配置为准。 */
    private static int buffTypeOf(SkillSpec.EffectSpec e, BuffSpec spec) {
        if (SkillSpec.E_BUFF.equals(e.type)) {
            return BuffSpec.T_BUFF;
        }
        if (SkillSpec.E_DEBUFF.equals(e.type)) {
            return BuffSpec.T_DEBUFF;
        }
        return spec.type;
    }

    /** 该 buff 是否带控制类状态标记（IMMUNE_CONTROL 拒的就是这一组）。 */
    private static boolean hasControlState(BuffSpec spec) {
        for (String s : spec.states) {
            if (CONTROL_STATES.contains(s)) {
                return true;
            }
        }
        return false;
    }

    /**
     * v2 挂 buff：按 {@link BuffSpec#refreshPolicy} 决定同 id 再挂的行为。
     *
     * <ul>
     *   <li>{@code MAX}：轮数取大，层数 +1（受 maxStacks 封顶）。</li>
     *   <li>{@code REPLACE}：轮数与层数整体覆盖。</li>
     *   <li>{@code INDEPENDENT}：各自独立实例（两次挂载 = 两条状态）。</li>
     * </ul>
     */
    private static void addBuffState(Context ctx, int target, BuffSpec spec, int rounds,
                                      long snapValue, int snapCoef) {
        List<BuffState> list = ctx.buffStates[target];
        String policy = spec.refreshPolicy;
        for (int i = 0; i < list.size(); i++) {
            BuffState b = list.get(i);
            if (b.buffId != spec.id) {
                continue;
            }
            if (BuffSpec.R_INDEPENDENT.equals(policy)) {
                break;   // 独立实例：不在这里合并，直接新建一条
            }
            if (BuffSpec.R_REPLACE.equals(policy)) {
                b.rounds = rounds;
                b.stacks = 1;
                return;
            }
            b.rounds = Math.max(b.rounds, rounds);
            if (spec.stackable) {
                int cap = spec.maxStacks < 1 ? 1 : spec.maxStacks;
                b.stacks = Math.min(b.stacks + 1, cap);
            }
            return;
        }
        list.add(new BuffState(spec.id, spec.type, rounds, 1,
                instanceIdOf(list, spec.id), snapValue, snapCoef));
    }

    /** 独立实例编号：同 id 已有的条数（确定性，不引入随机）。 */
    private static int instanceIdOf(List<BuffState> list, int buffId) {
        int n = 0;
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).buffId == buffId) {
                n++;
            }
        }
        return n;
    }

    // ------------------------------------------------------------ DISPEL

    /** 驱散：{@code dispelN} 覆盖 {@code value}；{@code onlyDebuff} 只摘减益。 */
    private static void applyDispelEffect(SkillSpec.EffectSpec e, Context ctx,
                                           List<Integer> targets, Outcome out, long elapsed) {
        int count = e.dispelN > 0 ? e.dispelN : (int) Math.min(e.value, Integer.MAX_VALUE);
        for (int t : targets) {
            List<Integer> removed = ctx.v2Buffs()
                    ? removeBuffStates(ctx, t, count, e.onlyDebuff)
                    : removeBuffs(ctx, t, count);
            for (int buffId : removed) {
                BattleEvent ev = new BattleEvent(elapsed, BattleEventType.BUFF_REMOVE)
                        .put("unitId", ctx.unitIds[t])
                        .put("buffId", (long) buffId);
                if (ctx.v2Buffs()) {
                    ev.put("hurtType", (long) HURT_REMOVE_BUFF)
                            .put("params", buffId + "," + removed.size());
                }
                out.events.add(ev);
            }
        }
    }

    /** v2 驱散：不可驱散的跳过；{@code onlyDebuff} 时只摘减益。 */
    private static List<Integer> removeBuffStates(Context ctx, int target, int count,
                                                   boolean onlyDebuff) {
        List<BuffState> list = ctx.buffStates[target];
        List<Integer> removed = new ArrayList<>();
        for (int i = list.size() - 1; i >= 0 && removed.size() < count; i--) {
            BuffSpec spec = buffSpecOf(ctx, list.get(i).buffId);
            if (!spec.dispelable) {
                continue;
            }
            if (onlyDebuff && !spec.isDebuff()) {
                continue;
            }
            removed.add(list.remove(i).buffId);
        }
        return removed;
    }

    // ------------------------------------------------------------ REVIVE

    /** 复活：FLAT 给固定血量，PCT 给最大生命的百分比。 */
    private static void applyReviveEffect(SkillSpec.EffectSpec e, Context ctx, int actor,
                                          List<Integer> targets, Outcome out, long elapsed) {
        for (int t : targets) {
            if (ctx.alive[t]) {
                continue;
            }
            long hp;
            if (SkillSpec.REVIVE_PCT.equals(e.reviveMode)) {
                hp = maxHpOf(ctx, t) * e.value / SkillSpec.SCALE;
            } else {
                hp = e.value;
            }
            hp = Math.max(1L, hp);
            ctx.alive[t] = true;
            ctx.hp[t] = hp;
            BattleEvent ev = new BattleEvent(elapsed, BattleEventType.HEAL)
                    .put("src", ctx.unitIds[actor])
                    .put("dst", ctx.unitIds[t])
                    .put("value", hp)
                    .put("hpAfter", hp)
                    .put("revive", true);
            if (ctx.v2Buffs()) {
                ev.put("hurtType", (long) HURT_REVIVE)
                        .put("update", 1L)
                        .put("params", String.valueOf(hp));
            }
            out.events.add(ev);
        }
    }

    /** 复活事件需要一个 src：默认取目标自己（没有施法者信息时最不容易误导客户端）。 */
    // ------------------------------------------------------------ ENERGY

    /** 能量增减：受 {@code mode.allowEnergy} 约束，兼容模式下直接拒绝。 */
    private static void applyEnergyEffect(SkillSpec.EffectSpec e, Context ctx,
                                           List<Integer> targets, Outcome out, long elapsed) {
        if (!ctx.allowEnergy()) {
            throw new IllegalArgumentException(
                    "ENERGY 效果需要 mode.allowEnergy=true（兼容模式没有能量条）");
        }
        if (e.energyDelta == 0) {
            throw new IllegalArgumentException("ENERGY 效果的 energyDelta 不能为 0（配置漏填）");
        }
        for (int t : targets) {
            int before = ctx.energy[t];
            int after = before + e.energyDelta;
            if (after < 0) {
                after = 0;
            }
            if (after > ENERGY_MAX) {
                after = ENERGY_MAX;
            }
            ctx.energy[t] = after;
            if (after == before) {
                continue;
            }
            // 专属事件类型 ENERGY_CHANGE：不用 BUFF_ADD 承载，
            // 否则客户端的加 buff 分支会把 buffId=0 当成真 buff，玩家看到「状态×1」幻影。
            // hurtType 仍按 HURT_TYPE 表记 5（加 buff 语义），契约口径不变。
            out.events.add(new BattleEvent(elapsed, BattleEventType.ENERGY_CHANGE)
                    .put("unitId", ctx.unitIds[t])
                    .put("energy", (long) after)
                    .put("energyDelta", (long) e.energyDelta)
                    .put("hurtType", (long) HURT_ADD_BUFF));
        }
    }

    // ------------------------------------------------------------ SWAP_POS

    /** 位置交换：{@code targetA} / {@code targetB} 各解析出一个单位，交换站位。 */
    private static void applySwapPosEffect(SkillSpec.EffectSpec e, Context ctx, int actor,
                                            List<Integer> targets, Outcome out, long elapsed) {
        int a = resolveSwapTarget(ctx, actor, e.targetA, targets, 0);
        int b = resolveSwapTarget(ctx, actor, e.targetB, targets, 1);
        if (a < 0 || b < 0 || a == b) {
            throw new IllegalArgumentException(
                    "SWAP_POS 需要两个不同的目标（targetA / targetB 或效果目标里至少两个）");
        }
        int slotA = slotOf(ctx, a);
        int slotB = slotOf(ctx, b);
        swapSlots(ctx, a, b);
        out.events.add(new BattleEvent(elapsed, BattleEventType.POSITION_SHIFT)
                .put("unitId", ctx.unitIds[a])
                .put("slot", (long) slotB)
                .put("swappedWith", ctx.unitIds[b])
                .put("hurtType", (long) HURT_SWAP_POS)
                .put("params", slotA + "," + slotB));
    }

    /** SWAP_POS 的目标解析：写了就按目标类型选，没写就取效果目标里的第 n 个。 */
    private static int resolveSwapTarget(Context ctx, int actor, String targetType,
                                         List<Integer> targets, int fallbackIndex) {
        if (targetType == null || targetType.isBlank()) {
            if (targets.size() <= fallbackIndex) {
                return -1;
            }
            return targets.get(fallbackIndex);
        }
        List<Integer> picked = TargetSelector.select(ctx.units, ctx.hp, ctx.alive, actor,
                targetType, ctx.random, ctx.triggerContext());
        return picked.isEmpty() ? -1 : picked.get(0);
    }

    /** 交换两个单位的站位（九宫格 slot）。 */
    private static void swapSlots(Context ctx, int a, int b) {
        UnitDef ua = ctx.units.get(a);
        UnitDef ub = ctx.units.get(b);
        ctx.units.set(a, withSlot(ua, ub.slot));
        ctx.units.set(b, withSlot(ub, ua.slot));
    }

    /** 复制一个单位并替换站位（{@link UnitDef} 是不可变快照）。 */
    private static UnitDef withSlot(UnitDef u, int slot) {
        return UnitDef.builder()
                .side(u.side).slot(slot).cardId(u.cardId)
                .maxHp(u.maxHp).atk(u.atk).pdef(u.pdef).mdef(u.mdef).spd(u.spd)
                .crit(u.crit).critDmg(u.critDmg).atkCoef(u.atkCoef)
                .damageType(u.damageType).hit(u.hit).dodge(u.dodge)
                .unitType(u.unitType).specialPos(u.specialPos)
                .skillIds(u.skillIds)
                .build();
    }

    // ------------------------------------------------------------ PUSH_BAR

    /** 行动条推拉：正数前进、负数后退，按满条（{@link #CTB_BASE}）的百分比换算。 */
    private static void applyPushBarEffect(SkillSpec.EffectSpec e, Context ctx,
                                            List<Integer> targets, Outcome out, long elapsed) {
        long[] bar = ctx.actionBar();
        if (bar == null) {
            throw new IllegalArgumentException("PUSH_BAR 效果需要行动条（v2 机制）");
        }
        if (e.barDeltaPct == 0L) {
            throw new IllegalArgumentException("PUSH_BAR 效果的 barDeltaPct 不能为 0（配置漏填）");
        }
        for (int t : targets) {
            if (!ctx.alive[t]) {
                continue;
            }
            long before = bar[t];
            long after = before + CTB_BASE * e.barDeltaPct / SkillSpec.SCALE;
            if (after < 0L) {
                after = 0L;
            }
            bar[t] = after;
            out.events.add(new BattleEvent(elapsed, BattleEventType.POSITION_SHIFT)
                    .put("unitId", ctx.unitIds[t])
                    .put("barBefore", before)
                    .put("barAfter", after)
                    .put("barDeltaPct", e.barDeltaPct));
        }
    }

    // ------------------------------------------------------------ ALTERNATE

    /** 替补上阵：从替补位拉人入场，顶掉同阵营已阵亡者的站位。 */
    private static void applyAlternateEffect(SkillSpec.EffectSpec e, Context ctx, int actor,
                                             Outcome out, long elapsed) {
        if (!ctx.allowAlternate()) {
            throw new IllegalArgumentException(
                    "ALTERNATE 效果需要 mode.allowAlternate=true（兼容模式没有替补位）");
        }
        int reserve = findReserve(ctx, actor, e.reservePos);
        if (reserve < 0) {
            return;
        }
        int fallen = findDeadAlly(ctx, actor);
        if (fallen < 0) {
            return;
        }
        int fromPos = slotOf(ctx, reserve);
        int toPos = slotOf(ctx, fallen);
        swapSlots(ctx, reserve, fallen);
        ctx.alive[reserve] = true;
        ctx.hp[reserve] = maxHpOf(ctx, reserve);
        out.events.add(new BattleEvent(elapsed, BattleEventType.POSITION_SHIFT)
                .put("unitId", ctx.unitIds[reserve])
                .put("slot", (long) toPos)
                .put("hurtType", (long) HURT_ALTERNATE)
                .put("params", fromPos + "," + toPos));
    }

    /** 找替补位上的单位（specialPos = 替补位；{@code reservePos} 省略时用默认的 11）。 */
    private static int findReserve(Context ctx, int actor, int reservePos) {
        int want = reservePos > 0 ? reservePos : 11;
        int side = ctx.units.get(actor).side;
        for (int i = 0; i < ctx.units.size(); i++) {
            UnitDef u = ctx.units.get(i);
            if (u.side == side && u.specialPos == want && !ctx.alive[i]) {
                return i;
            }
        }
        return -1;
    }

    /** 同阵营已阵亡的在场单位（替补要顶掉谁）。 */
    private static int findDeadAlly(Context ctx, int actor) {
        int side = ctx.units.get(actor).side;
        for (int i = 0; i < ctx.units.size(); i++) {
            if (ctx.units.get(i).side == side && !ctx.alive[i] && ctx.units.get(i).specialPos != 11) {
                return i;
            }
        }
        return -1;
    }

    // ============================================================ 伤害结算链

    /** 一次伤害实例的输入。 */
    private static final class DmgInput {
        long raw;
        boolean canCrit;
        long variance;
        boolean trueDamage;
        long penDefPct;
        String damageType;
        long skillId;
        /** 能否被闪避：普通攻击 true；DOT false（毒在身上没有"打偏"这回事）。 */
        boolean canDodge = true;
    }

    /** 结算链的中间结果。 */
    private static final class Chain {
        long dmg;
        boolean crit;
        int target;
        boolean dodged;
        boolean blocked;
        long blockPct;
        long blockReduction;
        boolean invulnerable;
        long barrierPct;
        long barrierReduction;
        boolean shielded;
        long shieldAbsorbed;
        int guardFor = -1;
        boolean critImmune;
        /** 伤害被完全吃掉（护盾全吃 / 无敌）时为 true：此时不套"最小伤害"下限。 */
        boolean skipMinClamp;
        /** 本次命中把目标从睡眠中唤醒。 */
        boolean woke;
    }

    /**
     * 跑完整条结算链。顺序固定（契约 §7.1），RNG 消费顺序固定（§7.2）。
     *
     * <p><b>兼容模式</b>：新步骤全部是空操作，且不消费随机数，
     * 于是剩下的算术与 v1 逐位相同、事件字段也逐字节相同。
     */
    private static Chain runChain(Context ctx, DmgInput in, int actor, int target,
                                  Outcome out, long elapsed) {
        Chain ch = new Chain();
        ch.dmg = in.raw;
        ch.target = target;

        // 1. 命中判定
        if (!chainHit(ctx, in, actor, target, ch, out, elapsed)) {
            return ch;
        }
        // 2. BLOCK
        chainBlock(ctx, target, ch);
        // 3. BARRIER（检测；实际的减免在减伤链末尾统一做）
        chainBarrier(ctx, target, ch);
        // 4. GUARD 改道
        chainGuard(ctx, target, ch);
        int t = ch.target;
        // 5. 护盾吸收
        chainShield(ctx, t, ch, out);
        // 6. INVINCIBLE 归零
        chainInvincible(ctx, t, ch);
        // 7. 减伤链：防御 → DMG_TAKEN → BARRIER 减免
        chainMitigation(ctx, in, t, ch);
        // 8. 暴击（CRIT_IMMUNE 先查）
        chainCrit(ctx, in, actor, t, ch);
        // 9. 浮动
        chainVariance(ctx, in, ch);
        // 10. 睡眠唤醒（放在链尾：不让它插进"命中 → 格挡 → 暴击 → 浮动"的相对顺序里）
        chainWake(ctx, ch.target, ch, out, elapsed);

        if (!ch.skipMinClamp && ch.dmg < ctx.tuning.minDamage) {
            ch.dmg = ctx.tuning.minDamage;
        }
        return ch;
    }

    /**
     * 命中判定：{@code hitChance = 10000 + 命中加成 − 闪避加成}，封顶 100%、下限 5%。
     *
     * <p><b>必中时不掷骰</b>：双方都没有命中 / 闪避修正时命中率就是 100%，
     * 这时掷骰纯属平白挪动随机序列。兼容模式（没有 v2 buff 容器）连判定都不做，
     * 保证 RNG 消费顺序与 v1 一致。
     */
    private static boolean chainHit(Context ctx, DmgInput in, int actor, int target, Chain ch,
                                     Outcome out, long elapsed) {
        if (!ctx.v2Buffs() || !in.canDodge) {
            return true;
        }
        long hitChance = SkillSpec.SCALE + hitOf(ctx, actor) - dodgeOf(ctx, target);
        if (hitChance >= SkillSpec.SCALE) {
            return true;
        }
        if (hitChance < MIN_HIT_CHANCE) {
            hitChance = MIN_HIT_CHANCE;
        }
        int roll = ctx.random.nextInt((int) SkillSpec.SCALE);
        if (roll < hitChance) {
            return true;
        }
        ch.dodged = true;
        out.dodged.add(target);
        out.events.add(new BattleEvent(elapsed, BattleEventType.DAMAGE)
                .put("src", ctx.unitIds[actor])
                .put("dst", ctx.unitIds[target])
                .put("value", 0L)
                .put("crit", false)
                .put("hpAfter", ctx.hp[target])
                .put("skillId", in.skillId)
                .put("hurtType", (long) HURT_DODGE)
                .put("params", String.valueOf(roll)));
        return false;
    }

    /** 格挡：按 {@code blockRate} 概率减伤 {@code blockPct}。 */
    private static void chainBlock(Context ctx, int target, Chain ch) {
        if (!ctx.v2Buffs()) {
            return;
        }
        BuffSpec spec = stateSpecOf(ctx, target, BuffSpec.S_BLOCK);
        if (spec == null || spec.blockRate <= 0L) {
            return;
        }
        if (!ctx.random.hit(spec.blockRate)) {
            return;
        }
        long before = ch.dmg;
        ch.dmg = ch.dmg * (SkillSpec.SCALE - spec.blockPct) / SkillSpec.SCALE;
        ch.blocked = true;
        ch.blockPct = spec.blockPct;
        ch.blockReduction = before - ch.dmg;
    }

    /** 结界：检测到 BARRIER 状态，减伤在减伤链末尾统一做。 */
    private static void chainBarrier(Context ctx, int target, Chain ch) {
        if (!ctx.v2Buffs()) {
            return;
        }
        BuffSpec spec = stateSpecOf(ctx, target, BuffSpec.S_BARRIER);
        if (spec != null) {
            ch.barrierPct = spec.absorbPct;
        }
    }

    /**
     * 守护改道：目标身上带 GUARD 状态时，伤害改由守护者承受。
     *
     * <p>{@code guardTargetId} 指向<b>被守护者</b>（战场单位下标，兼容 cardId）；
     * 真正挨打的是挂着 GUARD 状态的那个单位。
     */
    private static void chainGuard(Context ctx, int target, Chain ch) {
        if (!ctx.v2Buffs()) {
            return;
        }
        int guardian = findGuardian(ctx, target);
        if (guardian < 0) {
            return;
        }
        ch.target = guardian;
        ch.guardFor = target;
    }

    /** 找守护者：带 GUARD 状态、且 guardTargetId 指向被守护者的那个单位。 */
    private static int findGuardian(Context ctx, int protectedUnit) {
        UnitDef target = ctx.units.get(protectedUnit);
        for (int i = 0; i < ctx.units.size(); i++) {
            if (i == protectedUnit) {
                continue;
            }
            List<BuffState> list = ctx.buffStates[i];
            for (int j = 0; j < list.size(); j++) {
                BuffSpec spec = buffSpecOf(ctx, list.get(j).buffId);
                if (!spec.hasState(BuffSpec.S_GUARD)) {
                    continue;
                }
                if (spec.guardTargetId < 0L) {
                    continue;
                }
                if (spec.guardTargetId == protectedUnit || spec.guardTargetId == target.cardId) {
                    return i;
                }
            }
        }
        return -1;
    }

    /** 护盾吸收：伤害先扣护盾，溢出部分才扣血；护盾从 &gt;0 归零时登记 ON_SHIELD_BREAK。 */
    private static void chainShield(Context ctx, int target, Chain ch, Outcome out) {
        long[] shield = ctx.shield;
        if (shield == null || target < 0 || target >= shield.length) {
            return;
        }
        long cur = shield[target];
        if (cur <= 0L || ch.dmg <= 0L) {
            return;
        }
        long absorbed = Math.min(cur, ch.dmg);
        shield[target] = cur - absorbed;
        ch.dmg -= absorbed;
        ch.shielded = true;
        ch.shieldAbsorbed = absorbed;
        if (shield[target] <= 0L) {
            ch.skipMinClamp = true;
            out.shieldBroken.add(target);
        }
    }

    /** 无敌：伤害归零（仍结算命中与飘字）。 */
    private static void chainInvincible(Context ctx, int target, Chain ch) {
        if (!ctx.v2Buffs()) {
            return;
        }
        if (stateSpecOf(ctx, target, BuffSpec.S_INVINCIBLE) != null) {
            ch.dmg = 0L;
            ch.invulnerable = true;
            ch.skipMinClamp = true;
        }
    }

    /** 减伤链：防御 → DMG_TAKEN → BARRIER 减免。 */
    private static void chainMitigation(Context ctx, DmgInput in, int target, Chain ch) {
        long defense = 0L;
        if (!in.trueDamage) {
            defense = defenseAgainst(in, ctx, target);
            if (in.penDefPct > 0L) {
                defense = defense * (SkillSpec.SCALE - Math.min(in.penDefPct, SkillSpec.SCALE))
                        / SkillSpec.SCALE;
            }
        }
        long mitigation = ctx.tuning.mitigationPct(defense);
        ch.dmg = ch.dmg * (SkillSpec.SCALE - mitigation) / SkillSpec.SCALE;
        long taken = modifierPctOf(ctx, target, BuffSpec.A_DMG_TAKEN);
        if (taken != 0L) {
            ch.dmg = ch.dmg * (SkillSpec.SCALE + taken) / SkillSpec.SCALE;
        }
        if (ch.barrierPct > 0L) {
            long before = ch.dmg;
            ch.dmg = ch.dmg * (SkillSpec.SCALE - ch.barrierPct) / SkillSpec.SCALE;
            ch.barrierReduction = before - ch.dmg;
        }
    }

    /** 暴击：{@code CRIT_IMMUNE} 先查（对方有抵抗就不掷骰，直接当普通攻击）。 */
    private static void chainCrit(Context ctx, DmgInput in, int actor, int target, Chain ch) {
        if (!in.canCrit) {
            return;
        }
        if (ctx.v2Buffs() && stateSpecOf(ctx, target, BuffSpec.S_CRIT_IMMUNE) != null) {
            ch.critImmune = true;
            return;
        }
        if (!ctx.random.hit(critOf(ctx, actor))) {
            return;
        }
        ch.crit = true;
        ch.dmg = ch.dmg * (SkillSpec.SCALE + critDmgOf(ctx, actor)) / SkillSpec.SCALE;
    }

    /**
     * 睡眠唤醒：受击按 {@code wakeChance} 概率解除 SLEEP（设计稿 §5 的状态表）。
     *
     * <p><b>放在结算链末尾</b>：契约固定的 RNG 顺序是「命中 → 格挡 → 暴击 → 浮动」，
     * 唤醒是这之外的一次判定，插在中间会把后面几步的随机数位置整体挪一位。
     */
    private static void chainWake(Context ctx, int target, Chain ch, Outcome out, long elapsed) {
        if (!ctx.v2Buffs()) {
            return;
        }
        BuffSpec spec = stateSpecOf(ctx, target, BuffSpec.S_SLEEP);
        if (spec == null || spec.wakeChance <= 0L) {
            return;
        }
        if (!ctx.random.hit(spec.wakeChance)) {
            return;
        }
        Integer removed = removeStateBuff(ctx, target, BuffSpec.S_SLEEP);
        if (removed == null) {
            return;
        }
        ch.woke = true;
        out.events.add(new BattleEvent(elapsed, BattleEventType.BUFF_REMOVE)
                .put("unitId", ctx.unitIds[target])
                .put("buffId", (long) removed.intValue())
                .put("wakeUp", true));
    }

    /** 摘掉带指定状态标记的那条 buff；没有则返回 null。 */
    private static Integer removeStateBuff(Context ctx, int unit, String state) {
        List<BuffState> list = ctx.buffStates[unit];
        for (int i = 0; i < list.size(); i++) {
            BuffSpec spec = buffSpecOf(ctx, list.get(i).buffId);
            if (spec.hasState(state)) {
                list.remove(i);
                return Integer.valueOf(spec.id);
            }
        }
        return null;
    }

    /** 浮动：始终消费一次随机数（v1 口径：浮动总消费一次）。 */
    private static void chainVariance(Context ctx, DmgInput in, Chain ch) {
        long variance = in.variance > 0L ? in.variance : ctx.tuning.variancePct;
        int v = ctx.random.nextIntInclusive((int) -variance, (int) variance);
        ch.dmg = ch.dmg * (SkillSpec.SCALE + v) / SkillSpec.SCALE;
    }

    /**
     * 把链上的结果翻译成事件附加信息。
     *
     * <p><b>只有偏离 v1 形态时才加字段</b>：普通伤害（含暴击）的事件字段与 v1 完全一致，
     * 否则旧技能的 checksum 会因为这次扩展而变化——兼容验收的红线。
     */
    private static DamageExtra damageExtra(Chain ch, SkillSpec.EffectSpec e) {
        int hurtType = HURT_NORMAL;
        String params = null;
        String guardFor = null;
        if (ch.blocked) {
            hurtType = HURT_BLOCK;
            params = ch.blockPct + "," + ch.blockReduction;
        }
        if (ch.barrierPct > 0L) {
            hurtType = HURT_BARRIER;
            params = ch.barrierPct + "," + ch.barrierReduction;
        }
        if (ch.guardFor >= 0) {
            hurtType = HURT_GUARD;
            guardFor = String.valueOf(ch.guardFor);
        }
        if (e.trueDamage) {
            hurtType = HURT_TRUE_DAMAGE;
            params = "1";
        }
        if (ch.critImmune) {
            hurtType = HURT_CRIT_IMMUNE;
        }
        if (hurtType == HURT_NORMAL && params == null && guardFor == null) {
            return null;
        }
        return new DamageExtra(hurtType, params, guardFor);
    }

    /** 吸血：按伤害量回血给施法者，事件语义是"施法者自己被治疗"。 */
    private static void applyLifesteal(Context ctx, int actor, int victim, long dmg,
                                        long lifestealPct, Outcome out, long elapsed) {
        if (dmg <= 0L || !ctx.alive[actor]) {
            return;
        }
        long amount = dmg * lifestealPct / SkillSpec.SCALE;
        if (amount <= 0L) {
            return;
        }
        long maxHp = maxHpOf(ctx, actor);
        long healed = Math.min(amount, maxHp - ctx.hp[actor]);
        if (healed <= 0L) {
            return;
        }
        ctx.hp[actor] += healed;
        out.events.add(new BattleEvent(elapsed, BattleEventType.HEAL)
                .put("src", ctx.unitIds[actor])
                .put("dst", ctx.unitIds[actor])
                .put("value", healed)
                .put("hpAfter", ctx.hp[actor])
                .put("hurtType", (long) HURT_LIFESTEAL)
                .put("update", 2L)
                .put("lifesteal", true)
                .put("params", String.valueOf(healed)));
    }

    /** 法术吞噬：被法术命中时按 eatPct 把伤害转成自身血量（能量系统开启时同时补能量）。 */
    private static void applySpellEat(Context ctx, Chain ch, DmgInput in, Outcome out,
                                       long elapsed) {
        if (!ctx.v2Buffs() || ch.dmg <= 0L || !UnitDef.Builder.DamageType.MAGIC.equals(in.damageType)) {
            return;
        }
        int target = ch.target;
        BuffSpec spec = stateSpecOf(ctx, target, BuffSpec.S_SPELL_EAT);
        if (spec == null || spec.eatPct <= 0L || !ctx.alive[target]) {
            return;
        }
        long amount = ch.dmg * spec.eatPct / SkillSpec.SCALE;
        if (amount <= 0L) {
            return;
        }
        long maxHp = maxHpOf(ctx, target);
        long healed = Math.min(amount, maxHp - ctx.hp[target]);
        if (healed > 0L) {
            ctx.hp[target] += healed;
        }
        if (ctx.energy != null && ctx.allowEnergy()) {
            int after = ctx.energy[target] + (int) amount;
            ctx.energy[target] = after > ENERGY_MAX ? ENERGY_MAX : after;
        }
        out.events.add(new BattleEvent(elapsed, BattleEventType.HEAL)
                .put("src", ctx.unitIds[target])
                .put("dst", ctx.unitIds[target])
                .put("value", healed)
                .put("hpAfter", ctx.hp[target])
                .put("hurtType", (long) HURT_SPELL_EAT)
                .put("params", String.valueOf(amount)));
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
        applyDamage(ctx, src, t, dmg, crit, skillId, elapsed, depth, out, null);
    }

    private static void applyDamage(Context ctx, int src, int t, long dmg, boolean crit,
                                    int skillId, long elapsed, int depth, Outcome out,
                                    DamageExtra extra) {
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
        BattleEvent ev = new BattleEvent(elapsed, BattleEventType.DAMAGE)
                .put("src", ctx.unitIds[src])
                .put("dst", ctx.unitIds[t])
                .put("value", applied)
                .put("crit", crit)
                .put("hpAfter", ctx.hp[t])
                .put("skillId", (long) skillId);
        if (extra != null) {
            ev.put("hurtType", (long) extra.hurtType);
            if (extra.params != null) {
                ev.put("params", extra.params);
            }
            if (extra.guardFor != null) {
                ev.put("guardFor", extra.guardFor);
            }
        }
        out.events.add(ev);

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

    /** 伤害事件的 v2 附加信息（null = 与 v1 完全同形）。 */
    private static final class DamageExtra {
        final int hurtType;
        final String params;
        final String guardFor;

        DamageExtra(int hurtType, String params, String guardFor) {
            this.hurtType = hurtType;
            this.params = params;
            this.guardFor = guardFor;
        }
    }

    // ============================================================ 状态标记判定（供引擎主循环调用）

    /** 该单位是否带着某个状态标记。 */
    public static boolean hasState(SkillExecutor.Context ctx, int unit, String state) {
        return ConditionEvaluator.hasState(ctx, unit, state);
    }

    /**
     * 该单位此刻能不能行动（STUN / FREEZE / SLEEP 三种控制）。
     *
     * <p>引擎主循环在排速之后调它：返回 true 就跳过这次出手（仍可被选中为目标）。
     */
    public static boolean cannotAct(SkillExecutor.Context ctx, int unit) {
        return hasState(ctx, unit, BuffSpec.S_STUN)
                || hasState(ctx, unit, BuffSpec.S_FREEZE)
                || hasState(ctx, unit, BuffSpec.S_SLEEP);
    }

    /**
     * 该单位此刻能不能放主动技（SILENCE，以及三种"不能行动"的控制）。
     *
     * <p>普攻不受 SILENCE 影响，所以引擎只在这里筛主动技。
     */
    public static boolean cannotCastActive(SkillExecutor.Context ctx, int unit) {
        return hasState(ctx, unit, BuffSpec.S_SILENCE) || cannotAct(ctx, unit);
    }

    // ============================================================ DOT / HOT

    /**
     * 回合边界推进 v2 的 buff 状态：先结算 tick（DOT / HOT），再处理到期。
     *
     * <p><b>DOT 不吃施法者面板</b>：数值用挂载时的快照（{@code snapValue} / {@code snapCoef}），
     * 避免"挂毒者先死，毒就变强了"这类不可解释的情况。
     *
     * <p>到期时若该 buff 是护盾来源，护盾一并清零（护盾随 buff 轮数到期清零）。
     *
     * @param events 到期与 tick 产生的事件；可为 null（只推进状态）
     */
    public static void tickBuffStates(Context ctx, String[] unitIds, long elapsed,
                                      List<BattleEvent> events) {
        List<BuffState>[] all = ctx.buffStates;
        if (all == null) {
            return;
        }
        for (int u = 0; u < all.length; u++) {
            List<BuffState> list = all[u];
            if (list == null) {
                continue;
            }
            for (int i = list.size() - 1; i >= 0; i--) {
                BuffState b = list.get(i);
                BuffSpec spec = buffSpecOf(ctx, b.buffId);
                if (spec.tick != null) {
                    fireTick(ctx, spec, b, u, elapsed, events);
                }
                if (--b.rounds <= 0) {
                    list.remove(i);
                    if (b.snapCoef == SHIELD_GRANT_MARK && ctx.shield != null
                            && u < ctx.shield.length) {
                        ctx.shield[u] = 0L;
                    }
                    if (events != null) {
                        events.add(new BattleEvent(elapsed, BattleEventType.BUFF_REMOVE)
                                .put("unitId", unitIds[u])
                                .put("buffId", (long) b.buffId));
                    }
                }
            }
        }
    }

    /**
     * 结算一次 tick：减益是 DOT（走完整减伤链），增益是 HOT（回血）。
     *
     * <p>DOT 的 HURT_TYPE 按 {@link BuffSpec#dotSchool} 区分（灼烧 17 / 中毒 13 / 流血 11）。
     */
    private static void fireTick(Context ctx, BuffSpec spec, BuffState b, int owner,
                                 long elapsed, List<BattleEvent> events) {
        if (events == null) {
            return;
        }
        boolean dot = spec.dotSchool != null || spec.isDebuff();
        long amount = b.snapValue * b.snapCoef / SkillSpec.SCALE;
        if (amount <= 0L) {
            return;
        }
        if (!dot) {
            fireHot(ctx, spec, b, owner, amount, elapsed, events);
            return;
        }
        DmgInput in = new DmgInput();
        in.raw = amount;
        in.canCrit = spec.tick.canCrit;
        in.variance = 0L;
        in.trueDamage = false;
        in.penDefPct = 0L;
        in.damageType = UnitDef.Builder.DamageType.PHYSICAL;
        in.skillId = 0L;
        in.canDodge = false;
        Outcome out = new Outcome();
        Chain ch = runChain(ctx, in, owner, owner, out, elapsed);
        int hurtType = hurtTypeOfDotSchool(spec.dotSchool);
        DamageExtra extra = new DamageExtra(hurtType, String.valueOf(b.snapValue), null);
        applyDamage(ctx, owner, ch.target, ch.dmg, ch.crit, 0, elapsed, 0, out, extra);
        events.addAll(out.events);
    }

    /** HOT：按快照数值回血，可暴击（由 buff 配置决定）。 */
    private static void fireHot(Context ctx, BuffSpec spec, BuffState b, int owner, long amount,
                                long elapsed, List<BattleEvent> events) {
        if (!ctx.alive[owner]) {
            return;
        }
        boolean crit = false;
        if (spec.tick.canCrit && ctx.random.hit(critOf(ctx, owner))) {
            crit = true;
            amount = amount * (SkillSpec.SCALE + critDmgOf(ctx, owner)) / SkillSpec.SCALE;
        }
        long maxHp = maxHpOf(ctx, owner);
        long healed = Math.min(amount, maxHp - ctx.hp[owner]);
        if (healed <= 0L) {
            return;
        }
        ctx.hp[owner] += healed;
        BattleEvent ev = new BattleEvent(elapsed, BattleEventType.HEAL)
                .put("src", ctx.unitIds[owner])
                .put("dst", ctx.unitIds[owner])
                .put("value", healed)
                .put("hpAfter", ctx.hp[owner]);
        if (crit) {
            ev.put("hurtType", (long) HURT_HEAL_CRIT);
        }
        events.add(ev);
    }

    // ============================================================ 属性读数（按模式分流）

    private static long atkOf(Context ctx, int unit) {
        if (ctx.v2Buffs()) {
            return StatResolver.stat(ctx.units.get(unit), ctx.buffStates[unit], ctx.buffSpecs,
                    BuffSpec.A_ATK);
        }
        return StatResolver.atk(ctx.units.get(unit), ctx.buffs[unit], ctx.buffSpecs);
    }

    private static long pdefOf(Context ctx, int unit) {
        if (ctx.v2Buffs()) {
            return StatResolver.stat(ctx.units.get(unit), ctx.buffStates[unit], ctx.buffSpecs,
                    BuffSpec.A_DEF);
        }
        return StatResolver.pdef(ctx.units.get(unit), ctx.buffs[unit], ctx.buffSpecs);
    }

    private static long mdefOf(Context ctx, int unit) {
        if (ctx.v2Buffs()) {
            return StatResolver.stat(ctx.units.get(unit), ctx.buffStates[unit], ctx.buffSpecs,
                    BuffSpec.A_DEF, ctx.units.get(unit).mdef);
        }
        return StatResolver.mdef(ctx.units.get(unit), ctx.buffs[unit], ctx.buffSpecs);
    }

    private static long critOf(Context ctx, int unit) {
        if (ctx.v2Buffs()) {
            return StatResolver.stat(ctx.units.get(unit), ctx.buffStates[unit], ctx.buffSpecs,
                    BuffSpec.A_CRIT);
        }
        return StatResolver.crit(ctx.units.get(unit), ctx.buffs[unit], ctx.buffSpecs);
    }

    private static long maxHpOf(Context ctx, int unit) {
        if (ctx.v2Buffs()) {
            return StatResolver.stat(ctx.units.get(unit), ctx.buffStates[unit], ctx.buffSpecs,
                    BuffSpec.A_HP);
        }
        return StatResolver.maxHp(ctx.units.get(unit), ctx.buffs[unit], ctx.buffSpecs);
    }

    /** 某单位身上的百分比修正（兼容模式恒为 0：v1 没有 PCT modifier）。 */
    private static long modifierPctOf(Context ctx, int unit, String attr) {
        if (!ctx.v2Buffs()) {
            return 0L;
        }
        return StatResolver.pctOfState(attr, ctx.buffStates[unit], ctx.buffSpecs);
    }

    /** 命中加成（面板 + buff）。 */
    private static long hitOf(Context ctx, int unit) {
        return ctx.units.get(unit).hit + modifierPctOf(ctx, unit, BuffSpec.A_HIT);
    }

    /** 闪避加成（面板 + buff）。 */
    private static long dodgeOf(Context ctx, int unit) {
        return ctx.units.get(unit).dodge + modifierPctOf(ctx, unit, BuffSpec.A_DODGE);
    }

    /** 暴击伤害加成（面板 + buff）。 */
    private static long critDmgOf(Context ctx, int unit) {
        return ctx.units.get(unit).critDmg + modifierPctOf(ctx, unit, BuffSpec.A_CRIT_DMG);
    }

    /** 单位当前站位（九宫格 slot）。 */
    public static int slotOf(Context ctx, int unit) {
        return ctx.units.get(unit).slot;
    }

    // ============================================================ buff 与工具

    /**
     * 挂 buff（v1 路径，兼容模式）。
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
     * 驱散 buff（v1 路径），从后往前移除。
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

    /** 某单位身上某条 buff 的层数（v2）。 */
    private static int stacksOf(Context ctx, int unit, int buffId) {
        if (!ctx.v2Buffs()) {
            return 1;
        }
        List<BuffState> list = ctx.buffStates[unit];
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).buffId == buffId) {
                return list.get(i).stacks;
            }
        }
        return 1;
    }

    /** 取 buff 配置；没配就抛（配置缺条目是真问题，不能静默）。 */
    private static BuffSpec buffSpecOf(Context ctx, int buffId) {
        BuffSpec spec = ctx.buffSpecs == null ? null : ctx.buffSpecs.get(buffId);
        if (spec == null) {
            throw new IllegalArgumentException("buff id 未配置: " + buffId);
        }
        return spec;
    }

    /** 某单位身上带指定状态标记的第一条 buff 的配置；没有则返回 null。 */
    private static BuffSpec stateSpecOf(Context ctx, int unit, String state) {
        if (!ctx.v2Buffs()) {
            return null;
        }
        List<BuffState> list = ctx.buffStates[unit];
        for (int i = 0; i < list.size(); i++) {
            BuffSpec spec = buffSpecOf(ctx, list.get(i).buffId);
            if (spec.hasState(state)) {
                return spec;
            }
        }
        return null;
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
     * 目标身上第一个可用的免死技（按技能列表顺序）；没有返回 null。
     */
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
    private static long defenseAgainst(DmgInput in, Context ctx, int target) {
        return UnitDef.Builder.DamageType.MAGIC.equals(in.damageType)
                ? mdefOf(ctx, target)
                : pdefOf(ctx, target);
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
                return atkOf(ctx, actor);
            case SkillSpec.A_MAX_HP:
                return maxHpOf(ctx, actor);
            case SkillSpec.A_CURRENT_HP:
                return Math.max(0L, ctx.hp[actor]);
            case SkillSpec.A_DEFENSE:
                return pdefOf(ctx, actor);
            case SkillSpec.A_SHIELD:
                return ctx.shield == null ? 0L : ctx.shield[actor];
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
