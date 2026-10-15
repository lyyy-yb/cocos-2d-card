package com.game.sim;

import java.util.ArrayList;
import java.util.List;

/**
 * 九宫格目标选择。
 *
 * <p><b>九宫格布局</b>：{@code slot = row × 3 + col}，row/col 各 0~2。
 * row 0 是最前排，row 2 是最后排。
 *
 * <p><b>这个类是确定性的核心之一</b>：所有选择都按「(side, slot) 升序」扫描下标，
 * 没有任何一处依赖 hash 迭代顺序。所谓"随机选目标"也走 {@link DeterministicRandom}，
 * 不使用 {@code Collections.shuffle} 或 {@code Random}——后者在不同 JVM 上不一致，
 * 线上会表现为「重放同一场战斗结果不同」，而战报存档正是靠可重放来对账的。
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
     * 选出目标单位的下标集合。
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
        List<Integer> out = new ArrayList<>();
        if (actor < 0 || actor >= units.size()) {
            return out;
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

            default:
                throw new IllegalArgumentException("未知 targetType: " + type);
        }
    }

    /**
 * 选中「同阵营中已阵亡的单位」。
 *
 * <p>只给 {@link SkillSpec#E_REVIVE} 用。其它效果一律不能这么选——
 * 给死人叠 buff、或者对着尸体结算伤害，都是错的。
 *
 * <p><b>必须排除存活单位</b>：不排除的话，"无人阵亡"时会选出所有活人，
 * 复活技就被当成有效目标放了出去、还白进一次冷却——玩家看到的是
 * 「没人死却用掉了复活」，这属于会直接影响体感的设计事故。
 *
 * <p>目前只支持「同阵营全体」这一种范围，因为 MVP 里只有苏武这类
 * 「复活全体友军」的群体复活；单点复活不在配置表里出现，
 * 真要加时得同时想清楚"复活谁"的判定规则（最早阵亡的？血量最低的？）。
 */
    public static List<Integer> selectIncludingDead(List<UnitDef> units, boolean[] alive,
                                                    int actor, String type) {
        List<Integer> out = new ArrayList<>();
        if (SkillSpec.T_SELF.equals(type)) {
            // 对自己的 REVIVE 只出现在免死技上（见 SkillSpec#isDeathGuard），
            // 由引擎在致命伤害那一刻拦截；走到这里说明自己还活着，没有可复活的目标。
            if (!alive[actor]) {
                out.add(actor);
            }
            return out;
        }
        if (!SkillSpec.T_ALLY_ALL.equals(type)) {
            throw new IllegalArgumentException(
                    "复活目前只支持 ALLY_ALL / SELF，实际 " + type
                            + "——单点复活需要先定义「复活谁」的判定规则");
        }
        int actorSide = units.get(actor).side;
        for (int i = 0; i < units.size(); i++) {
            if (units.get(i).side == actorSide && !alive[i]) {
                out.add(i);
            }
        }
        return out;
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
}