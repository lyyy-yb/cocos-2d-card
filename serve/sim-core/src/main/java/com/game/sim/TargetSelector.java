package com.game.sim;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.IntPredicate;
import java.util.function.IntToLongFunction;

/**
 * 九宫格目标选择（v2：22 种目标类型）。
 *
 * <p><b>九宫格布局</b>：{@code slot = row × 3 + col}，row/col 各 0~2。
 * row 0 是最前排，row 2 是最后排。
 *
 * <p><b>这个类是确定性的核心之一</b>：所有选择都按「(side, slot) 升序」扫描下标，
 * 没有任何一处依赖 hash 迭代顺序。所谓"随机选目标"也走 {@link DeterministicRandom}，
 * 不使用 {@code Collections.shuffle} 或 {@code Random}——后者在不同 JVM 上不一致，
 * 线上会表现为「重放同一场战斗结果不同」，而战报存档正是靠可重放来对账的。
 *
 * <p><b>输出顺序约定</b>：所有目标类型统一返回<b>下标升序</b>。
 * 「最前 N 个」「离我最远」这类描述说的是<b>怎么选</b>（选哪几个），不是返回顺序——
 * 返回顺序若随目标类型变化，战报里的 targets 字段就没法跨语言对拍了。
 *
 * <p><b>v2 新增的 11 种目标需要本类拿不到的信息</b>：触发上下文（攻击者/受击者）、
 * 效果里的 N、含 buff 的攻击力、单位身上的状态标记。这些一律由调用方通过
 * {@link Extra} 注入——本类<b>不反过来依赖 {@code SkillExecutor}</b>，
 * 否则两个类互相咬住，改一个必然要改另一个。
 *
 * <p>设计来源：doc/10-战斗引擎扩展设计.md §6.3；契约：doc/contracts/battle-core-v2-api.md §6。
 */
public final class TargetSelector {

    private TargetSelector() {
    }

    /** 九宫格列数：slot = row * COLS + col。 */
    public static final int COLS = 3;
    public static final int ROWS = 3;

    public static int rowOf(int slot) {
        return slot / COLS;
    }

    public static int colOf(int slot) {
        return slot % COLS;
    }

    /**
     * v2 新目标类型需要的额外输入。
     *
     * <p>做成对象而不是再加三个平铺参数：这三样东西<b>只对一部分目标类型有意义</b>，
     * 摊平后 11 个旧目标的调用点也要背上三个用不上的实参。做成可选档
     * （{@link #NONE}）之后，旧调用点一行都不用改。
     *
     * <p><b>为什么不直接传 {@code SkillExecutor.Context}</b>：那样 TargetSelector
     * 就要依赖 SkillExecutor，而 SkillExecutor 又要调 TargetSelector，
     * 两个类互相咬住——以后加一个目标类型要同时改两处，很容易只改一处。
     */
    public static final class Extra {
        /** 默认档：N=1、攻击力退回 UnitDef 的基础值、谁都「没有状态标记」。 */
        public static final Extra NONE = new Extra(1L, null, null);

        /**
         * {@code ENEMY_RANDOM_N} / {@code ENEMY_FRONT_N} 的 N（来自效果的 value）。
         * N &lt;= 0 视为 1。
         */
        public final long n;
        /**
         * 攻击力读数（下标 → 攻击力，<b>含 buff</b>）。
         *
         * <p>调用方通常传 {@code i -> StatResolver.atk(units.get(i), ctx.buffs[i], ctx.buffSpecs)}。
         * 为 null 时退回 {@link UnitDef#atk} 的基础值（不含 buff）。
         */
        public final IntToLongFunction atkOf;
        /**
         * 状态标记查询（下标 → 是否带指定状态标记）。
         *
         * <p>当前只有 {@code TAUNT_TARGET} 用得上。调用方通常传
         * {@code i -> ConditionEvaluator.hasState(ctx, i, BuffSpec.S_TAUNT)}。
         * 为 null 时视为「谁都没有状态标记」，即 {@code TAUNT_TARGET} 选不到人。
         */
        public final IntPredicate hasState;

