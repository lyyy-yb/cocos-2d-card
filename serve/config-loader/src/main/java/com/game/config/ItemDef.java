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
 * @param key      道具 key。掉落表用它引用道具，约定形如 {@code equip.weapon.t1}
 * @param nameTerm 名称词条 id。必须能在 term.json 解析——数值表里不写文案（铁律 8）
 * @param slot     装备部位，{@link #SLOTS} 之一
 * @param tier     档位（1 起）。同部位同档位视为同一件装备
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record ItemDef(String key, int nameTerm, String slot, int tier) {

    /** 装备部位。新增部位要同时改这里与客户端的图标/样式映射。 */
    public static final Set<String> SLOTS = Set.of("WEAPON", "ARMOR", "ACCESSORY");
}
