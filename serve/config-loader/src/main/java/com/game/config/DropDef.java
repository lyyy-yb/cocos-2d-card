package com.game.config;

import java.util.List;

/**
 * 掉落（配置表 drop.json 的一行）。关卡首通 / 通关、以后的宝箱、邮件附件都引用它。
 *
 * <p>MVP 只有固定掉落；概率掉落届时给 {@link Item} 加权重字段，不另开表。
 * 掉落只在服务端结算（铁律 1），客户端只展示结算结果。
 */
public record DropDef(int id, List<Item> items) {

    /** @param key 资源 key，见 {@link ItemKeys}；道具表落地前只允许货币 */
    public record Item(String key, long count) {
    }
}
