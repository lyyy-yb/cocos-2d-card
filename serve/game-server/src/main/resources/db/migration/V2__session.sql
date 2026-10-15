-- =====================================================================
-- V2 会话表
--
-- 为什么单独一个版本：会话表**必须在项目第一天就存在**。
-- 补表时正在登录的玩家会全部掉线，而且这类"补一张基础表"的需求
-- 往往拖到有人投诉才做，越晚补代价越大。
--
-- 不做多服 Redis 共享：单库逻辑服架构下，会话跟着 player 走就够了，
-- 等真的要多实例共享会话再上 Redis（那时改的是实现，不是结构）。
--
-- 对应 version.json 的 sqlVersion = 2。
-- =====================================================================

CREATE TABLE IF NOT EXISTS `session` (
    `token`      CHAR(48)        NOT NULL COMMENT '会话令牌，48 位十六进制',
    `account_id` BIGINT UNSIGNED NOT NULL,
    `player_id`  BIGINT UNSIGNED NOT NULL,
    `server_id`  INT UNSIGNED    NOT NULL,
    `expires_at` DATETIME        NOT NULL COMMENT '过期时间；剩余不足一半时滑动续期',
    `created_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`token`),
    KEY `idx_player` (`player_id`) COMMENT '顶号策略：同玩家只留最新会话',
    KEY `idx_expires` (`expires_at`) COMMENT '过期会话清理',
    CONSTRAINT `fk_session_account` FOREIGN KEY (`account_id`) REFERENCES `account` (`id`),
    CONSTRAINT `fk_session_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '登录会话';
