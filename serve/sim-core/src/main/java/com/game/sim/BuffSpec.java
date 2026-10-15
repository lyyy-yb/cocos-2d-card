package com.game.sim;

/**
 * 战斗中的 buff / debuff 规格（<b>纯数据，零依赖</b>）。
 *
 * <p>与 {@link SkillSpec} 同理：模拟器不认识配置表，由 game-server 在装配时转换后注入。
 *
 * <p><b>为什么 buff 的数值必须进模拟器而不是留在服务端</b>：buff 直接改属性，
 * 属性直接进伤害公式。如果加成在「开战前一次性折算」——那和阵营加成一样是错的，
 * 因为 buff 是<b>战斗中随回合生效和到期</b>的，512 号（maxHp 加 1500，99 回合）
 * 在第 30 回合还在，减益到期后还得掉回去。折算进 UnitDef 就没有"到期"这个概念了。
 */
public final class BuffSpec {

    /** 加益。 */
    public static final int T_BUFF = 1;
    /** 减益。 */
    public static final int T_DEBUFF = 2;

    // ---- 属性白名单：只允许这五种。
    // 新增属性必须同时改这里 + 取值函数 + 测试，少一处就会出现"配了但不生效"。
    public static final String A_ATK = "atk";
    /** 同时加物防与法防（MVP 最简口径，见 doc/04 §9.1）。 */
    public static final String A_DEF = "def";
    public static final String A_SPD = "spd";
    /** 加最大生命；只加不会超过上限，见 {@link BattleEngine}。 */
    public static final String A_HP = "hp";
    /** 暴击率，万分比。 */
    public static final String A_CRIT = "crit";

    public static final java.util.List<String> ATTRS =
            java.util.List.of(A_ATK, A_DEF, A_SPD, A_HP, A_CRIT);

    public final int id;
    public final int type;
    public final String attr;
    /** 万分比 / 定点数；attr=crit 时是万分比加值。 */
    public final long value;
    public final int rounds;
    public final boolean stackable;
    public final boolean dispelable;

    public BuffSpec(int id, int type, String attr, long value, int rounds,
                    boolean stackable, boolean dispelable) {
        this.id = id;
        this.type = type;
        this.attr = attr;
        this.value = value;
        this.rounds = rounds;
        this.stackable = stackable;
        this.dispelable = dispelable;
    }

    public boolean isDebuff() {
        return type == T_DEBUFF;
    }
}
