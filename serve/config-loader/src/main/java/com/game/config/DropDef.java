package com.game.config;

import java.util.List;

/**
 * 掉落（配置表 drop.json 的一行）。关卡首通 / 通关、以后的宝箱、邮件附件都引用它。
 *
 * <p><b>固定掉落</b>：{@code items} 里的每一项必掉，{@code count} 是确定的正整数。
 * <p><b>概率掉落</b>：{@code groups} 里的每一组独立抽一次，组内按 {@code odds}（万分比）互斥抽取；
 * 命中后给固定数（{@code count}）或区间数（{@code min}~{@code max}）。
 *
 * <p>schema 与抽取语义见 {@code doc/contracts/wave3b-drop-weight-schema.md}（提单）。
 * 本轮（第 1 期）只落地<b>解析与校验</b>：抽取器 {@code DropRoller} 属于第 2 期，
 * 在那之前 {@code groups} 只被校验、不被消费——老行的行为与今天逐字节一致。
 *
 * <p>掉落只在服务端结算（铁律 1），客户端只展示结算结果。
 */
public record DropDef(int id, List<Item> items, List<Group> groups) {

    /**
     * 归一：Jackson 对「字段缺失」的集合类型给的是 {@code null}，不是空列表。
     * 这里必须兜住，否则任何 {@code d.groups().isEmpty()} 都会 NPE。
     *
     * <p>为什么不做防御性拷贝：{@code List.copyOf} 对含 {@code null} 元素的列表会直接抛 NPE，
     * 而现状下 null 元素是可能流到这里的（商业化 / 邮件 / 七日目标三处都写了 {@code it == null} 防御）。
     * 只做 null → 空列表的归一，null 元素交给校验器报错。
     */
    public DropDef {
        items = items == null ? List.of() : items;
        groups = groups == null ? List.of() : groups;
    }

    /** 老构造器保留：现网所有 {@code new DropDef(id, items)} 调用点靠它编译。 */
    public DropDef(int id, List<Item> items) {
        this(id, items, List.of());
    }

    /**
     * 一个掉落项：固定掉落（{@code odds == 0}）或权重组里的一条（{@code odds > 0}）。
     *
     * @param key   资源 key，见 {@link ItemKeys}
     * @param count 数量；只在 {@code min == 0 && max == 0} 时生效（固定数量）
     * @param odds  万分比权重，1~10000；0 = 不参与概率抽取（固定掉落）
     * @param min   数量区间下界；0 = 不使用区间
     * @param max   数量区间上界；0 = 不使用区间（此时数量取 count）
     */
    public record Item(String key, long count, int odds, int min, int max) {

        /** 老构造器保留：固定掉落（无权重）。 */
        public Item(String key, long count) {
            this(key, count, 0, 0, 0);
        }

        /** 这一项是不是概率项（组内按 odds 抽）。 */
        public boolean weighted() {
            return odds > 0;
        }
    }

    /**
     * 一个权重组：组内按 odds 互斥抽一次，命中即止。
     *
     * @param name    组名；同一个 drop 内唯一，只用于报错定位与展示，不参与随机
     * @param entries 候选条目；非空
     */
    public record Group(String name, List<Item> entries) {

        public Group {
            entries = entries == null ? List.of() : entries;
        }
    }
}