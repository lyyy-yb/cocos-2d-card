package com.game.sim;

/**
 * 一名参战单位的<b>开战快照</b>（不可变）。
 *
 * <p>这既是模拟器的输入，也是客户端绘制战场画面的唯一依据。客户端不查配置、不算属性，
 * 拿到的就是这份快照，所以这里多一个字段，客户端就少一次「自己去猜」的场合。
 */
public final class UnitDef {

    /** 阵营：1 = 玩家方，2 = 敌方。 */
    public final int side;
    /** 站位序号，决定站位类效果与集火优先级。 */
    public final int slot;
    /** 武将配置 id，客户端用它取立绘。 */
    public final int cardId;

    public final long maxHp;
    public final long atk;
    /** 物防：减免 PHYSICAL 伤害。 */
    public final long pdef;
    /** 法防：减免 MAGIC 伤害。 */
    public final long mdef;
    public final long spd;
    /** 暴击率，万分比。 */
    public final long crit;
    /** 暴击伤害加成，万分比（15000 = 暴击 2.5 倍）。 */
    public final long critDmg;
    /** 普通攻击系数，万分比（10000 = 1.0 倍）。 */
    public final long atkCoef;

    /**
     * 普攻的伤害类型：PHYSICAL 打物防，MAGIC 打法防（02 §2.2）。
     *
     * <p>这是**单位**的普攻类型。技能有自己的 {@code damageType}（SkillDef），
     * 优先用技能的；只有普攻落到单位自己身上。
     */
    public final String damageType;

    /** 命中加成，万分比。命中判定：hitChance = 10000 + hit - dodge。 */
    public final long hit;
    /** 闪避加成，万分比。 */
    public final long dodge;

    /** 单位类型：0 武将 / 1 君主 / 2 怪 / 3 神兵 / 4 神龙 / 5 美人。 */
    public final int unitType;
    /** 特殊位：10 神兵 / 22 神龙 / 23 美人 / 11 替补 / 0 无。 */
    public final int specialPos;

    /**
     * 该单位携带的技能 id（固定 4 槽，与 role.json 的 skills 数组对应）。
     *
     * <p>冷却、触发次数等运行时状态不在这里——它们由 {@link BattleEngine} 用下标数组管理。
     * 这里只放<b>不变的</b>部分，保持 {@link UnitDef} 仍是不可变快照。
     * 没有技能时为 {@code null}（不是空数组，避免每个调用方都要判两种情况）。
     */
    public final int[] skillIds;

    private UnitDef(Builder b) {
        this.side = b.side;
        this.slot = b.slot;
        this.cardId = b.cardId;
        this.maxHp = b.maxHp;
        this.atk = b.atk;
        this.pdef = b.pdef;
        this.mdef = b.mdef;
        this.spd = b.spd;
        this.crit = b.crit;
        this.critDmg = b.critDmg;
        this.atkCoef = b.atkCoef;
        this.damageType = b.damageType;
        this.hit = b.hit;
        this.dodge = b.dodge;
        this.unitType = b.unitType;
        this.specialPos = b.specialPos;
        this.skillIds = b.skillIds == null ? null : b.skillIds.clone();
    }

    public static Builder builder() {
        return new Builder();
    }

    /**
     * 按伤害类型取对应的防御值。
     *
     * <p>这是 02 §2.2 那一行公式的<b>唯一</b>实现处：{@code def = PHYSICAL ? pdef : mdef}。
     * 写成方法而不是在各个调用点各写一份三元，是为了让「打哪种防」只有一个来源——
     * 散着写迟早某处漏改、某处写反，而且因为结果仍然是个正数，错了也测不出来。
     */
    public long defenseAgainst(String dmgType) {
        return Builder.DamageType.MAGIC.equals(dmgType) ? mdef : pdef;
    }

    public static final class Builder {
        private int side;
        private int slot;
        private int cardId;
        private long maxHp;
        private long atk = 1000;
        private long pdef;
        private long mdef;
        private long spd = 100;
        private long crit = 500;
        private long critDmg = 5000;
        private long atkCoef = 10000;
        private String damageType = DamageType.PHYSICAL;
        private long hit;
        private long dodge;
        private int unitType;
        private int specialPos;
        private int[] skillIds;

        /** 伤害类型白名单。写成常量而不是到处写字面量，避免拼错后静默当物理打。 */
        public static final class DamageType {
            public static final String PHYSICAL = "PHYSICAL";
            public static final String MAGIC = "MAGIC";

            private DamageType() {
            }
        }

        public Builder side(int v) {
            this.side = v;
            return this;
        }

        public Builder slot(int v) {
            this.slot = v;
            return this;
        }

        public Builder cardId(int v) {
            this.cardId = v;
            return this;
        }

        public Builder maxHp(long v) {
            this.maxHp = v;
            return this;
        }

        public Builder atk(long v) {
            this.atk = v;
            return this;
        }

        public Builder pdef(long v) {
            this.pdef = v;
            return this;
        }

        public Builder mdef(long v) {
            this.mdef = v;
            return this;
        }

        public Builder spd(long v) {
            this.spd = v;
            return this;
        }

        public Builder crit(long v) {
            this.crit = v;
            return this;
        }

        public Builder critDmg(long v) {
            this.critDmg = v;
            return this;
        }

        public Builder atkCoef(long v) {
            this.atkCoef = v;
            return this;
        }

        public Builder damageType(String v) {
            this.damageType = v;
            return this;
        }

        public Builder hit(long v) {
            this.hit = v;
            return this;
        }

        public Builder dodge(long v) {
            this.dodge = v;
            return this;
        }

        public Builder unitType(int v) {
            this.unitType = v;
            return this;
        }

        public Builder specialPos(int v) {
            this.specialPos = v;
            return this;
        }

        public Builder skillIds(int[] v) {
            this.skillIds = v;
            return this;
        }

        public UnitDef build() {
            if (side != 1 && side != 2) {
                throw new IllegalArgumentException("side must be 1 or 2, got " + side);
            }
            if (maxHp <= 0) {
                throw new IllegalArgumentException("maxHp must be positive");
            }
            if (spd <= 0) {
                throw new IllegalArgumentException("spd must be positive");
            }
            if (!DamageType.PHYSICAL.equals(damageType) && !DamageType.MAGIC.equals(damageType)) {
                // 不给未知类型兜底成 PHYSICAL：拼错的伤害类型如果静默当物理打，
                // 表现出来是「法术打物防」这种极难定位的数值问题
                throw new IllegalArgumentException(
                        "damageType must be PHYSICAL or MAGIC, got " + damageType);
            }
            return new UnitDef(this);
        }
    }
}