        public Extra(long n, IntToLongFunction atkOf, IntPredicate hasState) {
            this.n = n;
            this.atkOf = atkOf;
            this.hasState = hasState;
        }
    }

    /**
     * 选出目标单位的下标集合（v1 签名，语义与 v1 完全一致）。
     *
     * @param units 单位快照
     * @param hp    当前血量
     * @param alive 是否存活
     * @param actor 施法者下标
     * @param type  目标类型，见 {@link SkillSpec} 的 T_* 常量
     * @param random 随机源；只有随机类目标才会消费它
     * @return 下标升序的目标列表（确定性要求：同一输入必须得到同一顺序）
     */
    public static List<Integer> select(List<UnitDef> units, long[] hp, boolean[] alive,
                                       int actor, String type, DeterministicRandom random) {
        return select(units, hp, alive, actor, type, random, TriggerContext.NONE, Extra.NONE);
    }

    /**
     * 选出目标单位的下标集合（v2：带触发上下文）。
     *
     * <p>供 {@code ATTACKER} / {@code STRUCK_BY} 取事件上下文里的下标。
     * 没有上下文（或上下文里是 -1）时，这两种目标返回空列表。
     *
     * @param ctx 触发上下文；null 按 {@link TriggerContext#NONE} 处理
     */
    public static List<Integer> select(List<UnitDef> units, long[] hp, boolean[] alive,
                                       int actor, String type, DeterministicRandom random,
                                       TriggerContext ctx) {
        return select(units, hp, alive, actor, type, random, ctx, Extra.NONE);
    }

