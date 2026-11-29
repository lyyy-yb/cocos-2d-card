-- =====================================================================
-- V20：波 3 商业化骨架（充值 / 首充 / 月卡 / VIP / 礼包 的**数据结构**）
--
-- 这一版只建表，**不接任何支付通道**：
--   - 支付总开关在 const.json 的 payment.enabled，默认 0（关闭）；
--   - 关闭期间所有下单接口一律拒绝，游戏必须完整可玩；
--   - 版号与支付资质到位后再打开，并另接渠道回调。
--
-- 三张表的分工：
--   commercial_order —— **每一笔**下单/发货的流水（order_id 是幂等键，也是回调对账的键）
--   player_vip       —— 玩家当前 VIP 等级与到期时间
--   monthly_card     —— 月卡（按月开、按月到期，续费覆盖）
--
-- 首充与礼包**不另建表**：它们是 product_type（FIRST_RECHARGE / GIFT_PACK）的商品，
-- 靠 commercial_order 的 product_type + status 就能查出来。
-- 再单独建表就会出现「订单表说买了、记录表说没买」的分叉。
-- =====================================================================

CREATE TABLE IF NOT EXISTS `commercial_order` (
    `order_id`     VARCHAR(64)     NOT NULL COMMENT '订单号（幂等键，也是回调对账的键）',
    `player_id`    BIGINT UNSIGNED NOT NULL,
    `server_id`    INT UNSIGNED    NOT NULL,
    `account_id`   BIGINT UNSIGNED NOT NULL,
    `product_id`   INT UNSIGNED    NOT NULL COMMENT 'commercial.json 的商品 id',
    `product_type` VARCHAR(16)     NOT NULL COMMENT 'RECHARGE/FIRST_RECHARGE/MONTH_CARD/GIFT_PACK/VIP',
    `amount`       BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '支付金额（分）',
    `currency`     VARCHAR(8)      NOT NULL DEFAULT 'CNY',
    `status`       VARCHAR(16)     NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING/PAID/CANCELLED/FAILED',
    `rewarded`     TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '1=奖励已发放（防重复发货）',
    `created_at`   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `paid_at`      DATETIME        NULL DEFAULT NULL,
    PRIMARY KEY (`order_id`),
    KEY `idx_order_player` (`player_id`, `created_at`),
    KEY `idx_order_product` (`player_id`, `product_type`, `status`),
    KEY `idx_order_status` (`status`, `created_at`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '商业化订单流水';

CREATE TABLE IF NOT EXISTS `player_vip` (
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `server_id`  INT UNSIGNED    NOT NULL,
    `vip_level`  INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT 'VIP 等级；0 = 非 VIP',
    `expire_at`  DATETIME        NULL DEFAULT NULL COMMENT '到期时间；NULL = 永久',
    `updated_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`),
    CONSTRAINT `fk_vip_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家 VIP 状态';

CREATE TABLE IF NOT EXISTS `monthly_card` (
    `player_id` BIGINT UNSIGNED NOT NULL,
    `server_id` INT UNSIGNED    NOT NULL,
    `period`    VARCHAR(10)     NOT NULL COMMENT '购买月份 yyyy-MM',
    `start_at`  DATETIME        NOT NULL,
    `expire_at` DATETIME        NOT NULL,
    `source`    VARCHAR(16)     NOT NULL DEFAULT 'MONTH_CARD' COMMENT '购买来源（首充赠/活动赠）',
    PRIMARY KEY (`player_id`, `period`),
    CONSTRAINT `fk_monthly_card_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '月卡持有记录';