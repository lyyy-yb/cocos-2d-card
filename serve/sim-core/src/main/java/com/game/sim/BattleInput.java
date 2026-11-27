package com.game.sim;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 一场战斗的全部输入。
 *
 * <p>输入必须是完备的：模拟器不读配置、不读数据库、不读时间、不读环境变量。
 * 一切影响结果的东西都得在这里，否则「同输入同结果」无从谈起。
 */
public final class BattleInput {

    /** 参战单位。同一阵营内 slot 不可重复。 */
    public final List<UnitDef> units;

    /**
     * 技能表：id → 规格。
     *
     * <p><b>为什么随输入一起传进来</b>：模拟器不读配置（见类注释）。
     * 谁把配置转成 {@link SkillSpec} 是 game-server 的事，模拟器只负责执行。
     * 这样也保住了「同输入同结果」的完整性——技能定义变了就等于输入变了。
     */
    public final Map<Integer, SkillSpec> skills;

    /**
     * buff 表：id → 规格。
     *
     * <p>与 {@link #skills} 同理：模拟器不读配置，由 game-server 转换后注入。
     * 没有它，"张飞挂了 501 之后被打，掉的是不是 buff 后的防御"就没法验——
     * 只能靠人肉相信代码加对了。
     */
    public final Map<Integer, BuffSpec> buffs;

    /** 战斗种子，由 {@link DeterministicRandom#deriveSeed(long...)} 派生。 */
    public final long seed;
    /** 配置版本，参与种子派生与结果校验。 */
    public final String configVersion;
    /** 回合上限，超时按剩余血量百分比判定。 */
    public final int maxRounds;
    /** 战斗 id，客户端展示与战报查询用。 */
    public final String battleId;

    /**
     * 战斗模式（v2）。
     *
     * <p>为 {@code null} 表示<b>兼容模式</b>：引擎用 {@link BattleMode#compat}，
     * 行为与 v1 逐位一致（无能量条、无替补、无助战、无天平）。
     * 兼容模式是 M1 的硬验收项之一：旧 46 条技能在兼容模式下算出的 checksum
     * 必须与 v1 基线完全相同。
     */
    public final BattleMode mode;

    public BattleInput(String battleId, long seed, String configVersion,
                       int maxRounds, List<UnitDef> units) {
        this(battleId, seed, configVersion, maxRounds, units, Map.of(), Map.of());
    }

    public BattleInput(String battleId, long seed, String configVersion,
                       int maxRounds, List<UnitDef> units, Map<Integer, SkillSpec> skills) {
        this(battleId, seed, configVersion, maxRounds, units, skills, Map.of());
    }

    public BattleInput(String battleId, long seed, String configVersion,
                       int maxRounds, List<UnitDef> units,
                       Map<Integer, SkillSpec> skills, Map<Integer, BuffSpec> buffs) {
        this(battleId, seed, configVersion, maxRounds, units, skills, buffs, null);
    }

    public BattleInput(String battleId, long seed, String configVersion,
                       int maxRounds, List<UnitDef> units,
                       Map<Integer, SkillSpec> skills, Map<Integer, BuffSpec> buffs,
                       BattleMode mode) {
        if (units == null || units.isEmpty()) {
            throw new IllegalArgumentException("units must not be empty");
        }
        if (maxRounds <= 0) {
            throw new IllegalArgumentException("maxRounds must be positive");
        }
        this.battleId = battleId;
        this.seed = seed;
        this.configVersion = configVersion;
        this.maxRounds = maxRounds;
        this.skills = Collections.unmodifiableMap(new LinkedHashMap<>(skills));
        this.buffs = Collections.unmodifiableMap(new LinkedHashMap<>(buffs));
        this.mode = mode;
        // 拷贝 + 按 (side, slot) 排序：输入顺序不能影响结果。
        List<UnitDef> sorted = new ArrayList<>(units);
        sorted.sort((a, b) -> {
            int c = Integer.compare(a.side, b.side);
            return c != 0 ? c : Integer.compare(a.slot, b.slot);
        });
        // 注释里写了"slot 不可重复"，就得真的拦：战报 unitId = side + slot，
        // 重复的 slot 会让两个单位共用一个 id，客户端把 A 的伤害飘到 B 头上。
        for (int i = 0; i < sorted.size(); i++) {
            UnitDef u = sorted.get(i);
            if (u.side != 1 && u.side != 2) {
                throw new IllegalArgumentException("side 只能是 1 或 2，实际 " + u.side);
            }
            if (u.slot < 0 || u.slot >= TargetSelector.ROWS * TargetSelector.COLS) {
                throw new IllegalArgumentException("slot 必须在 0~8（九宫格），实际 " + u.slot);
            }
            if (i > 0 && sorted.get(i - 1).side == u.side && sorted.get(i - 1).slot == u.slot) {
                throw new IllegalArgumentException(
                        "side " + u.side + " 的 slot " + u.slot + " 上有两个单位");
            }
        }
        this.units = Collections.unmodifiableList(sorted);
    }

    /** 双方到齐才能开打，避免半边阵容打出一场无意义的结果。 */
    public boolean hasBothSides() {
        boolean s1 = false;
        boolean s2 = false;
        for (UnitDef u : units) {
            if (u.side == 1) {
                s1 = true;
            } else {
                s2 = true;
            }
        }
        return s1 && s2;
    }

    /** 兼容模式下的模式对象；由引擎结合 tuning 解析。 */
    public BattleMode compatMode(BattleTuning tuning) {
        return BattleMode.compat(maxRounds, tuning.drawWinnerIsDefender, tuning.drawMargin);
    }
}
