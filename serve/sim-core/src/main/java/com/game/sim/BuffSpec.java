package com.game.sim;

import java.util.Collections;
import java.util.List;

/**
 * 战斗中的 buff / debuff 规格（<b>纯数据，零依赖</b>）。
 *
 * <p>与 {@link SkillSpec} 同理：模拟器不认识配置表，由 game-server 在装配时转换后注入。
 *
 * <p><b>为什么 buff 的数值必须进模拟器而不是留在服务端</b>：buff 直接改属性，
 * 属性直接进伤害公式。如果加成在「开战前一次性折算」——那和阵营加成一样是错的，
 * 因为 buff 是<b>战斗中随回合生效和到期</b>的，512 号（maxHp 加 1500，99 回合）
 * 在第 30 回合还在，减益到期后还得掉回去。折算进 UnitDef 就没有"到期"这个概念了。
 *
 * <p>v2 起 buff 由「单条属性平加」升级为「modifier 列表 + 状态标记 + tick」三件套：
 * <ul>
 *   <li>{@code modifiers}：属性修正，支持 FLAT（平加）与 PCT（百分比）。</li>
 *   <li>{@code states}：状态标记（STUN / TAUNT / BLOCK …），见 {@link #STATES}。</li>
 *   <li>{@code tick}：每回合触发一次的效果引用，DOT / HOT 靠它承载。</li>
 * </ul>
 * 设计来源：doc/10-战斗引擎扩展设计.md §5。
 */
public final class BuffSpec {

    /** 加益。 */
    public static final int T_BUFF = 1;
    /** 减益。 */
    public static final int T_DEBUFF = 2;

    // ---- 属性白名单：13 种。
    // 新增属性必须同时改这里 + StatResolver 取值函数 + 测试，少一处就会出现"配了但不生效"。
    public static final String A_ATK = "atk";
    /** 同时加物防与法防（v1 最简口径，见 doc/04 §9.1）。 */
    public static final String A_DEF = "def";
    public static final String A_SPD = "spd";
    /** 加最大生命；只加不会超过上限。 */
    public static final String A_HP = "hp";
    /** 暴击率，万分比。 */
    public static final String A_CRIT = "crit";
    /** 造成的伤害加成/减免，万分比。 */
    public static final String A_DMG_DEALT = "dmgDealt";
    /** 受到的伤害加成/减免，万分比。 */
    public static final String A_DMG_TAKEN = "dmgTaken";
    /** 治疗量加成，万分比。 */
    public static final String A_HEAL_DEALT = "healDealt";
    /** 受到的治疗量加成，万分比。 */
    public static final String A_HEAL_TAKEN = "healTaken";
    /** 暴击伤害加成，万分比。 */
    public static final String A_CRIT_DMG = "critDmg";
    /** 命中加成，万分比。 */
    public static final String A_HIT = "hit";
    /** 闪避加成，万分比。 */
    public static final String A_DODGE = "dodge";
    /** 能量上限/增减，万分比口径。 */
    public static final String A_ENERGY = "energy";

    public static final List<String> ATTRS = List.of(
            A_ATK, A_DEF, A_SPD, A_HP, A_CRIT,
            A_DMG_DEALT, A_DMG_TAKEN, A_HEAL_DEALT, A_HEAL_TAKEN,
            A_CRIT_DMG, A_HIT, A_DODGE, A_ENERGY);

    // ---- 状态标记白名单：12 种。
    // 引擎里唯一的硬编码位置就是这张表：每个标记对应一条执行规则，数值全部来自配置。
    /** 不能行动（仍可被选中为目标）。 */
    public static final String S_STUN = "STUN";
    /** 不能行动。 */
    public static final String S_FREEZE = "FREEZE";
    /** 不能行动；受击按 wakeChance 概率解除。 */
    public static final String S_SLEEP = "SLEEP";
    /** 不能放主动技，普攻照常。 */
    public static final String S_SILENCE = "SILENCE";
    /** 强制单体目标指向嘲讽者。 */
    public static final String S_TAUNT = "TAUNT";
    /** 免疫伤害（伤害=0，仍结算命中与飘字）。 */
    public static final String S_INVINCIBLE = "INVINCIBLE";
    /** 免疫新控制类 state。 */
    public static final String S_IMMUNE_CONTROL = "IMMUNE_CONTROL";
    /** 代伤：为 guardTargetId 承受伤害。 */
    public static final String S_GUARD = "GUARD";
    /** 结界：受伤按 absorbPct 转移或减免。 */
    public static final String S_BARRIER = "BARRIER";
    /** 格挡：受击按 blockRate 概率减伤 blockPct。 */
    public static final String S_BLOCK = "BLOCK";
    /** 暴击抵抗：对方的 crit 视为普通。 */
    public static final String S_CRIT_IMMUNE = "CRIT_IMMUNE";
    /** 法术吞噬：被法术命中时按 eatPct 转为自身能量 / 血。 */
    public static final String S_SPELL_EAT = "SPELL_EAT";

    public static final List<String> STATES = List.of(
            S_STUN, S_FREEZE, S_SLEEP, S_SILENCE, S_TAUNT, S_INVINCIBLE,
            S_IMMUNE_CONTROL, S_GUARD, S_BARRIER, S_BLOCK, S_CRIT_IMMUNE, S_SPELL_EAT);

    // ---- 叠加策略：同 id 再挂时怎么办。
    /** 取最大轮数（默认）。 */
    public static final String R_MAX = "MAX";
    /** 替换（新一轮数与层数覆盖旧的）。 */
    public static final String R_REPLACE = "REPLACE";
    /** 各自独立实例（两次挂载 = 两个独立 buff）。 */
    public static final String R_INDEPENDENT = "INDEPENDENT";

