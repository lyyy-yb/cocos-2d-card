-- =====================================================================
-- V11：引导进度
--
-- 功能开不开放不存库：它只取决于通关进度（guide.json 的 stageId），每次现查。
-- 这里只记"开放引导弹过没有"——玩家点了「知道了 / 前往」就写一行，以后不再弹。
-- =====================================================================
CREATE TABLE IF NOT EXISTS `guide_progress` (
    `player_id`   BIGINT UNSIGNED NOT NULL,
    `guide_id`    INT UNSIGNED    NOT NULL COMMENT 'guide.json 的 id',
    `server_id`   INT UNSIGNED    NOT NULL,
    `acked_at`    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `guide_id`),
    CONSTRAINT `fk_guide_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '引导进度（已弹过的开放引导）';
