package com.game.config;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

/**
 * 装备强化档位（配置表 {@code equip-enhance} 的一行，文件 {@code shared-config/equip-enhance.json}）。
 *
 * <p>契约见 {@code doc/contracts/schema-equipment.md}。
 *
 * <p><b>{@code attrPct} 是累计值</b>：强化到该级时，装备<b>自身</b>基础属性整体
 * ×(1 + attrPct)。服务端取「当前等级那一行」直接乘一次，
 * <b>不做逐级累乘</b>——累乘会随等级数放大误差，且与「配置即真相」的口径不符。
 *
 * @param level        强化等级（1 起，连续）
 * @param silver       消耗银两
 * @param stoneItemKey 消耗的强化石道具 key（须在 item 注册表登记）
 * @param stoneCount   强化石数量
 * @param attrPct      累计属性加成万分比（乘区）
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record EquipEnhanceDef(int level, long silver, String stoneItemKey, long stoneCount, long attrPct) {
}