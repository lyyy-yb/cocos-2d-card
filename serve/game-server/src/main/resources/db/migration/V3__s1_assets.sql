-- =====================================================================
-- V3 S1 补齐：道具 / 流水前后值 / 埋点 / 在线时长
--
-- 这一版把 02 §3.3「资产一致性原则」真正落下去：
--   - 货币**和道具**的增删都走 settle，一个事务里扣加 + 记流水；
--   - 流水必须能看出**变动前后各是多少**，否则对账时只能靠倒推。
--
-- 对应 version.json 的 sqlVersion = 3。
-- =====================================================================

-- ---------------------------------------------------------------------
-- 玩家道具：背包。
-- 与 wallet 分开：货币要原子扣减、查询极频繁，道具是稀疏 KV，两者混一张表
-- 会让「扣 10 万银两」把道具行也锁上。
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `player_item` (
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `item_key`   VARCHAR(64)     NOT NULL COMMENT '道具配置 id',
    `count`      BIGINT          NOT NULL DEFAULT 0 COMMENT '持有数量',
    `updated_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `item_key`),
    CONSTRAINT `fk_item_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家道具背包';

-- ---------------------------------------------------------------------
-- 流水补记变动前余额。
-- 只加列不改语义：迁移只向前兼容，删列/改列名要等停用后再做。
-- `balance` 保留原义 = 变动后余额。
-- ---------------------------------------------------------------------
ALTER TABLE `asset_log`
    ADD COLUMN `balance_before` BIGINT NOT NULL DEFAULT 0
        COMMENT '变动前余额；仅对有余额语义的资源（货币/道具）有意义' AFTER `delta`;

-- ---------------------------------------------------------------------
-- 客户端埋点：登录/登出/流失点。
-- 只记事件，不参与业务结算；量大且写多读少，所以索引按时间倒序。
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `player_event` (
    `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `player_id`  BIGINT UNSIGNED NULL COMMENT '未登录阶段的匿名事件可为空',
    `server_id`  INT UNSIGNED    NULL,
    `event_name` VARCHAR(64)     NOT NULL COMMENT '事件名，如 app_start / stage_fail',
    `payload`    MEDIUMTEXT      NULL COMMENT 'JSON 附加参数',
    `client_version` VARCHAR(16) NULL COMMENT '上报时的客户端包版本，排障时对得上',
    `created_at` DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    KEY `idx_player_time` (`player_id`, `created_at`),
    KEY `idx_event_time` (`event_name`, `created_at`)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '客户端埋点事件';

-- ---------------------------------------------------------------------
-- 在线时长：按天一行，供防沉迷"单次时长/每日时长"判定。
-- 用 (player_id, stat_date) 做主键，跨天自然换行，不需要定时任务去归档。
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `player_playtime` (
    `player_id`      BIGINT UNSIGNED NOT NULL,
    `stat_date`      DATE            NOT NULL COMMENT '自然日，按服务端时区',
    `online_seconds` BIGINT          NOT NULL DEFAULT 0 COMMENT '当日累计在线秒数',
    `session_start`  DATETIME        NULL COMMENT '本次会话开始时间；在线=非空',
    `updated_at`     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `stat_date`),
    CONSTRAINT `fk_playtime_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家在线时长';
