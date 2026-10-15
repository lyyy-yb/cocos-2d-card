-- =====================================================================
-- V7：主线关卡进度（S3 战斗闭环）
--
-- 只记"通关过的关"：第一次胜利时插行，之后每次胜利 clear_count + 1。
-- 失败不落库——失败次数这类分析数据走埋点（player_event），不污染进度表。
-- "下一关能不能打"由配置的推关顺序 + 本表推出，不另存"当前关卡"指针：
-- 指针和通关记录两份真相，中途插一关时必然有一份是错的。
-- =====================================================================
CREATE TABLE IF NOT EXISTS `player_stage` (
    `player_id`        BIGINT UNSIGNED NOT NULL,
    `server_id`        INT UNSIGNED    NOT NULL COMMENT '铁律 10：玩家数据第一天就带 server_id',
    `stage_id`         INT UNSIGNED    NOT NULL COMMENT 'stage.json 的关卡 id',
    `clear_count`      INT UNSIGNED    NOT NULL DEFAULT 0 COMMENT '累计胜利次数',
    `first_cleared_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '首通时间；首通奖励据此只发一次',
    `updated_at`       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`player_id`, `stage_id`),
    CONSTRAINT `fk_stage_player` FOREIGN KEY (`player_id`) REFERENCES `player` (`id`) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COMMENT = '玩家主线关卡进度';
