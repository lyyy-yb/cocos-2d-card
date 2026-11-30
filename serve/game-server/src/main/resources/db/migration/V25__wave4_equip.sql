-- ======================================================================
-- V25 波 4：装备实例表
--
-- 为什么要有这张表：
--   波 3 的装备只是背包里的一个数量（player_item 的 equip.* 行）。
--   装备要能强化、要能穿在某张卡上，就必须有**独立身份**——
--   同款装备拿到两件，是两件各自能强化到 10 级的两个东西，不是一个 count=2。
--   契约见 doc/contracts/schema-equipment.md §2.1。
--
-- 部位 / 档位 / 套装**不在这里冗余**：它们由 item 配置决定，
--   冗余一份就会漂（配置改了、库里还是旧值），而装备身上带着什么，
--   一律现算。
-- ======================================================================

CREATE TABLE IF NOT EXISTS `player_equip` (
    `equip_uid`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '装备实例 id，全服唯一',
    `player_id`         BIGINT UNSIGNED NOT NULL,
    `server_id`         INT UNSIGNED    NOT NULL COMMENT '铁律 10：玩家数据第一天就带 server_id',
    `item_key`          VARCHAR(64)     NOT NULL COMMENT '对应 item 表的 key',
    `enhance_level`     INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '强化等级，0=未强化',
    `equipped_card_uid` BIGINT UNSIGNED NULL COMMENT '穿在哪张卡上；NULL=在背包里',
    `locked`            TINYINT(1)      NOT NULL DEFAULT 0 COMMENT '锁定后不可分解/回收',
    `created_at`        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at`        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`equip_uid`),
    -- 背包列表按玩家查；按部位找也走这个索引
    KEY `idx_player` (`player_id`),
    -- 查「这张卡穿了什么」
    KEY `idx_equipped_card` (`equipped_card_uid`),
    CONSTRAINT `fk_equip_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家装备实例';

-- ---------------------------------------------------------------------
-- 存量迁移：波 3 时代装备是背包里的堆（player_item 的 equip.* 行）。
-- 波 4 起装备是实例：按数量拆成 N 行实例，然后把堆删掉。
--
-- 用 1~8 的 UNION 而不是递归 CTE：MySQL 的递归 CTE 放在 INSERT 里
-- 兼容性最差，而真实玩家身上的同款装备数量不会超过个位数。
-- ---------------------------------------------------------------------
INSERT INTO `player_equip` (`player_id`, `server_id`, `item_key`, `enhance_level`)
SELECT s.player_id, s.server_id, s.item_key, 0
FROM (
    SELECT i.player_id AS player_id,
           p.server_id AS server_id,
           i.item_key AS item_key,
           i.`count` AS cnt
    FROM `player_item` i
    JOIN `player` p ON p.id = i.player_id
    WHERE i.item_key LIKE 'equip.%' AND i.`count` > 0
) s
JOIN (
    SELECT 1 AS n UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
    UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7 UNION ALL SELECT 8
) q ON q.n <= s.cnt;

DELETE FROM `player_item` WHERE item_key LIKE 'equip.%' AND `count` > 0;