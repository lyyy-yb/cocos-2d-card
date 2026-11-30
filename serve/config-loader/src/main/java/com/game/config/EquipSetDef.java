package com.game.config;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * 装备套装（配置表 {@code equip-set} 的一行，文件 {@code shared-config/equip-set.json}）。
 *
 * <p>契约见 {@code doc/contracts/schema-equipment.md}。
 *
 * <p><b>判定口径</b>：按<b>同一张卡</b>上穿着的同套装件数算——2 件给 {@code bonus2}，
 * 4 件给 {@code bonus4}，取高档不叠加。套装加成是<b>加法</b>，加给那张卡。
 *
 * <p><b>为什么加成是加法</b>：套装是「额外奖励」，不是「再养一级」。
 * 放进等级成长乘区会让高等级卡的套装收益被稀释，玩家看不出套装值不值。
 *
 * @param setId   套装 id（唯一）
 * @param nameTerm 套装名称词条 id（必须在 term.json 解析）
 * @param bonus2  2 件档属性加成
 * @param bonus4  4 件档属性加成
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record EquipSetDef(int setId, int nameTerm, RoleDef.Stats bonus2, RoleDef.Stats bonus4) {
}