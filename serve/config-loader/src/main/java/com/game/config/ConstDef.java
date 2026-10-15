package com.game.config;

import java.util.Set;

/**
 * 常量定义（配置表 const.json 的一行）。
 *
 * <p>存在的唯一理由是铁律第 2 条「数值只有一个来源」：代码里写死 {@code 20000}、
 * {@code 30} 这类数字，就等于开了第二个配置源，策划改数值表而代码没跟上，
 * 表现就是「我改了没用」——这类问题在测试环境几乎发现不了。
 *
 * @param key   常量键，全大写下划线，域前缀用点分隔（{@code battle.max_rounds}）
 * @param value 值；{@code type} 决定它被读成什么，读取时不匹配直接抛异常而不是隐式转换
 * @param type  int / long
 * @param desc  说明。**给未来的人看的**，不是给机器解析的——但空着就等于没写
 */
public record ConstDef(
        String key,
        long value,
        String type,
        String desc) {

    public static final Set<String> TYPES = Set.of("int", "long");
}