    public static final List<String> REFRESH_POLICIES = List.of(R_MAX, R_REPLACE, R_INDEPENDENT);

    // ---- modifier 模式。
    /** 平加（绝对值）。 */
    public static final String M_FLAT = "FLAT";
    /** 百分比（万分比）。 */
    public static final String M_PCT = "PCT";

    public static final List<String> MODIFIER_MODES = List.of(M_FLAT, M_PCT);

    // ---- DOT 表现分类（对应 HURT_TYPE 17/13/11）。
    public static final String D_BURN = "BURN";
    public static final String D_POISON = "POISON";
    public static final String D_BLEED = "BLEED";

    public static final List<String> DOT_SCHOOLS = List.of(D_BURN, D_POISON, D_BLEED);

    // ---- tick 时机。
    /** 在持有者回合结束时触发。 */
    public static final String T_OWNER_END = "OWNER_END";
    /** 在回合边界触发。 */
    public static final String T_ROUND_END = "ROUND_END";

    public static final List<String> TICK_TIMES = List.of(T_OWNER_END, T_ROUND_END);

    /** 一条属性修正。 */
    public static final class Modifier {
        public final String attr;
        public final String mode;
        public final long value;

        public Modifier(String attr, String mode, long value) {
            this.attr = attr;
            this.mode = mode;
            this.value = value;
        }
    }

    /** 每回合触发一次的效果引用（DOT / HOT 靠它承载）。 */
    public static final class Tick {
        public final int effectId;
        public final String onRound;
        public final boolean canCrit;

        public Tick(int effectId, String onRound, boolean canCrit) {
            this.effectId = effectId;
            this.onRound = onRound;
            this.canCrit = canCrit;
        }
    }

    public final int id;
    public final int type;
    public final String attr;
    /** 万分比 / 定点数；attr=crit 时是万分比加值。 */
    public final long value;
    public final int rounds;
    public final boolean stackable;
    public final boolean dispelable;

    // ---- v2 新增
    /** 叠加上限；1 = 不可叠。 */
    public final int maxStacks;
    /** 同 id 再挂时的策略，见 {@link #REFRESH_POLICIES}。 */
    public final String refreshPolicy;
    /** 属性修正列表；为空时按 {@link #attr}+{@link #value} 走单条 FLAT。 */
    public final List<Modifier> modifiers;
    /** 状态标记列表，见 {@link #STATES}。 */
    public final List<String> states;
    /** 每回合触发一次的效果引用；null = 无。 */
    public final Tick tick;
    /** DOT 表现分类（BURN / POISON / BLEED）；null = 非 DOT。 */
    public final String dotSchool;
    /** GUARD 代伤目标；-1 = 未指定。 */
    public final long guardTargetId;
    /** BARRIER 吸收比例，万分比。 */
    public final long absorbPct;
    /** BLOCK 触发概率，万分比。 */
    public final long blockRate;
    /** BLOCK 减伤比例，万分比。 */
    public final long blockPct;
    /** SPELL_EAT 吞噬比例，万分比。 */
    public final long eatPct;
    /** SLEEP 受击唤醒概率，万分比。 */
    public final long wakeChance;

    /**
     * v1 构造器（保留）。
     *
     * <p>等价于「单条 FLAT modifier、无 state、无 tick」的 v2 buff。
     * v1 的 14 条 buff 数据仍走这条路径，兼容模式下 checksum 与 v1 逐位相同。
     */
    public BuffSpec(int id, int type, String attr, long value, int rounds,
                    boolean stackable, boolean dispelable) {
        this(id, type, attr, value, rounds, stackable, dispelable,
                1, R_MAX, List.of(), List.of(), null, null,
                -1L, 0L, 0L, 0L, 0L, 0L);
    }

    /** v2 完整构造器。 */
    @SuppressWarnings("checkstyle:ParameterNumber")
    public BuffSpec(int id, int type, String attr, long value, int rounds,
                    boolean stackable, boolean dispelable,
                    int maxStacks, String refreshPolicy,
                    List<Modifier> modifiers, List<String> states,
                    Tick tick, String dotSchool,
                    long guardTargetId, long absorbPct,
                    long blockRate, long blockPct, long eatPct, long wakeChance) {
        this.id = id;
        this.type = type;
        this.attr = attr;
        this.value = value;
        this.rounds = rounds;
        this.stackable = stackable;
        this.dispelable = dispelable;
        this.maxStacks = maxStacks;
        this.refreshPolicy = refreshPolicy;
        this.modifiers = Collections.unmodifiableList(modifiers);
        this.states = Collections.unmodifiableList(states);
        this.tick = tick;
        this.dotSchool = dotSchool;
        this.guardTargetId = guardTargetId;
        this.absorbPct = absorbPct;
        this.blockRate = blockRate;
        this.blockPct = blockPct;
        this.eatPct = eatPct;
        this.wakeChance = wakeChance;
    }

    public boolean isDebuff() {
        return type == T_DEBUFF;
    }

    /** 是否带某个状态标记。 */
    public boolean hasState(String state) {
        for (String s : states) {
            if (s.equals(state)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 该 buff 的 modifier 列表。
     *
     * <p>没有显式 modifier 时，退回「单条 FLAT(attr, value)」——
     * 这样 v1 的 14 条 buff 不必改数据也能被新读数层正确解释。
     */
    public List<Modifier> effectiveModifiers() {
        if (!modifiers.isEmpty()) {
            return modifiers;
        }
        if (attr == null) {
            return List.of();
        }
        return List.of(new Modifier(attr, M_FLAT, value));
    }
}
