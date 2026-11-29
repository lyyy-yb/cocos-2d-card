package com.game.wave1;

/**
 * 波 1 玩法的战斗模式 id。
 *
 * <p>id 会进战报表（battle_report.battle_mode），也参与种子派生，
 * 所以**只能追加、不能改写**：改了 id，老战报就复现不出来。
 *
 * <p>1 = PVE 主线（既有，不动）；2~4 = 日常副本三种；5 = 试炼塔；6 = 世界 Boss。
 */
public final class Wave1Mode {

    /** PVE 主线（既有）。 */
    public static final int PVE = 1;
    /** 日常副本 · 经验。 */
    public static final int DUNGEON_EXP = 2;
    /** 日常副本 · 金币。 */
    public static final int DUNGEON_GOLD = 3;
    /** 日常副本 · 装备。 */
    public static final int DUNGEON_EQUIP = 4;
    /** 试炼塔。 */
    public static final int TOWER = 5;
    /** 世界 Boss。 */
    public static final int WORLD_BOSS = 6;

    private Wave1Mode() {
    }

    /**
     * 模式 id -> 名字，给战报与日志用。
     *
     * @param modeId 战斗模式 id
     * @return 英文模式名；未知 id 返回带 id 的占位串（不抛——日志字段不该把流程打断）
     */
    public static String nameOf(int modeId) {
        switch (modeId) {
            case PVE:
                return "PVE";
            case DUNGEON_EXP:
                return "DUNGEON_EXP";
            case DUNGEON_GOLD:
                return "DUNGEON_GOLD";
            case DUNGEON_EQUIP:
                return "DUNGEON_EQUIP";
            case TOWER:
                return "TOWER";
            case WORLD_BOSS:
                return "WORLD_BOSS";
            default:
                return "UNKNOWN(" + modeId + ")";
        }
    }
}
