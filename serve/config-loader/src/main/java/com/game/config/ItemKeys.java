package com.game.config;

import java.util.Set;

/**
 * 资源 key 的唯一定义处。
 *
 * <p>配置校验（drop 里能写什么）和结算（{@code SettleService} 哪些 key 走钱包列）
 * 必须认同一份名单——两边各写一份，迟早出现"配置能过、结算报错"或反过来。
 */
public final class ItemKeys {

    public static final String COIN = "coin";
    public static final String SILVER = "silver";
    public static final String STAMINA = "stamina";
    public static final String DIAMOND = "diamond";

    /** 货币：直接对应 wallet 表的列。 */
    public static final Set<String> CURRENCIES = Set.of(COIN, SILVER, STAMINA, DIAMOND);

    private ItemKeys() {
    }
}
