package com.game.wave1;

import java.util.Set;

/**
 * 波 1 玩法的战斗模式 id（<b>内容线冻结口径</b>）。
 *
 * <p>id 以内容线权威表为准，不再由服务端自定：
 * <ul>
 *   <li>{@code shared-config/dungeon.json} 的 {@code modeId} 列：11 经验 / 12 金币 / 13 装备；</li>
 *   <li>{@code shared-config/tower.json}：21；</li>
 *   <li>{@code shared-config/world-boss.json}：31；</li>
 *   <li>{@code shared-config/arena.json}：41（波 2 擂台）。</li>
 * </ul>
 * 契约见 {@code doc/contracts/schema-change-wave1-content.md} §2.4。
 *
 * <p>id 会进战报表（{@code battle_report.battle_mode}），也参与种子派生，
 * 所以<b>上线后只能追加、不能改写</b>：改了 id，老战报就复现不出来。
 * 2026-11-29 这次把 provisional 的 2/3/4/5/6 改成上表的值，是上线前的一次性对齐——
 * 旧 id 只存在于开发库的测试战报里，没有需要复现的线上数据。
 *
 * <p>1 = PVE 主线（既有，不动）。
 */
public final class Wave1Mode {

    /** PVE 主线（既有）。 */
    public static final int PVE = 1;
    /** 日常副本 · 经验（dungeon.json {@code type=EXP}，modeId=11）。 */
    public static final int DUNGEON_EXP = 11;
    /** 日常副本 · 金币（dungeon.json {@code type=COIN}，modeId=12）。 */
    public static final int DUNGEON_COIN = 12;
    /** 日常副本 · 装备（dungeon.json {@code type=EQUIP}，modeId=13）。 */
    public static final int DUNGEON_EQUIP = 13;
    /** 试炼塔（tower.json，modeId=21）。 */
    public static final int TOWER = 21;
    /** 世界 Boss（world-boss.json，modeId=31）。 */
    public static final int WORLD_BOSS = 31;
    /** 擂台（arena.json，modeId=41）。波 2 追加。 */
    public static final int ARENA = 41;

    /** 三种日常副本的 modeId 全集：副本接口只认这三个，塔与 Boss 的 id 不能从这个口子进来。 */
    private static final Set<Integer> DUNGEONS = Set.of(DUNGEON_EXP, DUNGEON_COIN, DUNGEON_EQUIP);

    private Wave1Mode() {
    }

    /** 是否是日常副本的 modeId。 */
    public static boolean isDungeon(int modeId) {
        return DUNGEONS.contains(modeId);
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
            case DUNGEON_COIN:
                return "DUNGEON_COIN";
            case DUNGEON_EQUIP:
                return "DUNGEON_EQUIP";
            case TOWER:
                return "TOWER";
            case WORLD_BOSS:
                return "WORLD_BOSS";
            case ARENA:
                return "ARENA";
            default:
                return "UNKNOWN(" + modeId + ")";
        }
    }
}
