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
 *
 * <p><b>v2（战斗内核 v2）</b>：本类新增 15 种触发、{@link BattleMode} 接入、能量条、
 * 整数行动条与助战位钩子。设计来源 {@code doc/10-战斗引擎扩展设计.md}，
 * 施工图 {@code doc/contracts/battle-core-v2-api.md}。
 *
 * <p><b>兼容模式是硬要求</b>：{@code input.mode == null}（或 {@code modeId == 0}，
 * 即 {@link BattleMode#compat} 约定的兼容模式）时，本类<b>逐位复刻 v1</b>：
 * 同样的事件顺序、同样的随机数消费顺序、同样的 checksum。
 * 新能力全部是「开关关掉时行为完全不变」的增量。
 *
 * <p><b>能量条的归属</b>：能量增减由本类管（{@code ctx.energy[]}），
 * 因为「行动 +1500 / 受击 +800 / 击杀 +1000」这三处的时机只有引擎知道；
 * {@code SkillExecutor} 只负责技能内部的 ENERGY 效果。
 * {@code allowEnergy=false} 时本类完全不碰能量数组，energyCost 也被忽略。
 */
public final class BattleEngine {

    /**
     * CTB 时间基准（v1，兼容模式）。
     *
     * <p>行动条满值制下，攒满一条行动条需要 {@code CTB_BASE} 单位的战斗时间。
     * 取 1000 是为了让 spd=100 的单位正好 10 时间单位出手一次，
     * 而 {100, 300} 这类常见速度比在整数时间里能精确表达、不产生取整漂移。
     */
    private static final long CTB_BASE = 1000L;

    /**
     * CTB 时间基准（v2）：行动条改成「毫单位累计 ×1000」。
     *
     * <p>设计稿 §3 要求把行动条从「满值 1000」改成 {@code BASE = 1_000_000} 的毫单位累计，
     * {@code bar += spd * tick} 全程整数、不做除法，消除 v1 里 {@code spd * tick / 1000}
     * 每步丢零头造成的行动频率漂移。
     *
     * <p><b>但这条只在 v2 模式启用</b>：它会改变战斗结果，而兼容模式的硬要求是
     * checksum 与 v1 逐位相同。两者冲突时以兼容基线为准。
     */
    private static final long CTB_BASE_V2 = 1_000_000L;

    // ============================================================ 能量条（v2）

    /** 能量条上限。设计稿 §7：每单位 energy 上限 10000。 */
    public static final int ENERGY_MAX = 10000;

    /**
     * 行动获得的能量。
     *
     * <p>设计稿 §7「能量条」：行动 +1500、受击 +800、击杀 +1000（全 const 配置）。
     * P1 的 const 表还没落这条配置，先在这里用常量占位——
     * <b>数值来源：doc/10-战斗引擎扩展设计.md §7</b>，等 const 配置到位后改成从
     * {@link BattleTuning} 注入。
     */
    public static final int ENERGY_ON_ACTION = 1500;

    /** 受击获得的能量。来源同上（设计稿 §7）。 */
    public static final int ENERGY_ON_STRUCK = 800;

    /** 击杀获得的能量。来源同上（设计稿 §7）。 */
    public static final int ENERGY_ON_KILL = 1000;

    // ============================================================ 助战位（v2）

    /** 特殊位：神兵。 */
    private static final int SPECIAL_POS_ARTIFACT = 10;
    /** 特殊位：神龙。 */
    private static final int SPECIAL_POS_DRAGON = 22;
    /** 特殊位：美人。 */
    private static final int SPECIAL_POS_BEAUTY = 23;

    /** 单位类型：神兵。 */
    private static final int UNIT_TYPE_ARTIFACT = 3;
    /** 单位类型：神龙。 */
    private static final int UNIT_TYPE_DRAGON = 4;
    /** 单位类型：美人。 */
    private static final int UNIT_TYPE_BEAUTY = 5;

    // ============================================================ 命中 / 闪避（v2）

    /** 命中率下限：5%。设计稿 §6.1「封顶 [5%, 100%]」。 */
    private static final long HIT_MIN_PCT = 500L;
    /** 命中率上限：100%。 */
    private static final long HIT_MAX_PCT = SkillSpec.SCALE;

    private BattleEngine() {
    }

    /**
     * 跑一场战斗。
     *
     * @param input 输入（{@code input.mode == null} 即兼容模式）
     * @param tuning 调参
     */
    public static BattleResult simulate(BattleInput input, BattleTuning tuning) {
        if (!input.hasBothSides()) {
            throw new IllegalArgumentException("both sides must have at least one unit");
        }
        return new Run(input, tuning).execute();
    }

    // ============================================================ 触发派发

    /**
     * 扫描并结算某一类触发事件（施工图 §8.2 的签名）。
     *
     * <p>顺序固定为 <b>(side, slot, 技能列表下标)</b> 升序——不依赖任何 hash。
     * 这条顺序决定了被动技之间的先后，而被动技会改变血量，进而影响后续判定，
     * 所以它必须是结果的一部分，不能是「随便一个稳定顺序」。
     *
     * <p>派发前把 {@code triggerCtx} 写进 {@link SkillExecutor.Context}，
     * 供 {@code ATTACKER} / {@code STRUCK_BY} 这类目标类型使用。
     *
     * @param single 只结算这一个单位（= -1 时结算全体）
     */
    private static void fireTriggers(SkillExecutor.Context ctx, List<SkillSpec>[] owned,
                                     List<BattleEvent> events, String eventName,
                                     int single, long elapsed, int depth,
                                     TriggerContext triggerCtx) {
        fireTriggers(ctx, owned, events, eventName, single, elapsed, depth,
                triggerCtx, new Dispatch(true));
    }

    /**
     * 派发实现。
     *
     * <p>比上面那个多一个 {@link Dispatch} 参数：{@code Dispatch} 装的是
     * 「这一条触发链」的记账（v1/v2 语义开关 + 每条被动一次的账），
     * 它必须沿着递归链一路传下去，所以单独走一个重载。
     */
    private static void fireTriggers(SkillExecutor.Context ctx, List<SkillSpec>[] owned,
                                     List<BattleEvent> events, String eventName,
                                     int single, long elapsed, int depth,
                                     TriggerContext triggerCtx, Dispatch d) {
        if (depth > ctx.tuning.triggerDepthLimit) {
            return;
        }
        ctx.setTriggerContext(triggerCtx);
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
                // 触发名在读技能时已归一化（ON_HIT → ON_DEAL_DAMAGE），这里再兜一次底。
                if (!SkillSpec.normalizeTrigger(s.triggerOn).equals(eventName)) {
                    continue;
                }
                if (!triggerConditionMet(s, ctx, i, eventName)) {
                    continue;
                }
                // canFire 内部会比对 s.triggerOn 与 eventName，所以传技能自己的触发名。
                if (!SkillExecutor.canFire(s, ctx, i, depth, s.triggerOn)) {
                    continue;
                }
                // 被动可能在前一个被动结算时被打死（反击打死了另一个持有者）
                if (!ctx.alive[i]) {
                    break;
                }
                if (!d.tryFire(i, si)) {
                    appendWarn(events, "触发超限：技能 " + s.id
                            + "（同一事件链内每个单位的每条被动最多触发一次）");
                    continue;
                }
                SkillExecutor.Outcome o = SkillExecutor.execute(s, ctx, i, elapsed, depth);
                events.addAll(o.events);
                dispatchAftermath(ctx, owned, events, o, i, elapsed, depth, d);
            }
        }
    }

    /**
     * 引擎侧的触发前置条件。
     *
     * <p>目前只有 {@code ALLY_HP_BELOW} 需要引擎自己判：任一友方（含自己）血量低于阈值。
     * {@code HP_BELOW} 由 {@link SkillExecutor#canFire} 判，口径与 v1 一致，不动。
     */
    private static boolean triggerConditionMet(SkillSpec s, SkillExecutor.Context ctx,
                                               int actor, String eventName) {
        if (!SkillSpec.ON_ALLY_HP_BELOW.equals(eventName)) {
            return true;
        }
        int side = ctx.units.get(actor).side;
        for (int i = 0; i < ctx.units.size(); i++) {
            if (!ctx.alive[i] || ctx.units.get(i).side != side) {
                continue;
            }
            long maxHp = maxHpOf(ctx, i);
            if (maxHp <= 0) {
                continue;
            }
            long pct = ctx.hp[i] * SkillSpec.SCALE / maxHp;
            if (pct <= s.triggerPct) {
                return true;
            }
        }
        return false;
    }

    /**
     * 一次出手结算完之后，派发它引起的被动。
     *
     * <p><b>v1 原序</b>：先 ON_HIT（挨打者反应），再 ALLY_DEAD（阵亡者的友军反应）。
     * 受击单位按下标升序、去重（AOE 打中三个人就是三个人各触发一次，
     * 同一人挨两段只触发一次）；阵亡按发生顺序，每死一个，<b>其同侧存活单位</b>按下标升序各触发一次。
     * 被动自己打出的伤害/击杀继续递归派发，深度由 {@code triggerDepthLimit} 截断。
     *
     * <p><b>v2 语义</b>（施工图 §8.3）：
     * <ol>
     *   <li>{@code ON_DEAL_DAMAGE}：伤害<b>发出</b>后，归<b>施害者</b>；</li>
     *   <li>{@code ON_CRIT_DEALT}：暴击为真时，紧跟 ON_DEAL_DAMAGE；</li>
     *   <li>{@code ON_STRUCK}：伤害<b>承受</b>后，归<b>承受者</b>，且在 ON_DEAL_DAMAGE 之后；</li>
     *   <li>{@code ON_KILL}：目标死亡时，紧跟 UNIT_DEAD；</li>
     *   <li>{@code ON_HEAL_DEALT} / {@code ON_BUFF_EXPIRE} / {@code ON_DODGED} /
     *       {@code ON_SHIELD_BREAK}：从本次 Outcome 的事件与登记里识别。</li>
     * </ol>
     *
     * <p><b>为什么 v1 的 ON_HIT 在兼容模式下仍归受击者</b>：v1 的 {@code ON_HIT}
     * 实际语义就是「挨打的人反应」（{@code TriggerDispatchTest} 断言的就是这个），
     * 而 v2 把「我打出伤害后」拆成了 {@code ON_DEAL_DAMAGE}（施害者）与
     * {@code ON_STRUCK}（承受者）。兼容模式必须逐位复刻 v1，所以那里保留受击者语义；
     * v2 模式才按施工图拆成两边。这是一处<b>刻意的口径分歧</b>，不是漏改。
     */
    private static void dispatchAftermath(SkillExecutor.Context ctx, List<SkillSpec>[] owned,
                                          List<BattleEvent> events, SkillExecutor.Outcome o,
                                          int actor, long elapsed, int depth, Dispatch d) {
        if (!d.v2 && o.hit.isEmpty() && o.killed.isEmpty()) {
            return;
        }
        int n = ctx.units.size();
        long[] dmgAmount = new long[n];
        boolean[] dmgCrit = new boolean[n];
        int skillId = 0;
        boolean anyCrit = false;
        for (BattleEvent e : o.events) {
            if (e.type() != BattleEventType.DAMAGE) {
                continue;
            }
            int t = indexOfUnit(ctx, str(e, "dst"));
            if (t < 0) {
                continue;
            }
            dmgAmount[t] += num(e, "value");
            if (bool(e, "crit")) {
                dmgCrit[t] = true;
                anyCrit = true;
            }
            skillId = (int) num(e, "skillId");
        }
        java.util.TreeSet<Integer> victims = new java.util.TreeSet<>(o.hit);

        if (!d.v2) {
            // ---------- v1 原序：受击者触发 ON_HIT（归一化后即 ON_DEAL_DAMAGE） ----------
            for (int t : victims) {
                if (ctx.alive[t]) {
                    fireTriggers(ctx, owned, events, SkillSpec.ON_DEAL_DAMAGE, t, elapsed, depth + 1,
                            new TriggerContext(actor, t, -1, 0L, false, skillId), d);
                }
            }
        } else {
            // ---------- v2 语义 ----------
            long total = 0L;
            for (int t : victims) {
                total += dmgAmount[t];
            }
            int primary = actor;
            int firstVictim = victims.isEmpty() ? -1 : victims.first();
            TriggerContext dmgCtx = new TriggerContext(primary, firstVictim, -1,
                    total, anyCrit, skillId);
            // 1) ON_DEAL_DAMAGE：伤害发出后，归施害者
            fireTriggers(ctx, owned, events, SkillSpec.ON_DEAL_DAMAGE, primary, elapsed,
                    depth + 1, dmgCtx, d);
            // 2) ON_CRIT_DEALT：暴击为真时，紧跟 ON_DEAL_DAMAGE
            if (anyCrit) {
                fireTriggers(ctx, owned, events, SkillSpec.ON_CRIT_DEALT, primary, elapsed,
                        depth + 1, dmgCtx, d);
            }
            // 3) ON_STRUCK：伤害承受后，归承受者，在 ON_DEAL_DAMAGE 之后
            for (int t : victims) {
                if (!ctx.alive[t]) {
                    continue;
                }
                fireTriggers(ctx, owned, events, SkillSpec.ON_STRUCK, t, elapsed, depth + 1,
                        new TriggerContext(primary, t, -1, dmgAmount[t], dmgCrit[t], skillId), d);
                // 能量：受击 +800
                addEnergy(ctx, t, ENERGY_ON_STRUCK);
            }
            // 4) ON_DODGED：被闪避方（技能伤害路径由 SkillExecutor 的伤害链登记）
            for (int t : o.dodged) {
                fireTriggers(ctx, owned, events, SkillSpec.ON_DODGED, t, elapsed, depth + 1,
                        new TriggerContext(actor, t, -1, 0L, false, skillId), d);
            }
            // 5) ON_SHIELD_BREAK：护盾从 &gt;0 归零
            dispatchShieldBreaks(ctx, owned, events, o.shieldBroken, elapsed, depth + 1, d, actor);
        }

        // 6) ON_KILL：目标死亡时，紧跟 UNIT_DEAD
        if (d.v2) {
            for (int dead : o.killed) {
                fireTriggers(ctx, owned, events, SkillSpec.ON_KILL, actor, elapsed, depth + 1,
                        new TriggerContext(actor, dead, dead, 0L, false, skillId), d);
                // 能量：击杀 +1000
                addEnergy(ctx, actor, ENERGY_ON_KILL);
            }
        }

        // 7) ALLY_DEAD：阵亡者的同侧友军（v1 原序，v2 同样保留）
        for (int dead : o.killed) {
            int side = ctx.units.get(dead).side;
            for (int i = 0; i < ctx.units.size(); i++) {
                if (i != dead && ctx.alive[i] && ctx.units.get(i).side == side) {
                    fireTriggers(ctx, owned, events, SkillSpec.ON_ALLY_DEAD, i, elapsed, depth + 1,
                            new TriggerContext(-1, -1, dead, 0L, false, skillId), d);
                }
            }
        }

        if (!d.v2) {
            return;
        }
        // 8) ON_HEAL_DEALT：治疗生效后，归治疗者
        for (BattleEvent e : o.events) {
            if (e.type() != BattleEventType.HEAL) {
                continue;
            }
            int healer = indexOfUnit(ctx, str(e, "src"));
            if (healer < 0) {
                continue;
            }
            int healed = indexOfUnit(ctx, str(e, "dst"));
            fireTriggers(ctx, owned, events, SkillSpec.ON_HEAL_DEALT, healer, elapsed, depth + 1,
                    new TriggerContext(healer, healed, -1, num(e, "value"), false, skillId), d);
        }
        // 9) ON_BUFF_EXPIRE：buff 被驱散（到期走回合边界那条路径）
        for (BattleEvent e : o.events) {
            if (e.type() != BattleEventType.BUFF_REMOVE) {
                continue;
            }
            int owner = indexOfUnit(ctx, str(e, "unitId"));
            if (owner < 0) {
                continue;
            }
            fireTriggers(ctx, owned, events, SkillSpec.ON_BUFF_EXPIRE, owner, elapsed, depth + 1,
                    new TriggerContext(-1, owner, owner, num(e, "buffId"), false, skillId), d);
        }
    }

    /**
     * 护盾破碎的触发派发。
     *
     * <p>护盾的<b>吸收</b>在 SkillExecutor 的伤害链里（施工图 §7.1），
     * 护盾从 &gt;0 归零的单位由那条链登记进 {@link SkillExecutor.Outcome#shieldBroken}，
     * 引擎只负责把 {@code ON_SHIELD_BREAK} 这个触发点挂上去。
     *
     * <p>包内可见（不是 private）：单测要能直接驱动这个挂载点。
     *
     * @param broken 护盾破碎的单位下标
     * @param breaker 打碎护盾的一方（-1 = 未知）
     */
    static void dispatchShieldBreaks(SkillExecutor.Context ctx, List<SkillSpec>[] owned,
                                     List<BattleEvent> events, List<Integer> broken,
                                     long elapsed, int depth, Dispatch d, int breaker) {
        if (d == null || !d.v2 || broken == null || broken.isEmpty()) {
            return;
        }
        for (int t : broken) {
            fireTriggers(ctx, owned, events, SkillSpec.ON_SHIELD_BREAK, t, elapsed, depth,
                    new TriggerContext(breaker, t, -1, 0L, false, 0), d);
        }
    }

    /**
     * 触发链记账。
     *
     * <p>装两件事：v1/v2 语义开关，以及「同一条事件链里每个单位的每条被动最多触发一次」。
     *
     * <p><b>为什么记账挂在链上而不是深度上</b>：设计稿 §6.1 要防的是
     * 「受击 → 反击 → 再受击 → 再反击」这种套娃。按深度记账挡不住它
     * （每次反击都在更深一层，深度只会变深），按<b>链</b>记账才挡得住：
     * 链根是那一次伤害事件，链上每个 (单位, 被动) 只允许出现一次。
     * 这比「同深度一次」更严，因此也满足「同一事件深度内每条被动最多触发一次」。
     *
     * <p>兼容模式不开这条限制：v1 没有它，而它会改变 v1 的结果
     * （例如一次 AOE 打死两个友军时，幸存者的 ALLY_DEAD 在 v1 会触发两次）。
     */
    static final class Dispatch {
        /** v2 语义：新触发派发、ON_DEAL_DAMAGE 归施害者、启用「每条被动一次」。 */
        final boolean v2;
        /** 本链已触发的 (单位下标, 技能下标)。 */
        private final java.util.TreeSet<Long> fired = new java.util.TreeSet<>();

        Dispatch(boolean v2) {
            this.v2 = v2;
        }

        /**
         * 记一次触发。
         *
         * @return false 表示超限（这条被动在本链里已经触发过）
         */
        boolean tryFire(int unit, int skillIndex) {
            if (!v2) {
                return true;
            }
            return fired.add(((long) unit << 32) | (skillIndex & 0xffffffffL));
        }
    }

    /** 超限时把 WARN 记进战报事件的 {@code warn} 字段（施工图 §8.2 规则 1）。 */
    private static void appendWarn(List<BattleEvent> events, String message) {
        if (events.isEmpty()) {
            return;
        }
        events.get(events.size() - 1).put("warn", message);
    }

    /** 能量增减（0~10000 封顶）。兼容模式下 energy 恒为 0，调用方根本不会调。 */
    private static void addEnergy(SkillExecutor.Context ctx, int unit, int delta) {
        if (ctx.energy == null) {
            return;
        }
        int v = ctx.energy[unit] + delta;
        if (v > ENERGY_MAX) {
            v = ENERGY_MAX;
        }
        if (v < 0) {
            v = 0;
        }
        ctx.energy[unit] = v;
    }

    /** 战报单位 id → 单位下标；找不到返回 -1。 */
    private static int indexOfUnit(SkillExecutor.Context ctx, String unitId) {
        if (unitId == null) {
            return -1;
        }
        for (int i = 0; i < ctx.unitIds.length; i++) {
            if (ctx.unitIds[i].equals(unitId)) {
                return i;
            }
        }
        return -1;
    }

    /**
     * 读最大生命：v2 模式走 BuffState 口径（与技能伤害同源），兼容模式走 v1 的 BuffStack 口径。
     */
    private static long maxHpOf(SkillExecutor.Context ctx, int unit) {
        if (ctx.v2Buffs()) {
            return StatResolver.stat(ctx.units.get(unit), ctx.buffStates[unit], ctx.buffSpecs,
                    BuffSpec.A_HP);
        }
        return StatResolver.maxHp(ctx.units.get(unit), ctx.buffs[unit], ctx.buffSpecs);
    }

    private static String str(BattleEvent e, String key) {
        Object v = e.fields().get(key);
        return v == null ? null : String.valueOf(v);
    }

    private static long num(BattleEvent e, String key) {
        Object v = e.fields().get(key);
        return v instanceof Number ? ((Number) v).longValue() : 0L;
    }

    private static boolean bool(BattleEvent e, String key) {
        Object v = e.fields().get(key);
        return v instanceof Boolean && (Boolean) v;
    }

    /**
     * 每个单位实际持有的技能（按 skillIds 顺序，跳过未配置的 id）。
     *
     * <p><b>读技能时统一归一化触发名</b>：{@code ON_HIT} 是 {@code ON_DEAL_DAMAGE} 的别名
     * （{@link SkillSpec#normalizeTrigger}），引擎内部只认归一化后的名字，
     * 所以这里直接产出一份归一化副本，后面的匹配与派发只需要比一种字符串。
     */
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
                        list.add(normalizeTrigger(s));
                    }
                }
            }
            owned[i] = list;
        }
        return owned;
    }

    /** 触发名归一化后的技能副本；本来就归一化的原样返回（不复制）。 */
    private static SkillSpec normalizeTrigger(SkillSpec s) {
        String t = SkillSpec.normalizeTrigger(s.triggerOn);
        if (t == null || t.equals(s.triggerOn)) {
            return s;
        }
        return new SkillSpec(s.id, t, s.triggerPct, s.limitPerBattle, s.cooldown, s.priority,
                s.damageType, s.targetType, s.effects, s.energyCost);
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static java.util.List<SkillExecutor.BuffStack>[] newBuffs(int n) {
        // 泛型数组不能直接 new，只能借原始类型绕一次——这是 Java 的语言限制，
        // 不是可以「优化掉」的东西。
        java.util.List<SkillExecutor.BuffStack>[] buffs =
                (java.util.List<SkillExecutor.BuffStack>[]) new java.util.List[n];
        for (int i = 0; i < n; i++) {
            buffs[i] = new ArrayList<>();
        }
        return buffs;
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private static java.util.List<BuffState>[] newBuffStates(int n) {
        java.util.List<BuffState>[] states = (java.util.List<BuffState>[]) new java.util.List[n];
        for (int i = 0; i < n; i++) {
            states[i] = new ArrayList<>();
        }
        return states;
    }

    // ============================================================ 一次战斗的运行时状态

    /**
     * 一次战斗的运行时状态。
     *
     * <p>把 v1 {@code simulate()} 里的局部变量收拢成对象：v2 之后要在线程状态之外
     * 再挂上模式、护盾、能量、助战位等一堆东西，继续用一长串参数往下传会写不动。
     * 字段全是本场战斗独有的，天然满足「无静态可变状态」。
     */
    private static final class Run {

        final BattleInput input;
        final BattleTuning tuning;
        /** 已解析的战斗模式。{@code input.mode == null} 时按兼容模式构造。 */
        final BattleMode mode;
        /** 兼容模式：v1 逐位复刻。 */
        final boolean compat;
        /** 能量条是否启用。兼容模式恒为 false（完全不消费能量）。 */
        final boolean energyEnabled;

        final List<UnitDef> units;
        final long[] hp;
        final long[] maxHp;
        final long[] actionBar;
        final boolean[] alive;
        /** v2 护盾。v1 没有护盾，兼容模式恒为 0，不影响任何计算。 */
        final long[] shield;
        /** v2 能量 0~10000。兼容模式恒为 0。 */
        final int[] energy;
        /** 助战位掩码：true = 特殊单位。 */
        final boolean[] assist;
        /** 助战位角色（0 无 / 1 神兵 / 2 神龙 / 3 美人）。 */
        final int[] assistRole;
        final java.util.List<SkillExecutor.BuffStack>[] buffs;
        final int[][] cooldowns;
        final int[][] fireCount;
        final List<SkillSpec>[] owned;
        final SkillExecutor.Context ctx;
        final List<BattleEvent> events = new ArrayList<>();
        /** Boss 阶段是否已经触发过（按单位 × 阶段）。 */
        final boolean[][] bossPhaseFired;

        long elapsed = 0L;
        int round = 1;

        Run(BattleInput input, BattleTuning tuning) {
            this.input = input;
            this.tuning = tuning;
            this.mode = input.mode == null
                    ? BattleMode.compat(input.maxRounds, tuning.drawWinnerIsDefender, tuning.drawMargin)
                    : input.mode;
            this.compat = isCompatMode(this.mode);
            this.energyEnabled = !compat && mode.allowEnergy;
            this.units = input.units;
            int n = units.size();
            this.hp = new long[n];
            this.maxHp = new long[n];
            this.actionBar = new long[n];
            this.alive = new boolean[n];
            this.shield = new long[n];
            this.energy = new int[n];
            this.assist = new boolean[n];
            this.assistRole = new int[n];
            this.buffs = newBuffs(n);
            this.cooldowns = new int[n][];
            this.fireCount = new int[n][];
            this.owned = ownedSkills(input);
            this.bossPhaseFired = new boolean[n][Math.max(1, mode.bossPhases.size())];
            for (int i = 0; i < n; i++) {
                int slots = owned[i].size();
                cooldowns[i] = new int[slots];
                fireCount[i] = new int[slots];
                UnitDef u = units.get(i);
                maxHp[i] = u.maxHp;
                hp[i] = u.maxHp;
                alive[i] = true;
                // CTB 用「满值制」：行动条攒到自己的速度值才能出手，出手后清零。
                //
                // 为什么不是「出手后按速度累加」：那样快的一方行动条会一直领先，
                // 慢的一方在被打死之前一次都轮不上——实测 spd 300 vs 100 时
                // 慢速方出手 0 次，速度就成了纯粹的处刑工具。
                // 满值制下每「格」时间双方各攒 100/300，慢的一方只是先攒满而已，
                // 出手次数比 ≈ 3:1，这才是玩家理解的「快的人出手多」。
                actionBar[i] = 0L;
                // 助战位在 v2 模式下**一律**不进排速循环，跟 allowAssist 无关。
                //
                // 之前是 `!compat && mode.allowAssist` 才标记，于是 allowAssist=false 时
                // 这些单位会当成普通单位照常出手——可它明明是 unitType 3/4/5 的特殊单位，
                // 既不该参与九宫格寻敌，也不该走普通行动条。
                // 现在：特殊单位身份由 unitType/specialPos 决定；
                // allowAssist 只决定「助战轮询要不要让它出手」，不让它变成普通单位。
                if (!compat) {
                    int role = assistRoleOf(u);
                    if (role != 0) {
                        assist[i] = true;
                        assistRole[i] = role;
                        // 助战位不参与九宫格寻敌、不可被选中：把它从「存活」里摘掉，
                        // 所有目标选择路径（引擎与 SkillExecutor 共用 ctx.alive）都会自动跳过它，
                        // 也不会被算进胜负判定。
                        alive[i] = false;
                    }
                }
            }
            this.ctx = new SkillExecutor.Context(units, hp, alive, buffs, cooldowns, fireCount,
                    owned, input.buffs, new DeterministicRandom(input.seed), tuning,
                    shield, energy, compat ? null : newBuffStates(n));
            // 模式与行动条交给 SkillExecutor：能量条开关、护盾机制、行动条推拉都从它那里读。
            this.ctx.setMode(mode);
            this.ctx.setActionBar(actionBar);
        }

        // ------------------------------------------------ 主循环

        BattleResult execute() {
            events.add(new BattleEvent(0L, BattleEventType.BATTLE_START)
                    .put("configVersion", input.configVersion));

            int actions = 0;
            int actedThisRound = 0;
            int aliveAtRoundStart = countAlive();

            ctx.round = round;
            events.add(new BattleEvent(0L, BattleEventType.ROUND_START).put("round", round));
            // 开场环境 buff（v2）：对双方所有单位挂上
            if (!compat && !mode.entryBuffs.isEmpty()) {
                applyEntryBuffs();
            }
            // 开场触发：BATTLE_START 类被动技在此结算
            fire(SkillSpec.ON_BATTLE_START, -1, elapsed, 0, TriggerContext.NONE);

            BattleResult.Outcome outcome;
            while (true) {
                int allyAlive = 0;
                int enemyAlive = 0;
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i]) {
                        continue;
                    }
                    if (units.get(i).side == 1) {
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
                // 回合上限取 mode.maxRounds（>0 时）否则 input.maxRounds：
                // 同一场战斗的回合上限是这场战斗的属性（关卡定的），不是全局调参。
                // 行动次数兜底取 tuning.actionHardCap（与 const 表同源），防止任何非预期的不终止分支
                if (round > maxRounds() || actions >= tuning.actionHardCap) {
                    outcome = decideOutcome();
                    break;
                }

                // ---- CTB：选行动者 + 推进行动条
                int actor = advanceActionBar();
                if (actor < 0) {
                    outcome = BattleResult.Outcome.DRAW;
                    break;
                }

                // 血量阈值类被动技在行动前判定：HP_BELOW 的条件是「行动那一刻血够低」，
                // 不是「这一回合开始时低」。放在 performAction 之后判定会晚一拍。
                fire(SkillSpec.ON_HP_BELOW, actor, elapsed, 0,
                        new TriggerContext(-1, -1, actor, 0L, false, 0));
                if (!compat) {
                    fire(SkillSpec.ON_ALLY_HP_BELOW, actor, elapsed, 0,
                            new TriggerContext(-1, -1, actor, 0L, false, 0));
                }

                // HP_BELOW 结算后行动者可能已不在（理论上只有自伤类效果会这样），不再出手
                if (alive[actor]) {
                    Dispatch d = newDispatch();
                    boolean castAny = performAction(actor, d);
                    // 没打出任何技能就退回普攻。没有技能的单位本来就走普攻，
                    // 所以这条只在「有技能但全部冷却中/无目标」时才真正生效。
                    if (!castAny) {
                        performBasicAttack(actor, d);
                    }
                    // 能量：行动 +1500
                    if (energyEnabled) {
                        addEnergy(ctx, actor, ENERGY_ON_ACTION);
                    }
                    checkBossPhases();
                }

                actedThisRound++;
                actions++;
                if (actedThisRound >= aliveAtRoundStart) {
                    actedThisRound = 0;
                    roundBoundary();
                    aliveAtRoundStart = countAlive();
                }
            }

            events.add(new BattleEvent(elapsed, BattleEventType.BATTLE_END)
                    .put("result", outcome.name()));

            long checksum = Checksum.of(events);
            int rounds = Math.min(round, maxRounds());
            return new BattleResult(input.battleId, input.seed, input.configVersion,
                    outcome, rounds, elapsed, events, checksum);
        }

        /**
         * 回合边界。
         *
         * <p><b>兼容模式逐位复刻 v1</b>：{@code round++ → ROUND_START 事件 → tickBuffs
         * → rebaseMaxHp → tickCooldowns → 派发 ROUND_START}。
         *
         * <p><b>v2</b>：回合 N 结束 → tickBuffs（到期）→ ON_BUFF_EXPIRE → ON_ROUND_END
         * → 开回合 N+1。{@code ON_ROUND_END} 必须排在 tickBuffs 之后（施工图 §8.3），
         * 所以整段顺序与 v1 不同——这是新模式，不影响兼容基线。
         */
        private void roundBoundary() {
            if (compat) {
                round++;
                ctx.round = round;
                events.add(new BattleEvent(elapsed, BattleEventType.ROUND_START).put("round", round));
                // buff 到期会改变 maxHp（512 号加 1500 上限、99 回合），
                // 血量必须跟着回落，否则加血 buff 一过期人就是「凭空多出 1500 血」。
                SkillExecutor.tickBuffs(buffs, ctx.unitIds, elapsed, events);
                rebaseMaxHp();
                SkillExecutor.tickCooldowns(cooldowns);
                fire(SkillSpec.ON_ROUND_START, -1, elapsed, 0, roundContext());
                return;
            }
            int mark = events.size();
            SkillExecutor.tickBuffs(buffs, ctx.unitIds, elapsed, events);
            SkillExecutor.tickBuffStates(ctx, ctx.unitIds, elapsed, events);
            dispatchBuffExpires(mark, 0, newDispatch());
            // ON_ROUND_END：回合边界，在 tickBuffs 之后
            fire(SkillSpec.ON_ROUND_END, -1, elapsed, 0, roundContext());
            round++;
            ctx.round = round;
            events.add(new BattleEvent(elapsed, BattleEventType.ROUND_START).put("round", round));
            rebaseMaxHp();
            SkillExecutor.tickCooldowns(cooldowns);
            fire(SkillSpec.ON_ROUND_START, -1, elapsed, 0, roundContext());
            // 助战位在回合边界由独立的小轮询驱动（设计稿 §7）
            //
            // <p>但**不能超出回合上限**：回合上限的判定在主循环开头，
            // 最后一回合的动作做完之后边界已经 round++ 了，这里再出手就等于
            // 「打完了还补一刀」。普通单位不会在超限回合出手（主循环先 break），
            // 助战位也不该例外——否则战报里会出现一回合的伤害，
            // 而报告里的 rounds 又是按上限夹过的，两者对不上。
            if (round <= maxRounds()) {
                runAssistActions();
            }
        }

        // ------------------------------------------------ 行动条

        /**
         * 选下一个行动者，并推进行动条与战斗时间。
         *
         * <p><b>兼容模式</b>用 v1 的满值制：{@code actionBar += spd * tick / CTB_BASE}，
         * 满值 {@code CTB_BASE = 1000}，每步都截断余数。
         *
         * <p><b>v2</b>用毫单位累计：{@code actionBar += spd * tick}，全程整数无除法，
         * 满值 {@code CTB_BASE_V2 = 1_000_000}（设计稿 §3）。
         *
         * @return 行动者下标；-1 表示无人能行动（判平）
         */
        private int advanceActionBar() {
            long base = compat ? CTB_BASE : CTB_BASE_V2;
            int actor = -1;
            long bestBar = Long.MIN_VALUE;
            boolean anyFull = false;
            for (int i = 0; i < units.size(); i++) {
                if (alive[i] && actionBar[i] >= base) {
                    anyFull = true;
                }
            }
            long tick = 0L;
            if (!anyFull) {
                // 推进到「下一个能出手」的那一刻
                long bestDt = Long.MAX_VALUE;
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i]) {
                        continue;
                    }
                    long spd = spdOf(i);
                    long need = base - actionBar[i];
                    long dt;
                    if (compat) {
                        dt = (need * CTB_BASE + spd - 1L) / spd;
                    } else {
                        if (spd <= 0) {
                            // v2：速度 0 的单位永远攒不满，不参与行动（v1 这里会除零）
                            continue;
                        }
                        dt = (need + spd - 1L) / spd;
                    }
                    if (actor < 0 || dt < bestDt) {
                        actor = i;
                        bestDt = dt;
                        bestBar = actionBar[i];
                    }
                }
                tick = bestDt == Long.MAX_VALUE ? 0L : bestDt;
            } else {
                // 已有人攒满，不推进时间；按 actionBar 高者先动，同值按下标（天然稳定）
                for (int i = 0; i < units.size(); i++) {
                    if (alive[i] && actionBar[i] >= base
                            && (actor < 0 || actionBar[i] > bestBar)) {
                        actor = i;
                        bestBar = actionBar[i];
                    }
                }
            }
            if (actor < 0) {
                return -1;
            }
            for (int i = 0; i < units.size(); i++) {
                if (!alive[i]) {
                    continue;
                }
                long spd = spdOf(i);
                if (compat) {
                    actionBar[i] += spd * tick / CTB_BASE;
                } else {
                    actionBar[i] += spd * tick;
                }
            }
            // v2 的 tick 单位是 v1 的 1/1000（bar 以毫单位累计），乘回去让 elapsed 与 v1 同量级
            elapsed += compat ? tick : tick * CTB_BASE;
            // 扣掉一整条，剩余进度保留（溢出即「还能再打」）。
            actionBar[actor] -= base;
            if (actionBar[actor] < 0L) {
                actionBar[actor] = 0L;
            }
            return actor;
        }

        // ------------------------------------------------ 出手

        /**
         * 一个单位的行动：先尝试放技能，放不出来才普攻。
         *
         * <p><b>同一时刻多技能可触发时按 priority 降序、id 升序</b>。
         * 这个顺序必须写死并写进注释：它决定随机数的消费顺序，
         * 改了它就等于改了所有战斗结果。
         *
         * @return 是否真的打出了技能
         */
        private boolean performAction(int actor, Dispatch d) {
            SkillSpec best = null;
            for (SkillSpec s : owned[actor]) {
                if (!SkillSpec.ON_TURN_READY.equals(s.triggerOn)) {
                    continue;
                }
                if (!SkillExecutor.canFire(s, ctx, actor, 0, SkillSpec.ON_TURN_READY)) {
                    continue;
                }
                // 能量条：冷却与能量都满足才可放（设计稿 §7）。
                //
                // <b>allowEnergy=false 时这里整段跳过</b>：energyCost 被完全忽略，
                // 行为与 v1 一致。「energyCost 必须全 0」是<b>装配期</b>的校验
                // （config-loader 的事），引擎侧只负责不消费、不拦技能。
                // 只有 TURN_READY（主动技）吃能量，被动技不消耗也不受能量限制。
                if (energyEnabled && s.energyCost > 0 && ctx.energy[actor] < s.energyCost) {
                    continue;
                }
                if (best == null || higherPriority(s, best)) {
                    best = s;
                }
            }
            if (best == null) {
                return false;
            }
            SkillExecutor.Outcome o = SkillExecutor.execute(best, ctx, actor, elapsed, 0);
            events.addAll(o.events);
            // 能量扣减也只在 allowEnergy=true 时发生（能量增减由引擎管，见类注释）
            if (energyEnabled && best.energyCost > 0 && !o.isEmpty()) {
                ctx.energy[actor] = Math.max(0, ctx.energy[actor] - best.energyCost);
            }
            dispatchAftermath(ctx, owned, events, o, actor, elapsed, 0, d);
            return !o.isEmpty();
        }

        /** priority 降序；相同则 id 升序。绝不用「后遇到的就替换」这种隐式顺序。 */
        private static boolean higherPriority(SkillSpec a, SkillSpec b) {
            if (a.priority != b.priority) {
                return a.priority > b.priority;
            }
            return a.id < b.id;
        }

        /**
         * 普攻。没有技能、冷却中或无目标时的兜底。
         *
         * <p>选目标不消费随机数（九宫格寻敌是确定的）；随机数消费顺序固定为
         * 「命中 → 暴击 → 伤害浮动」（v2），v1 是「暴击 → 伤害浮动」。
         */
        private void performBasicAttack(int actor, Dispatch d) {
            UnitDef self = units.get(actor);

            // 普攻目标走九宫格单体寻敌（00 §2.2），与 ENEMY_SINGLE 技能同一个实现。
            // 早先这里是「在所有存活敌人里随机挑一个」：后排和前排同样挨打，
            // 站位设计在出手最多的动作上完全失效。
            List<Integer> picked = TargetSelector.select(units, ctx.hp, ctx.alive,
                    actor, SkillSpec.T_ENEMY_SINGLE, ctx.random);
            if (picked.isEmpty()) {
                return;
            }
            int target = picked.get(0);
            UnitDef foe = units.get(target);

            SkillExecutor.Outcome o = new SkillExecutor.Outcome();
            if (!compat) {
                // v2：命中/闪避判定在伤害链最前（施工图 §7.1、§7.2）
                long hitChance = hitChancePct(actor, target);
                if (hitChance < HIT_MAX_PCT
                        && !(ctx.random.nextInt((int) SkillSpec.SCALE) < hitChance)) {
                    // 闪避：整个伤害结算跳过（伤害值 0，事件带 dodged 标记）
                    events.add(new BattleEvent(elapsed, BattleEventType.DAMAGE)
                            .put("src", ctx.unitIds[actor])
                            .put("dst", ctx.unitIds[target])
                            .put("value", 0L)
                            .put("crit", false)
                            .put("hpAfter", ctx.hp[target])
                            .put("skillId", 0L)
                            .put("dodged", true));
                    o.dodged.add(target);
                    dispatchAftermath(ctx, owned, events, o, actor, elapsed, 0, d);
                    return;
                }
            }

            events.add(new BattleEvent(elapsed, BattleEventType.SKILL_CAST)
                    .put("caster", ctx.unitIds[actor])
                    .put("targets", ctx.unitIds[target])
                    .put("skillId", 0L));

            Damage dm = calcDamage(self, foe, self.damageType, actor, target);
            long dmg = dm.value;
            if (!compat) {
                // v2：护盾吸收（伤害先扣护盾，溢出部分才扣血；护盾归零登记破碎）
                long cur = shield[target];
                if (cur > 0L && dmg > 0L) {
                    long absorbed = Math.min(cur, dmg);
                    shield[target] = cur - absorbed;
                    dmg -= absorbed;
                    if (shield[target] <= 0L) {
                        o.shieldBroken.add(target);
                    }
                }
            }
            SkillExecutor.applyDamage(ctx, actor, target, dmg, dm.crit, 0, elapsed, 0, o);
            events.addAll(o.events);
            dispatchAftermath(ctx, owned, events, o, actor, elapsed, 0, d);
        }

        /**
         * 命中率：{@code 10000 + hit - dodge}，封顶 [5%, 100%]（设计稿 §6.1）。
         *
         * <p>必中（100%）时<b>不掷骰</b>：与 SkillExecutor 的伤害链同一口径，
         * 否则普攻会白白挪动随机序列。
         */
        private long hitChancePct(int actor, int target) {
            long hit = hitOf(actor);
            long dodge = dodgeOf(target);
            long pct = BattleTuning.SCALE + hit - dodge;
            if (pct < HIT_MIN_PCT) {
                pct = HIT_MIN_PCT;
            }
            if (pct > HIT_MAX_PCT) {
                pct = HIT_MAX_PCT;
            }
            return pct;
        }

        /**
         * 伤害公式。全部定点数运算，顺序即文档 §2.2 的顺序。
         *
         * <p>减法模型：减伤 = def / (def + K)，防御越高收益递减但永不 100% 免疫。
         *
         * <p><b>攻击与防御都取 {@link StatResolver} 的值</b>（含 buff），
         * 打哪种防由伤害类型决定（02 §2.2）：PHYSICAL 减物防，MAGIC 减法防。
         * 攻击方用的是<b>技能</b>的伤害类型（普攻才用单位自己的）。
         */
        private Damage calcDamage(UnitDef self, UnitDef foe, String damageType,
                                  int actor, int target) {
            long atkEff = atkOf(actor);
            long defEff = UnitDef.Builder.DamageType.MAGIC.equals(damageType)
                    ? mdefOf(target) : pdefOf(target);
            long mitigation = tuning.mitigationPct(defEff);
            long dmg = atkEff * self.atkCoef / BattleTuning.SCALE;
            dmg = dmg * (BattleTuning.SCALE - mitigation) / BattleTuning.SCALE;
            boolean crit = ctx.random.hit(critOf(actor));
            if (crit) {
                dmg = dmg * (BattleTuning.SCALE + self.critDmg) / BattleTuning.SCALE;
            }
            int v = ctx.random.nextIntInclusive((int) -tuning.variancePct, (int) tuning.variancePct);
            dmg = dmg * (BattleTuning.SCALE + v) / BattleTuning.SCALE;
            // 天平模式：从 balanceStartRound 起，每回合伤害加成递增（设计稿 §7）
            long balance = balancePct(round);
            if (balance != 0L) {
                dmg = dmg * (BattleTuning.SCALE + balance) / BattleTuning.SCALE;
            }
            return new Damage(dmg < 1 ? 1 : dmg, crit);
        }

        // ------------------------------------------------ 属性读数（v1 / v2 两套口径）

        /** 攻击力。v2 走 BuffState，兼容模式走 v1 的 BuffStack。 */
        private long atkOf(int unit) {
            if (ctx.v2Buffs()) {
                return StatResolver.stat(units.get(unit), ctx.buffStates[unit], input.buffs,
                        BuffSpec.A_ATK);
            }
            return StatResolver.atk(units.get(unit), buffs[unit], input.buffs);
        }

        /** 物防。 */
        private long pdefOf(int unit) {
            if (ctx.v2Buffs()) {
                return StatResolver.stat(units.get(unit), ctx.buffStates[unit], input.buffs,
                        BuffSpec.A_DEF, units.get(unit).pdef);
            }
            return StatResolver.pdef(units.get(unit), buffs[unit], input.buffs);
        }

        /** 法防。 */
        private long mdefOf(int unit) {
            if (ctx.v2Buffs()) {
                return StatResolver.stat(units.get(unit), ctx.buffStates[unit], input.buffs,
                        BuffSpec.A_DEF, units.get(unit).mdef);
            }
            return StatResolver.mdef(units.get(unit), buffs[unit], input.buffs);
        }

        /** 速度。 */
        private long spdOf(int unit) {
            if (ctx.v2Buffs()) {
                return StatResolver.stat(units.get(unit), ctx.buffStates[unit], input.buffs,
                        BuffSpec.A_SPD);
            }
            return StatResolver.spd(units.get(unit), buffs[unit], input.buffs);
        }

        /** 暴击率。 */
        private long critOf(int unit) {
            if (ctx.v2Buffs()) {
                return StatResolver.stat(units.get(unit), ctx.buffStates[unit], input.buffs,
                        BuffSpec.A_CRIT);
            }
            return StatResolver.crit(units.get(unit), buffs[unit], input.buffs);
        }

        /** 命中加成。 */
        private long hitOf(int unit) {
            if (ctx.v2Buffs()) {
                return units.get(unit).hit
                        + StatResolver.stat(units.get(unit), ctx.buffStates[unit], input.buffs,
                                BuffSpec.A_HIT);
            }
            return units.get(unit).hit;
        }

        /** 闪避加成。 */
        private long dodgeOf(int unit) {
            if (ctx.v2Buffs()) {
                return units.get(unit).dodge
                        + StatResolver.stat(units.get(unit), ctx.buffStates[unit], input.buffs,
                                BuffSpec.A_DODGE);
            }
            return units.get(unit).dodge;
        }

        /**
         * 天平加成的万分比系数（设计稿 §7）。
         *
         * <p><b>口径说明</b>：设计稿原文是「双方每回合伤害+X%」，所以双方同享；
         * 若后续要改成「只给落后方」，改这一处即可。
         *
         * <p><b>作用范围</b>：本类只在自己的伤害路径（普攻）上乘这个系数。
         * 技能伤害由 {@link SkillExecutor} 结算，那条链上要乘同一个系数——
         * 系数口径统一放在 {@link #balanceMultiplierPct(BattleMode, int)}，
         * 两边调同一个方法，不会出现两套算法。
         */
        private long balancePct(int r) {
            return balanceMultiplierPct(mode, r);
        }

        // ------------------------------------------------ buff / Boss 阶段 / 助战位

        /** 开场环境 buff：对双方所有单位挂上（设计稿 §7 {@code entryBuffs}）。 */
        private void applyEntryBuffs() {
            for (int buffId : mode.entryBuffs) {
                BuffSpec spec = input.buffs.get(buffId);
                if (spec == null) {
                    throw new IllegalArgumentException("buff id 未配置: " + buffId);
                }
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i]) {
                        continue;
                    }
                    applyBuff(i, buffId, spec.rounds);
                }
            }
        }

        /**
         * 挂 buff（v2 路径）。
         *
         * <p><b>为什么引擎自己挂而不是复用 {@code SkillExecutor}</b>：
         * {@code SkillExecutor} 的挂载入口是私有的，而那个文件是 W2 的、
         * 本工作包不能改，所以这里按同一口径实现一份：同 id 再挂取最大轮数，
         * 不可叠的 buff 不涨层数；{@code REPLACE} 覆盖、{@code INDEPENDENT} 每次独立实例。
         */
        private void applyBuff(int target, int buffId, int rounds) {
            BuffSpec spec = input.buffs.get(buffId);
            if (spec == null) {
                throw new IllegalArgumentException("buff id 未配置: " + buffId);
            }
            java.util.List<BuffState> list = ctx.buffStates[target];
            if (BuffSpec.R_REPLACE.equals(spec.refreshPolicy)) {
                list.clear();
            } else if (!BuffSpec.R_INDEPENDENT.equals(spec.refreshPolicy)) {
                for (BuffState b : list) {
                    if (b.buffId != buffId) {
                        continue;
                    }
                    b.rounds = Math.max(b.rounds, rounds);
                    if (spec.stackable && b.stacks < spec.maxStacks) {
                        b.stacks++;
                    }
                    return;
                }
            }
            list.add(new BuffState(buffId, spec.type, rounds, 1));
            events.add(new BattleEvent(elapsed, BattleEventType.BUFF_ADD)
                    .put("unitId", ctx.unitIds[target])
                    .put("buffId", (long) buffId)
                    .put("rounds", (long) rounds));
        }

        /**
         * Boss 阶段切换：敌方（side 2）血量降到阈值时挂上入场 buff（设计稿 §7）。
         *
         * <p>每个阶段对每个 Boss 只触发一次。
         */
        private void checkBossPhases() {
            if (compat || mode.bossPhases.isEmpty()) {
                return;
            }
            for (int i = 0; i < units.size(); i++) {
                if (!alive[i] || units.get(i).side != 2) {
                    continue;
                }
                long maxHp = maxHpOf(ctx, i);
                if (maxHp <= 0) {
                    continue;
                }
                long pct = hp[i] * SkillSpec.SCALE / maxHp;
                for (int p = 0; p < mode.bossPhases.size(); p++) {
                    if (bossPhaseFired[i][p]) {
                        continue;
                    }
                    BattleMode.BossPhase phase = mode.bossPhases.get(p);
                    if (pct > phase.hpPctBelow) {
                        continue;
                    }
                    bossPhaseFired[i][p] = true;
                    BuffSpec spec = input.buffs.get(phase.entryBuff);
                    if (spec == null) {
                        throw new IllegalArgumentException("buff id 未配置: " + phase.entryBuff);
                    }
                    applyBuff(i, phase.entryBuff, spec.rounds);
                }
            }
        }

        /**
         * 助战位出手：在回合边界由独立的小轮询驱动（设计稿 §7）。
         *
         * <p>周期来自 {@link BattleMode#assist()}：神兵每 {@code artifactCd} 回合、
         * 神龙按 {@code dragonRotation} 槽轮转 {@code (round-1)%n}、
         * 美人每 {@code beautyCd} 回合。
         */
        private void runAssistActions() {
            if (compat || !mode.allowAssist) {
                return;
            }
            for (int i = 0; i < units.size(); i++) {
                if (!assist[i] || !assistActsNow(i, round)) {
                    continue;
                }
                Dispatch d = newDispatch();
                boolean castAny = performAction(i, d);
                if (!castAny) {
                    performBasicAttack(i, d);
                }
            }
        }

        /** 该助战位这一回合是否出手。 */
        private boolean assistActsNow(int i, int r) {
            // 节奏来自 mode.assist()（没配就是 Assist.DEFAULT：神兵 3 / 神龙 4 / 美人 4），
            // 与搬迁前的引擎常量口径完全一致，所以老行为不变。
            BattleMode.Assist a = mode.assist();
            switch (assistRole[i]) {
                case 1:
                    return r % a.artifactCd == 0;
                case 2:
                    return (r - 1) % a.dragonRotation == dragonIndex(i);
                case 3:
                    return r % a.beautyCd == 0;
                default:
                    return false;
            }
        }

        /** 本单位在同侧神龙里的轮转下标（按 (side, slot) 升序）。 */
        private int dragonIndex(int i) {
            int side = units.get(i).side;
            int idx = 0;
            for (int j = 0; j < units.size(); j++) {
                if (units.get(j).side != side || assistRole[j] != 2) {
                    continue;
                }
                if (j == i) {
                    return idx;
                }
                idx++;
            }
            return idx;
        }

        // ------------------------------------------------ 胜负判定

        /**
         * 回合耗尽时的胜负判定。
         *
         * <p>三种胜负规则（设计稿 §7）：
         * <ul>
         *   <li>{@code ANNIHILATE}：v1 口径，比较双方剩余血量百分比；</li>
         *   <li>{@code SURVIVE_ROUNDS}：先比存活人数，相同再比剩余血量；</li>
         *   <li>{@code DAMAGE_RANK}：先比累计造成伤害，相同再比剩余血量。</li>
         * </ul>
         *
         * <p>平局口径：剩余血量百分比差小于 {@code drawMargin} 即判平；
         * 平局是否判防守方胜由 {@code drawWinnerIsDefender} 决定。
         *
         * <p><b>兼容模式</b>：{@code mode} 由 {@link BattleMode#compat} 从 tuning 构造，
         * 所以 drawMargin / drawWinnerIsDefender 与 v1 逐位一致。
         */
        private BattleResult.Outcome decideOutcome() {
            long ally = 0;
            long allyMax = 0;
            long enemy = 0;
            long enemyMax = 0;
            int allyAlive = 0;
            int enemyAlive = 0;
            for (int i = 0; i < hp.length; i++) {
                if (assist[i]) {
                    // 助战位不参与胜负判定
                    continue;
                }
                if (units.get(i).side == 1) {
                    allyMax += maxHp[i];
                    if (alive[i]) {
                        ally += hp[i];
                        allyAlive++;
                    }
                } else {
                    enemyMax += maxHp[i];
                    if (alive[i]) {
                        enemy += hp[i];
                        enemyAlive++;
                    }
                }
            }
            int cmp = 0;
            String rule = mode.winRule == null ? BattleMode.WIN_ANNIHILATE : mode.winRule;
            if (BattleMode.WIN_SURVIVE_ROUNDS.equals(rule)) {
                cmp = Integer.compare(allyAlive, enemyAlive);
            } else if (BattleMode.WIN_DAMAGE_RANK.equals(rule)) {
                cmp = Long.compare(damageBySide(1), damageBySide(2));
            }
            if (cmp == 0) {
                // 血量口径（与 v1 完全一致）
                if (mode.drawMargin <= 0) {
                    cmp = Long.compare(ally * enemyMax, enemy * allyMax);
                } else {
                    long allyPct = allyMax == 0 ? 0 : ally * BattleTuning.SCALE / allyMax;
                    long enemyPct = enemyMax == 0 ? 0 : enemy * BattleTuning.SCALE / enemyMax;
                    cmp = Math.abs(allyPct - enemyPct) <= mode.drawMargin
                            ? 0 : Long.compare(allyPct, enemyPct);
                }
            }
            if (cmp > 0) {
                return BattleResult.Outcome.WIN;
            }
            if (cmp < 0) {
                return BattleResult.Outcome.LOSE;
            }
            return mode.drawWinnerIsDefender ? BattleResult.Outcome.LOSE : BattleResult.Outcome.DRAW;
        }

        /** 某一方累计造成的伤害（从事件流里统计，省一个累加器）。 */
        private long damageBySide(int side) {
            long sum = 0L;
            for (BattleEvent e : events) {
                if (e.type() != BattleEventType.DAMAGE) {
                    continue;
                }
                int src = indexOfUnit(ctx, str(e, "src"));
                if (src < 0 || units.get(src).side != side) {
                    continue;
                }
                sum += num(e, "value");
            }
            return sum;
        }

        // ------------------------------------------------ 杂项

        /**
         * 重算每个单位的有效最大生命，并让当前血量按<b>原血线比例</b>跟随。
         *
         * <p>为什么按比例而不是直接加减：512 号给全队 +1500 上限，如果在挂上瞬间
         * 直接把当前血量也 +1500，一个 10% 血的人会瞬间变成「血量接近满」——
         * 那不是加血 buff，那是群体满血复活。比例跟随让血线位置不变，
         * 玩家看到的始终是「人变厚了」，不是「人被治了」。
         *
         * <p>只对存活单位做：死人不需要维持血线，复活时按配置血量重设。
         */
        private void rebaseMaxHp() {
            for (int i = 0; i < maxHp.length; i++) {
                long next = maxHpOf(ctx, i);
                if (next == maxHp[i]) {
                    continue;
                }
                if (alive[i]) {
                    hp[i] = StatResolver.scaleHp(hp[i], maxHp[i], next);
                }
                maxHp[i] = next;
            }
        }

        private int countAlive() {
            int c = 0;
            for (int i = 0; i < units.size(); i++) {
                if (alive[i]) {
                    c++;
                }
            }
            return c;
        }

        int maxRounds() {
            return mode.maxRounds > 0 ? mode.maxRounds : input.maxRounds;
        }

        /** 派发一次触发事件。兼容模式不带「每条被动一次」的限制（v1 没有这条规则）。 */
        void fire(String eventName, int single, long elapsed, int depth, TriggerContext tctx) {
            if (compat) {
                fireTriggers(ctx, owned, events, eventName, single, elapsed, depth,
                        tctx, new Dispatch(false));
            } else {
                fireTriggers(ctx, owned, events, eventName, single, elapsed, depth, tctx);
            }
        }

        /** 新的一条触发链（v2 语义 + 「每条被动一次」的记账）。 */
        Dispatch newDispatch() {
            return new Dispatch(!compat);
        }

        /** 回合类触发的上下文。 */
        TriggerContext roundContext() {
            return new TriggerContext(-1, -1, -1, round, false, 0);
        }

        /** buff 到期 / 被驱散 → ON_BUFF_EXPIRE（只扫 events 里新增的那一段）。 */
        void dispatchBuffExpires(int fromIndex, int depth, Dispatch d) {
            if (compat) {
                return;
            }
            int end = events.size();
            for (int i = fromIndex; i < end; i++) {
                BattleEvent e = events.get(i);
                if (e.type() != BattleEventType.BUFF_REMOVE) {
                    continue;
                }
                int owner = indexOfUnit(ctx, str(e, "unitId"));
                if (owner < 0) {
                    continue;
                }
                fireTriggers(ctx, owned, events, SkillSpec.ON_BUFF_EXPIRE, owner, elapsed, depth,
                        new TriggerContext(-1, owner, owner, num(e, "buffId"), false, 0), d);
            }
        }
    }

    // ============================================================ 模式判定与共享口径

    /**
     * 兼容模式判定。
     *
     * <p>{@code mode == null}（输入没给模式）或 {@code modeId == 0}
     * （{@link BattleMode#compat} 的约定）都算兼容模式。
     *
     * <p>为什么不能只看 {@code mode == null}：兼容验收要求「显式 v1 参数」与
     * 「不传模式」跑出同一个 checksum，而显式 v1 参数就是一个
     * {@code BattleMode.compat(...)} 对象——它非空，所以必须把 modeId 也认成兼容。
     */
    static boolean isCompatMode(BattleMode mode) {
        return mode == null || mode.modeId == 0;
    }

    /**
     * 天平加成的万分比系数（设计稿 §7）。
     *
     * <p>公开成静态方法是为了让技能伤害那条链（SkillExecutor）用<b>同一个</b>系数，
     * 不然两边各算一套，同一个「天平模式」在普攻和技能上会打出不同的加成。
     *
     * @param mode  战斗模式
     * @param round 当前回合
     * @return 加成的万分比；0 = 不加成
     */
    public static long balanceMultiplierPct(BattleMode mode, int round) {
        if (mode == null || mode.balanceStartRound <= 0 || round < mode.balanceStartRound) {
            return 0L;
        }
        return mode.balancePctPerRound * (round - mode.balanceStartRound + 1L);
    }

    /** 助战位角色：0 无 / 1 神兵 / 2 神龙 / 3 美人。 */
    private static int assistRoleOf(UnitDef u) {
        if (u.specialPos == SPECIAL_POS_ARTIFACT || u.unitType == UNIT_TYPE_ARTIFACT) {
            return 1;
        }
        if (u.specialPos == SPECIAL_POS_DRAGON || u.unitType == UNIT_TYPE_DRAGON) {
            return 2;
        }
        if (u.specialPos == SPECIAL_POS_BEAUTY || u.unitType == UNIT_TYPE_BEAUTY) {
            return 3;
        }
        return 0;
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
}