    /**
     * 选出目标单位的下标集合（v2 完整入口）。
     *
     * <p>22 种目标类型全部在这里实现。旧 11 种的口径与 v1 <b>逐字一致</b>——
     * 兼容模式下 checksum 必须与 v1 相同，容不得"顺手优化"（兼容验收的硬要求）。
     *
     * @param extra v2 新目标类型需要的额外输入；null 按 {@link Extra#NONE} 处理
     */
    public static List<Integer> select(List<UnitDef> units, long[] hp, boolean[] alive,
                                       int actor, String type, DeterministicRandom random,
                                       TriggerContext ctx, Extra extra) {
        List<Integer> out = new ArrayList<>();
        if (actor < 0 || actor >= units.size()) {
            return out;
        }
        if (ctx == null) {
            ctx = TriggerContext.NONE;
        }
        if (extra == null) {
            extra = Extra.NONE;
        }
        int actorSide = units.get(actor).side;
        int enemySide = actorSide == 1 ? 2 : 1;

        switch (type) {
            case SkillSpec.T_SELF:
                out.add(actor);
                return out;

            case SkillSpec.T_ENEMY_ALL:
                collectAliveSide(units, alive, enemySide, out);
                return out;

            case SkillSpec.T_ALLY_ALL:
                collectAliveSide(units, alive, actorSide, out);
                return out;

            case SkillSpec.T_ENEMY_LOWEST_HP:
                pickLowestHp(units, hp, alive, enemySide, out);
                return out;

            case SkillSpec.T_ALLY_LOWEST_HP:
                pickLowestHp(units, hp, alive, actorSide, out);
                return out;

            case SkillSpec.T_ENEMY_FRONT_RANK: {
                // 最前排 = row 最小的一排；同排全部命中（不是只打一个人）
                int front = Integer.MAX_VALUE;
                for (int i = 0; i < units.size(); i++) {
                    if (alive[i] && units.get(i).side == enemySide) {
                        front = Math.min(front, rowOf(units.get(i).slot));
                    }
                }
                if (front == Integer.MAX_VALUE) {
                    return out;
                }
                for (int i = 0; i < units.size(); i++) {
                    if (alive[i] && units.get(i).side == enemySide
                            && rowOf(units.get(i).slot) == front) {
                        out.add(i);
                    }
                }
                return out;
            }

            case SkillSpec.T_ENEMY_BACK_RANK: {
                // 最后排 = row 最大的一排（有存活敌人的那排）；同排全部命中
                int back = -1;
                for (int i = 0; i < units.size(); i++) {
                    if (alive[i] && units.get(i).side == enemySide) {
                        back = Math.max(back, rowOf(units.get(i).slot));
                    }
                }
                for (int i = 0; i < units.size() && back >= 0; i++) {
                    if (alive[i] && units.get(i).side == enemySide
                            && rowOf(units.get(i).slot) == back) {
                        out.add(i);
                    }
                }
                return out;
            }

            case SkillSpec.T_ENEMY_CROSS: {
                // 十字：以单体寻敌选中的目标为中心，加上它前后（同路相邻排）与上下（同排相邻路）。
                // 边界格天然少几格（角上的中心最多 3 格），不绕回对边。
                int center = pickSingle(units, alive, actor, enemySide);
                if (center < 0) {
                    return out;
                }
                int cr = rowOf(units.get(center).slot);
                int cc = colOf(units.get(center).slot);
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i] || units.get(i).side != enemySide) {
                        continue;
                    }
                    int dr = Math.abs(rowOf(units.get(i).slot) - cr);
                    int dc = Math.abs(colOf(units.get(i).slot) - cc);
                    if (dr + dc <= 1) {
                        out.add(i);
                    }
                }
                return out;
            }

            case SkillSpec.T_ENEMY_LANE: {
                // 一路贯穿：单体寻敌选中的那一路，前中后全部命中。
                //
                // 不是死认"施法者所在的那一路"：那一路的敌人死光后，
                // 贯穿技就永远空放、只能退回普攻——技能等于被站位废掉。
                // 跟着单体寻敌走，贯穿的就是"这一刀本来要砍的那一路"。
                int first = pickSingle(units, alive, actor, enemySide);
                if (first < 0) {
                    return out;
                }
                int lane = colOf(units.get(first).slot);
                for (int i = 0; i < units.size(); i++) {
                    if (alive[i] && units.get(i).side == enemySide
                            && colOf(units.get(i).slot) == lane) {
                        out.add(i);
                    }
                }
                return out;
            }

            case SkillSpec.T_ENEMY_SINGLE: {
                // 九宫格单体寻敌（00 §2.2）：同路最靠前 → 同路无人按 中→上→下 找。
                // 普攻也走这里——"前排没死光后排就安全"是站位有意义的根本，
                // 普攻是出手最多的动作，它若随机挑人，整套站位设计就失效了。
                // 引擎不做"玩家点选目标"：自动战斗，客户端不参与任何战斗判定（铁律 1）。
                //
                // **嘲讽优先**：带 TAUNT 状态的敌人强制成为单体目标。
                // 多个嘲讽者时取下标最小——同样要有个稳定结果，否则重放会打中不同的人。
                // 兼容模式下 extra.hasState 为 null，这段整体跳过，行为与 v1 逐位相同。
                int taunt = pickTaunt(units, alive, enemySide, extra);
                if (taunt >= 0) {
                    out.add(taunt);
                    return out;
                }
                int first = pickSingle(units, alive, actor, enemySide);
                if (first >= 0) {
                    out.add(first);
                }
                return out;
            }

            case SkillSpec.T_ENEMY_RANDOM: {
                List<Integer> cands = new ArrayList<>();
                collectAliveSide(units, alive, enemySide, cands);
                if (cands.isEmpty()) {
                    return out;
                }
                out.add(cands.get(random.nextInt(cands.size())));
                return out;
            }

            // ---- v2 新增 11 种 ------------------------------------------------

            case SkillSpec.T_ATTACKER: {
                // 反击的落点：谁打的我，我就打谁。上下文里没有就是空列表——
                // 返回空比返回施法者自己安全：反击打到自己等于白挨一下还把仇恨清了。
                int attacker = ctx.attacker;
                if (attacker >= 0 && attacker < units.size()) {
                    out.add(attacker);
                }
                return out;
            }

            case SkillSpec.T_STRUCK_BY: {
                // 与 ATTACKER 同源，只是取「受击方」那一位：
                // 某些被动写的是"打刚刚被我打中的人"，那一位是 victim 不是 attacker。
                int victim = ctx.victim;
                if (victim >= 0 && victim < units.size()) {
                    out.add(victim);
                }
                return out;
            }

            case SkillSpec.T_ENEMY_RANDOM_N: {
                // 存活敌人里随机挑 N 个。
                //
                // <b>只消费一次随机数</b>：抽 N 个如果逐个掷骰，会消费 N 次，
                // 于是同一个技能的"命中几个"反过来影响后续技能的随机序列，
                // 战报重放就再也对不上了。所以这里从共享随机源只取一个数，
                // 用它派生一把<b>内部</b>洗牌用的随机源完成取样。
                List<Integer> cands = new ArrayList<>();
                collectAliveSide(units, alive, enemySide, cands);
                if (cands.isEmpty()) {
                    // 一个敌人都没有：没有可抽的样本，也就没有随机数可消费。
                    return out;
                }
                if (random == null) {
                    throw new IllegalArgumentException("ENEMY_RANDOM_N 需要随机源");
                }
                int n = pickCount(extra.n, cands.size());
                long seed = random.nextLong();
                DeterministicRandom inner = new DeterministicRandom(seed);
                List<Integer> pool = new ArrayList<>(cands);
                for (int i = pool.size() - 1; i > 0; i--) {
                    int j = inner.nextInt(i + 1);
                    Integer tmp = pool.get(i);
                    pool.set(i, pool.get(j));
                    pool.set(j, tmp);
                }
                for (int i = 0; i < n; i++) {
                    out.add(pool.get(i));
                }
                // 输出下标升序（见类注释的输出顺序约定）。
                Collections.sort(out);
                return out;
            }

            case SkillSpec.T_ENEMY_FRONT_N: {
                // 最前 N 个存活敌人：按 (row, slot) 升序排，取前 N 个。
                // 不消费随机数——它本来就是确定性选择，掷骰只会平白挪动随机序列。
                List<Integer> cands = new ArrayList<>();
                collectAliveSide(units, alive, enemySide, cands);
                if (cands.isEmpty()) {
                    return out;
                }
                cands.sort((a, b) -> compareByFront(units, a, b));
                int n = pickCount(extra.n, cands.size());
                for (int i = 0; i < n; i++) {
                    out.add(cands.get(i));
                }
                Collections.sort(out);
                return out;
            }

            case SkillSpec.T_ENEMY_HIGHEST_ATK: {
                // 攻击力最高者。<b>并列取下标最小</b>：两人攻击力完全相同时必须有个稳定结果，
                // 否则同一场战斗重放会打中不同的人。
                int best = -1;
                long bestAtk = 0L;
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i] || units.get(i).side != enemySide) {
                        continue;
                    }
                    long atk = atkOf(units, extra, i);
                    if (best < 0 || atk > bestAtk) {
                        best = i;
                        bestAtk = atk;
                    }
                }
                if (best >= 0) {
                    out.add(best);
                }
                return out;
            }

            case SkillSpec.T_ENEMY_LOWEST_ATK: {
                // 攻击力最低者。并列同样取下标最小。
                int best = -1;
                long bestAtk = 0L;
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i] || units.get(i).side != enemySide) {
                        continue;
                    }
                    long atk = atkOf(units, extra, i);
                    if (best < 0 || atk < bestAtk) {
                        best = i;
                        bestAtk = atk;
                    }
                }
                if (best >= 0) {
                    out.add(best);
                }
                return out;
            }

            case SkillSpec.T_ENEMY_FURTHEST: {
                // 离施法者最远的敌人。
                // 比较链：曼哈顿距离 → 行距 → slot 序 → 下标。
                // 后三级都是并列时的兜底：它们不改变"最远"的语义，只保证结果唯一。
                int best = -1;
                int bestDist = -1;
                int bestRowDist = -1;
                int bestSlot = 0;
                int actorRow = rowOf(units.get(actor).slot);
                int actorCol = colOf(units.get(actor).slot);
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i] || units.get(i).side != enemySide) {
                        continue;
                    }
                    int dr = Math.abs(rowOf(units.get(i).slot) - actorRow);
                    int dc = Math.abs(colOf(units.get(i).slot) - actorCol);
                    int dist = dr + dc;
                    int slot = units.get(i).slot;
                    boolean better;
                    if (best < 0) {
                        better = true;
                    } else if (dist != bestDist) {
                        better = dist > bestDist;
                    } else if (dr != bestRowDist) {
                        better = dr > bestRowDist;
                    } else if (slot != bestSlot) {
                        better = slot < bestSlot;
                    } else {
                        // 全并列：保留先扫到的那个（= 下标最小）。
                        better = false;
                    }
                    if (better) {
                        best = i;
                        bestDist = dist;
                        bestRowDist = dr;
                        bestSlot = slot;
                    }
                }
                if (best >= 0) {
                    out.add(best);
                }
                return out;
            }

            case SkillSpec.T_ADJACENT_ALL: {
                // 曼哈顿距离为 1 的存活单位，<b>含友方</b>。
                // 含友方是有意的：溅射/扩散类效果打的是"身边一圈"，不区分敌我。
                int actorRow = rowOf(units.get(actor).slot);
                int actorCol = colOf(units.get(actor).slot);
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i] || i == actor) {
                        continue;
                    }
                    int dr = Math.abs(rowOf(units.get(i).slot) - actorRow);
                    int dc = Math.abs(colOf(units.get(i).slot) - actorCol);
                    if (dr + dc == 1) {
                        out.add(i);
                    }
                }
                // 已是下标升序。
                return out;
            }

            case SkillSpec.T_ALLY_DEAD_ONE: {
                // 同阵营已阵亡者里<b>最早阵亡</b>的那个（复活用）。
                //
                // 「最早阵亡」需要阵亡顺序，而运行期目前没有这张表
                // （战斗内没有任何地方记录"谁先死"）。拿不到顺序时退化为<b>取下标最小</b>，
                // 并在这里写明：这是退路，不是口径。等 BattleEngine 补上阵亡序数组后，
                // 应改读那张表——否则"第一个死的"和"下标最小的"会长期不一致。
                int best = -1;
                for (int i = 0; i < units.size(); i++) {
                    if (units.get(i).side != actorSide || alive[i]) {
                        continue;
                    }
                    if (best < 0) {
                        best = i;
                    }
                }
                if (best >= 0) {
                    out.add(best);
                }
                return out;
            }

            case SkillSpec.T_DEAD_ALL: {
                // 全体已阵亡单位（含敌方），按下标升序。
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i]) {
                        out.add(i);
                    }
                }
                return out;
            }

            case SkillSpec.T_TAUNT_TARGET: {
                // 带 TAUNT 状态的存活敌人。多个嘲讽者时取<b>下标最小</b>。
                // 状态标记由调用方注入（Extra#hasState）——本类读不到 buff。
                int best = -1;
                for (int i = 0; i < units.size(); i++) {
                    if (!alive[i] || units.get(i).side != enemySide) {
                        continue;
                    }
                    if (extra.hasState != null && extra.hasState.test(i)) {
                        best = i;
                        break;
                    }
                }
                if (best >= 0) {
                    out.add(best);
                }
                return out;
            }

            default:
                throw new IllegalArgumentException("未知 targetType: " + type);
        }
    }

    /**
     * 选中「同阵营中已阵亡的单位」（v1 签名，语义与 v1 完全一致）。
     *
     * <p>只给 {@link SkillSpec#E_REVIVE} 用。其它效果一律不能这么选——
     * 给死人叠 buff、或者对着尸体结算伤害，都是错的。
     *
     * <p><b>必须排除存活单位</b>：不排除的话，"无人阵亡"时会选出所有活人，
     * 复活技就被当成有效目标放了出去、还白进一次冷却——玩家看到的是
     * 「没人死却用掉了复活」，这属于会直接影响体感的设计事故。
     */
    public static List<Integer> selectIncludingDead(List<UnitDef> units, boolean[] alive,
                                                    int actor, String type) {
        return selectIncludingDead(units, alive, actor, type, TriggerContext.NONE, Extra.NONE);
    }

    /**
     * 选中「同阵营中已阵亡的单位」（v2：带触发上下文）。
     *
     * <p>v2 新增的 {@code ALLY_DEAD_ONE} / {@code DEAD_ALL} 本身就是点名「阵亡」的目标，
     * 这里一并支持；它们在存活路径（{@link #select}）里也用同一套口径，
     * 免得同一个目标类型在两条路径上选出来的人不一样。
     */
    public static List<Integer> selectIncludingDead(List<UnitDef> units, boolean[] alive,
                                                    int actor, String type,
                                                    TriggerContext ctx) {
        return selectIncludingDead(units, alive, actor, type, ctx, Extra.NONE);
    }

    /** 选中「同阵营中已阵亡的单位」（v2 完整入口）。 */
    public static List<Integer> selectIncludingDead(List<UnitDef> units, boolean[] alive,
                                                    int actor, String type,
                                                    TriggerContext ctx, Extra extra) {
        List<Integer> out = new ArrayList<>();
        if (actor < 0 || actor >= units.size()) {
            return out;
        }
        if (ctx == null) {
            ctx = TriggerContext.NONE;
        }
        if (extra == null) {
            extra = Extra.NONE;
        }
        int actorSide = units.get(actor).side;

        if (SkillSpec.T_SELF.equals(type)) {
            // 对自己的 REVIVE 只出现在免死技上（见 SkillSpec#isDeathGuard），
            // 由引擎在致命伤害那一刻拦截；走到这里说明自己还活着，没有可复活的目标。
            if (!alive[actor]) {
                out.add(actor);
            }
            return out;
        }
        if (SkillSpec.T_ALLY_ALL.equals(type)) {
            for (int i = 0; i < units.size(); i++) {
                if (units.get(i).side == actorSide && !alive[i]) {
                    out.add(i);
                }
            }
            return out;
        }
        if (SkillSpec.T_ALLY_DEAD_ONE.equals(type)) {
            // 与存活路径同口径：同阵营已阵亡者里取一个（最早阵亡；拿不到顺序时取下标最小）。
            int best = -1;
            for (int i = 0; i < units.size(); i++) {
                if (units.get(i).side == actorSide && !alive[i] && best < 0) {
                    best = i;
                }
            }
            if (best >= 0) {
                out.add(best);
            }
            return out;
        }
        if (SkillSpec.T_DEAD_ALL.equals(type)) {
            for (int i = 0; i < units.size(); i++) {
                if (!alive[i]) {
                    out.add(i);
                }
            }
            return out;
        }
        throw new IllegalArgumentException(
                "复活目前只支持 ALLY_ALL / SELF / ALLY_DEAD_ONE / DEAD_ALL，实际 " + type
                        + "——单点复活需要先定义「复活谁」的判定规则");
    }

    /** 路的回退顺序：中路 → 上路 → 下路（00 §2.2）。 */
    private static final int[] LANE_FALLBACK = {1, 0, 2};

    /**
     * 单体寻敌：施法者同一路最靠前的存活敌人；同路无人则按 {@link #LANE_FALLBACK} 找。
     *
     * @return 目标下标；敌方全灭返回 -1
     */
    static int pickSingle(List<UnitDef> units, boolean[] alive, int actor, int enemySide) {
        int own = colOf(units.get(actor).slot);
        int hit = frontmostInLane(units, alive, enemySide, own);
        for (int k = 0; hit < 0 && k < LANE_FALLBACK.length; k++) {
            if (LANE_FALLBACK[k] != own) {
                hit = frontmostInLane(units, alive, enemySide, LANE_FALLBACK[k]);
            }
        }
        return hit;
    }

    /**
     * 嘲讽者：带 TAUNT 状态的存活敌人。多个时取下标最小；没有则 -1。
     *
     * <p>状态由调用方通过 {@link Extra#hasState} 注入——本类读不到 buff。
     * 兼容模式下 {@code extra.hasState == null}，直接返回 -1，行为与 v1 一致。
     */
    private static int pickTaunt(List<UnitDef> units, boolean[] alive, int enemySide, Extra extra) {
        if (extra == null || extra.hasState == null) {
            return -1;
        }
        for (int i = 0; i < units.size(); i++) {
            if (!alive[i] || units.get(i).side != enemySide) {
                continue;
            }
            if (extra.hasState.test(i)) {
                return i;
            }
        }
        return -1;
    }

    /** 某一路里 row 最小（最靠前）的存活敌人；该路无人返回 -1。 */
    private static int frontmostInLane(List<UnitDef> units, boolean[] alive, int side, int lane) {
        int best = -1;
        for (int i = 0; i < units.size(); i++) {
            UnitDef u = units.get(i);
            if (!alive[i] || u.side != side || colOf(u.slot) != lane) {
                continue;
            }
            if (best < 0 || rowOf(u.slot) < rowOf(units.get(best).slot)) {
                best = i;
            }
        }
        return best;
    }

    private static void collectAliveSide(List<UnitDef> units, boolean[] alive,
                                         int side, List<Integer> out) {
        for (int i = 0; i < units.size(); i++) {
            if (alive[i] && units.get(i).side == side) {
                out.add(i);
            }
        }
    }

    /**
     * 血量最低者。
     *
     * <p><b>并列时取下标最小</b>：两人血量完全相同时必须有个稳定的结果，
     * 否则同一场战斗重放会打中不同的人。
     */
    private static void pickLowestHp(List<UnitDef> units, long[] hp, boolean[] alive,
                                     int side, List<Integer> out) {
        int best = -1;
        for (int i = 0; i < units.size(); i++) {
            if (!alive[i] || units.get(i).side != side) {
                continue;
            }
            if (best < 0 || hp[i] < hp[best]) {
                best = i;
            }
        }
        if (best >= 0) {
            out.add(best);
        }
    }

    /**
     * N 的取值：&lt;= 0 视为 1，且不超过候选数量。
     *
     * <p>效果里的 value 写 0 或负数多半是配置漏填，按 1 处理比"选 0 个"
     * （技能永远空放）合理。
     */
    private static int pickCount(long n, int candidates) {
        long v = n <= 0 ? 1L : n;
        if (v > candidates) {
            return candidates;
        }
        return (int) v;
    }

    /** (row, slot, 下标) 升序比较：最前排优先，同排按 slot，再同则按下标。 */
    private static int compareByFront(List<UnitDef> units, int a, int b) {
        UnitDef ua = units.get(a);
        UnitDef ub = units.get(b);
        int ra = rowOf(ua.slot);
        int rb = rowOf(ub.slot);
        if (ra != rb) {
            return Integer.compare(ra, rb);
        }
        if (ua.slot != ub.slot) {
            return Integer.compare(ua.slot, ub.slot);
        }
        return Integer.compare(a, b);
    }

    /** 攻击力读数：优先用调用方给的（含 buff），否则退回 UnitDef 的基础值。 */
    private static long atkOf(List<UnitDef> units, Extra extra, int i) {
        if (extra.atkOf != null) {
            return extra.atkOf.applyAsLong(i);
        }
        return units.get(i).atk;
    }
}
