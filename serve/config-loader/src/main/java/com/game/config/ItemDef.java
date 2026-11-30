package com.game.config;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.Set;

/**
 * 道具（配置表 {@code item} 的一行；文件是内容线起的 {@code item-proposal.json}）。
 *
 * <p><b>它为什么必须存在</b>：掉落表里的 key 分两类——货币（{@link ItemKeys#CURRENCIES}）
 * 与道具。货币是 wallet 表的列，名字天然有；道具不是。
 * 没有这张注册表，{@code drop.json} 里写错一个 key 没人拦得住：
 * 结算会照常往 {@code player_item} 里记一笔，玩家背包里凭空多出一个
 * 「用不掉的东西」，而没有一处报错能指向它。
 *
 * <p><b>表名与文件名故意不一样</b>：表名是 {@code item}，文件是 {@code item-proposal.json}
 * （内容线起的名字；改名会让他们的门禁脚本找不到文件）。
 * 两者的对应关系登记在 {@code shared-config/version.json} 的 {@code tables} 里。
 *
 * <p><b>属性字段（波 4 装备系统新增）</b>：波 3 只做到「装备能掉、能进背包」，
 * 属性/穿戴/强化都没做（见 {@code doc/reports/2a-wave3-2-装备道具放开.md}）。
 * 波 4 起装备是<b>实例</b>，属性挂在这一行：
 * 基础属性走加法（不进等级成长乘区），强化在基础属性上再乘一个累计万分比。
 * 老行没有这些字段 → 读出来是 0 → 穿上等于没穿，
 * <b>内容线必须补齐属性</b>（校验规则 W7 会在启动时提醒）。
 *
 * @param key      道具 key。掉落表用它引用道具，约定形如 {@code equip.weapon.t1}
 * @param nameTerm 名称词条 id。必须能在 term.json 解析——数值表里不写文案（铁律 8）
 * @param slot     装备部位，{@link #SLOTS} 之一
 * @param tier     档位（1 起）。同部位同档位视为同一件装备
 * @param hp       基础生命（波 4 新增，缺省 0）
 * @param atk      基础攻击（波 4 新增，缺省 0）
 * @param pdef     基础物防（波 4 新增，缺省 0）
 * @param mdef     基础法防（波 4 新增，缺省 0）
 * @param spd      基础速度（波 4 新增，缺省 0）
 * @param setId    所属套装 id，0 = 无套装（波 4 新增）
 * @param enhanceMax 强化上限，0 = 不可强化（波 4 新增）
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record ItemDef(String key, int nameTerm, String slot, int tier,
                       long hp, long atk, long pdef, long mdef, long spd,
                       int setId, int enhanceMax) {

    /**
     * 装备部位。新增部位要同时改这里与客户端的图标/样式映射。
     *
     * <p>波 4 起部位拆成两组：<b>装备部位</b>与<b>非装备道具</b>。
     * 碎片、突破石、强化石这些道具也得登记在 item 表里（掉落表只认注册表），
     * 但它们不是装备——部位写 {@link #SLOT_NONE}，
     * 服务端才不会把它们按「装备实例」发出去。
     */
    public static final Set<String> EQUIP_SLOTS = Set.of(
            "WEAPON", "ARMOR", "HELMET", "ACCESSORY", "SHOES");

    /** 非装备道具的部位占位值。 */
    public static final String SLOT_NONE = "NONE";

    /** slot 的全部合法取值（装备部位 + 非装备占位）。 */
    public static final Set<String> SLOTS = Set.of(
            "WEAPON", "ARMOR", "HELMET", "ACCESSORY", "SHOES", SLOT_NONE);

    /**
     * 波 3 的旧构造（只有 4 个字段）：装备还没有属性时用。
     *
     * <p>留着是为了让既有调用点与单测不用跟着改——
     * 老行读出来属性全是 0，语义就是「这件装备没有属性」。
     */
    public ItemDef(String key, int nameTerm, String slot, int tier) {
        this(key, nameTerm, slot, tier, 0, 0, 0, 0, 0, 0, 0);
    }

    /** 基础属性之和（校验器用它判断「这件装备到底有没有属性」）。 */
    public long totalAttr() {
        return hp + atk + pdef + mdef + spd;
    }

    /** 是否是装备（而不是碎片、突破石这类普通道具）。 */
    public boolean isEquip() {
        return EQUIP_SLOTS.contains(slot);
    }
}