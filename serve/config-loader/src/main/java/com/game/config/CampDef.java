package com.game.config;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 阵营加成档位（配置表 camp.json 的一行）。
 *
 * <p><b>它什么时候生效</b>：<b>开战前</b>。加成按同阵营上阵人数查档，得到的百分比
 * 直接折算进单位快照的属性。战斗开始后模拟器<b>不判断阵营</b>——
 * 那样做等于把「有几个蜀将」这种全局信息塞进单次伤害结算，既难测又难解释。
 *
 * <p><b>每个单位只算一个阵营人头</b>（02 §4.2）：普通卡取 {@code role.camp}，
 * 魂卡取 {@code player_card.chosen_camp}，君主卡取 {@code player_lord.camp}。
 * 一张卡不能同时算进两个阵营，否则凑阵营就变成了纯数学游戏。
 *
 * <p>百分比一律<b>万分比定点数</b>（500 = 5%），与项目其余部分一致。
 */
public record CampDef(
        String camp,
        int minCount,
        int maxCount,
        long atkPct,
        long hpPct) {

    /** 万分比基数。 */
    public static final long SCALE = 10000L;

    /**
     * 可以参与加成的阵营。
     *
     * <p><b>不含 ANY</b>：ANY 的意思是「由玩家选择」，它不是一个具体阵营，
     * 不能作为加成的归属。魂卡/君主选了阵营之后才落到下面某一个。
     */
    public static final Set<String> BONUS_CAMPS = Set.of("WEI", "SHU", "WU", "GOD", "DEMON");

    /** 空档位：一个人都不算。返回它而不是 null，调用方就不必到处判空。 */
    public static final CampDef NONE =
            new CampDef("ANY", 0, 0, 0L, 0L);

    public boolean hits(int count) {
        return count >= minCount && count <= maxCount;
    }

    /**
     * 按同阵营人数查档位。
     *
     * <p>查不到返回 {@link #NONE}（不加成）而不是抛异常：一个人上阵不加成
     * 是**正常玩法**，不是配置错误。配置是否健全由校验器在启动时把关。
     */
    public static CampDef of(String camp, int count, List<CampDef> all) {
        if (camp == null || !BONUS_CAMPS.contains(camp) || count <= 0) {
            return NONE;
        }
        List<CampDef> hits = new java.util.ArrayList<>();
        for (CampDef d : all) {
            if (d.camp().equals(camp) && d.hits(count)) {
                hits.add(d);
            }
        }
        if (hits.isEmpty()) {
            return NONE;
        }
        // 档位不该重叠（校验器会拦），万一重叠了这里取 minCount 最大的那条并保持稳定：
        // 宁可给出"更严格"的一档，也不要随遍历顺序漂移。
        hits.sort(Comparator.comparingInt(CampDef::minCount).reversed());
        return hits.get(0);
    }

    /** 把百分比加成折算进基础值：{@code value × (SCALE + pct) / SCALE}。全程 long，无浮点。 */
    public static long apply(long value, long pct) {
        return value * (SCALE + pct) / SCALE;
    }

    /** 各阵营的档位，按阵营与起始人数整理，供 {@code SharedConfig} 暴露。 */
    public static Map<String, List<CampDef>> groupByCamp(List<CampDef> rows) {
        Map<String, List<CampDef>> out = new LinkedHashMap<>();
        for (String c : BONUS_CAMPS) {
            out.put(c, new java.util.ArrayList<>());
        }
        for (CampDef d : rows) {
            List<CampDef> list = out.get(d.camp());
            if (list != null) {
                list.add(d);
            }
        }
        for (List<CampDef> list : out.values()) {
            list.sort(Comparator.comparingInt(CampDef::minCount));
        }
        return out;
    }
}