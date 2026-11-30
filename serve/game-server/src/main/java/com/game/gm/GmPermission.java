package com.game.gm;

import java.util.Locale;
import java.util.Optional;

/**
 * GM 操作码（schema-gm.md §4）。
 *
 * <p><b>一个操作码对应一个接口</b>，不做「角色名硬编码」——加一个角色只需要往
 * {@code gm_role_perm} 插行，不用改代码。判断「这个人能不能做这件事」时，
 * 答案在数据里，不在 if 里。
 *
 * <p>名字即库里的 {@code perm_key}（大写）：写库、比对、日志三处用同一个字符串，
 * 免得出现「日志写 REWARD、库里存 reward」这种对不上的情况。
 */
public enum GmPermission {

    /** 查玩家（档案 / 资产 / 卡包），只读。 */
    PLAYER_QUERY,

    /** 给玩家发资产（走 dropId + SettleService）。高危。 */
    REWARD,

    /** 封号 / 解封。高危。 */
    BAN,

    /** 开 / 关 / 改期活动。 */
    ACTIVITY,

    /** 发全服公告。 */
    ANNOUNCE,

    /** 发邮件（可带附件）。 */
    MAIL,

    /** 模拟发货。高危。 */
    MOCK_PAY,

    /** 查订单，只读。 */
    RECHARGE;

    /**
     * 高危操作必须带 {@code confirm=true}（§G12）。
     *
     * <p>封号是断服务、发奖是改资产、模拟发货是伪造支付回调——三件手滑就是事故的事，
     * 多一个字段换一次「你真的要点吗」，很便宜。
     */
    public boolean dangerous() {
        return this == REWARD || this == BAN || this == MOCK_PAY;
    }

    /** 大小写不敏感地解析操作码；不认识返回空。 */
    public static Optional<GmPermission> of(String key) {
        if (key == null || key.isBlank()) {
            return Optional.empty();
        }
        String upper = key.trim().toUpperCase(Locale.ROOT);
        for (GmPermission p : values()) {
            if (p.name().equals(upper)) {
                return Optional.of(p);
            }
        }
        return Optional.empty();
    }
}
