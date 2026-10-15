package com.game.config;

import java.util.List;

/**
 * 卡池（配置表 gacha.json 的一行，02 §4.4）。
 *
 * <p><b>公示概率与实际概率是同一份数据</b>：每张卡的 {@code weight} 是万分比，全池合计必须恰好 10000，
 * 服务端按它抽、客户端按它展示，不存在第二处手写的"公示概率"（抽卡概率公示是合规硬要求，00 §5.1）。
 *
 * <p>保底写在卡池上而不是 const：不同卡池（常驻 / 限定）保底可以不同，放 const 只能全服一个值。
 *
 * @param costKey      抽卡消耗的资源 key（{@link ItemKeys}）
 * @param costSingle   单抽价格
 * @param costTen      十连价格（可低于 10 × 单抽，即十连折扣）
 * @param pityRarity   硬保底保的稀有度（如 6 = ★6）
 * @param pityCount    硬保底抽数：连续 pityCount − 1 抽没出 ≥ pityRarity，第 pityCount 抽必出
 * @param tenRarity    十连保底：一次十连至少一张 ≥ tenRarity
 */
public record GachaDef(
        int id,
        int nameTerm,
        String costKey,
        long costSingle,
        long costTen,
        int pityRarity,
        int pityCount,
        int tenRarity,
        List<Item> items) {

    /** 权重合计必须等于它：公示的百分比 = weight / 100，不经任何换算。 */
    public static final int TOTAL_WEIGHT = 10000;

    /** @param weight 万分比 */
    public record Item(int roleId, int weight) {
    }
}
